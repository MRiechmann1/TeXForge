# TeXForge Diagrams

These diagrams are based on the current repository structure and implementation in `app/src`.

## 1. Architecture Diagram

```mermaid
flowchart LR
    User[User in Browser]

    subgraph Frontend["Next.js Client"]
        Home[app/src/app/page.tsx<br/>Workspace shell]
        Provider[features/workspace/WorkspaceProvider.tsx<br/>State + orchestration]
        UI[components/*<br/>Topbar, Sidebar, Editor, PdfViewer,<br/>Console, CommandPalette, SettingsPanel]
        Storage[Browser storage<br/>layout, recents, settings]
    end

    subgraph Api["Next.js Route Handlers"]
        WorkspaceApi[/api/workspace]
        FileApi[/api/file]
        CompileApi[/api/compile]
        PdfApi[/api/pdf]
        SynctexApi[/api/synctex]
        GitApi[/api/git]
        BibliographyApi[/api/bibliography]
        ZoteroApi[/api/zotero]
        ProjectApi[/api/project]
        ExportApi[/api/export]
        HealthApi[/api/health]
        CompletionApi[/api/editor/completions]
    end

    subgraph Services["Server Services"]
        WorkspaceSvc[lib/server/workspace.ts<br/>workspace discovery, create/import, file safety]
        CompileSvc[lib/server/compile.ts<br/>latexmk lifecycle + diagnostics]
        GitSvc[lib/server/git.ts<br/>repository state + commands]
        BiblioSvc[lib/server/bibliography.ts<br/>.bib parsing + indexing]
        ProjectSvc[lib/server/project-config.ts<br/>texforge.json loading]
        SynctexSvc[lib/server/synctex.ts<br/>source/PDF jumps]
        ExportSvc[lib/server/export.ts<br/>zip/pdf export]
        ZoteroSvc[lib/server/zotero.ts<br/>remote Zotero sync]
        RouteHelpers[lib/server/api.ts<br/>request parsing + RouteError]
    end

    subgraph Runtime["Local Runtime"]
        WorkspaceFs[(Mounted workspace<br/>workspace/ or /workspace)]
        GitBin[git]
        Latexmk[latexmk]
        Biber[biber]
        PdfFiles[Generated PDFs and aux files]
    end

    User --> Home
    Home --> Provider
    Provider <--> UI
    Provider <--> Storage

    Provider --> WorkspaceApi
    Provider --> FileApi
    Provider --> CompileApi
    Provider --> PdfApi
    Provider --> SynctexApi
    Provider --> GitApi
    Provider --> BibliographyApi
    Provider --> ZoteroApi
    Provider --> ProjectApi
    Provider --> ExportApi
    Provider --> CompletionApi
    Provider --> HealthApi

    WorkspaceApi --> RouteHelpers
    FileApi --> RouteHelpers
    CompileApi --> RouteHelpers
    GitApi --> RouteHelpers
    BibliographyApi --> RouteHelpers
    ZoteroApi --> RouteHelpers
    ProjectApi --> RouteHelpers
    ExportApi --> RouteHelpers
    SynctexApi --> RouteHelpers

    WorkspaceApi --> WorkspaceSvc
    FileApi --> WorkspaceSvc
    CompileApi --> CompileSvc
    CompileSvc --> ProjectSvc
    PdfApi --> WorkspaceSvc
    SynctexApi --> SynctexSvc
    SynctexApi --> ProjectSvc
    GitApi --> GitSvc
    BibliographyApi --> BiblioSvc
    BibliographyApi --> ProjectSvc
    ZoteroApi --> ZoteroSvc
    ProjectApi --> ProjectSvc
    ExportApi --> ExportSvc
    ExportApi --> ProjectSvc

    WorkspaceSvc <--> WorkspaceFs
    BiblioSvc <--> WorkspaceFs
    ProjectSvc <--> WorkspaceFs
    SynctexSvc <--> WorkspaceFs
    ExportSvc <--> WorkspaceFs
    CompileSvc <--> WorkspaceFs
    GitSvc <--> WorkspaceFs

    CompileSvc --> Latexmk
    CompileSvc --> Biber
    CompileSvc --> PdfFiles
    GitSvc --> GitBin
```

## 2. Repository Structure Diagram

```mermaid
flowchart TD
    Repo[texforge/]

    Repo --> RootReadme[README.md]
    Repo --> Roadmap[ROADMAP.md]
    Repo --> Compose[docker-compose.yml]
    Repo --> Assets[assets/]
    Repo --> Workspace[workspace/]
    Repo --> App[app/]

    App --> AppSrc[src/]
    App --> Public[public/]
    App --> AppPkg[package.json]
    App --> AppDocker[Dockerfile]

    AppSrc --> NextApp[app/]
    AppSrc --> Components[components/]
    AppSrc --> Features[features/workspace/]
    AppSrc --> Lib[lib/]
    AppSrc --> Tests[test/]

    NextApp --> Routes[app/api/]
    NextApp --> ShellPage[app/page.tsx]
    NextApp --> Layout[app/layout.tsx]

    Routes --> WorkspaceRoute[workspace]
    Routes --> FileRoute[file]
    Routes --> CompileRoute[compile]
    Routes --> PdfRoute[pdf]
    Routes --> SynctexRoute[synctex]
    Routes --> GitRoute[git]
    Routes --> BibliographyRoute[bibliography]
    Routes --> ZoteroRoute[zotero]
    Routes --> ProjectRoute[project]
    Routes --> ExportRoute[export]
    Routes --> HealthRoute[health]
    Routes --> CompletionRoute[editor/completions]

    Components --> Topbar[Topbar.tsx]
    Components --> Sidebar[Sidebar.tsx]
    Components --> Editor[Editor.tsx]
    Components --> PdfViewer[PdfViewer.tsx]
    Components --> Console[Console.tsx]
    Components --> Palette[CommandPalette.tsx]
    Components --> Settings[SettingsPanel.tsx]
    Components --> Switcher[ProjectSwitcher.tsx]

    Features --> Provider[WorkspaceProvider.tsx]
    Features --> Core[workspace-core.ts]
    Features --> Client[workspace-client.ts]
    Features --> Defaults[workspace-defaults.ts]
    Features --> Persistence[workspace-persistence.ts]
    Features --> Regression[workspace-regression-flows.ts]
    Features --> ZoteroImport[workspace-zotero-import.ts]
    Features --> GitAuth[git-remote-auth.ts]

    Lib --> ServerLib[lib/server/]
    Lib --> ProjectLib[lib/project/]
    Lib --> WorkspaceTypes[lib/workspace/types.ts]

    ServerLib --> WorkspaceSvc[workspace.ts]
    ServerLib --> CompileSvc[compile.ts]
    ServerLib --> CompileDiag[compile-diagnostics.ts]
    ServerLib --> CompileTargets[compile-targets.ts]
    ServerLib --> GitSvc[git.ts]
    ServerLib --> BiblioSvc[bibliography.ts]
    ServerLib --> SynctexSvc[synctex.ts]
    ServerLib --> ExportSvc[export.ts]
    ServerLib --> ProjectConfig[project-config.ts]
    ServerLib --> ApiHelpers[api.ts]
    ServerLib --> ZoteroSvc[zotero.ts]
```

## 3. Core Domain Type Diagram

This project is mostly functional React and server utilities, so this diagram models the main TypeScript data structures rather than traditional OO classes.

```mermaid
classDiagram
    class WorkspaceCatalog {
      +activeWorkspace: ActiveWorkspace
      +mountedProjectsRoot: MountedProjectsRoot
      +projects: WorkspaceProject[]
    }

    class ActiveWorkspace {
      +path: string
    }

    class MountedProjectsRoot {
      +name: string
    }

    class WorkspaceProject {
      +path: string
      +projectName: string
      +mainFile: string | null
      +hasConfig: boolean
      +hasGitRepository: boolean
      +entryFileState: ready | missing | invalid
      +bibliographySources: string[]
      +lastOpenedAt: string | null
    }

    class WorkspaceEntry {
      +name: string
      +path: string
      +kind: file | directory
      +extension: string
      +size: number
    }

    class WorkspaceFile
    class WorkspaceDirectory

    class CompileDiagnostic {
      +severity: error | warning
      +path: string | null
      +line: number | null
      +message: string
      +source: string
      +raw: string
    }

    class BibliographyIndex {
      +entries: BibliographyEntry[]
      +files: BibliographyFile[]
      +issues: BibliographyIssue[]
      +generatedAt: string
      +totalEntries: number
      +totalFiles: number
      +totalIssues: number
    }

    class BibliographyEntry {
      +citationKey: string
      +path: string
      +line: number
      +title: string | null
      +authors: string[]
      +entryType: string
      +year: string | null
      +attachments: BibliographyAttachment[]
    }

    class ZoteroSyncState {
      +libraries: ZoteroRemoteLibrary[]
      +collections: ZoteroRemoteCollection[]
      +items: ZoteroRemoteItem[]
      +issues: ZoteroSyncIssue[]
      +status: idle | loading | ready | error
      +lastSyncedAt: string | null
    }

    class GitRepositoryState {
      +hasGit: boolean
      +isRepository: boolean
      +identityConfigured: boolean
      +currentBranch: string | null
      +ahead: number
      +behind: number
      +branches: GitBranch[]
      +commits: GitCommit[]
      +stagedChanges: GitFileChange[]
      +unstagedChanges: GitFileChange[]
      +remotes: string[]
    }

    class GitFileChange {
      +kind: added | modified | deleted | renamed | untracked | ...
      +path: string
      +previousPath: string | null
    }

    class GitFileDiff {
      +scope: staged | unstaged
      +path: string
      +previousPath: string | null
      +isBinary: boolean
      +rawDiff: string
    }

    WorkspaceCatalog --> ActiveWorkspace
    WorkspaceCatalog --> MountedProjectsRoot
    WorkspaceCatalog --> WorkspaceProject
    WorkspaceEntry <|-- WorkspaceFile
    WorkspaceEntry <|-- WorkspaceDirectory
    BibliographyIndex --> BibliographyEntry
    GitRepositoryState --> GitFileChange
    GitFileDiff --> GitFileChange : represents
```

## 4. Primary Workflow Diagram

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Editor as Editor/PdfViewer UI
    participant Provider as WorkspaceProvider
    participant FileApi as /api/file
    participant CompileApi as /api/compile
    participant CompileSvc as lib/server/compile.ts
    participant ProjectSvc as lib/server/project-config.ts
    participant Latexmk as latexmk
    participant PdfApi as /api/pdf
    participant SynctexApi as /api/synctex
    participant WorkspaceFs as Workspace Files

    User->>Editor: Open project and edit .tex/.bib file
    Editor->>Provider: setContent(), saveActiveFile(), openFile()
    Provider->>FileApi: GET/POST/PATCH file requests
    FileApi->>WorkspaceFs: read/write workspace files
    WorkspaceFs-->>FileApi: file contents / mutation result
    FileApi-->>Provider: JSON response
    Provider-->>Editor: updated tabs, diagnostics, dirty state

    alt Auto-compile or manual compile
        User->>Provider: compileProject()
        Provider->>CompileApi: POST /api/compile
        CompileApi->>ProjectSvc: load active texforge.json + target
        CompileApi->>CompileSvc: compileWorkspaceProject()
        CompileSvc->>Latexmk: spawn latexmk with SyncTeX args
        Latexmk->>WorkspaceFs: write PDF, log, aux files
        Latexmk-->>CompileSvc: exit code + stdout/stderr
        CompileSvc-->>CompileApi: ok/log/diagnostics/pdfFile
        CompileApi-->>Provider: compile response
        Provider-->>Editor: console log + diagnostic markers
    end

    User->>Editor: View compiled PDF
    Editor->>PdfApi: GET /api/pdf?path=...
    PdfApi->>WorkspaceFs: stream generated PDF
    WorkspaceFs-->>PdfApi: pdf bytes
    PdfApi-->>Editor: PDF document

    opt Source to PDF or PDF to source jump
        User->>Editor: Trigger SyncTeX navigation
        Editor->>Provider: revealSourceInPreview() / revealPreviewPositionInSource()
        Provider->>SynctexApi: POST /api/synctex
        SynctexApi->>WorkspaceFs: inspect .synctex.gz + sources
        SynctexApi-->>Provider: source or preview coordinates
        Provider-->>Editor: jump target applied
    end
```

## Notes

- The architectural center of the app is `WorkspaceProvider`, which coordinates UI state, API calls, persistence, compile lifecycle, Git flows, bibliography refreshes, and review-thread behavior.
- The server side is intentionally split by capability: workspace filesystem management, compile execution, Git execution, bibliography parsing, project config loading, SyncTeX mapping, export, and Zotero sync.
- The "class" diagram is a domain model view because the codebase primarily uses React function components, typed objects, and service modules instead of class-based design.
