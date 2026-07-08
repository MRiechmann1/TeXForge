"use client";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";

export default function Topbar() {
  const {
    activeFile,
    compileTarget,
    compileState,
    documentLifecycle,
    isDirty,
    isSaving,
    project,
    workspacePath,
    actions: {
      cancelCompile,
      compileProject,
      openCommandPalette,
      openProjectSwitcher,
      openSettings,
      requestChoice,
      saveActiveFile,
    },
  } = useWorkspace();
  const hasActiveProject = workspacePath.length > 0 || project.exists;
  const headerSummary = hasActiveProject
    ? `${project.config.projectName} / ${workspacePath || "workspace root"}${
        compileTarget ? ` / ${compileTarget}` : ""
      }`
    : "No project open. Create, import, or clone a project to get started.";

  async function openExportFlow() {
    if (!hasActiveProject || !compileTarget) {
      return;
    }

    const exportChoice = await requestChoice<"pdf" | "project-build" | "project-source">({
      choices: [
        {
          label: "Download PDF",
          value: "pdf",
        },
        {
          label: "Project ZIP",
          value: "project-source",
        },
        {
          label: "ZIP + build",
          value: "project-build",
        },
      ],
      message:
        "Download the current PDF or export the active project as a ZIP archive.",
      title: "Export project",
    });

    if (!exportChoice || typeof window === "undefined") {
      return;
    }

    const url =
      exportChoice === "pdf"
        ? `/api/export?mode=pdf&target=${encodeURIComponent(compileTarget)}`
        : `/api/export?mode=project&includeBuildOutputs=${
            exportChoice === "project-build" ? "true" : "false"
          }`;
    const link = document.createElement("a");
    link.href = url;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  return (
    <div className="shrink-0 px-1 pb-1 pt-0.5 md:px-0">
      <div className="flex flex-col gap-1 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--tf-border-strong)] bg-[rgba(231,145,58,0.12)] text-xs font-semibold tracking-[0.14em] text-[var(--tf-accent)]">
            TF
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h1 className="font-serif text-[1.45rem] leading-none text-[var(--tf-text)]">
                TeXForge
              </h1>
              <span className="rounded-md border border-[var(--tf-border)] px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-soft)]">
                {documentLifecycle.label}
              </span>
            </div>
            <div className="mt-0.5 truncate text-xs text-[var(--tf-text-muted)]">
              {headerSummary}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <button
            type="button"
            onClick={() => void saveActiveFile()}
            disabled={activeFile.length === 0}
            className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
          >
            {isSaving ? "Saving..." : isDirty ? "Save" : "Saved"}
          </button>

          <button
            type="button"
            onClick={() =>
              void (compileState === "running" ? cancelCompile() : compileProject())
            }
            disabled={compileState !== "running" && compileTarget.length === 0}
            className={`rounded-lg px-3.5 py-1 text-xs font-semibold transition ${
              compileState === "running"
                ? "border border-[rgba(235,96,91,0.24)] bg-[rgba(235,96,91,0.14)] text-[#ffd2ce] hover:bg-[rgba(235,96,91,0.2)]"
                : "bg-[var(--tf-accent)] text-[var(--tf-accent-ink)] hover:brightness-105 disabled:cursor-default disabled:opacity-45"
            }`}
          >
            {compileState === "running" ? "Cancel" : "Compile PDF"}
          </button>

          <button
            type="button"
            onClick={openProjectSwitcher}
            className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
          >
            Projects
          </button>

          <button
            type="button"
            onClick={() => void openExportFlow()}
            disabled={!hasActiveProject}
            className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
          >
            Export
          </button>

          <button
            type="button"
            onClick={() => openSettings()}
            className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
          >
            Settings
          </button>

          <button
            type="button"
            onClick={() => openCommandPalette()}
            className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
          >
            Command Palette
          </button>
        </div>
      </div>
    </div>
  );
}
