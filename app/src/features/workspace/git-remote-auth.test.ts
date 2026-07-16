import { describe, expect, test } from "vitest";

import {
  buildGitRemoteUrl,
  defaultGitRemoteAuthUserName,
  redactGitRemoteSecrets,
} from "@/features/workspace/git-remote-auth";

describe("git remote auth helpers", () => {
  test("uses x-access-token as the default GitHub HTTPS username", () => {
    expect(
      defaultGitRemoteAuthUserName("https://github.com/openai/texforge.git")
    ).toBe("x-access-token");
  });

  test("embeds HTTPS token credentials into the remote URL", () => {
    expect(
      buildGitRemoteUrl({
        authMode: "token",
        authToken: "secret-token",
        authUserName: "x-access-token",
        remoteUrl: "https://github.com/openai/texforge.git",
      })
    ).toBe("https://x-access-token:secret-token@github.com/openai/texforge.git");
  });

  test("rejects token auth for non-https remotes", () => {
    expect(() =>
      buildGitRemoteUrl({
        authMode: "token",
        authToken: "secret-token",
        authUserName: "git",
        remoteUrl: "git@github.com:openai/texforge.git",
      })
    ).toThrow(/HTTPS remote URL|HTTPS URL|SSH/i);
  });

  test("redacts credentials from remote URLs in error messages", () => {
    expect(
      redactGitRemoteSecrets(
        "fatal: unable to access 'https://x-access-token:secret-token@github.com/openai/texforge.git/': The requested URL returned error: 403"
      )
    ).toContain("https://x-access-token:[secure]@github.com/openai/texforge.git/");
  });
});
