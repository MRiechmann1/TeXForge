"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";

import {
  type SettingsSection,
  useWorkspace,
} from "@/features/workspace/workspace-core";
import { PERSISTENCE_RULES } from "@/features/workspace/workspace-persistence";

const SETTINGS_SECTIONS: Array<{ id: SettingsSection; label: string }> = [
  { id: "project", label: "Project" },
  { id: "editor", label: "Editor" },
  { id: "preview", label: "Preview" },
  { id: "bibliography", label: "Bibliography" },
  { id: "git", label: "Git" },
  { id: "review", label: "Review" },
];

function getSectionDescription(section: SettingsSection) {
  switch (section) {
    case "project":
      return "Project config, entry file, and workspace-level metadata.";
    case "editor":
      return "Writing assistance and editing behavior that shape daily work.";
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

  async function promptForGitInit() {
    if (!git.identityConfigured) {
      const configured = await promptForGitIdentity();

      if (!configured) {
        return;
      }
    }

    void initializeGitRepository({ includeLatexGitIgnore: true });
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
                <SettingsButton onClick={() => void promptForRemote()}>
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
    </div>
  );
}
