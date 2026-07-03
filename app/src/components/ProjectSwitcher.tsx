"use client";

import {
  Archive,
  FileArchive,
  FolderOpen,
  GitBranch,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import type {
  WorkspaceProject,
  WorkspaceProjectCreateTemplate,
} from "@/lib/workspace/types";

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
      cloneWorkspaceProjectFromRemote,
      deleteWorkspaceProject,
      importWorkspaceProject,
      renameWorkspaceProject,
      requestConfirmation,
      requestTextInput,
      switchWorkspace,
    },
  } = useWorkspace();
  const [query, setQuery] = useState("");
  const [createFormOpen, setCreateFormOpen] = useState(false);
  const [createProjectPath, setCreateProjectPath] = useState("projects/new-paper");
  const [createProjectName, setCreateProjectName] = useState("New Paper");
  const [createProjectTemplate, setCreateProjectTemplate] =
    useState<WorkspaceProjectCreateTemplate>("article");
  const [createTemplateFile, setCreateTemplateFile] = useState<File | null>(null);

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

  function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void createWorkspaceProject({
      path: createProjectPath,
      projectName: createProjectName.trim() || undefined,
      template: createProjectTemplate,
      templateFile: createTemplateFile,
    });
    setCreateFormOpen(false);
    setCreateTemplateFile(null);
  }

  async function importProject() {
    const projectPath = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: "projects/existing-paper",
      title: "Existing project path",
    });

    if (!projectPath) {
      return;
    }

    const projectName = await requestTextInput({
      confirmLabel: "Import",
      defaultValue: "",
      title: "Project name override",
    });

    void importWorkspaceProject({
      path: projectPath,
      projectName: projectName?.trim() ? projectName : undefined,
    });
  }

  async function cloneRemoteProject() {
    const remoteUrl = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: "",
      title: "Remote repository URL",
    });

    if (!remoteUrl) {
      return;
    }

    const projectPath = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: "projects/cloned-project",
      title: "Destination project path",
    });

    if (!projectPath) {
      return;
    }

    const projectName = await requestTextInput({
      confirmLabel: "Next",
      defaultValue: "",
      title: "Project name override",
    });

    if (projectName === null) {
      return;
    }

    const branch = await requestTextInput({
      confirmLabel: "Clone",
      defaultValue: "",
      title: "Optional branch or tag",
    });

    if (branch === null) {
      return;
    }

    void cloneWorkspaceProjectFromRemote({
      branch: branch.trim() || undefined,
      path: projectPath,
      projectName: projectName.trim() || undefined,
      remoteUrl,
    });
  }

  async function renameProject(project: WorkspaceProject) {
    const nextPath = await requestTextInput({
      confirmLabel: "Rename",
      defaultValue: project.path,
      title: "Rename project path",
    });

    if (!nextPath || nextPath === project.path) {
      return;
    }

    void renameWorkspaceProject(project.path, nextPath);
  }

  async function archiveProject(project: WorkspaceProject) {
    const confirmed = await requestConfirmation({
      confirmLabel: "Archive",
      message: "This moves it into the hidden archive area so it can be recovered later.",
      title: `Archive ${project.projectName}?`,
    });

    if (!confirmed) {
      return;
    }

    void archiveWorkspaceProject(project.path);
  }

  async function deleteProject(project: WorkspaceProject) {
    const confirmationPath = await requestTextInput({
      confirmLabel: "Next",
      message: `Type the full project path to permanently delete it: ${project.path}`,
      title: "Confirm project path",
    });

    if (!confirmationPath) {
      return;
    }

    const confirmed = await requestConfirmation({
      confirmLabel: "Delete",
      danger: true,
      message: "This removes the project folder from disk and cannot be undone by TeXForge.",
      title: `Permanently delete ${project.projectName}?`,
    });

    if (!confirmed) {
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
                onClick={() => setCreateFormOpen((currentValue) => !currentValue)}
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
                onClick={cloneRemoteProject}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-3 py-1.5 text-xs font-medium text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)]"
              >
                <GitBranch className="h-3.5 w-3.5" />
                Clone repo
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

          {createFormOpen ? (
            <form
              onSubmit={createProject}
              className="mt-4 grid gap-2 rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-3 md:grid-cols-2"
            >
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Path
                <input
                  value={createProjectPath}
                  onChange={(event) => setCreateProjectPath(event.target.value)}
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                />
              </label>
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Name
                <input
                  value={createProjectName}
                  onChange={(event) => setCreateProjectName(event.target.value)}
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                />
              </label>
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Template
                <select
                  value={createProjectTemplate}
                  onChange={(event) =>
                    {
                      const nextTemplate = event.target.value as WorkspaceProjectCreateTemplate;
                      setCreateProjectTemplate(nextTemplate);

                      if (nextTemplate !== "custom") {
                        setCreateTemplateFile(null);
                      }
                    }
                  }
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                >
                  <option value="article">Article</option>
                  <option value="report">Report</option>
                  <option value="beamer">Beamer</option>
                  <option value="empty">Empty</option>
                  <option value="custom">Custom ZIP</option>
                </select>
              </label>

              {createProjectTemplate === "custom" ? (
                <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Template ZIP
                  <span className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)]">
                    <FileArchive className="h-4 w-4 shrink-0 text-[var(--tf-accent)]" />
                    <span className="truncate">
                      {createTemplateFile?.name ?? "Choose .zip file"}
                    </span>
                    <input
                      type="file"
                      accept=".zip,application/zip"
                      className="sr-only"
                      onChange={(event) =>
                        setCreateTemplateFile(event.target.files?.[0] ?? null)
                      }
                    />
                  </span>
                </label>
              ) : null}

              <div className="flex items-end gap-2 md:col-span-2">
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--tf-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--tf-accent-ink)] transition hover:brightness-105"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreateFormOpen(false);
                    setCreateTemplateFile(null);
                  }}
                  className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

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
