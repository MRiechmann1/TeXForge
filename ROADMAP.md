# TeXForge Roadmap

## Completed Through v1.0

- **Core Workbench**: Multi-project workspace management, file tree with intermediate build-file filtering, multi-tab Monaco editor (bundled locally for offline use), command palette, and persisted layout/session state.
- **Compilation & PDF**: Structured `latexmk` service with configurable engines (`pdfLaTeX`, `XeLaTeX`, `LuaLaTeX`), automatic/configurable glossaries (`makeglossaries`, `nomencl`) and index support, Clean & Rebuild, rich multiline diagnostics with actionable hints, PDF.js preview, and bidirectional SyncTeX.
- **Git & History**: Guided and advanced Git flows, diffs, commit history browser, read-only snapshots, file/project restore with safety snapshots, and merge-conflict abort.
- **Bibliography & Zotero**: `.bib` indexing & validation, Better BibTeX export watching, and optional live Zotero API sync with out-of-repo secret storage.
- **Review & Export**: `.texforge/reviews/` anchored threads (undo-safe), Markdown/plain-text/LLM bundle export, clipboard-to-LaTeX import, and UTF-8 ZIP export.
- **Security & Production Hardening**: Safe `latexmkArgs` allowlist, symlink-safe workspace boundaries, `.git/` protection, Git argument-injection guards, SVG CSP sandboxing, non-root production Docker image, standalone build output, and CI pipeline.

## Post-1.0 Roadmap

### 1. Native Desktop / Single Executable Distribution
- Package the Next.js `standalone` build + local Monaco assets as a native double-click executable (`.exe`, `.dmg`, `.AppImage`) via Tauri v2 or Electron on top of the Docker deployment option.
- Add optional guided TinyTeX bootstrap for users without a local TeX distribution.
- See [docs/packaging-executable.md](./docs/packaging-executable.md).

### 2. Collaboration & Merge-Conflict UX
- Interactive 3-way / inline merge-conflict resolver for conflicted `.tex` / `.bib` files.
- One-click restore UI for Git safety snapshots created before history restores.

### 3. Architecture Modularization & E2E Testing
- Split large UI orchestrators (`Sidebar.tsx`, `WorkspaceProvider.tsx`, `Editor.tsx`) into smaller feature-scoped modules.
- Add Playwright browser E2E smoke tests covering create → edit → compile → PDF → SyncTeX → Git → review flows.

### 4. Optional Multi-User / Network Auth Mode
- Optional token/password authentication layer for teams hosting TeXForge beyond `127.0.0.1` without an external reverse proxy.
