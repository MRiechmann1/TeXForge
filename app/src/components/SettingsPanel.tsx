"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";

import {
  type SettingsSection,
  useWorkspace,
} from "@/features/workspace/workspace-core";

const SETTINGS_SECTIONS: Array<{ id: SettingsSection; label: string }> = [
  { id: "project", label: "Project" },
  { id: "editor", label: "Editor" },
  { id: "preview", label: "Preview" },
  { id: "bibliography", label: "Bibliography" },
  { id: "git", label: "Git" },
  { id: "review", label: "Review" },
];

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
    <div className="flex min-h-11 items-center justify-between gap-4 border-b border-white/[0.05] py-2 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[11px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
          {label}
        </div>
        <div className="mt-0.5 truncate text-sm text-[var(--tf-text)]">{value}</div>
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
      updateProjectZoteroSettings,
    },
  } = useWorkspace();

  if (!settingsOpen) {
    return null;
  }

  async function promptForGitIdentity() {
    const userName = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: git.userName ?? "",
      title: "Git user.name",
    });

    if (!userName) {
      return;
    }

    const userEmail = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: git.userEmail ?? "",
      title: "Git user.email",
    });

    if (!userEmail) {
      return;
    }

    const scope = await requestChoice<"local" | "global">({
      choices: [
        { label: "Local", value: "local" },
        { label: "Global", value: "global" },
      ],
      title: "Git identity scope",
    });

    if (!scope) {
      return;
    }

    void configureGitIdentity({ scope, userEmail, userName });
  }

  async function promptForRemote() {
    const url = await requestTextInput({
      confirmLabel: "Save",
      placeholder: "https://github.com/user/repo.git",
      title: "Remote URL",
    });

    if (!url) {
      return;
    }

    void connectGitRemote({ replaceExisting: git.remotes.includes("origin"), url });
  }

  async function promptForZoteroSettings() {
    const bibliographyFiles = sourceFiles
      .filter((file) => file.extension.toLowerCase() === ".bib")
      .sort((left, right) => left.path.localeCompare(right.path));
    let betterBibtexExportPaths =
      project.config.bibliography.zotero.betterBibtexExportPaths;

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

    const libraryLabel = await requestTextInput({
      confirmLabel: "Save",
      defaultValue: project.config.bibliography.zotero.libraryLabel ?? "",
      placeholder: "My Zotero Library",
      title: "Zotero library label",
    });

    if (libraryLabel === null) {
      return;
    }

    void updateProjectZoteroSettings({
      ...project.config.bibliography.zotero,
      betterBibtexExportPaths,
      libraryLabel: libraryLabel.trim() || null,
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
                <SettingsButton onClick={() => void openFile(project.configPath)}>
                  Open
                </SettingsButton>
              ) : null
            }
            label="Config"
            value={project.exists ? project.configPath : "Missing"}
          />
          <SettingsRow label="Main file" value={project.config.mainFile} />
          <SettingsRow
            action={
              <SettingsButton onClick={() => void refreshProjectConfig()}>
                Refresh
              </SettingsButton>
            }
            label="Editable files"
            value={`${sourceFiles.length} file${sourceFiles.length === 1 ? "" : "s"}`}
          />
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
              project.compileTargets.length > 1 ? (
                <select
                  value={compileTarget}
                  onChange={(event) => setCompileTarget(event.target.value)}
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.88)] px-2 py-1 text-xs text-[var(--tf-text)] outline-none"
                >
                  {project.compileTargets.map((target) => (
                    <option key={target} value={target}>
                      {target}
                    </option>
                  ))}
                </select>
              ) : null
            }
            label="Compile target"
            value={compileTarget || "None"}
          />
          <SettingsRow label="PDF output" value={previewPdfFile || "None"} />
          <SettingsRow label="Timeout" value={`${project.config.build.timeoutMs} ms`} />
        </>
      );
    }

    if (settingsSection === "bibliography") {
      return (
        <>
          <SettingsRow
            action={
              <SettingsButton onClick={() => void refreshBibliographyIndex()}>
                Refresh
              </SettingsButton>
            }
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
            action={
              <SettingsButton
                onClick={() => void refreshZoteroItems({ limit: zoteroPreviewLimit })}
              >
                Refresh
              </SettingsButton>
            }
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
            action={
              <SettingsButton onClick={() => void refreshGitRepository()}>
                Refresh
              </SettingsButton>
            }
            label="Repository"
            value={formatGitStatus(git.hasGit, git.isRepository, git.currentBranch)}
          />
          <SettingsRow
            action={
              !git.isRepository && git.hasGit ? (
                <SettingsButton
                  onClick={() =>
                    void initializeGitRepository({ includeLatexGitIgnore: true })
                  }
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
                <SettingsButton onClick={() => void promptForRemote()}>
                  Remote
                </SettingsButton>
              ) : null
            }
            label="Remotes"
            value={git.remotes.length > 0 ? git.remotes.join(", ") : "None"}
          />
          <SettingsRow
            label="Working tree"
            value={`${git.stagedChanges.length} staged · ${git.unstagedChanges.length} unstaged`}
          />
        </>
      );
    }

    return (
      <>
        <SettingsRow
          action={
            <SettingsButton onClick={() => void refreshReviewThreads()}>
              Refresh
            </SettingsButton>
          }
          label="Threads"
          value={`${reviewThreads.length} total`}
        />
        <SettingsRow
          label="Open"
          value={`${reviewThreads.filter((thread) => thread.status !== "resolved").length} unresolved`}
        />
        <SettingsRow
          label="General notes"
          value={`${reviewThreads.filter((thread) => thread.path === null).length}`}
        />
        <SettingsRow label="Storage" value=".texforge/reviews/threads.json" />
      </>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 py-5 backdrop-blur-sm">
      <div className="flex h-full max-h-[760px] w-full max-w-4xl overflow-hidden rounded-[18px] border border-[var(--tf-border)] bg-[var(--tf-surface)] shadow-2xl">
        <div className="w-48 shrink-0 border-r border-white/[0.06] bg-black/10 p-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-[var(--tf-text)]">
                Settings
              </div>
              <div className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                TeXForge
              </div>
            </div>
          </div>
          <div className="space-y-1">
            {SETTINGS_SECTIONS.map((section) => {
              const active = section.id === settingsSection;

              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setSettingsSection(section.id)}
                  className={`w-full rounded-lg px-2 py-1.5 text-left text-xs font-medium transition ${
                    active
                      ? "bg-[rgba(231,145,58,0.14)] text-[var(--tf-text)]"
                      : "text-[var(--tf-text-muted)] hover:bg-white/[0.05] hover:text-[var(--tf-text)]"
                  }`}
                >
                  {section.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                Settings
              </div>
              <div className="mt-0.5 truncate text-lg font-semibold text-[var(--tf-text)]">
                {SETTINGS_SECTIONS.find((section) => section.id === settingsSection)?.label}
              </div>
            </div>
            <button
              type="button"
              onClick={closeSettings}
              className="rounded-lg border border-[var(--tf-border)] p-1.5 text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
              title="Close settings"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-auto px-4 py-2">
            {renderSection()}
          </div>
        </div>
      </div>
    </div>
  );
}
