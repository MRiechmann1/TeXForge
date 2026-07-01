"use client";

import { useWorkspace, type CompileState } from "@/features/workspace/WorkspaceProvider";

function compileLabel(state: CompileState) {
  if (state === "running") {
    return "Compiling";
  }

  if (state === "success") {
    return "Compiled";
  }

  if (state === "error") {
    return "Failed";
  }

  return "Ready";
}

function MetaChip({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-full border border-[var(--tf-border)] bg-[rgba(255,255,255,0.03)] px-2.5 py-1">
      <span className="shrink-0 text-[10px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
        {label}
      </span>
      <span className="truncate text-xs font-medium text-[var(--tf-text)]">
        {value}
      </span>
    </div>
  );
}

export default function Topbar() {
  const {
    activeFile,
    autoCompileEnabled,
    compileTarget,
    compileState,
    dirtyOpenFiles,
    git,
    isDirty,
    isSaving,
    lastCompiledLabel,
    project,
    workspacePath,
    sourceFiles,
    actions: { cancelCompile, compileProject, openCommandPalette, saveActiveFile },
  } = useWorkspace();

  return (
    <div className="shrink-0 px-1 pb-2 pt-1 md:px-0 md:pb-2.5">
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[14px] border border-[var(--tf-border-strong)] bg-[linear-gradient(135deg,_rgba(231,145,58,0.28),_rgba(231,145,58,0.06))] text-sm font-semibold tracking-[0.18em] text-[var(--tf-accent)]">
              TF
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-serif text-[2rem] leading-none text-[var(--tf-text)]">
                  TeXForge
                </h1>
                <span className="rounded-full border border-[var(--tf-border)] bg-[rgba(255,255,255,0.03)] px-2 py-0.5 text-[10px] uppercase tracking-[0.22em] text-[var(--tf-text-soft)]">
                  {compileLabel(compileState)}
                </span>
              </div>
              <div className="mt-1 text-[10px] uppercase tracking-[0.28em] text-[var(--tf-text-muted)]">
                Local-first LaTeX workbench
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            <button
              type="button"
              onClick={() => void saveActiveFile()}
              disabled={activeFile.length === 0}
              className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
            >
              {isSaving ? "Saving..." : isDirty ? "Save changes" : "Saved"}
            </button>

            <button
              type="button"
              onClick={() =>
                void (compileState === "running" ? cancelCompile() : compileProject())
              }
              className={`rounded-full px-3.5 py-1 text-xs font-semibold transition ${
                compileState === "running"
                  ? "border border-[rgba(235,96,91,0.24)] bg-[rgba(235,96,91,0.14)] text-[#ffd2ce] hover:bg-[rgba(235,96,91,0.2)]"
                  : "bg-[var(--tf-accent)] text-[var(--tf-accent-ink)] shadow-[0_12px_24px_rgba(231,145,58,0.18)] hover:brightness-105"
              }`}
            >
              {compileState === "running" ? "Cancel compile" : "Compile PDF"}
            </button>

            <button
              type="button"
              onClick={() => openCommandPalette()}
              className="rounded-full border border-[var(--tf-border)] bg-white/[0.04] px-3 py-1 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
            >
              Command Palette
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <MetaChip label="Project" value={project.config.projectName} />
          <MetaChip label="Workspace" value={workspacePath || "workspace root"} />
          <MetaChip label="Root" value={compileTarget} />
          <MetaChip
            label="Git"
            value={
              !git.hasGit
                ? "Unavailable"
                : git.isRepository
                  ? `${git.currentBranch ?? "Detached"} · ${git.stagedChanges.length} staged · ${git.unstagedChanges.length} unstaged`
                  : "Not a repository"
            }
          />
          <MetaChip label="Auto" value={autoCompileEnabled ? "Enabled" : "Manual"} />
          <MetaChip
            label="State"
            value={
              dirtyOpenFiles.length > 0
                ? `${dirtyOpenFiles.length} unsaved`
                : "Synced"
            }
          />
          <MetaChip label="Active" value={activeFile || "None selected"} />
          <MetaChip
            label="Files"
            value={`${sourceFiles.length} editable`}
          />
          <MetaChip label="Compile" value={lastCompiledLabel} />
        </div>
      </div>
    </div>
  );
}
