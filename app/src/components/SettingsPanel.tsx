"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  BookOpen,
  GitBranch,
  Hammer,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";

import {
  type SettingsSection,
  useWorkspace,
} from "@/features/workspace/workspace-core";
import type {
  LatexBibliographyMode,
  LatexBuildFeatureMode,
  LatexEngine,
  LatexExportHandlingMode,
  TexforgeExportConfig,
} from "@/lib/project/config";
import {
  buildGitRemoteUrl,
  defaultGitRemoteAuthUserName,
  type GitRemoteAuthMode,
} from "@/features/workspace/git-remote-auth";

type SettingsSectionDefinition = {
  description: string;
  icon: typeof Hammer;
  id: SettingsSection;
  label: string;
  shortHint: string;
};

const SETTINGS_SECTIONS: SettingsSectionDefinition[] = [
  {
    description:
      "Entry file, compile target, LaTeX engine, glossaries, index, bibliography build, and timeout.",
    icon: Hammer,
    id: "project",
    label: "Project & Build",
    shortHint: "Engine, glossaries, targets",
  },
  {
    description:
      "Writing assistance, Explorer file visibility, and readable export formatting.",
    icon: SlidersHorizontal,
    id: "editor",
    label: "Editor & Export",
    shortHint: "Suggestions, files, export",
  },
  {
    description:
      "Local .bib indexing, citation display limits, Zotero API, and Better BibTeX sync.",
    icon: BookOpen,
    id: "bibliography",
    label: "Citations & Zotero",
    shortHint: "BibTeX, Zotero library",
  },
  {
    description:
      "Repository setup, commit identity, and remote connections.",
    icon: GitBranch,
    id: "git",
    label: "Git",
    shortHint: "Repo, identity, remotes",
  },
];

type SettingsRefreshTarget = "bibliography" | "git" | "project" | "zotero";

function formatBoolean(value: boolean) {
  return value ? "On" : "Off";
}

function formatGitStatus(
  hasGit: boolean,
  isRepository: boolean,
  branch: string | null
) {
  if (!hasGit) {
    return "Git unavailable";
  }

  if (!isRepository) {
    return "Not initialized";
  }

  return branch ? `Branch ${branch}` : "Detached HEAD";
}

function SettingsGroup({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <div className="mb-5 last:mb-0">
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
        {title}
      </div>
      <div className="rounded-[16px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.34)] px-4">
        {children}
      </div>
    </div>
  );
}

function SettingsRow({
  action,
  description,
  label,
  value,
}: {
  action?: ReactNode;
  description?: string;
  label: string;
  value?: ReactNode;
}) {
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-3 border-b border-[var(--tf-border)] py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-[var(--tf-text)]">
          {label}
        </div>
        {value ? (
          <div className="mt-0.5 truncate text-xs text-[var(--tf-text-soft)]">
            {value}
          </div>
        ) : null}
        {description ? (
          <div className="mt-0.5 text-[11px] leading-4 text-[var(--tf-text-muted)]">
            {description}
          </div>
        ) : null}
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
      role="switch"
      aria-checked={enabled}
      onClick={() => onChange(!enabled)}
      className={`min-w-14 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
        enabled
          ? "border-[rgba(104,184,132,0.28)] bg-[rgba(104,184,132,0.12)] text-[#b9e6c6]"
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

type ExportHandlingKey = Exclude<
  keyof TexforgeExportConfig,
  "includeReviewComments"
>;

const SELECT_CLASS =
  "rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.88)] px-2.5 py-1.5 text-xs text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] focus:border-[var(--tf-border-strong)] disabled:cursor-default disabled:opacity-45";

const DESKTOP_ZOOM_PRESETS = [
  0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6,
];

type DesktopZoomBridge = {
  getZoomFactor: () => Promise<number>;
  onZoomChanged?: (
    listener: (payload: { factor: number }) => void
  ) => () => void;
  resetZoom: () => Promise<number>;
  setZoomFactor: (factor: number) => Promise<number>;
  stepZoom: (delta: number) => Promise<number>;
};

function getDesktopZoomBridge(): DesktopZoomBridge | null {
  if (typeof window === "undefined") {
    return null;
  }

  const candidate = (
    window as Window & {
      texforgeDesktop?: Partial<DesktopZoomBridge>;
    }
  ).texforgeDesktop;

  if (
    !candidate ||
    typeof candidate.getZoomFactor !== "function" ||
    typeof candidate.setZoomFactor !== "function" ||
    typeof candidate.stepZoom !== "function" ||
    typeof candidate.resetZoom !== "function"
  ) {
    return null;
  }

  return candidate as DesktopZoomBridge;
}

export default function SettingsPanel() {
  const {
    autoCompileEnabled,
    bibliography,
    citationPreviewLimit,
    compileTarget,
    git,
    hasActiveProject,
    previewPdfFile,
    project,
    showBuildFiles,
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
      refreshZoteroItems,
      requestChoice,
      requestTextInput,
      setAutoCompileEnabled,
      setCitationPreviewLimit,
      setCompileTarget,
      setSettingsSection,
      setShowBuildFiles,
      setWordSuggestionsEnabled,
      setZoteroPreviewLimit,
      updateProjectSettings,
      updateProjectZoteroSettings,
    },
  } = useWorkspace();

  const [isGitInitDialogOpen, setIsGitInitDialogOpen] = useState(false);
  const [gitInitUserName, setGitInitUserName] = useState("");
  const [gitInitUserEmail, setGitInitUserEmail] = useState("");
  const [gitInitIdentityScope, setGitInitIdentityScope] = useState<
    "global" | "local"
  >("local");
  const [gitInitIncludeIgnore, setGitInitIncludeIgnore] = useState(true);
  const [gitInitError, setGitInitError] = useState<string | null>(null);
  const [isSubmittingGitInit, setIsSubmittingGitInit] = useState(false);

  const [isGitRemoteDialogOpen, setIsGitRemoteDialogOpen] = useState(false);
  const [gitRemoteName, setGitRemoteName] = useState("origin");
  const [gitRemoteUrl, setGitRemoteUrl] = useState("");
  const [gitRemoteAuthMode, setGitRemoteAuthMode] =
    useState<GitRemoteAuthMode>("direct");
  const [gitRemoteAuthUserName, setGitRemoteAuthUserName] =
    useState("x-access-token");
  const [gitRemoteAuthToken, setGitRemoteAuthToken] = useState("");
  const [isGitRemoteAdvancedOpen, setIsGitRemoteAdvancedOpen] = useState(false);
  const [gitRemoteReplaceExisting, setGitRemoteReplaceExisting] =
    useState(true);
  const [gitRemoteError, setGitRemoteError] = useState<string | null>(null);
  const [isSubmittingGitRemote, setIsSubmittingGitRemote] = useState(false);

  const [pdfOutputDraftState, setPdfOutputDraftState] = useState<{
    baseValue: string;
    value: string;
  }>({
    baseValue: project.config.build.pdfFile,
    value: project.config.build.pdfFile,
  });
  const pdfOutputDraft =
    pdfOutputDraftState.baseValue === project.config.build.pdfFile
      ? pdfOutputDraftState.value
      : project.config.build.pdfFile;
  const setPdfOutputDraft = (value: string) =>
    setPdfOutputDraftState({
      baseValue: project.config.build.pdfFile,
      value,
    });
  const [isSavingPdfOutput, setIsSavingPdfOutput] = useState(false);
  const [settingsRefreshTarget, setSettingsRefreshTarget] =
    useState<SettingsRefreshTarget | null>(null);
  const [desktopZoomFactor, setDesktopZoomFactor] = useState<number | null>(
    null
  );

  useEffect(() => {
    const bridge = getDesktopZoomBridge();
    if (!bridge) {
      return;
    }

    let cancelled = false;

    void bridge.getZoomFactor().then((factor) => {
      if (!cancelled && typeof factor === "number" && Number.isFinite(factor)) {
        setDesktopZoomFactor(factor);
      }
    });

    const unsubscribe = bridge.onZoomChanged?.((payload) => {
      if (
        !cancelled &&
        typeof payload?.factor === "number" &&
        Number.isFinite(payload.factor)
      ) {
        setDesktopZoomFactor(payload.factor);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (isGitInitDialogOpen) {
        setIsGitInitDialogOpen(false);
        return;
      }

      if (isGitRemoteDialogOpen) {
        setIsGitRemoteDialogOpen(false);
        return;
      }

      closeSettings();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeSettings, isGitInitDialogOpen, isGitRemoteDialogOpen, settingsOpen]);

  if (!settingsOpen) {
    return null;
  }

  const effectiveSectionId: SettingsSection = hasActiveProject
    ? settingsSection
    : "editor";
  const activeSection =
    SETTINGS_SECTIONS.find((section) => section.id === effectiveSectionId) ??
    SETTINGS_SECTIONS[0];

  async function promptForProjectName() {
    const nextName = await requestTextInput({
      confirmLabel: "Save",
      defaultValue: project.config.projectName,
      placeholder: "My LaTeX Project",
      title: "Project name",
    });

    if (!nextName || nextName.trim() === project.config.projectName) {
      return;
    }

    await updateProjectSettings({ projectName: nextName.trim() });
  }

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
    const shouldConfigureIdentity =
      userName.length > 0 || userEmail.length > 0;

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
        authToken:
          gitRemoteAuthMode === "token" ? gitRemoteAuthToken : undefined,
        authUserName:
          gitRemoteAuthMode === "token" ? gitRemoteAuthUserName : undefined,
        remoteUrl: url,
      });
    } catch (error) {
      setGitRemoteError(
        error instanceof Error
          ? error.message
          : "Unable to prepare the remote URL."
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
        className={SELECT_CLASS}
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
          <RefreshCw
            className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
          />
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
    const hasExistingApiKey = Boolean(
      project.config.bibliography.zotero.hasApiKey ||
        project.config.bibliography.zotero.apiKey
    );
    const apiKeyInput = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: "",
      inputType: "password",
      message: hasExistingApiKey
        ? "An API key is already stored securely on the server. Enter a new key to replace it, or enter 'clear' to remove it."
        : "Stored securely outside your project repository (never committed to Git or included in ZIP exports).",
      placeholder: hasExistingApiKey
        ? "Leave blank or type new key"
        : "Zotero web API key",
      title: "Zotero API key",
    });

    if (apiKeyInput === null) {
      return;
    }

    const normalizedApiKey = apiKeyInput.trim();
    const shouldClearKey = normalizedApiKey.toLowerCase() === "clear";
    const preserveExistingApiKey =
      !shouldClearKey && normalizedApiKey.length === 0 && hasExistingApiKey;
    const effectiveHasKey = shouldClearKey
      ? false
      : normalizedApiKey.length > 0 || hasExistingApiKey;

    if (!preserveExistingApiKey) {
      await updateProjectZoteroSettings({
        apiKey: shouldClearKey ? null : normalizedApiKey || null,
        betterBibtexExportPaths,
        libraryId,
        libraryLabel,
        libraryType,
      });
    }

    if (effectiveHasKey) {
      const libraries = await discoverZoteroLibraries();
      if (libraries.length > 0) {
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
      apiKey: shouldClearKey ? null : normalizedApiKey || null,
      betterBibtexExportPaths,
      libraryId,
      libraryLabel: libraryLabelInput.trim() || libraryLabel || null,
      libraryType,
      preserveExistingApiKey,
    });
  }

  const hasZoteroKey = Boolean(
    project.config.bibliography.zotero.hasApiKey ||
      project.config.bibliography.zotero.apiKey
  );

  const renderSection = () => {
    if (activeSection.id === "project") {
      return (
        <>
          <SettingsGroup title="Project">
            <SettingsRow
              action={
                <SettingsButton onClick={() => void promptForProjectName()}>
                  Edit
                </SettingsButton>
              }
              label="Project name"
              value={project.config.projectName}
            />
            <SettingsRow
              action={
                <select
                  value={project.config.mainFile}
                  onChange={(event) =>
                    void updateProjectSettings({ mainFile: event.target.value })
                  }
                  disabled={project.compileTargets.length === 0}
                  className={SELECT_CLASS}
                >
                  {project.compileTargets.length === 0 ? (
                    <option value={project.config.mainFile}>
                      {project.config.mainFile}
                    </option>
                  ) : null}
                  {project.compileTargets.map((target) => (
                    <option key={target} value={target}>
                      {target}
                    </option>
                  ))}
                </select>
              }
              description="Default root document saved in texforge.json."
              label="Main entry file"
            />
            <SettingsRow
              action={
                <div className="flex items-center gap-1.5">
                  {project.exists ? (
                    <SettingsButton onClick={() => void openProjectConfigFile()}>
                      Open {project.configPath}
                    </SettingsButton>
                  ) : null}
                  {renderRefreshButton("project", refreshProjectConfig)}
                </div>
              }
              description={
                workspacePath
                  ? `Workspace folder: ${workspacePath}`
                  : "Active workspace root"
              }
              label="Project config"
              value={project.exists ? project.configPath : "Created on first save"}
            />
          </SettingsGroup>

          <SettingsGroup title="Build & Compile">
            <SettingsRow
              action={
                <ToggleButton
                  enabled={autoCompileEnabled}
                  onChange={setAutoCompileEnabled}
                />
              }
              description="Recompile automatically after saving changes."
              label="Auto compile"
            />
            <SettingsRow
              action={
                <select
                  value={compileTarget}
                  onChange={(event) => setCompileTarget(event.target.value)}
                  disabled={project.compileTargets.length === 0}
                  className={SELECT_CLASS}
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
              description="Document compiled for the current session."
              label="Active compile target"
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
                    className="w-36 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.88)] px-2.5 py-1.5 text-xs text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)] focus:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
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
              description={
                previewPdfFile
                  ? `Current preview: ${previewPdfFile}`
                  : "Expected output PDF path."
              }
              label="PDF output"
            />
            <SettingsRow
              action={
                <select
                  value={project.config.build.engine ?? "pdflatex"}
                  onChange={(event) =>
                    void updateProjectSettings({
                      build: {
                        engine: event.target.value as LatexEngine,
                      },
                    })
                  }
                  className={SELECT_CLASS}
                >
                  <option value="pdflatex">pdfLaTeX</option>
                  <option value="xelatex">XeLaTeX</option>
                  <option value="lualatex">LuaLaTeX</option>
                </select>
              }
              label="LaTeX engine"
            />
            <SettingsRow
              action={
                <select
                  value={project.config.build.glossaries ?? "auto"}
                  onChange={(event) =>
                    void updateProjectSettings({
                      build: {
                        glossaries: event.target.value as LatexBuildFeatureMode,
                      },
                    })
                  }
                  className={SELECT_CLASS}
                >
                  <option value="auto">Auto-detect</option>
                  <option value="enabled">Always enabled</option>
                  <option value="disabled">Disabled</option>
                </select>
              }
              description="Runs makeglossaries / nomencl automatically when detected."
              label="Glossaries & Acronyms"
            />
            <SettingsRow
              action={
                <select
                  value={project.config.build.index ?? "auto"}
                  onChange={(event) =>
                    void updateProjectSettings({
                      build: {
                        index: event.target.value as LatexBuildFeatureMode,
                      },
                    })
                  }
                  className={SELECT_CLASS}
                >
                  <option value="auto">Auto-detect</option>
                  <option value="enabled">Always enabled</option>
                  <option value="disabled">Disabled</option>
                </select>
              }
              label="Index (makeindex)"
            />
            <SettingsRow
              action={
                <select
                  value={project.config.build.bibliography ?? "auto"}
                  onChange={(event) =>
                    void updateProjectSettings({
                      build: {
                        bibliography: event.target
                          .value as LatexBibliographyMode,
                      },
                    })
                  }
                  className={SELECT_CLASS}
                >
                  <option value="auto">Auto (Biber / BibTeX)</option>
                  <option value="biber">Biber</option>
                  <option value="bibtex">BibTeX</option>
                  <option value="disabled">Disabled</option>
                </select>
              }
              label="Bibliography build"
            />
            <SettingsRow
              action={
                <select
                  value={project.config.build.timeoutMs}
                  onChange={(event) =>
                    void updateProjectSettings({
                      build: {
                        timeoutMs: Number(event.target.value),
                      },
                    })
                  }
                  className={SELECT_CLASS}
                >
                  <option value={30000}>30 s</option>
                  <option value={60000}>60 s</option>
                  <option value={120000}>120 s</option>
                  <option value={240000}>240 s</option>
                </select>
              }
              label="Build timeout"
            />
          </SettingsGroup>
        </>
      );
    }

    if (activeSection.id === "editor") {
      const desktopZoomBridge = getDesktopZoomBridge();
      const desktopZoomOptions =
        desktopZoomFactor !== null
          ? Array.from(
              new Set([
                ...DESKTOP_ZOOM_PRESETS.map((preset) => preset.toFixed(2)),
                desktopZoomFactor.toFixed(2),
              ])
            ).sort((a, b) => Number(a) - Number(b))
          : [];

      return (
        <>
          <SettingsGroup title="Editor & Explorer">
            {desktopZoomBridge && desktopZoomFactor !== null ? (
              <SettingsRow
                action={
                  <div className="flex items-center gap-1.5">
                    <SettingsButton
                      disabled={desktopZoomFactor <= 0.7}
                      onClick={() => {
                        void desktopZoomBridge
                          .stepZoom(-0.1)
                          .then((factor) => setDesktopZoomFactor(factor));
                      }}
                    >
                      −
                    </SettingsButton>
                    <select
                      aria-label="Interface zoom"
                      value={desktopZoomFactor.toFixed(2)}
                      onChange={(event) => {
                        const nextFactor = Number(event.target.value);
                        if (!Number.isFinite(nextFactor)) {
                          return;
                        }
                        void desktopZoomBridge
                          .setZoomFactor(nextFactor)
                          .then((factor) => setDesktopZoomFactor(factor));
                      }}
                      className={SELECT_CLASS}
                    >
                      {desktopZoomOptions.map((optionValue) => (
                        <option key={optionValue} value={optionValue}>
                          {Math.round(Number(optionValue) * 100)}%
                        </option>
                      ))}
                    </select>
                    <SettingsButton
                      disabled={desktopZoomFactor >= 1.6}
                      onClick={() => {
                        void desktopZoomBridge
                          .stepZoom(0.1)
                          .then((factor) => setDesktopZoomFactor(factor));
                      }}
                    >
                      +
                    </SettingsButton>
                    <SettingsButton
                      disabled={Math.abs(desktopZoomFactor - 1) < 0.005}
                      onClick={() => {
                        void desktopZoomBridge
                          .resetZoom()
                          .then((factor) => setDesktopZoomFactor(factor));
                      }}
                    >
                      Reset
                    </SettingsButton>
                  </div>
                }
                description="Scale the entire interface and text (Ctrl/Cmd + Scroll, Ctrl/Cmd + / -, Ctrl/Cmd + 0)."
                label="Interface zoom"
              />
            ) : null}
            <SettingsRow
              action={
                <ToggleButton
                  enabled={wordSuggestionsEnabled}
                  onChange={setWordSuggestionsEnabled}
                />
              }
              description="Show plain-word autocomplete while typing LaTeX prose."
              label="Word suggestions"
            />
            <SettingsRow
              action={
                <ToggleButton
                  enabled={showBuildFiles}
                  onChange={setShowBuildFiles}
                />
              }
              description="Show LaTeX auxiliary files (.aux, .log, .bbl, .synctex.gz) in the Explorer."
              label="Show build files in Explorer"
            />
          </SettingsGroup>

          <SettingsGroup title="Readable Export">
            {hasActiveProject ? (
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
                  description="Include annotated review threads in Markdown/DOCX exports."
                  label="Review comments"
                />
                <SettingsRow
                  action={renderExportHandlingSelect("figures")}
                  label="Figures"
                />
                <SettingsRow
                  action={renderExportHandlingSelect("tables")}
                  label="Tables"
                />
                <SettingsRow
                  action={renderExportHandlingSelect("equations")}
                  label="Equations"
                />
                <SettingsRow
                  action={renderExportHandlingSelect("comments")}
                  label="Comments"
                />
                <SettingsRow
                  action={renderExportHandlingSelect("codeBlocks")}
                  label="Code blocks"
                />
              </>
            ) : (
              <SettingsRow
                description="Open or create a project to configure project-specific Markdown and text export rules."
                label="No active project"
              />
            )}
          </SettingsGroup>
        </>
      );
    }

    if (activeSection.id === "bibliography") {
      return (
        <>
          <SettingsGroup title="Bibliography Index">
            <SettingsRow
              action={renderRefreshButton(
                "bibliography",
                refreshBibliographyIndex
              )}
              description={
                bibliography.files.length > 0
                  ? bibliography.files.map((file) => file.path).join(", ")
                  : "No .bib files found in this project"
              }
              label="Indexed .bib sources"
              value={`${bibliography.totalEntries} citation key${bibliography.totalEntries === 1 ? "" : "s"}`}
            />
            <SettingsRow
              action={
                <select
                  value={citationPreviewLimit}
                  onChange={(event) =>
                    setCitationPreviewLimit(Number(event.target.value))
                  }
                  className={SELECT_CLASS}
                >
                  {[4, 6, 8, 12].map((limit) => (
                    <option key={limit} value={limit}>
                      {limit}
                    </option>
                  ))}
                </select>
              }
              label="Citation results shown"
            />
            <SettingsRow
              action={
                <select
                  value={zoteroPreviewLimit}
                  onChange={(event) =>
                    setZoteroPreviewLimit(Number(event.target.value))
                  }
                  className={SELECT_CLASS}
                >
                  {[3, 6, 8, 12].map((limit) => (
                    <option key={limit} value={limit}>
                      {limit}
                    </option>
                  ))}
                </select>
              }
              label="Live Zotero items shown"
            />
          </SettingsGroup>

          <SettingsGroup title="Zotero Integration">
            <SettingsRow
              action={
                <SettingsButton onClick={() => void promptForZoteroSettings()}>
                  Configure
                </SettingsButton>
              }
              description={
                hasZoteroKey
                  ? "API key stored securely outside this repository."
                  : "Connect a Zotero web API key or watched Better BibTeX export."
              }
              label="Zotero library & API key"
              value={
                project.config.bibliography.zotero.libraryLabel
                  ? `${project.config.bibliography.zotero.libraryLabel}${project.config.bibliography.zotero.libraryId ? ` (${project.config.bibliography.zotero.libraryId})` : ""}`
                  : hasZoteroKey
                    ? "API key configured"
                    : "Not configured"
              }
            />
            <SettingsRow
              action={
                <div className="flex gap-1.5">
                  <SettingsButton
                    onClick={() => void discoverZoteroLibraries()}
                  >
                    Discover
                  </SettingsButton>
                  <SettingsButton
                    onClick={() => void browseZoteroCollections()}
                  >
                    Browse
                  </SettingsButton>
                </div>
              }
              label="Live Zotero library"
              value={`${zotero.status} · ${zotero.items.length} item${zotero.items.length === 1 ? "" : "s"}`}
            />
            <SettingsRow
              action={renderRefreshButton("zotero", () =>
                refreshZoteroItems({ limit: zoteroPreviewLimit })
              )}
              label="Better BibTeX exports"
              value={
                project.config.bibliography.zotero.betterBibtexExportPaths
                  .length > 0
                  ? project.config.bibliography.zotero.betterBibtexExportPaths.join(
                      ", "
                    )
                  : "None"
              }
            />
          </SettingsGroup>
        </>
      );
    }

    return (
      <SettingsGroup title="Repository">
        <SettingsRow
          action={
            <div className="flex items-center gap-1.5">
              {!git.isRepository && git.hasGit ? (
                <SettingsButton onClick={() => promptForGitInit()}>
                  Initialize
                </SettingsButton>
              ) : null}
              {renderRefreshButton("git", refreshGitRepository)}
            </div>
          }
          description={
            git.rootPath ? `Root: ${git.rootPath}` : "No Git repository found."
          }
          label="Status"
          value={formatGitStatus(
            git.hasGit,
            git.isRepository,
            git.currentBranch
          )}
        />
        <SettingsRow
          action={
            <SettingsButton onClick={() => void promptForGitIdentity()}>
              Edit
            </SettingsButton>
          }
          description="Used as commit author for this repository or container."
          label="Commit identity"
          value={
            git.identityConfigured
              ? `${git.userName ?? "Git user"} <${git.userEmail ?? ""}>`
              : "Not configured"
          }
        />
        <SettingsRow
          action={
            git.isRepository ? (
              <SettingsButton onClick={openGitRemoteDialog}>
                Connect remote
              </SettingsButton>
            ) : null
          }
          label="Remotes"
          value={git.remotes.length > 0 ? git.remotes.join(", ") : "None"}
        />
      </SettingsGroup>
    );
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-start justify-center bg-[rgba(11,15,20,0.62)] px-4 pt-12 backdrop-blur-sm"
      onClick={(event) => {
        if (
          event.target === event.currentTarget &&
          !isGitInitDialogOpen &&
          !isGitRemoteDialogOpen
        ) {
          closeSettings();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="texforge-settings-title"
        className="flex h-[min(760px,88vh)] w-full max-w-4xl flex-col overflow-hidden rounded-[22px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_36px_96px_rgba(0,0,0,0.48)]"
      >
        <div className="flex items-center justify-between gap-4 border-b border-[var(--tf-border)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <h2
              id="texforge-settings-title"
              className="font-serif text-[1.45rem] leading-none text-[var(--tf-text)]"
            >
              Settings
            </h2>
            <span className="truncate rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2.5 py-0.5 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
              {hasActiveProject ? project.config.projectName : "No active project"}
            </span>
          </div>

          <button
            type="button"
            onClick={closeSettings}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
            title="Close settings (Esc)"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[216px_minmax(0,1fr)]">
          <nav
            aria-label="Settings sections"
            className="flex gap-1 overflow-x-auto border-b border-[var(--tf-border)] bg-[rgba(9,12,18,0.28)] p-3 md:flex-col md:overflow-x-visible md:border-b-0 md:border-r"
          >
            {SETTINGS_SECTIONS.map((section) => {
              const active = section.id === activeSection.id;
              const disabled = !hasActiveProject && section.id !== "editor";
              const Icon = section.icon;

              return (
                <button
                  key={section.id}
                  type="button"
                  disabled={disabled}
                  title={
                    disabled
                      ? "Open or create a project to configure project settings"
                      : undefined
                  }
                  onClick={() => setSettingsSection(section.id)}
                  className={`flex shrink-0 items-start gap-2.5 rounded-[12px] border px-3 py-2.5 text-left transition disabled:cursor-default disabled:opacity-40 md:w-full ${
                    active
                      ? "border-[rgba(231,145,58,0.3)] bg-[rgba(231,145,58,0.1)] text-[var(--tf-text)]"
                      : "border-transparent bg-transparent text-[var(--tf-text-soft)] hover:border-[var(--tf-border)] hover:bg-white/[0.03] hover:text-[var(--tf-text)]"
                  }`}
                >
                  <Icon
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      active ? "text-[#f3bf80]" : "text-[var(--tf-text-muted)]"
                    }`}
                  />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium leading-tight">
                      {section.label}
                    </span>
                    <span className="mt-0.5 hidden text-[11px] leading-tight text-[var(--tf-text-muted)] md:block">
                      {section.shortHint}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 overflow-y-auto px-5 py-4">
            <div className="mb-4">
              <h3 className="font-serif text-[1.25rem] leading-tight text-[var(--tf-text)]">
                {activeSection.label}
              </h3>
              <p className="mt-1 text-xs leading-5 text-[var(--tf-text-soft)]">
                {activeSection.description}
              </p>
            </div>

            {renderSection()}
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
                    setGitInitIdentityScope(
                      event.target.value as "global" | "local"
                    )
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
                  {git.remotes.length > 0
                    ? git.remotes.join(", ")
                    : "No remotes connected"}
                </div>
              </div>
              <label className="flex items-center gap-2 rounded-[12px] border border-[var(--tf-border)] bg-[var(--tf-surface)] px-3 py-2 text-[12px] text-[var(--tf-text)]">
                <input
                  type="checkbox"
                  checked={gitRemoteReplaceExisting}
                  onChange={(event) =>
                    setGitRemoteReplaceExisting(event.target.checked)
                  }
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
                        setGitRemoteAuthUserName(
                          defaultGitRemoteAuthUserName(gitRemoteUrl)
                        );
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
                      setGitRemoteAuthUserName(
                        defaultGitRemoteAuthUserName(nextUrl)
                      );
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
                      onChange={(event) =>
                        setGitRemoteAuthToken(event.target.value)
                      }
                      type="password"
                      className="rounded-[12px] border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-[12px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                    />
                  </label>
                  <div className="rounded-[12px] border border-dashed border-[var(--tf-border)] bg-[rgba(9,12,18,0.3)] px-3 py-2">
                    <button
                      type="button"
                      onClick={() =>
                        setIsGitRemoteAdvancedOpen(
                          (currentValue) => !currentValue
                        )
                      }
                      className="text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-soft)] transition hover:text-[var(--tf-text)]"
                    >
                      {isGitRemoteAdvancedOpen
                        ? "Hide advanced login details"
                        : "Show advanced login details"}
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
                        onChange={(event) =>
                          setGitRemoteAuthUserName(event.target.value)
                        }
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
