# TeXForge User Guide (v1.0.0)

TeXForge is a local-first LaTeX workbench combining an Overleaf-style writing experience with offline editing, Git version control, bibliography & Zotero integration, review threads, and bidirectional SyncTeX.

---

## 1. Installation & Running TeXForge

### Option A: Native Desktop App (Windows, macOS, Linux)

Download the release package for your platform from **GitHub Releases**:

| Platform | Installer / Package | Portable Archive |
| :--- | :--- | :--- |
| **Windows (x64)** | `TeXForge-1.0.0-win-x64.exe` | `TeXForge-1.0.0-win-x64.zip` |
| **macOS (Apple Silicon)** | `TeXForge-1.0.0-mac-arm64.dmg` | `TeXForge-1.0.0-mac-arm64.zip` |
| **macOS (Intel)** | `TeXForge-1.0.0-mac-x64.dmg` | `TeXForge-1.0.0-mac-x64.zip` |
| **Linux (x64)** | `TeXForge-1.0.0-linux-x64.AppImage` | `TeXForge-1.0.0-linux-x64.tar.gz` |

- **No Node.js or Docker required**: The desktop app bundles the standalone TeXForge server and runs it locally on `http://127.0.0.1:<free-port>`.
- **Default workspace folder**:
  - Windows: `C:\Users\<YourName>\TeXForge\workspace`
  - macOS / Linux: `~/TeXForge/workspace`
- **Opening or changing the workspace folder**:
  - `File -> Open Workspace Folder in Explorer / Finder` opens the current workspace directly in your OS file manager.
  - `File -> Choose Workspace Folder...` switches TeXForge to work directly inside any folder on your machine (for example `Documents/Thesis`).
  - Inside the app UI, the **Projects** modal and **Explorer** toolbar also provide one-click buttons to open the workspace or project folder in Explorer / Finder.
- **Interface scaling (Desktop Zoom)**:
  - Scale the entire desktop interface and fonts uniformly (70%–160%, persisted across restarts) via `Ctrl/Cmd + Scroll`, `Ctrl/Cmd + +` / `-` / `0`, the `View` menu, or **Settings -> Editor & Export -> Interface zoom**.

#### Automatic LaTeX Detection & Full Installer
On startup, the desktop app automatically scans `PATH` and standard installation directories (`C:\texlive\*\bin\windows`, `%LOCALAPPDATA%\TeXForge\texlive`, MiKTeX, `/Library/TeX/texbin`, `/usr/local/texlive/*/bin/*`).

If no local LaTeX installation (`latexmk` + `pdflatex`) is detected, TeXForge opens the **LaTeX Setup** assistant (also reachable anytime via `TeX -> LaTeX Environment & Full Installer...`):
- **Windows / Linux**: Downloads the official CTAN net-installer and installs **Full TeX Live (`scheme-full`)** into user space (no administrator/root privileges required).
- **macOS**: Downloads the official signed **`MacTeX.pkg`** from CTAN with live progress and opens the native macOS Installer.
- Alternatively, point TeXForge to an existing TeX `bin` directory or continue into the editor without local compilation.

---

### Option B: Docker (Zero-Setup, Full TeX Live Included)

Pull and run the prebuilt production image from GitHub Container Registry:

```bash
docker run -p 127.0.0.1:3000:3000 -v "$(pwd)/workspace:/workspace" ghcr.io/mriechmann1/texforge:latest
```

Or run locally via Docker Compose:

```bash
docker compose up --build -d
```

Open `http://127.0.0.1:3000`. To use a different local port, set `TEXFORGE_PORT` (for example `TEXFORGE_PORT=3010 docker compose up -d`).

> **Note on Docker & Host Files**: Your projects live on your host machine inside `./workspace` next to `docker-compose.yml`. Container Git identity is persisted inside `./workspace/.texforge/home`. Because containers are isolated from the host UI, "Open in Explorer / Finder" buttons are automatically hidden in Docker mode.

---

### Option C: Native Standalone Mode (From Source)

Requires Node.js 22+ and a local TeX distribution (`latexmk`, `pdflatex`, `biber`, `git`):

```bash
cd app
npm ci
npm run build
npm run start:standalone
```

---

## 2. Managing Projects

Click **Projects** in the Explorer header to open the workspace catalog:

- **Create**: Start from `Article`, `Report`, `Beamer`, `Empty`, or a **Custom ZIP** template.
- **Import existing project** (3 modes):
  - **Local folder**: Pick any folder on your computer via the native OS folder picker; TeXForge copies all files into the workspace, flattens the selected root folder, preserves any existing `texforge.json`, or auto-detects the main `.tex` and `.bib` files.
  - **ZIP archive**: Import any existing `.zip` LaTeX project (such as an Overleaf export).
  - **Workspace folder**: Attach a folder that already lives inside the workspace directory without copying.
- **Clone repo**: Clone a remote Git repository via HTTPS (with optional token) or SSH, followed by a guided project setup check.
- **Manage**: Switch, rename, archive (recoverable under `.texforge-archive/`), or permanently delete projects.

---

## 3. Editor, Explorer & Quick-Open

### Explorer
- LaTeX intermediate build artifacts (`.aux`, `.log`, `.fls`, `.fdb_latexmk`, `.bbl`, `.bcf`, `.glo`, `.acn`, `.idx`, `.toc`, `.synctex.gz`, and generated output PDFs) are **hidden by default** to keep the tree clean.
- Toggle them anytime using **Build files (N)** in the Explorer header or in **Settings -> Editor & Export**.
- Supports drag-and-drop file/folder uploads, inline renaming, and image/PDF preview.

### Monaco Editor & Autocompletion (100% Offline)
- **Commands & Environments**: ~115 academic LaTeX commands (structure, formatting, BibLaTeX, glossaries, `booktabs`, math, Greek, `siunitx`) and ~46 environments.
- **Project-Wide Labels**: Completes all `\label{...}` keys across `.tex`/`.sty`/`.cls` files inside `\ref`, `\eqref`, `\autoref`, `\cref`, `\Cref`, `\pageref`, `\nameref`, `\vref`, and `\fullref` (including comma-separated multi-labels).
- **Project-Wide Glossaries & Acronyms**: Scans `\newglossaryentry`, `\newacronym`, and `\newabbreviation` and completes inside `\gls`, `\glspl`, `\Gls`, `\acrshort`, `\acrlong`, `\acrfull`, and `\ac`.
- **Custom Macros**: Scans project-defined `\newcommand`, `\renewcommand`, `\providecommand`, and `\DeclareMathOperator`.
- **Citations**: Completes from all local `.bib` files plus optional live Zotero search inside `\cite`, `\parencite`, `\textcite`, `\autocite`, `\footcite`, and `\nocite`.
- **Includes**: Completes project file paths inside `\input`, `\include`, `\bibliography`, and `\addbibresource`.

### Keyboard Shortcuts
| Shortcut | Action |
| :--- | :--- |
| `Ctrl/Cmd + S` | Save active file |
| `Ctrl/Cmd + Enter` | Compile PDF |
| `Ctrl/Cmd + P` / `Ctrl/Cmd + K` | Open Quick-Open (Files, full-text search & citations) |
| `Ctrl/Cmd + Scroll` / `+` / `-` / `0` | Scale entire interface & text (Desktop app, 70%–160%) |
| `Escape` | Close Quick-Open, Settings, or active dialog |

---

## 4. Compiling, Glossaries, Indices & Diagnostics

- **Compile PDF**: Runs `latexmk` with your configured engine and features.
- **Clean & Rebuild**: Deletes LaTeX/glossary/index/bibliography build artifacts and compiles cleanly from scratch (helpful after changing packages, glossaries, or BibLaTeX styles).
- **Automatic & Configurable Build Pipeline** (`Settings -> Project & Build`):
  - **LaTeX engine**: `pdfLaTeX`, `XeLaTeX`, `LuaLaTeX`
  - **Glossaries & Acronyms**: `Auto-detect` (`makeglossaries` / `nomencl`), `Always enabled`, or `Disabled`
  - **Index**: `Auto-detect` (`makeindex`), `Always enabled`, or `Disabled`
  - **Bibliography**: `Auto (Biber / BibTeX)`, `Biber`, `BibTeX`, or `Disabled`
  - **Auto compile** & **Build timeout** (`30s`–`240s`)
- **Structured Compile Console**: Parses multiline LaTeX, package, Biber/BibTeX, and glossary errors with source snippets, actionable hints, filter tabs (`All` / `Errors` / `Warnings` / `Raw Log`), and click-to-jump directly to the offending line.

---

## 5. PDF Preview & Bidirectional SyncTeX

- Rendered with PDF.js in a dark toolbar with page navigation, live zoom `%`, **Fit width** / **Fit page** icon toggles, and full-text PDF search.
- **PDF -> Source**: **Double-click** (or `Ctrl/Cmd + click`) anywhere on a PDF page to jump directly to the corresponding source file and line in Monaco.
- **Source -> PDF**: Click **Reveal** in the Editor bar to jump from your cursor position to the exact spot in the PDF.

---

## 6. Citations, Zotero, Git, Reviews & Exports

- **Bibliography & Zotero** (`Citations` sidebar tab & `Settings -> Citations & Zotero`):
  - Indexes all `.bib` files in the project with live syntax checks.
  - Supports Better BibTeX watched `.bib` exports and optional Zotero Web API library discovery & search.
  - **Security**: Zotero API keys are stored server-side in `<WORKSPACE_DIR>/.texforge/secrets.json` (mode `0600`), never inside `texforge.json`, Git commits, or ZIP exports.
- **Git** (`Git` sidebar tab & `Settings -> Git`):
  - Initialize repositories (with LaTeX `.gitignore`), configure local/global commit identity, connect HTTPS/SSH remotes, stage/unstage/discard changes, inspect diffs, manage/merge branches (including **Abort merge**), browse commit snapshots, and safely restore files or whole commits (with automatic safety stashes).
- **Review Threads** (`Review` sidebar tab):
  - Create source-anchored or general review notes stored in `.texforge/reviews/threads.json`. Anchors automatically track line edits and undo operations.
- **Exports**:
  - **File export** (Editor bar): Copy or download the active file as readable Markdown, plain text, or LLM handoff; right-click selected text to export or import Markdown/plain text from clipboard.
  - **Export PDF / ZIP** (PDF bar): Download compiled PDF, full-project Markdown/text/LLM bundle, clean Project ZIP, or ZIP + build outputs.

---

## 7. Project Configuration (`texforge.json`)

Each project stores shareable configuration in `texforge.json`:

```json
{
  "projectName": "My Thesis",
  "mainFile": "main.tex",
  "build": {
    "engine": "pdflatex",
    "glossaries": "auto",
    "index": "auto",
    "bibliography": "auto",
    "pdfFile": "main.pdf",
    "timeoutMs": 120000
  }
}
```

For security, custom `build.latexmkArgs` entries are strictly allowlisted (shell/Perl execution flags such as `-shell-escape`, `-e`, or `-r` are blocked).

---

## 8. Troubleshooting & Health Check

Visit `/api/health` (e.g. `http://127.0.0.1:3000/api/health`) to inspect runtime status for `workspace`, `latexmk`, `git`, `biber`, `synctex`, `makeglossaries`, `xelatex`, and `lualatex`.

- **Glossary or bibliography didn't update**: Click **Clean & Rebuild** in the Topbar, and verify `Glossaries & Acronyms` / `Bibliography build` in **Settings -> Project & Build**.
- **SyncTeX jump not working**: Ensure the PDF was compiled at least once (`main.synctex.gz` must exist next to the PDF).
- **Desktop app didn't find LaTeX**: Open `TeX -> LaTeX Environment & Full Installer...` to install full TeX Live / MacTeX or point to your TeX `bin` folder.
