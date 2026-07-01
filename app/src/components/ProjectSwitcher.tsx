"use client";

import {
  Archive,
  FolderOpen,
  GitBranch,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import type { WorkspaceProject } from "@/lib/workspace/types";

function formatProjectLastOpened(value: string | null) {
  if (!value) {
    return "Not opened yet";
  }

  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
  }).format(new Date(value));
}

function createEntryStatusLabel(project: WorkspaceProject) {
  if (project.entryFileState === "ready") {
    return "Ready";
  }

  if (project.entryFileState === "invalid") {
    return "Needs config";
  }

  return "Missing entry";
}

function sortProjects(projects: WorkspaceProject[]) {
  return [...projects].sort((left, right) => {
    if (left.lastOpenedAt && right.lastOpenedAt) {
      return right.lastOpenedAt.localeCompare(left.lastOpenedAt);
    }

    if (left.lastOpenedAt) {
      return -1;
    }

    if (right.lastOpenedAt) {
      return 1;
    }

    return left.projectName.localeCompare(right.projectName);
  });
}

function promptForProjectTemplate() {
  const templateInput = window.prompt(
    "Template (empty, article, report, beamer)",
    "article"
  );

  if (!templateInput) {
    return null;
  }

  const normalizedTemplate = templateInput.trim().toLowerCase();

  if (
    normalizedTemplate !== "empty" &&
    normalizedTemplate !== "article" &&
    normalizedTemplate !== "report" &&
    normalizedTemplate !== "beamer"
  ) {
    window.alert("Template must be one of: empty, article, report, beamer.");
    return null;
  }

  return normalizedTemplate as "article" | "beamer" | "empty" | "report";
}

export default function ProjectSwitcher() {
  const {
    mountedProjectsRoot,
    recentWorkspaces,
    workspacePath,
    workspaces,
    ui: { projectSwitcherOpen },
    actions: {
      archiveWorkspaceProject,
      closeProjectSwitcher,
      createWorkspaceProject,
      deleteWorkspaceProject,
      importWorkspaceProject,
      renameWorkspaceProject,
      switchWorkspace,
    },
  } = useWorkspace();
  const [query, setQuery] = useState("");

  const normalizedQuery = query.trim().toLowerCase();
  const sortedProjects = useMemo(() => sortProjects(workspaces), [workspaces]);
  const visibleProjects = useMemo(() => {
    if (!normalizedQuery) {
      return sortedProjects;
    }

    return sortedProjects.filter((project) => {
      return (
        project.projectName.toLowerCase().includes(normalizedQuery) ||
        project.path.toLowerCase().includes(normalizedQuery) ||
        (project.mainFile ?? "").toLowerCase().includes(normalizedQuery)
      );
    });
  }, [normalizedQuery, sortedProjects]);

  if (!projectSwitcherOpen) {
    return null;
  }

  function createProject() {
    const projectPath = window.prompt("New project path", "projects/new-paper");

    if (!projectPath) {
      return;
    }

    const projectName = window.prompt("Project name", "New Paper");
    const template = promptForProjectTemplate();

    if (!template) {
      return;
    }

    void createWorkspaceProject({
      path: projectPath,
      projectName: projectName ?? undefined,
      template,
    });
  }

  function importProject() {
    const projectPath = window.prompt("Existing project path", "projects/existing-paper");

    if (!projectPath) {
      return;
    }

    const projectName = window.prompt("Project name override (optional)", "");

    void importWorkspaceProject({
      path: projectPath,
      projectName: projectName?.trim() ? projectName : undefined,
    });
  }

  function renameProject(project: WorkspaceProject) {
    const nextPath = window.prompt("Rename project path", project.path);

    if (!nextPath || nextPath === project.path) {
      return;
    }

    void renameWorkspaceProject(project.path, nextPath);
  }

  function archiveProject(project: WorkspaceProject) {
    if (
      !window.confirm(
        `Archive ${project.projectName}?\n\nThis moves it into the hidden archive area so it can be recovered later.`
      )
    ) {
      return;
    }

    void archiveWorkspaceProject(project.path);
  }

  function deleteProject(project: WorkspaceProject) {
    const confirmationPath = window.prompt(
      `Type the full project path to permanently delete it:\n\n${project.path}`,
      ""
    );

    if (!confirmationPath) {
      return;
    }

    if (
      !window.confirm(
        `Permanently delete ${project.projectName}?\n\nThis removes the project folder from disk and cannot be undone by TeXForge.`
      )
    ) {
      return;
    }

    void deleteWorkspaceProject(project.path, confirmationPath);
  }

  return (
    <div className="fixed inset-0 z-30 flex items-start justify-center bg-[rgba(11,15,20,0.62)] px-4 pt-14 backdrop-blur-sm">
      <section className="flex h-[min(860px,92vh)] w-full max-w-5xl flex-col overflow-hidden rounded-[24px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_36px_96px_rgba(0,0,0,0.42)]">
        <div className="border-b border-[var(--tf-border)] px-5 py-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-[0.26em] text-[var(--tf-text-muted)]">
                Projects Root
              </div>
              <h2 className="mt-1 font-serif text-[1.8rem] leading-none text-[var(--tf-text)]">
                {mountedProjectsRoot.name}
              </h2>
              <div className="mt-1 text-sm text-[var(--tf-text-soft)]">
                Open, create, import, rename, or archive local TeX projects.
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={createProject}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--tf-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--tf-accent-ink)] transition hover:brightness-105"
              >
                <Plus className="h-3.5 w-3.5" />
                Create
              </button>
              <button
                type="button"
                onClick={importProject}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              >
                <Upload className="h-3.5 w-3.5" />
                Import
              </button>
              <button
                type="button"
                onClick={closeProjectSwitcher}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                title="Close projects"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-[16px] border border-[var(--tf-border)] bg-[var(--tf-surface)] px-3 py-2">
              <Search className="h-4 w-4 shrink-0 text-[var(--tf-text-muted)]" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search projects by name, path, or entry file..."
                className="w-full bg-transparent text-sm text-[var(--tf-text)] outline-none placeholder:text-[var(--tf-text-muted)]"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
              <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5">
                {workspaces.length} projects
              </span>
              <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5">
                {recentWorkspaces.length} recent
              </span>
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visibleProjects.map((project) => {
              const isActive = project.path === workspacePath;

              return (
                <article
                  key={project.path || "__root__"}
                  className={`rounded-[20px] border p-4 transition ${
                    isActive
                      ? "border-[rgba(231,145,58,0.35)] bg-[rgba(231,145,58,0.08)]"
                      : "border-[var(--tf-border)] bg-[var(--tf-surface)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-[10px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
                        {project.path || "workspace root"}
                      </div>
                      <h3 className="mt-1 truncate font-serif text-[1.2rem] text-[var(--tf-text)]">
                        {project.projectName}
                      </h3>
                    </div>
                    {isActive ? (
                      <span className="rounded-full border border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[#f3bf80]">
                        Open
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                      {createEntryStatusLabel(project)}
                    </span>
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                      {project.mainFile ?? "No main file"}
                    </span>
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                      {project.hasGitRepository ? "Git repo" : "No Git"}
                    </span>
                    <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                      {project.bibliographySources.length} bib
                    </span>
                  </div>

                  <div className="mt-3 space-y-1 text-[11px] text-[var(--tf-text-soft)]">
                    <div className="truncate">Last opened: {formatProjectLastOpened(project.lastOpenedAt)}</div>
                    <div className="truncate">
                      Bibliography:{" "}
                      {project.bibliographySources.length > 0
                        ? project.bibliographySources.join(", ")
                        : "none detected"}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void switchWorkspace(project.path)}
                      disabled={isActive}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-50"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => renameProject(project)}
                      disabled={project.path.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-40"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => archiveProject(project)}
                      disabled={project.path.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-3 py-1.5 text-xs font-medium text-[#f1a29d] transition hover:bg-[rgba(235,96,91,0.12)] disabled:cursor-default disabled:opacity-40"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      Archive
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteProject(project)}
                      disabled={project.path.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(235,96,91,0.3)] bg-[rgba(235,96,91,0.14)] px-3 py-1.5 text-xs font-medium text-[#ffd2ce] transition hover:bg-[rgba(235,96,91,0.2)] disabled:cursor-default disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>

                  <div className="mt-3 flex items-center gap-2 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    <GitBranch className="h-3.5 w-3.5" />
                    {project.hasGitRepository ? "Tracked project" : "Untracked project"}
                  </div>
                </article>
              );
            })}
          </div>

          {visibleProjects.length === 0 ? (
            <div className="rounded-[20px] border border-dashed border-[var(--tf-border)] bg-[var(--tf-surface)] px-4 py-10 text-center text-sm text-[var(--tf-text-soft)]">
              No projects matched that search.
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
