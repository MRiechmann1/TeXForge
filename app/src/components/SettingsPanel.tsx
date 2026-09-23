"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { RefreshCw, X } from "lucide-react";

import {
  type SettingsSection,
  useWorkspace,
} from "@/features/workspace/workspace-core";
import type {
  LatexExportHandlingMode,
  TexforgeExportConfig,
} from "@/lib/project/config";
import {
  buildGitRemoteUrl,
  defaultGitRemoteAuthUserName,
  type GitRemoteAuthMode,
} from "@/features/workspace/git-remote-auth";
import { PERSISTENCE_RULES } from "@/features/workspace/workspace-persistence";

const SETTINGS_SECTIONS: Array<{ id: SettingsSection; label: string }> = [
  { id: "project", label: "Project" },
  { id: "editor", label: "Editor" },
  { id: "export", label: "Export" },
  { id: "preview", label: "Preview" },
  { id: "bibliography", label: "Bibliography" },
  { id: "git", label: "Git" },
  { id: "review", label: "Review" },
];

type SettingsRefreshTarget =
  | "bibliography"
  | "git"
  | "project"
  | "review"
  | "zotero";

function getSectionDescription(section: SettingsSection) {
  switch (section) {
    case "project":
      return "Project config, entry file, and workspace-level metadata.";
    case "editor":
      return "Writing assistance and editing behavior that shape daily work.";
    case "export":
      return "Readable export cleanup for figures, tables, equations, comments, and code.";
    case "preview":
      return "Compile defaults, PDF target selection, and preview behavior.";
    case "bibliography":
      return "Citation indexing, Zotero integration, and bibliography visibility.";
    case "git":
      return "Repository identity, remotes, and version-control setup.";
    case "review":
      return "Thread storage, review counts, and note workflow status.";
    default:
      return "TeXForge settings.";
  }
}

function formatBoolean(value: boolean) {
  return value ? "On" : "Off";
}

function formatGitStatus(
  hasGit: boolean,
  isRepository: boolean,
  branch: string | null
) {
  if (!hasGit) {
    return "Unavailable";
  }

  if (!isRepository) {
    return "Not initialized";
  }

  return branch ?? "Detached HEAD";
}

function SettingsRow({
  action,
  label,
  value,
}: {
  action?: ReactNode;
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 border-b border-[var(--tf-border)] py-2.5 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
          {label}
        </div>
        <div className="mt-0.5 text-sm text-[var(--tf-text)]">{value}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

function SettingsButton({
  children,
  disabled,
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-45"
    >
      {children}
    </button>
  );
}

function ToggleButton({
  enabled,
  onChange,
}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!enabled)}
      className={`min-w-16 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
        enabled
          ? "border-[rgba(104,184,132,0.22)] bg-[rgba(104,184,132,0.08)] text-[#b9e6c6]"
          : "border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text-muted)] hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)]"
      }`}
    >
      {formatBoolean(enabled)}
    </button>
  );
}

const EXPORT_HANDLING_OPTIONS: Array<{
  label: string;
  value: LatexExportHandlingMode;
}> = [
  { label: "Placeholder", value: "placeholder" },
  { label: "Preserve", value: "preserve" },
  { label: "Remove", value: "remove" },
  { label: "Simplify", value: "simplify" },
];

const EXPORT_HANDLING_LABELS: Record<LatexExportHandlingMode, string> = {
  placeholder: "Placeholder",
  preserve: "Preserve",
  remove: "Remove",
  simplify: "Simplify",
};

type ExportHandlingKey = Exclude<
  keyof TexforgeExportConfig,
  "includeReviewComments"
>;

export default function SettingsPanel() {
  const {
    autoCompileEnabled,
    bibliography,
    citationPreviewLimit,
    compileTarget,
    git,
    previewPdfFile,
    project,
    reviewThreads,
    sourceFiles,
    workspacePath,
    wordSuggestionsEnabled,
    zoteroPreviewLimit,
    zotero,
    ui: { settingsOpen, settingsSection },
    actions: {
      browseZoteroCollections,
      closeSettings,
      configureGitIdentity,
      connectGitRemote,
      discoverZoteroLibraries,
      initializeGitRepository,
      openFile,
      refreshBibliographyIndex,
      refreshGitRepository,
      refreshProjectConfig,
      refreshReviewThreads,
      refreshZoteroItems,
      requestChoice,
      requestTextInput,
      setAutoCompileEnabled,
      setCitationPreviewLimit,
      setCompileTarget,
      setSettingsSection,
      setWordSuggestionsEnabled,
      setZoteroPreviewLimit,
      updateProjectSettings,
      updateProjectZoteroSettings,
    },
  } = useWorkspace();

  const [isGitInitDialogOpen, setIsGitInitDialogOpen] = useState(false);
  const [gitInitUserName, setGitInitUserName] = useState("");
  const [gitInitUserEmail, setGitInitUserEmail] = useState("");
  const [gitInitIdentityScope, setGitInitIdentityScope] = useState<"global" | "local">(
    "local"
  );
  const [gitInitIncludeIgnore, setGitInitIncludeIgnore] = useState(true);
  const [gitInitError, setGitInitError] = useState<string | null>(null);
  const [isSubmittingGitInit, setIsSubmittingGitInit] = useState(false);
  const [isGitRemoteDialogOpen, setIsGitRemoteDialogOpen] = useState(false);
  const [gitRemoteName, setGitRemoteName] = useState("origin");
  const [gitRemoteUrl, setGitRemoteUrl] = useState("");
  const [gitRemoteAuthMode, setGitRemoteAuthMode] = useState<GitRemoteAuthMode>("direct");
  const [gitRemoteAuthUserName, setGitRemoteAuthUserName] = useState("x-access-token");
  const [gitRemoteAuthToken, setGitRemoteAuthToken] = useState("");
  const [isGitRemoteAdvancedOpen, setIsGitRemoteAdvancedOpen] = useState(false);
  const [gitRemoteReplaceExisting, setGitRemoteReplaceExisting] = useState(true);
  const [gitRemoteError, setGitRemoteError] = useState<string | null>(null);
  const [isSubmittingGitRemote, setIsSubmittingGitRemote] = useState(false);
  const [pdfOutputDraft, setPdfOutputDraft] = useState(project.config.build.pdfFile);
  const [isSavingPdfOutput, setIsSavingPdfOutput] = useState(false);
  const [settingsRefreshTarget, setSettingsRefreshTarget] =
    useState<SettingsRefreshTarget | null>(null);

  useEffect(() => {
    setPdfOutputDraft(project.config.build.pdfFile);
  }, [project.config.build.pdfFile]);

  if (!settingsOpen) {
    return null;
  }

  const activeSection =
    SETTINGS_SECTIONS.find((section) => section.id === settingsSection) ??
    SETTINGS_SECTIONS[0];

  async function promptForGitIdentity() {
    const userName = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: git.userName ?? "",
      title: "Git user.name",
    });

    if (!userName) {
      return false;
    }

    const userEmail = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: git.userEmail ?? "",
      title: "Git user.email",
    });

    if (!userEmail) {
      return false;
    }

    const scope = await requestChoice<"local" | "global">({
      choices: git.isRepository
        ? [
            { label: "Local", value: "local" },
            { label: "Global", value: "global" },
          ]
        : [{ label: "Global", value: "global" }],
      title: "Git identity scope",
    });

    if (!scope) {
      return false;
    }

    return configureGitIdentity({ scope, userEmail, userName });
  }

  function promptForGitInit() {
    setGitInitUserName(git.userName ?? "");
    setGitInitUserEmail(git.userEmail ?? "");
    setGitInitIdentityScope("local");
    setGitInitIncludeIgnore(true);
    setGitInitError(null);
    setIsGitInitDialogOpen(true);
  }

  async function submitGitInitDialog() {
    const userName = gitInitUserName.trim();
    const userEmail = gitInitUserEmail.trim();
    const shouldConfigureIdentity = userName.length > 0 || userEmail.length > 0;

    if (shouldConfigureIdentity && (!userName || !userEmail)) {
      setGitInitError("Git identity needs both user.name and user.email.");
      return;
    }

    setGitInitError(null);
    setIsSubmittingGitInit(true);
    const initialized = await initializeGitRepository({
      includeLatexGitIgnore: gitInitIncludeIgnore,
    });

    if (!initialized) {
      setIsSubmittingGitInit(false);
      return;
    }

    if (shouldConfigureIdentity) {
      const configured = await configureGitIdentity({
        scope: gitInitIdentityScope,
        userEmail,
        userName,
      });

      if (!configured) {
        setIsSubmittingGitInit(false);
        return;
      }
    }

    setIsSubmittingGitInit(false);
    setIsGitInitDialogOpen(false);
  }

  function openGitRemoteDialog() {
    setGitRemoteName(git.remotes[0] ?? "origin");
    setGitRemoteUrl("");
    setGitRemoteAuthMode("direct");
    setGitRemoteAuthUserName("x-access-token");
    setGitRemoteAuthToken("");
    setIsGitRemoteAdvancedOpen(false);
    setGitRemoteReplaceExisting(git.remotes.length > 0);
    setGitRemoteError(null);
    setIsGitRemoteDialogOpen(true);
  }

  async function submitGitRemoteDialog() {
    const name = gitRemoteName.trim() || "origin";
    const url = gitRemoteUrl.trim();

    if (!url) {
      setGitRemoteError("A remote repository URL is required.");
      return;
    }

    try {
      buildGitRemoteUrl({
        authMode: gitRemoteAuthMode,
        authToken: gitRemoteAuthMode === "token" ? gitRemoteAuthToken : undefined,
        authUserName:
          gitRemoteAuthMode === "token" ? gitRemoteAuthUserName : undefined,
        remoteUrl: url,
      });
    } catch (error) {
      setGitRemoteError(
        error instanceof Error ? error.message : "Unable to prepare the remote URL."
      );
      return;
    }

    setGitRemoteError(null);
    setIsSubmittingGitRemote(true);
    const connected = await connectGitRemote({
      authMode: gitRemoteAuthMode,
      authToken: gitRemoteAuthMode === "token" ? gitRemoteAuthToken : undefined,
      authUserName:
        gitRemoteAuthMode === "token" ? gitRemoteAuthUserName : undefined,
      name,
      replaceExisting: gitRemoteReplaceExisting,
      url,
    });
    setIsSubmittingGitRemote(false);

    if (!connected) {
      return;
    }

    setIsGitRemoteDialogOpen(false);
  }

  async function openProjectConfigFile() {
    await openFile(project.configPath);
    closeSettings();
  }

  async function savePdfOutputFile() {
    const pdfFile = pdfOutputDraft.trim();

    if (!pdfFile || pdfFile === project.config.build.pdfFile) {
      setPdfOutputDraft(project.config.build.pdfFile);
      return;
    }

    setIsSavingPdfOutput(true);
    const saved = await updateProjectSettings({ pdfFile });
    setIsSavingPdfOutput(false);

    if (!saved) {
      return;
    }

    setPdfOutputDraft(pdfFile);
  }

  function updateExportHandling(
    key: ExportHandlingKey,
    mode: LatexExportHandlingMode
  ) {
    void updateProjectSettings({
      export: {
        ...project.config.export,
        [key]: mode,
      },
    });
  }

  function renderExportHandlingSelect(key: ExportHandlingKey) {
    return (
      <select
        value={project.config.export[key]}
        onChange={(event) =>
          updateExportHandling(
            key,
            event.target.value as LatexExportHandlingMode
          )
        }
        className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.88)] px-2 py-1 text-xs text-[var(--tf-text)] outline-none"
      >
        {EXPORT_HANDLING_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }

  async function runSettingsRefresh<T>(
    target: SettingsRefreshTarget,
    action: () => Promise<T>
  ) {
    setSettingsRefreshTarget(target);

    try {
      return await action();
    } finally {
      setSettingsRefreshTarget(null);
    }
  }

  function renderRefreshButton(
    target: SettingsRefreshTarget,
    action: () => Promise<unknown>
  ) {
    const isRefreshing = settingsRefreshTarget === target;

    return (
      <SettingsButton
        disabled={isRefreshing}
        onClick={() => void runSettingsRefresh(target, action)}
      >
        <span className="inline-flex items-center gap-1.5">
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          Refresh
        </span>
      </SettingsButton>
    );
  }

  async function promptForZoteroSettings() {
    const bibliographyFiles = sourceFiles
      .filter((file) => file.extension.toLowerCase() === ".bib")
      .sort((left, right) => left.path.localeCompare(right.path));
    let betterBibtexExportPaths =
      project.config.bibliography.zotero.betterBibtexExportPaths;
    let libraryId = project.config.bibliography.zotero.libraryId;
    let libraryLabel = project.config.bibliography.zotero.libraryLabel;
    let libraryType = project.config.bibliography.zotero.libraryType;
    const apiKeyInput = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: project.config.bibliography.zotero.apiKey ?? "",
      placeholder: "Zotero web API key",
      title: "Zotero API key",
    });

    if (apiKeyInput === null) {
      return;
    }

    if (apiKeyInput.trim()) {
      const libraries = await discoverZoteroLibraries();
      const selectedLibrary = await requestChoice<string>({
        choices: libraries.map((library) => ({
          label: `${library.label} (${library.type})`,
          value: `${library.type}:${library.id}`,
        })),
        title: "Zotero live library",
      });

      if (selectedLibrary === null) {
        return;
      }

      const selectedLibraryRecord =
        libraries.find(
          (library) => `${library.type}:${library.id}` === selectedLibrary
        ) ?? null;

      if (selectedLibraryRecord) {
        libraryId = selectedLibraryRecord.id;
        libraryLabel = selectedLibraryRecord.label;
        libraryType = selectedLibraryRecord.type;
      }
    } else {
      libraryId = null;
      libraryLabel = null;
      libraryType = "user";
    }

    if (bibliographyFiles.length > 0) {
      const selectedBibFile = await requestChoice<string>({
        choices: [
          { label: "No watched export", value: "__clear__" },
          ...bibliographyFiles.slice(0, 12).map((file) => ({
            label: file.name,
            value: file.path,
          })),
        ],
        title: "Better BibTeX export",
      });

      if (!selectedBibFile) {
        return;
      }

      betterBibtexExportPaths =
        selectedBibFile === "__clear__" ? [] : [selectedBibFile];
    } else {
      const exportPathsInput = await requestTextInput({
        confirmLabel: "Next",
        defaultValue:
          project.config.bibliography.zotero.betterBibtexExportPaths.join(", "),
        placeholder: "references.bib",
        title: "Better BibTeX export paths",
      });

      if (exportPathsInput === null) {
        return;
      }

      betterBibtexExportPaths = exportPathsInput
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);
    }

    const libraryLabelInput = await requestTextInput({
      confirmLabel: "Save",
      defaultValue: libraryLabel ?? "",
      placeholder: "My Zotero Library",
      title: "Zotero library label",
    });

    if (libraryLabelInput === null) {
      return;
    }

    void updateProjectZoteroSettings({
      apiKey: apiKeyInput.trim() || null,
      betterBibtexExportPaths,
      libraryId,
      libraryLabel: libraryLabelInput.trim() || libraryLabel || null,
      libraryType,
    });
  }

  const renderSection = () => {
    if (settingsSection === "project") {
      return (
        <>
          <SettingsRow label="Name" value={project.config.projectName} />
          <SettingsRow label="Workspace" value={workspacePath || "workspace root"} />
          <SettingsRow
            action={
              project.exists ? (
                <SettingsButton onClick={() => void openProjectConfigFile()}>
                  Open
                </SettingsButton>
              ) : null
            }
            label="Config"
            value={project.exists ? project.configPath : "Missing"}
          />
          <SettingsRow label="Main file" value={project.config.mainFile} />
          <SettingsRow
            action={renderRefreshButton("project", refreshProjectConfig)}
            label="Editable files"
            value={`${sourceFiles.length} file${sourceFiles.length === 1 ? "" : "s"}`}
          />
          {PERSISTENCE_RULES.map((rule) => (
            <SettingsRow
              key={rule.label}
              label={`Persistence: ${rule.label}`}
              value={`${rule.scope} / ${rule.detail}`}
            />
          ))}
        </>
      );
    }

    if (settingsSection === "editor") {
      return (
        <>
          <SettingsRow
            action={
              <ToggleButton
                enabled={wordSuggestionsEnabled}
                onChange={setWordSuggestionsEnabled}
              />
            }
            label="Word suggestions"
            value={formatBoolean(wordSuggestionsEnabled)}
          />
          <SettingsRow label="Open tabs" value="Remembered for this session" />
          <SettingsRow label="Review anchors" value="Tracked while editing" />
        </>
      );
    }

    if (settingsSection === "export") {
      return (
        <>
          <SettingsRow
            action={
              <ToggleButton
                enabled={project.config.export.includeReviewComments}
                onChange={(includeReviewComments) =>
                  void updateProjectSettings({
                    export: {
                      ...project.config.export,
                      includeReviewComments,
                    },
                  })
                }
              />
            }
            label="Review comments"
            value={
              project.config.export.includeReviewComments
                ? "Included with annotated text"
                : "Excluded"
            }
          />
          <SettingsRow
            action={renderExportHandlingSelect("figures")}
            label="Figures"
            value={EXPORT_HANDLING_LABELS[project.config.export.figures]}
          />
          <SettingsRow
            action={renderExportHandlingSelect("tables")}
            label="Tables"
            value={EXPORT_HANDLING_LABELS[project.config.export.tables]}
          />
          <SettingsRow
            action={renderExportHandlingSelect("equations")}
            label="Equations"
            value={EXPORT_HANDLING_LABELS[project.config.export.equations]}
          />
          <SettingsRow
            action={renderExportHandlingSelect("comments")}
            label="Comments"
            value={EXPORT_HANDLING_LABELS[project.config.export.comments]}
          />
          <SettingsRow
            action={renderExportHandlingSelect("codeBlocks")}
            label="Code blocks"
            value={EXPORT_HANDLING_LABELS[project.config.export.codeBlocks]}
          />
        </>
      );
    }

    if (settingsSection === "preview") {
      return (
        <>
          <SettingsRow
            action={
              <ToggleButton
                enabled={autoCompileEnabled}
                onChange={setAutoCompileEnabled}
              />
            }
            label="Auto compile"
            value={formatBoolean(autoCompileEnabled)}
          />
          <SettingsRow
            action={
              <select
                value={compileTarget}
                onChange={(event) => setCompileTarget(event.target.value)}
                disabled={project.compileTargets.length === 0}
                className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.88)] px-2 py-1 text-xs text-[var(--tf-text)] outline-none disabled:cursor-default disabled:opacity-45"
              >
                {project.compileTargets.length === 0 ? (
                  <option value="">No compile targets available</option>
                ) : null}
                {project.compileTargets.map((target) => (
                  <option key={target} value={target}>
                    {target}
                  </option>
                ))}
              </select>
            }
            label="Compile target"
            value={compileTarget || "None"}
          />
          <SettingsRow
            action={
              <div className="flex items-center gap-2">
                <input
                  value={pdfOutputDraft}
                  onChange={(event) => setPdfOutputDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      void savePdfOutputFile();
                    }
                  }}
                  placeholder="main.pdf"
                  className="w-40 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.88)] px-2 py-1 text-xs text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] focus:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                />
                <SettingsButton
                  disabled={
                    isSavingPdfOutput ||
                    !pdfOutputDraft.trim() ||
                    pdfOutputDraft.trim() === project.config.build.pdfFile
                  }
                  onClick={() => void savePdfOutputFile()}
                >
                  {isSavingPdfOutput ? "Saving" : "Save"}
                </SettingsButton>
              </div>
            }
            label="PDF output"
            value={previewPdfFile || "None"}
          />
          <SettingsRow label="Timeout" value={`${project.config.build.timeoutMs} ms`} />
        </>
      );
    }

    if (settingsSection === "bibliography") {
      return (
        <>
          <SettingsRow
            action={renderRefreshButton("bibliography", refreshBibliographyIndex)}
            label="Indexed citations"
            value={`${bibliography.totalEntries} key${bibliography.totalEntries === 1 ? "" : "s"}`}
          />
          <SettingsRow
            action={
              <select
                value={citationPreviewLimit}
                onChange={(event) =>
                  setCitationPreviewLimit(Number(event.target.value))
                }
                className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.88)] px-2 py-1 text-xs text-[var(--tf-text)] outline-none"
              >
                {[4, 6, 8, 12].map((limit) => (
                  <option key={limit} value={limit}>
                    {limit}
                  </option>
                ))}
              </select>
            }
            label="Citation results shown"
            value={citationPreviewLimit}
          />
          <SettingsRow
            action={
              <select
                value={zoteroPreviewLimit}
                onChange={(event) =>
                  setZoteroPreviewLimit(Number(event.target.value))
                }
                className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.88)] px-2 py-1 text-xs text-[var(--tf-text)] outline-none"
              >
                {[3, 6, 8, 12].map((limit) => (
                  <option key={limit} value={limit}>
                    {limit}
                  </option>
                ))}
              </select>
            }
            label="Live Zotero items shown"
            value={zoteroPreviewLimit}
          />
          <SettingsRow
            label="Sources"
            value={
              bibliography.files.length > 0
                ? bibliography.files.map((file) => file.path).join(", ")
                : "No .bib files"
            }
          />
          <SettingsRow
            action={
              <SettingsButton onClick={() => void promptForZoteroSettings()}>
                Configure
              </SettingsButton>
            }
            label="Zotero library"
            value={project.config.bibliography.zotero.libraryLabel ?? "Not set"}
          />
          <SettingsRow
            label="Zotero library id"
            value={project.config.bibliography.zotero.libraryId ?? "Not set"}
          />
          <SettingsRow
            label="Zotero API key"
            value={
              project.config.bibliography.zotero.apiKey
                ? "Configured"
                : "Not set"
            }
          />
          <SettingsRow
            action={
              <div className="flex gap-1.5">
                <SettingsButton onClick={() => void discoverZoteroLibraries()}>
                  Discover
                </SettingsButton>
                <SettingsButton onClick={() => void browseZoteroCollections()}>
                  Browse
                </SettingsButton>
              </div>
            }
            label="Zotero status"
            value={`${zotero.status} · ${zotero.items.length} live item${zotero.items.length === 1 ? "" : "s"}`}
          />
          <SettingsRow
            action={renderRefreshButton("zotero", () =>
              refreshZoteroItems({ limit: zoteroPreviewLimit })
            )}
            label="Better BibTeX exports"
            value={
              project.config.bibliography.zotero.betterBibtexExportPaths.length > 0
                ? project.config.bibliography.zotero.betterBibtexExportPaths.join(", ")
                : "None"
            }
          />
        </>
      );
    }

    if (settingsSection === "git") {
      return (
        <>
          <SettingsRow
            action={renderRefreshButton("git", refreshGitRepository)}
            label="Repository"
            value={formatGitStatus(git.hasGit, git.isRepository, git.currentBranch)}
          />
          <SettingsRow
            action={
              !git.isRepository && git.hasGit ? (
                <SettingsButton
                  onClick={() => void promptForGitInit()}
                >
                  Initialize
                </SettingsButton>
              ) : null
            }
            label="Root"
            value={git.rootPath ?? "None"}
          />
          <SettingsRow
            action={<SettingsButton onClick={() => void promptForGitIdentity()}>Edit</SettingsButton>}
            label="Identity"
            value={
              git.identityConfigured
                ? `${git.userName ?? "Git user"} <${git.userEmail ?? ""}>`
                : "Missing"
            }
          />
          <SettingsRow
            action={
              git.isRepository ? (
                <SettingsButton onClick={openGitRemoteDialog}>
                  Remote
                </SettingsButton>
              ) : null
            }
            label="Remotes"
            value={git.remotes.length > 0 ? git.remotes.join(", ") : "None"}
          />
          <SettingsRow
            label="Branches"
            value={`${git.branches.filter((branch) => !branch.remote).length} local, ${git.branches.filter((branch) => branch.remote).length} remote`}
          />
          <SettingsRow
            label="History"
            value={
              git.commits.length > 0
                ? `${git.commits.length} recent commit${git.commits.length === 1 ? "" : "s"} indexed`
                : "No commits yet"
            }
          />
          <SettingsRow
            label="Working tree"
            value={`${git.stagedChanges.length} staged / ${git.unstagedChanges.length} unstaged`}
          />
        </>
      );
    }

    return (
      <>
        <SettingsRow
          action={renderRefreshButton("review", refreshReviewThreads)}
          label="Threads"
          value={`${reviewThreads.length} total`}
        />
        <SettingsRow
          label="Open"
          value={`${reviewThreads.filter((thread) => thread.status !== "resolved").length} open`}
        />
        <SettingsRow
          label="Resolved"
          value={`${reviewThreads.filter((thread) => thread.status === "resolved").length}`}
        />
        <SettingsRow
          label="Source notes"
          value={`${reviewThreads.filter((thread) => thread.path !== null).length}`}
        />
        <SettingsRow
          label="General notes"
          value={`${reviewThreads.filter((thread) => thread.path === null).length}`}
        />
        <SettingsRow
          label="Storage"
          value=".texforge/reviews/threads.json"
        />
      </>
    );
  };

  return (
    <div className="fixed inset-0 z-30 flex items-start justify-center bg-[rgba(11,15,20,0.62)] px-4 pt-14 backdrop-blur-sm">
      <section className="flex h-[min(860px,92vh)] w-full max-w-5xl flex-col overflow-hidden rounded-[24px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_36px_96px_rgba(0,0,0,0.42)]">
        <div className="border-b border-[var(--tf-border)] px-5 py-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-[0.26em] text-[var(--tf-text-muted)]">
                Workspace Settings
              </div>
              <h2 className="mt-1 font-serif text-[1.8rem] leading-none text-[var(--tf-text)]">
                TeXForge
              </h2>
              <div className="mt-1 text-sm text-[var(--tf-text-soft)]">
                Centralize setup, preferences, and secondary workflow controls in one place.
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                {SETTINGS_SECTIONS.length} sections
              </span>
              <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                {workspacePath || "workspace root"}
              </span>
              <button
                type="button"
                onClick={closeSettings}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                title="Close settings"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
            {SETTINGS_SECTIONS.map((section) => {
              const active = section.id === settingsSection;

              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setSettingsSection(section.id)}
                  className={`rounded-full border px-2.5 py-1 transition ${
                    active
                      ? "border-[rgba(231,145,58,0.28)] bg-[rgba(231,145,58,0.12)] text-[#f3bf80]"
                      : "border-[var(--tf-border)] bg-[var(--tf-surface)] text-[var(--tf-text-muted)] hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)]"
                  }`}
                >
                  {section.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
          <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
            <aside className="rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4">
              <div className="text-[10px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
                Active section
              </div>
              <h3 className="mt-1 font-serif text-[1.25rem] text-[var(--tf-text)]">
                {activeSection.label}
              </h3>
              <p className="mt-2 text-sm leading-6 text-[var(--tf-text-soft)]">
                {getSectionDescription(activeSection.id)}
              </p>

              <div className="mt-4 space-y-2">
                {SETTINGS_SECTIONS.map((section) => {
                  const active = section.id === settingsSection;

                  return (
                    <button
                      key={section.id}
                      type="button"
                      onClick={() => setSettingsSection(section.id)}
                      className={`w-full rounded-[14px] border px-3 py-2 text-left transition ${
                        active
                          ? "border-[rgba(231,145,58,0.28)] bg-[rgba(231,145,58,0.08)]"
                          : "border-[var(--tf-border)] bg-white/[0.02] hover:border-[var(--tf-border-strong)] hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                        Settings
                      </div>
                      <div className="mt-1 text-sm font-medium text-[var(--tf-text)]">
                        {section.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            <section className="rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4">
              <div className="flex flex-col gap-2 border-b border-[var(--tf-border)] pb-3">
                <div className="text-[10px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
                  Settings
                </div>
                <h3 className="font-serif text-[1.35rem] text-[var(--tf-text)]">
                  {activeSection.label}
                </h3>
                <p className="text-sm text-[var(--tf-text-soft)]">
                  {getSectionDescription(activeSection.id)}
                </p>
              </div>

              <div className="mt-3">
                {renderSection()}
              </div>
            </section>
          </div>
        </div>
      </section>
      {isGitInitDialogOpen ? (
        <section className="absolute inset-x-4 top-16 z-40 mx-auto w-full max-w-lg overflow-hidden rounded-[24px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_36px_96px_rgba(0,0,0,0.42)]">
          <div className="border-b border-[var(--tf-border)] px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-[0.26em] text-[var(--tf-text-muted)]">
                  Git Setup
                </div>
                <h2 className="mt-1 font-serif text-[1.6rem] leading-none text-[var(--tf-text)]">
                  Initialize repository
                </h2>
                <div className="mt-1 text-sm text-[var(--tf-text-soft)]">
                  Create the repository first, then optionally save a Git identity locally for this repo or globally for future projects.
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsGitInitDialogOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                title="Close git setup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="space-y-3 px-5 py-4">
            <label className="flex items-center gap-2 rounded-[12px] border border-[var(--tf-border)] bg-[var(--tf-surface)] px-3 py-2 text-[12px] text-[var(--tf-text)]">
              <input
                type="checkbox"
                checked={gitInitIncludeIgnore}
                onChange={(event) => setGitInitIncludeIgnore(event.target.checked)}
                className="h-4 w-4 accent-[var(--tf-accent)]"
              />
              Add a LaTeX-focused <code>.gitignore</code>
            </label>

            <div className="rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-3">
              <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                Optional identity
              </div>
              <div className="mt-2 grid gap-2">
                <input
                  value={gitInitUserName}
                  onChange={(event) => setGitInitUserName(event.target.value)}
                  placeholder="Git user.name"
                  className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                />
                <input
                  value={gitInitUserEmail}
                  onChange={(event) => setGitInitUserEmail(event.target.value)}
                  placeholder="Git user.email"
                  className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                />
                <select
                  value={gitInitIdentityScope}
                  onChange={(event) =>
                    setGitInitIdentityScope(event.target.value as "global" | "local")
                  }
                  className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                >
                  <option value="local">Save for this repository</option>
                  <option value="global">Save globally</option>
                </select>
              </div>
            </div>

            {gitInitError ? (
              <div className="rounded-[12px] border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-3 py-2 text-[11px] text-[#ffd2ce]">
                {gitInitError}
              </div>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--tf-border)] px-5 py-3">
            <button
              type="button"
              onClick={() => setIsGitInitDialogOpen(false)}
              className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void submitGitInitDialog()}
              disabled={isSubmittingGitInit}
              className="rounded-[12px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-3 py-1.5 text-[11px] font-semibold text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)] disabled:cursor-default disabled:opacity-45"
            >
              {isSubmittingGitInit ? "Initializing..." : "Initialize Git"}
            </button>
          </div>
        </section>
      ) : null}
      {isGitRemoteDialogOpen ? (
        <section className="absolute inset-x-4 top-16 z-40 mx-auto w-full max-w-2xl overflow-hidden rounded-[24px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_36px_96px_rgba(0,0,0,0.42)]">
          <div className="border-b border-[var(--tf-border)] px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-[0.26em] text-[var(--tf-text-muted)]">
                  Git Remote
                </div>
                <h2 className="mt-1 font-serif text-[1.6rem] leading-none text-[var(--tf-text)]">
                  Connect repository remote
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setIsGitRemoteDialogOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                title="Close remote setup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid gap-4 px-5 py-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <aside className="space-y-3 rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4">
              <div>
                <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                  Current remotes
                </div>
                <div className="mt-1 text-sm text-[var(--tf-text)]">
                  {git.remotes.length > 0 ? git.remotes.join(", ") : "No remotes connected"}
                </div>
              </div>
              <label className="flex items-center gap-2 rounded-[12px] border border-[var(--tf-border)] bg-[var(--tf-surface)] px-3 py-2 text-[12px] text-[var(--tf-text)]">
                <input
                  type="checkbox"
                  checked={gitRemoteReplaceExisting}
                  onChange={(event) => setGitRemoteReplaceExisting(event.target.checked)}
                  className="h-4 w-4 accent-[var(--tf-accent)]"
                />
                Replace existing remote with the same name
              </label>
            </aside>

            <div className="grid gap-3">
              <div className="grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Remote name
                  <input
                    value={gitRemoteName}
                    onChange={(event) => setGitRemoteName(event.target.value)}
                    placeholder="origin"
                    className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                  />
                </label>
                <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Access
                  <select
                    value={gitRemoteAuthMode}
                    onChange={(event) => {
                      const nextMode = event.target.value as GitRemoteAuthMode;
                      setGitRemoteAuthMode(nextMode);
                      if (nextMode === "token") {
                        setGitRemoteAuthUserName(defaultGitRemoteAuthUserName(gitRemoteUrl));
                      }
                    }}
                    className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                  >
                    <option value="direct">Use URL as-is</option>
                    <option value="token">HTTPS token</option>
                  </select>
                </label>
              </div>

              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Repository URL
                <input
                  value={gitRemoteUrl}
                  onChange={(event) => {
                    const nextUrl = event.target.value;
                    setGitRemoteUrl(nextUrl);
                    if (gitRemoteAuthMode === "token") {
                      setGitRemoteAuthUserName(defaultGitRemoteAuthUserName(nextUrl));
                    }
                  }}
                  placeholder="https://github.com/owner/repo.git"
                  className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                />
              </label>

              {gitRemoteAuthMode === "token" ? (
                <div className="grid gap-3">
                  <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    Token or password
                    <input
                      value={gitRemoteAuthToken}
                      onChange={(event) => setGitRemoteAuthToken(event.target.value)}
                      type="password"
                      className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                    />
                  </label>
                  <div className="rounded-[12px] border border-dashed border-[var(--tf-border)] bg-[rgba(9,12,18,0.3)] px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setIsGitRemoteAdvancedOpen((currentValue) => !currentValue)}
                      className="text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-soft)] transition hover:text-[var(--tf-text)]"
                    >
                      {isGitRemoteAdvancedOpen ? "Hide advanced login details" : "Show advanced login details"}
                    </button>
                    <div className="mt-1 text-[11px] leading-5 text-[var(--tf-text-soft)]">
                      Most providers work with the default HTTPS user. You usually only need to paste the token.
                    </div>
                  </div>
                  {isGitRemoteAdvancedOpen ? (
                    <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                      HTTPS user (optional)
                      <input
                        value={gitRemoteAuthUserName}
                        onChange={(event) => setGitRemoteAuthUserName(event.target.value)}
                        placeholder={defaultGitRemoteAuthUserName(gitRemoteUrl)}
                        className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                      />
                    </label>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-[12px] border border-dashed border-[var(--tf-border)] bg-[rgba(9,12,18,0.38)] px-3 py-2 text-xs leading-5 text-[var(--tf-text-soft)]">
                  Use this for public repositories, SSH remotes, or environments where Git credentials are already configured in the container.
                </div>
              )}

              {gitRemoteError ? (
                <div className="rounded-[12px] border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-3 py-2 text-[11px] text-[#ffd2ce]">
                  {gitRemoteError}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--tf-border)] px-5 py-3">
            <button
              type="button"
              onClick={() => setIsGitRemoteDialogOpen(false)}
              className="rounded-[12px] border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void submitGitRemoteDialog()}
              disabled={isSubmittingGitRemote}
              className="rounded-[12px] border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-3 py-1.5 text-[11px] font-semibold text-[#f3bf80] transition hover:bg-[rgba(231,145,58,0.18)] disabled:cursor-default disabled:opacity-45"
            >
              {isSubmittingGitRemote ? "Connecting..." : "Connect remote"}
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
