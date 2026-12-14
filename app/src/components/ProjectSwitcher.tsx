"use client";

import {
  Archive,
  ChevronRight,
  ExternalLink,
  FileArchive,
  FolderOpen,
  GitBranch,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import type { GitRemoteAuthMode } from "@/features/workspace/git-remote-auth";
import { readJsonOrThrow } from "@/features/workspace/workspace-client";
import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import type {
  WorkspaceProject,
  WorkspaceProjectCreateTemplate,
} from "@/lib/workspace/types";

type ProjectActionMode = "clone" | "create" | "import" | null;
type ImportSourceMode = "folder" | "workspace" | "zip";
type PathPickerTarget = "clone-parent" | "create-parent" | "import-project" | null;

function sanitizeSlug(raw: string) {
  return raw
    .trim()
    .replace(/\.zip$/i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}
type WorkspaceDirectoryBrowseResponse = {
  directories?: Array<{ name: string; path: string }>;
  ok?: boolean;
  path?: string;
};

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

function normalizePathSegment(value: string) {
  return value
    .trim()
    .replaceAll("\\", "/")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/^\.?\/?/, "")
    .replace(/[<>:"|?*\x00-\x1F]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-/.]+|[-/.]+$/g, "");
}

function joinWorkspacePath(parentPath: string, childSegment: string) {
  const normalizedParent = parentPath.trim().replaceAll("\\", "/").replace(/^\/+/, "");
  const normalizedChild = normalizePathSegment(childSegment);

  if (!normalizedParent) {
    return normalizedChild;
  }

  if (!normalizedChild) {
    return normalizedParent;
  }

  return `${normalizedParent}/${normalizedChild}`;
}

function formatPathBreadcrumb(path: string) {
  if (!path) {
    return ["workspace root"];
  }

  return ["workspace root", ...path.split("/").filter(Boolean)];
}

function defaultGitRemoteAuthUserName(remoteUrl: string) {
  try {
    const parsedUrl = new URL(remoteUrl.trim());

    if (parsedUrl.hostname.toLowerCase() === "github.com") {
      return "x-access-token";
    }
  } catch {}

  return "git";
}

function ActionButton(props: {
  active?: boolean;
  children: ReactNode;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
        props.active
          ? "border-[rgba(231,145,58,0.24)] bg-[rgba(231,145,58,0.12)] text-[#f3bf80]"
          : "border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
      }`}
    >
      {props.icon}
      {props.children}
    </button>
  );
}

function ModalShell(props: {
  children: ReactNode;
  onClose: () => void;
  title: string;
  subtitle: string;
  eyebrow: string;
}) {
  return (
    <section className="absolute inset-x-4 top-16 z-40 mx-auto w-full max-w-3xl overflow-hidden rounded-[24px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_36px_96px_rgba(0,0,0,0.42)]">
      <div className="border-b border-[var(--tf-border)] px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.26em] text-[var(--tf-text-muted)]">
              {props.eyebrow}
            </div>
            <h2 className="mt-1 font-serif text-[1.8rem] leading-none text-[var(--tf-text)]">
              {props.title}
            </h2>
            <div className="mt-1 text-sm text-[var(--tf-text-soft)]">
              {props.subtitle}
            </div>
          </div>

          <button
            type="button"
            onClick={props.onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
            title="Close"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="px-5 py-4">{props.children}</div>
    </section>
  );
}

export default function ProjectSwitcher() {
  const {
    git,
    mountedProjectsRoot,
    project,
    recentWorkspaces,
    workspacePath,
    workspaces,
    ui: { projectSwitcherMode, projectSwitcherOpen },
    actions: {
      archiveWorkspaceProject,
      checkoutGitReference,
      closeProjectSwitcher,
      createWorkspaceProject,
      cloneWorkspaceProjectFromRemote,
      deleteWorkspaceProject,
      importWorkspaceProject,
      renameWorkspaceProject,
      requestConfirmation,
      requestTextInput,
      revealFolderInFileManager,
      switchWorkspace,
      updateProjectSettings,
    },
  } = useWorkspace();
  const [query, setQuery] = useState("");
  const [actionMode, setActionMode] = useState<ProjectActionMode>(null);
  const [pathPickerTarget, setPathPickerTarget] = useState<PathPickerTarget>(null);

  const [createParentPath, setCreateParentPath] = useState("projects");
  const [createFolderName, setCreateFolderName] = useState("new-paper");
  const [createProjectName, setCreateProjectName] = useState("New Paper");
  const [createProjectTemplate, setCreateProjectTemplate] =
    useState<WorkspaceProjectCreateTemplate>("article");
  const [createTemplateFile, setCreateTemplateFile] = useState<File | null>(null);

  const [importSourceMode, setImportSourceMode] = useState<ImportSourceMode>("folder");
  const [importProjectPath, setImportProjectPath] = useState("imports/paper");
  const [importProjectName, setImportProjectName] = useState("");
  const [importArchiveFile, setImportArchiveFile] = useState<File | null>(null);
  const [importFolderEntries, setImportFolderEntries] = useState<
    Array<{ file: File; path: string }>
  >([]);
  const [importFolderLabel, setImportFolderLabel] = useState("");

  const [cloneRemoteUrl, setCloneRemoteUrl] = useState("");
  const [cloneParentPath, setCloneParentPath] = useState("projects");
  const [cloneFolderName, setCloneFolderName] = useState("cloned-project");
  const [cloneAuthMode, setCloneAuthMode] = useState<GitRemoteAuthMode>("direct");
  const [cloneAuthUserName, setCloneAuthUserName] = useState("x-access-token");
  const [cloneAuthToken, setCloneAuthToken] = useState("");
  const [isCloneAuthAdvancedOpen, setIsCloneAuthAdvancedOpen] = useState(false);
  const [lastClonedRemoteUrl, setLastClonedRemoteUrl] = useState("");

  const [isCloningRemote, setIsCloningRemote] = useState(false);
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [isImportingProject, setIsImportingProject] = useState(false);

  const [postCloneSetupOpen, setPostCloneSetupOpen] = useState(false);
  const [postCloneProjectPath, setPostCloneProjectPath] = useState("");
  const [setupProjectName, setSetupProjectName] = useState("");
  const [setupMainFile, setSetupMainFile] = useState("");
  const [setupBranch, setSetupBranch] = useState("");
  const [isSavingSetup, setIsSavingSetup] = useState(false);
  const [isSwitchingBranch, setIsSwitchingBranch] = useState(false);

  const [browsePath, setBrowsePath] = useState("");
  const [browseDirectories, setBrowseDirectories] = useState<
    Array<{ name: string; path: string }>
  >([]);
  const [isBrowsingDirectories, setIsBrowsingDirectories] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const browseRequestIdRef = useRef(0);

  const normalizedQuery = query.trim().toLowerCase();
  const sortedProjects = useMemo(() => sortProjects(workspaces), [workspaces]);
  const branchOptions = useMemo(
    () =>
      git.branches.filter(
        (branch) => branch.name.length > 0 && !branch.name.endsWith("/HEAD")
      ),
    [git.branches]
  );
  const visibleProjects = useMemo(() => {
    if (!normalizedQuery) {
      return sortedProjects;
    }

    return sortedProjects.filter((entry) => {
      return (
        entry.projectName.toLowerCase().includes(normalizedQuery) ||
        entry.path.toLowerCase().includes(normalizedQuery) ||
        (entry.mainFile ?? "").toLowerCase().includes(normalizedQuery)
      );
    });
  }, [normalizedQuery, sortedProjects]);
  const createProjectPath = joinWorkspacePath(createParentPath, createFolderName);
  const cloneProjectPath = joinWorkspacePath(cloneParentPath, cloneFolderName);

  async function loadWorkspaceDirectories(path: string) {
    const requestId = browseRequestIdRef.current + 1;
    browseRequestIdRef.current = requestId;
    setIsBrowsingDirectories(true);
    setBrowseError(null);

    try {
      const response = await fetch(
        `/api/workspace?mode=browse&path=${encodeURIComponent(path)}`,
        { cache: "no-store" }
      );
      const data = await readJsonOrThrow<WorkspaceDirectoryBrowseResponse>(response);

      if (browseRequestIdRef.current !== requestId) {
        return;
      }

      setBrowseDirectories(
        Array.isArray(data.directories)
          ? data.directories.filter(
              (entry): entry is { name: string; path: string } =>
                typeof entry?.name === "string" && typeof entry?.path === "string"
            )
          : []
      );
    } catch (error) {
      if (browseRequestIdRef.current !== requestId) {
        return;
      }

      setBrowseError(error instanceof Error ? error.message : "Unable to browse folders.");
      setBrowseDirectories([]);
    } finally {
      if (browseRequestIdRef.current === requestId) {
        setIsBrowsingDirectories(false);
      }
    }
  }

  useEffect(() => {
    if (cloneAuthMode !== "token") {
      return;
    }

    queueMicrotask(() => {
      setCloneAuthUserName((currentValue) =>
        currentValue.trim().length > 0
          ? currentValue
          : defaultGitRemoteAuthUserName(cloneRemoteUrl)
      );
    });
  }, [cloneAuthMode, cloneRemoteUrl]);

  useEffect(() => {
    if (!postCloneSetupOpen || workspacePath !== postCloneProjectPath) {
      return;
    }

    queueMicrotask(() => {
      setSetupProjectName(project.config.projectName);
      setSetupMainFile(project.config.mainFile);
      setSetupBranch(git.currentBranch ?? branchOptions[0]?.name ?? "");
    });
  }, [
    branchOptions,
    git.currentBranch,
    postCloneProjectPath,
    postCloneSetupOpen,
    project.config.mainFile,
    project.config.projectName,
    workspacePath,
  ]);

  useEffect(() => {
    if (!projectSwitcherOpen) {
      return;
    }

    queueMicrotask(() => {
      setActionMode(projectSwitcherMode);
      setPathPickerTarget(null);
      setBrowseError(null);
    });
  }, [projectSwitcherMode, projectSwitcherOpen]);

  useEffect(() => {
    if (!pathPickerTarget) {
      return;
    }

    queueMicrotask(() => {
      void loadWorkspaceDirectories(browsePath);
    });
  }, [browsePath, pathPickerTarget]);

  if (!projectSwitcherOpen && !postCloneSetupOpen) {
    return null;
  }

  function closeActionModal() {
    setActionMode(null);
    setPathPickerTarget(null);
    setBrowseError(null);
  }

  function openActionModal(mode: Exclude<ProjectActionMode, null>) {
    setPathPickerTarget(null);
    setBrowseError(null);
    setActionMode(mode);
  }

  function openPathPicker(target: Exclude<PathPickerTarget, null>) {
    const initialPath =
      target === "clone-parent"
        ? cloneParentPath
        : target === "create-parent"
          ? createParentPath
          : importProjectPath;

    setBrowsePath(initialPath);
    setBrowseDirectories([]);
    setBrowseError(null);
    setPathPickerTarget(target);
  }

  function selectCurrentBrowsePath() {
    if (pathPickerTarget === "clone-parent") {
      setCloneParentPath(browsePath);
    } else if (pathPickerTarget === "create-parent") {
      setCreateParentPath(browsePath);
    } else if (pathPickerTarget === "import-project") {
      setImportProjectPath(browsePath);
    }

    setPathPickerTarget(null);
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setIsCreatingProject(true);
    const ok = await createWorkspaceProject({
      path: createProjectPath,
      projectName: createProjectName.trim() || undefined,
      template: createProjectTemplate,
      templateFile: createTemplateFile,
    });
    setIsCreatingProject(false);

    if (!ok) {
      return;
    }

    setActionMode(null);
    setCreateTemplateFile(null);
  }

  async function importProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setIsImportingProject(true);
    const ok = await importWorkspaceProject({
      archiveFile: importSourceMode === "zip" ? importArchiveFile : undefined,
      folderEntries: importSourceMode === "folder" ? importFolderEntries : undefined,
      mode: importSourceMode,
      path: importProjectPath,
      projectName: importProjectName.trim() || undefined,
    });
    setIsImportingProject(false);

    if (ok) {
      setActionMode(null);
      setImportArchiveFile(null);
      setImportFolderEntries([]);
      setImportFolderLabel("");
    }
  }

  async function cloneRemoteProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setIsCloningRemote(true);
    const cloned = await cloneWorkspaceProjectFromRemote({
      authMode: cloneAuthMode,
      authToken: cloneAuthMode === "token" ? cloneAuthToken : undefined,
      authUserName: cloneAuthMode === "token" ? cloneAuthUserName : undefined,
      path: cloneProjectPath,
      remoteUrl: cloneRemoteUrl,
    });
    setIsCloningRemote(false);

    if (!cloned) {
      return;
    }

    setLastClonedRemoteUrl(cloneRemoteUrl.trim());
    setActionMode(null);
    setPostCloneProjectPath(cloneProjectPath.trim());
    setPostCloneSetupOpen(true);
  }

  async function savePostCloneSetup() {
    const nextProjectName = setupProjectName.trim();
    const nextMainFile = setupMainFile.trim();

    if (!nextProjectName || !nextMainFile) {
      return;
    }

    setIsSavingSetup(true);
    const saved = await updateProjectSettings({
      mainFile: nextMainFile,
      projectName: nextProjectName,
    });
    setIsSavingSetup(false);

    if (saved) {
      setPostCloneSetupOpen(false);
      setPostCloneProjectPath("");
    }
  }

  async function switchSetupBranch() {
    if (!setupBranch || setupBranch === git.currentBranch) {
      return;
    }

    setIsSwitchingBranch(true);
    const switched = await checkoutGitReference(setupBranch);
    setIsSwitchingBranch(false);

    if (!switched) {
      return;
    }

    setSetupBranch(git.currentBranch ?? setupBranch);
  }

  async function renameProject(projectToRename: WorkspaceProject) {
    const nextPath = await requestTextInput({
      confirmLabel: "Rename",
      defaultValue: projectToRename.path,
      title: "Rename project path",
    });

    if (!nextPath || nextPath === projectToRename.path) {
      return;
    }

    void renameWorkspaceProject(projectToRename.path, nextPath);
  }

  async function archiveProject(projectToArchive: WorkspaceProject) {
    const confirmed = await requestConfirmation({
      confirmLabel: "Archive",
      message: "This moves it into the hidden archive area so it can be recovered later.",
      title: `Archive ${projectToArchive.projectName}?`,
    });

    if (!confirmed) {
      return;
    }

    void archiveWorkspaceProject(projectToArchive.path);
  }

  async function deleteProject(projectToDelete: WorkspaceProject) {
    const confirmationPath = await requestTextInput({
      confirmLabel: "Next",
      message: `Type the full project path to permanently delete it: ${projectToDelete.path}`,
      title: "Confirm project path",
    });

    if (!confirmationPath) {
      return;
    }

    const confirmed = await requestConfirmation({
      confirmLabel: "Delete",
      danger: true,
      message: "This removes the project folder from disk and cannot be undone by TeXForge.",
      title: `Permanently delete ${projectToDelete.projectName}?`,
    });

    if (!confirmed) {
      return;
    }

    void deleteWorkspaceProject(projectToDelete.path, confirmationPath);
  }

  function renderPathSummary(label: string, value: string) {
    return (
      <div className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.46)] px-3 py-2">
        <div className="text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
          {label}
        </div>
        <div className="mt-1 text-sm text-[var(--tf-text)]">
          {value || "workspace root"}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-30 flex items-start justify-center bg-[rgba(11,15,20,0.62)] px-4 pt-14 backdrop-blur-sm">
      {projectSwitcherOpen ? (
        <section className="flex h-[min(860px,92vh)] w-full max-w-5xl flex-col overflow-hidden rounded-[24px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-[0_36px_96px_rgba(0,0,0,0.42)]">
          <div className="border-b border-[var(--tf-border)] px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-[10px] uppercase tracking-[0.22em] text-[var(--tf-text-muted)]">
                  Projects Root
                </div>
                <h2 className="mt-1 font-serif text-[1.8rem] leading-none text-[var(--tf-text)]">
                  {mountedProjectsRoot.name}
                </h2>
                <div className="mt-1 text-sm text-[var(--tf-text-soft)]">
                  Open, create, import, clone, rename, or archive local TeX projects.
                </div>
              </div>

              <button
                type="button"
                onClick={closeProjectSwitcher}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                title="Close projects"
                aria-label="Close projects"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <ActionButton
                active={actionMode === "create"}
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => openActionModal("create")}
              >
                Create
              </ActionButton>
              <ActionButton
                active={actionMode === "import"}
                icon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => openActionModal("import")}
              >
                Import
              </ActionButton>
              <ActionButton
                active={actionMode === "clone"}
                icon={<GitBranch className="h-3.5 w-3.5" />}
                onClick={() => openActionModal("clone")}
              >
                Clone repo
              </ActionButton>
              {mountedProjectsRoot.canRevealInFileManager ? (
                <ActionButton
                  active={false}
                  icon={<ExternalLink className="h-3.5 w-3.5" />}
                  onClick={() => void revealFolderInFileManager("")}
                >
                  Open workspace folder
                </ActionButton>
              ) : null}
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
                  {workspaces.length} project{workspaces.length === 1 ? "" : "s"}
                </span>
                <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5">
                  {recentWorkspaces.length} recent
                </span>
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {visibleProjects.map((projectEntry) => {
                const isActive = projectEntry.path === workspacePath;

                return (
                  <article
                    key={projectEntry.path || "__root__"}
                    className={`rounded-[20px] border p-4 transition ${
                      isActive
                        ? "border-[rgba(231,145,58,0.35)] bg-[rgba(231,145,58,0.08)]"
                        : "border-[var(--tf-border)] bg-[var(--tf-surface)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-[10px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
                          {projectEntry.path || "workspace root"}
                        </div>
                        <h3 className="mt-1 truncate font-serif text-[1.2rem] text-[var(--tf-text)]">
                          {projectEntry.projectName}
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
                        {createEntryStatusLabel(projectEntry)}
                      </span>
                      <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                        {projectEntry.mainFile ?? "No main file"}
                      </span>
                      <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                        {projectEntry.hasGitRepository ? "Git repo" : "No Git"}
                      </span>
                      <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                        {projectEntry.bibliographySources.length} bib
                      </span>
                    </div>

                    <div className="mt-3 space-y-1 text-[11px] text-[var(--tf-text-soft)]">
                      <div className="truncate">
                        Last opened: {formatProjectLastOpened(projectEntry.lastOpenedAt)}
                      </div>
                      <div className="truncate">
                        Bibliography:{" "}
                        {projectEntry.bibliographySources.length > 0
                          ? projectEntry.bibliographySources.join(", ")
                          : "none detected"}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void switchWorkspace(projectEntry.path)}
                        disabled={isActive}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-50"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Open
                      </button>
                      {mountedProjectsRoot.canRevealInFileManager ? (
                        <button
                          type="button"
                          onClick={() => void revealFolderInFileManager(projectEntry.path)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                          title="Show project folder in Explorer / Finder"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Folder
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void renameProject(projectEntry)}
                        disabled={projectEntry.path.length === 0}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-40"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => void archiveProject(projectEntry)}
                        disabled={projectEntry.path.length === 0}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-3 py-1.5 text-xs font-medium text-[#f1a29d] transition hover:bg-[rgba(235,96,91,0.12)] disabled:cursor-default disabled:opacity-40"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Archive
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteProject(projectEntry)}
                        disabled={projectEntry.path.length === 0}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(235,96,91,0.3)] bg-[rgba(235,96,91,0.14)] px-3 py-1.5 text-xs font-medium text-[#ffd2ce] transition hover:bg-[rgba(235,96,91,0.2)] disabled:cursor-default disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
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
      ) : null}

      {actionMode === "create" ? (
        <ModalShell
          eyebrow="Create Project"
          onClose={closeActionModal}
          subtitle="Choose a destination, starter template, and project identity before TeXForge scaffolds the workspace."
          title="New project"
        >
          <form onSubmit={createProject} className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <aside className="space-y-3 rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4">
              {renderPathSummary("Parent folder", createParentPath)}
              {renderPathSummary("Project path", createProjectPath)}
              <button
                type="button"
                onClick={() => openPathPicker("create-parent")}
                className="w-full rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-2 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              >
                Browse parent folder
              </button>
            </aside>

            <div className="grid gap-3">
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Project name
                <input
                  value={createProjectName}
                  onChange={(event) => setCreateProjectName(event.target.value)}
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                />
              </label>
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Folder name
                <input
                  value={createFolderName}
                  onChange={(event) => setCreateFolderName(event.target.value)}
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                />
              </label>
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Template
                <select
                  value={createProjectTemplate}
                  onChange={(event) => {
                    const nextTemplate = event.target.value as WorkspaceProjectCreateTemplate;
                    setCreateProjectTemplate(nextTemplate);

                    if (nextTemplate !== "custom") {
                      setCreateTemplateFile(null);
                    }
                  }}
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

              <div className="flex items-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isCreatingProject || !createProjectPath}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--tf-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--tf-accent-ink)] transition hover:brightness-105 disabled:cursor-default disabled:opacity-60"
                >
                  {isCreatingProject ? (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  Create
                </button>
                <button
                  type="button"
                  onClick={closeActionModal}
                  className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </ModalShell>
      ) : null}

      {actionMode === "import" ? (
        <ModalShell
          eyebrow="Import Project"
          onClose={closeActionModal}
          subtitle="Import an external folder or ZIP archive into your workspace, or attach a folder already inside the workspace."
          title="Import existing project"
        >
          <form onSubmit={importProject} className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "folder", label: "Local folder" },
                  { id: "zip", label: "ZIP archive" },
                  { id: "workspace", label: "Workspace folder" },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setImportSourceMode(option.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    importSourceMode === option.id
                      ? "border-[rgba(231,145,58,0.3)] bg-[rgba(231,145,58,0.14)] text-[#f3bf80]"
                      : "border-[var(--tf-border)] bg-white/[0.03] text-[var(--tf-text-soft)] hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)]"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="grid gap-3">
              {importSourceMode === "folder" ? (
                <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Source folder on your computer
                  <span className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-sm normal-case tracking-normal text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)]">
                    <FolderOpen className="h-4 w-4 shrink-0 text-[var(--tf-accent)]" />
                    <span className="truncate">
                      {importFolderEntries.length > 0
                        ? `${importFolderLabel || "Selected folder"} (${importFolderEntries.length} file${importFolderEntries.length === 1 ? "" : "s"})`
                        : "Choose folder from your computer..."}
                    </span>
                    <input
                      type="file"
                      multiple
                      {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                      className="sr-only"
                      onChange={(event) => {
                        const selected = Array.from(event.target.files ?? []);
                        const mapped = selected.map((file) => {
                          const rel =
                            (file as File & { webkitRelativePath?: string })
                              .webkitRelativePath || file.name;
                          return { file, path: rel };
                        });
                        setImportFolderEntries(mapped);
                        const rootName = mapped[0]?.path.split("/")[0] ?? "";
                        setImportFolderLabel(rootName);
                        if (rootName) {
                          const slug = sanitizeSlug(rootName) || "imported-project";
                          setImportProjectPath(slug);
                          if (!importProjectName.trim()) {
                            setImportProjectName(rootName);
                          }
                        }
                      }}
                    />
                  </span>
                </label>
              ) : null}

              {importSourceMode === "zip" ? (
                <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Project ZIP archive
                  <span className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-sm normal-case tracking-normal text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)]">
                    <FileArchive className="h-4 w-4 shrink-0 text-[var(--tf-accent)]" />
                    <span className="truncate">
                      {importArchiveFile?.name ?? "Choose .zip file from your computer..."}
                    </span>
                    <input
                      type="file"
                      accept=".zip,application/zip"
                      className="sr-only"
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null;
                        setImportArchiveFile(file);
                        if (file) {
                          const base = file.name.replace(/\.zip$/i, "");
                          const slug = sanitizeSlug(base) || "imported-project";
                          setImportProjectPath(slug);
                          if (!importProjectName.trim()) {
                            setImportProjectName(base);
                          }
                        }
                      }}
                    />
                  </span>
                </label>
              ) : null}

              <div className="grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  {importSourceMode === "workspace"
                    ? "Workspace folder path"
                    : "Destination folder in workspace"}
                  <div className="flex gap-2">
                    <input
                      value={importProjectPath}
                      onChange={(event) => setImportProjectPath(event.target.value)}
                      placeholder="my-thesis"
                      className="min-w-0 flex-1 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                    />
                    {importSourceMode === "workspace" ? (
                      <button
                        type="button"
                        onClick={() => openPathPicker("import-project")}
                        className="shrink-0 rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium normal-case tracking-normal text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                      >
                        Browse
                      </button>
                    ) : null}
                  </div>
                </label>

                <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Project name (optional)
                  <input
                    value={importProjectName}
                    onChange={(event) => setImportProjectName(event.target.value)}
                    placeholder="Inferred automatically if empty"
                    className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                  />
                </label>
              </div>

              <div className="rounded-lg border border-[var(--tf-border)] bg-[rgba(255,255,255,0.03)] px-3 py-2 text-xs leading-5 text-[var(--tf-text-soft)]">
                {importSourceMode === "folder"
                  ? "Files are copied into your TeXForge workspace (existing texforge.json is preserved; otherwise main file and .bib sources are detected automatically). In the Desktop app, you can also open any external folder directly via File -> Choose Workspace Folder."
                  : importSourceMode === "zip"
                    ? "The ZIP archive is extracted into your workspace (single nested root folders are flattened automatically, and existing texforge.json is preserved)."
                    : "Attaches a folder that already lives inside your mounted workspace directory without copying."}
              </div>

              <div className="flex items-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={
                    isImportingProject ||
                    !importProjectPath.trim() ||
                    (importSourceMode === "zip" && !importArchiveFile) ||
                    (importSourceMode === "folder" && importFolderEntries.length === 0)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--tf-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--tf-accent-ink)] transition hover:brightness-105 disabled:cursor-default disabled:opacity-60"
                >
                  {isImportingProject ? (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  Import
                </button>
                <button
                  type="button"
                  onClick={closeActionModal}
                  className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </ModalShell>
      ) : null}

      {actionMode === "clone" ? (
        <ModalShell
          eyebrow="Clone Repository"
          onClose={closeActionModal}
          subtitle="Connect to a remote Git repository first, then review the imported TeXForge project configuration in a second step."
          title="Clone into workspace"
        >
          <form onSubmit={cloneRemoteProject} className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <aside className="space-y-3 rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4">
              {renderPathSummary("Parent folder", cloneParentPath)}
              {renderPathSummary("Cloned path", cloneProjectPath)}
              <button
                type="button"
                onClick={() => openPathPicker("clone-parent")}
                className="w-full rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-2 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
              >
                Browse destination folder
              </button>
            </aside>

            <div className="grid gap-3">
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Repository URL
                <input
                  value={cloneRemoteUrl}
                  onChange={(event) => setCloneRemoteUrl(event.target.value)}
                  placeholder="https://github.com/owner/repo.git"
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                />
              </label>
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Folder name
                <input
                  value={cloneFolderName}
                  onChange={(event) => setCloneFolderName(event.target.value)}
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                />
              </label>
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Access
                <select
                  value={cloneAuthMode}
                  onChange={(event) => {
                    const nextMode = event.target.value as GitRemoteAuthMode;
                    setCloneAuthMode(nextMode);
                    if (nextMode !== "token") {
                      setIsCloneAuthAdvancedOpen(false);
                    }
                  }}
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                >
                  <option value="direct">Use URL as-is</option>
                  <option value="token">HTTPS token</option>
                </select>
              </label>

              {cloneAuthMode === "token" ? (
                <div className="grid gap-3">
                  <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    Token or password
                    <input
                      value={cloneAuthToken}
                      onChange={(event) => setCloneAuthToken(event.target.value)}
                      type="password"
                      className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                    />
                  </label>
                  <div className="rounded-lg border border-dashed border-[var(--tf-border)] bg-[rgba(9,12,18,0.38)] px-3 py-2 text-xs leading-5 text-[var(--tf-text-soft)]">
                    <button
                      type="button"
                      onClick={() => setIsCloneAuthAdvancedOpen((currentValue) => !currentValue)}
                      className="uppercase tracking-[0.14em] text-[var(--tf-text-soft)] transition hover:text-[var(--tf-text)]"
                    >
                      {isCloneAuthAdvancedOpen ? "Hide advanced login details" : "Show advanced login details"}
                    </button>
                    <div className="mt-1">
                      Most providers work with the default HTTPS user. In most cases you only need the token.
                    </div>
                  </div>
                  {isCloneAuthAdvancedOpen ? (
                    <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                      HTTPS user (optional)
                      <input
                        value={cloneAuthUserName}
                        onChange={(event) => setCloneAuthUserName(event.target.value)}
                        placeholder={defaultGitRemoteAuthUserName(cloneRemoteUrl)}
                        className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                      />
                    </label>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-[var(--tf-border)] bg-[rgba(9,12,18,0.38)] px-3 py-2 text-xs leading-5 text-[var(--tf-text-soft)]">
                  Use this for public repositories, SSH remotes, or environments where Git credentials are already configured.
                </div>
              )}

              <div className="flex items-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isCloningRemote || !cloneProjectPath || !cloneRemoteUrl.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--tf-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--tf-accent-ink)] transition hover:brightness-105 disabled:cursor-default disabled:opacity-60"
                >
                  {isCloningRemote ? (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  Clone
                </button>
                <button
                  type="button"
                  onClick={closeActionModal}
                  className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </ModalShell>
      ) : null}

      {pathPickerTarget ? (
        <ModalShell
          eyebrow="Workspace Browser"
          onClose={() => setPathPickerTarget(null)}
          subtitle="Browse folders inside the mounted workspace and select the target path for project creation, import, or cloning."
          title="Choose folder"
        >
          <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <aside className="space-y-3 rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4">
              <div className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.46)] px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  Current folder
                </div>
                <div className="mt-1 text-sm text-[var(--tf-text)]">
                  {browsePath || "workspace root"}
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {formatPathBreadcrumb(browsePath).map((segment, index, allSegments) => {
                  const nextPath =
                    index === 0 ? "" : allSegments.slice(1, index + 1).join("/");

                  return (
                    <button
                      key={`${segment}-${index}`}
                      type="button"
                      onClick={() => setBrowsePath(nextPath)}
                      className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)]"
                    >
                      {segment}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={selectCurrentBrowsePath}
                className="w-full rounded-lg bg-[var(--tf-accent)] px-3 py-2 text-xs font-semibold text-[var(--tf-accent-ink)] transition hover:brightness-105"
              >
                Use this folder
              </button>
            </aside>

            <div className="space-y-3">
              <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                Workspace path
                <input
                  value={browsePath}
                  onChange={(event) => setBrowsePath(event.target.value)}
                  placeholder="workspace root"
                  className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)] placeholder:text-[var(--tf-text-muted)]"
                />
              </label>

              <div className="rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-3">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
                    Subfolders
                  </div>
                  {isBrowsingDirectories ? (
                    <div className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                      Loading
                    </div>
                  ) : null}
                </div>

                {browseError ? (
                  <div className="rounded-lg border border-[rgba(235,96,91,0.2)] bg-[rgba(235,96,91,0.08)] px-3 py-2 text-xs text-[#ffd2ce]">
                    {browseError}
                  </div>
                ) : null}

                <div className="space-y-2">
                  {browsePath ? (
                    <button
                      type="button"
                      onClick={() => setBrowsePath(browsePath.split("/").slice(0, -1).join("/"))}
                      className="flex w-full items-center gap-2 rounded-[14px] border border-[var(--tf-border)] bg-white/[0.02] px-3 py-2 text-left text-sm text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.04]"
                    >
                      <FolderOpen className="h-4 w-4 text-[var(--tf-text-muted)]" />
                      ..
                    </button>
                  ) : null}

                  {browseDirectories.map((directory) => (
                    <button
                      key={directory.path}
                      type="button"
                      onClick={() => setBrowsePath(directory.path)}
                      className="flex w-full items-center justify-between gap-2 rounded-[14px] border border-[var(--tf-border)] bg-white/[0.02] px-3 py-2 text-left text-sm text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.04]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <FolderOpen className="h-4 w-4 text-[var(--tf-accent)]" />
                        {directory.name}
                      </span>
                      <ChevronRight className="h-4 w-4 text-[var(--tf-text-muted)]" />
                    </button>
                  ))}

                  {!isBrowsingDirectories &&
                  !browseError &&
                  browseDirectories.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[var(--tf-border)] px-3 py-4 text-center text-xs text-[var(--tf-text-soft)]">
                      No child folders here.
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </ModalShell>
      ) : null}

      {postCloneSetupOpen ? (
        <ModalShell
          eyebrow="TeXForge Init"
          onClose={() => {
            setPostCloneSetupOpen(false);
            setPostCloneProjectPath("");
          }}
          subtitle="The repository is cloned. Review the loaded branch and imported project settings before you continue."
          title="Review imported project"
        >
          <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <aside className="rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4">
              <div className="text-[10px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
                Loaded project
              </div>
              <div className="mt-2 text-sm font-medium text-[var(--tf-text)]">
                {workspacePath || postCloneProjectPath}
              </div>
              <div className="mt-4 space-y-2 text-[11px] leading-5 text-[var(--tf-text-soft)]">
                <div className="min-w-0">
                  Remote:{" "}
                  <span className="break-all text-[var(--tf-text)]">
                    {lastClonedRemoteUrl || "Repository URL unavailable"}
                  </span>
                </div>
                <div>
                  TeXForge keeps repository-owned metadata, including <code>texforge.json</code> and shared <code>.texforge/</code> content.
                </div>
                <div>
                  Review the branch, project name, and main entry before you start editing.
                </div>
              </div>
            </aside>

            <div className="space-y-4">
              <div className="rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
                      Branch
                    </div>
                    <div className="mt-1 text-sm text-[var(--tf-text-soft)]">
                      Choose the working branch for this imported repository.
                    </div>
                  </div>
                  <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    Current {git.currentBranch ?? "Detached HEAD"}
                  </span>
                </div>

                <div className="mt-3 flex flex-col gap-2 md:flex-row">
                  <select
                    value={setupBranch}
                    onChange={(event) => setSetupBranch(event.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                  >
                    {branchOptions.map((branch) => (
                      <option
                        key={`${branch.remote ? "remote" : "local"}-${branch.name}`}
                        value={branch.name}
                      >
                        {branch.remote ? `Remote: ${branch.name}` : branch.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={
                      isSwitchingBranch ||
                      !setupBranch ||
                      setupBranch === git.currentBranch
                    }
                    onClick={() => void switchSetupBranch()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[rgba(132,184,255,0.22)] bg-[rgba(132,184,255,0.08)] px-3 py-1.5 text-xs font-medium text-[#b7d6ff] transition hover:bg-[rgba(132,184,255,0.14)] disabled:cursor-default disabled:opacity-50"
                  >
                    {isSwitchingBranch ? (
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    Switch
                  </button>
                </div>
              </div>

              <div className="rounded-[20px] border border-[var(--tf-border)] bg-[var(--tf-surface)] p-4">
                <div className="flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                  <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                    {project.exists ? "texforge.json loaded" : "Config missing"}
                  </span>
                  <span className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5">
                    {project.compileTargets.length} compile target
                    {project.compileTargets.length === 1 ? "" : "s"}
                  </span>
                </div>

                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    Project name
                    <input
                      value={setupProjectName}
                      onChange={(event) => setSetupProjectName(event.target.value)}
                      className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                    />
                  </label>
                  <label className="grid gap-1 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                    Main file
                    <select
                      value={setupMainFile}
                      onChange={(event) => setSetupMainFile(event.target.value)}
                      className="rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1.5 text-sm normal-case tracking-normal text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
                    >
                      {project.compileTargets.length > 0 ? (
                        project.compileTargets.map((target) => (
                          <option key={target} value={target}>
                            {target}
                          </option>
                        ))
                      ) : (
                        <option value={setupMainFile}>{setupMainFile || "main.tex"}</option>
                      )}
                    </select>
                  </label>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      isSavingSetup ||
                      !setupProjectName.trim() ||
                      !setupMainFile.trim()
                    }
                    onClick={() => void savePostCloneSetup()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--tf-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--tf-accent-ink)] transition hover:brightness-105 disabled:cursor-default disabled:opacity-60"
                  >
                    {isSavingSetup ? (
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    Save and continue
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPostCloneSetupOpen(false);
                      setPostCloneProjectPath("");
                    }}
                    className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                  >
                    Keep current values
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalShell>
      ) : null}
    </div>
  );
}
