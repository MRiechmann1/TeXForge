# TeXForge

![TeXForge README hero](./assets/readme-hero.png)

TeXForge is a local-first, browser-based LaTeX workbench that combines an Overleaf-like writing flow with Git-aware project management and a self-hosted deployment model.

## Feature Set

- **Multi-project workspace browser** with create, template/ZIP import, remote Git clone, rename, archive, and delete flows
- **Offline Monaco-based editor** (bundled locally at `/monaco/vs`, zero CDN required) with LaTeX syntax highlighting, snippets, label/citation completions, search, and review markers
- **Clean Explorer** that hides LaTeX/glossary/index/bibliography intermediate files by default with a one-click toggle to show build files
- **Configurable & automatic LaTeX compilation** using `latexmk` with `pdfLaTeX`, `XeLaTeX`, and `LuaLaTeX`, automatic/configurable **Glossaries & Acronyms** (`makeglossaries`, `nomencl`), **Index** (`makeindex`), **Biber/BibTeX**, **Clean & Rebuild**, structured multiline diagnostics with hints, and auto-compile
- **PDF.js preview** with zoom, search, page navigation, persisted preview state, and bidirectional SyncTeX jumps
- **Git-aware workflow** with guided sync actions, diffs, branch/remote/identity management, merge-conflict abort, commit history, snapshots, and safe restore
- **Bibliography & Zotero** with `.bib` validation, citation search, Better BibTeX watching, and optional live Zotero API sync (API keys stored securely outside project repositories)
- **Review threads** stored inside `.texforge/reviews/` with anchor tracking across edits and undo
- **Exports & LLM handoff**: PDF download, project ZIP export (UTF-8 safe), Markdown/plain-text export, LLM bundle export, and clipboard-to-LaTeX import

## Quick Start

### Option 1: Desktop App (Windows `.exe` / `.zip`, macOS `.dmg` / `.zip`, Linux `.AppImage`)

Download the latest binary for your operating system from **GitHub Releases**:

- **Windows**: `TeXForge-*-win-x64.exe` (Installer) or `TeXForge-*-win-x64.zip` (Portable)
- **macOS**: `TeXForge-*-mac-arm64.dmg` / `.zip` (Apple Silicon) or `TeXForge-*-mac-x64.dmg` / `.zip` (Intel)
- **Linux**: `TeXForge-*-linux-x64.AppImage` or `.tar.gz`

On startup, TeXForge automatically detects existing **TeX Live**, **MiKTeX**, or **MacTeX** installations. If no LaTeX toolchain is found, the built-in setup assistant can install the **full TeX distribution** (Full TeX Live on Windows/Linux, Full MacTeX on macOS) or let you point to an existing TeX `bin` folder.

### Option 2: Docker (Zero-Setup, Full TeX Live Included)

Run from the prebuilt GitHub Container Registry image:

```bash
docker run -p 127.0.0.1:3000:3000 -v "$(pwd)/workspace:/workspace" ghcr.io/mriechmann1/texforge:latest
```

Or build and run locally with Docker Compose (bound to `127.0.0.1:3000`, no dev HMR reloads):

```bash
docker compose up --build -d
```

Open `http://127.0.0.1:3000`.

The container mounts `./workspace` as `/workspace` and persists container Git identity under `/workspace/.texforge/home`.

### Development Mode (Live Reload)

```bash
docker compose -f docker-compose.dev.yml up --build
```

### Building Desktop Executables From Source

```bash
cd app && npm ci && npm run build
cd ../desktop && npm ci && npm run dist:win   # or dist:mac / dist:linux
```

See [docs/packaging-executable.md](./docs/packaging-executable.md) for full packaging, icon generation, and GitHub Release details.

## Health & Validation

TeXForge exposes `/api/health`, verifying:

- Required: mounted workspace directory, `git`, `latexmk`, `biber`
- Optional capabilities: `synctex`, `makeglossaries`, `xelatex`, `lualatex`, `unzip`

## Documentation

- [User Guide](./docs/user-guide.md) — installation, LaTeX auto-detection & full installer, importing projects, autocompletion, SyncTeX, Git, Zotero, and troubleshooting
- [Desktop Executables & Release Packaging](./docs/packaging-executable.md) — Electron packaging, icon generation, and automated GitHub Releases
- [Architecture Diagrams](./docs/architecture-diagrams.md) — system and data-flow diagrams

## Repository Layout

- [app/](./app): Next.js application, API routes, UI, tests, standalone launcher, and Dockerfile
- [desktop/](./desktop): Electron desktop wrapper (Windows `.exe`/`.zip`, macOS `.dmg`/`.zip`, Linux `.AppImage`), TeX auto-detection & full installer
- [docs/](./docs): user guide, architecture diagrams, and packaging guide
- [workspace/](./workspace): local mounted projects root (contents gitignored)
- [ROADMAP.md](./ROADMAP.md), [CHANGELOG.md](./CHANGELOG.md), [CONTRIBUTING.md](./CONTRIBUTING.md), [SECURITY.md](./SECURITY.md)

## Development Commands

From [app/](./app):

```bash
npm ci
npm run typecheck
npm run lint -- .
npm test
npm run build
```

## License

MIT — see [LICENSE](./LICENSE).
