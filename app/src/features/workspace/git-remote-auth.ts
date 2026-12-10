export type GitRemoteAuthMode = "direct" | "token";

export type GitRemoteAccessInput = {
  authMode: GitRemoteAuthMode;
  authToken?: string;
  authUserName?: string;
  remoteUrl: string;
};

type RequestChoice = <T extends string>(input: {
  choices: Array<{ label: string; value: T }>;
  message?: string;
  title: string;
}) => Promise<T | null>;

type RequestTextInput = (input: {
  confirmLabel?: string;
  defaultValue?: string;
  inputType?: "password" | "text";
  message?: string;
  placeholder?: string;
  title: string;
}) => Promise<string | null>;

export function defaultGitRemoteAuthUserName(remoteUrl: string) {
  try {
    const parsedUrl = new URL(remoteUrl.trim());

    if (parsedUrl.hostname.toLowerCase() === "github.com") {
      return "x-access-token";
    }
  } catch {}

  return "git";
}

export function buildGitRemoteUrl(input: GitRemoteAccessInput) {
  const remoteUrl = input.remoteUrl.trim();

  if (!remoteUrl) {
    throw new Error("A remote repository URL is required.");
  }

  if (input.authMode === "direct") {
    return remoteUrl;
  }

  const authToken = input.authToken?.trim() ?? "";

  if (!authToken) {
    throw new Error("A token or password is required for HTTPS authentication.");
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(remoteUrl);
  } catch {
    throw new Error(
      "Token authentication requires an HTTPS remote URL such as https://github.com/owner/repo.git."
    );
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error(
      "Token authentication only works with HTTP(S) remote URLs. Use an HTTPS URL or switch to SSH."
    );
  }

  parsedUrl.username =
    (input.authUserName?.trim() || defaultGitRemoteAuthUserName(remoteUrl)).trim();
  parsedUrl.password = authToken;
  return parsedUrl.toString();
}

export function redactGitRemoteSecrets(value: string) {
  return value.replace(
    /\bhttps?:\/\/([^/\s:@]+):([^@\s/]+)@/gi,
    (_match, userName: string) => `https://${userName}:[secure]@`
  );
}

export async function promptForGitRemoteAccess(options: {
  remoteLabel: string;
  requestChoice: RequestChoice;
  requestTextInput: RequestTextInput;
}) {
  const remoteUrl = await options.requestTextInput({
    confirmLabel: "Next",
    defaultValue: "",
    message:
      "Use the repository URL directly for public repos, SSH remotes, or when this container already has Git credentials.",
    placeholder: "https://github.com/owner/repo.git",
    title: `${options.remoteLabel} URL`,
  });

  if (!remoteUrl) {
    return null;
  }

  const authMode = await options.requestChoice<GitRemoteAuthMode>({
    choices: [
      { label: "Use URL as-is", value: "direct" },
      { label: "HTTPS token", value: "token" },
    ],
    message:
      "Choose HTTPS token for private HTTPS remotes. Keep 'Use URL as-is' for public repos, SSH URLs, or preconfigured container credentials.",
    title: `${options.remoteLabel} authentication`,
  });

  if (!authMode) {
    return null;
  }

  if (authMode === "direct") {
    return {
      authMode,
      remoteUrl,
    } satisfies GitRemoteAccessInput;
  }

  const authUserName = await options.requestTextInput({
    confirmLabel: "Next",
    defaultValue: defaultGitRemoteAuthUserName(remoteUrl),
    message:
      "For GitHub personal access tokens, 'x-access-token' is a good default username.",
    title: `${options.remoteLabel} HTTPS user`,
  });

  if (!authUserName) {
    return null;
  }

  const authToken = await options.requestTextInput({
    confirmLabel: "Use token",
    defaultValue: "",
    inputType: "password",
    message:
      "This token or password will be embedded into the remote URL inside the repository config in this container.",
    title: `${options.remoteLabel} token or password`,
  });

  if (!authToken) {
    return null;
  }

  return {
    authMode,
    authToken,
    authUserName,
    remoteUrl,
  } satisfies GitRemoteAccessInput;
}
