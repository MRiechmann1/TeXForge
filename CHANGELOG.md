# Changelog

All notable changes to TeXForge are documented in this file.

## [1.0.0] - 2026-12-10

### Desktop Executables & Automated GitHub Releases
- Added Electron desktop wrapper (`desktop/`) bundling the Next.js standalone server and offline Monaco assets for **Windows** (`.exe` NSIS installer + portable `.zip`), **macOS** (`.dmg` + `.zip` for Apple Silicon & Intel), and **Linux** (`.AppImage` + `.tar.gz`).
- Added cross-platform automatic LaTeX toolchain detection (`TeX Live`, `MiKTeX`, `MacTeX`) plus a built-in **Full TeX Distribution Installer** (`scheme-full` TeX Live on Windows/Linux, official `MacTeX.pkg` on macOS).
- Added native file-manager integration (`Open workspace folder` and `Open project folder in Explorer / Finder` in Desktop/native mode; automatically hidden inside Docker containers) and `File -> Choose Workspace Folder...` in the desktop menu.
- Added automated GitHub Release workflow (`.github/workflows/release.yml`) building Windows, macOS, and Linux binaries, `SHA256SUMS.txt`, and publishing the production Docker image to `ghcr.io`.
- Created unified TeXForge serif `TF` brand mark (`assets/texforge-icon.svg`, `app/src/app/icon.svg`, `TeXForgeLogo.tsx`) and automated `.png`/`.ico`/`.icns` generation.

### Security & Hardening
- Enforced a strict allowlist for `build.latexmkArgs` in `texforge.json`, blocking arbitrary shell/Perl execution (`-shell-escape`, `-e`, `-r`, custom command overrides).
- Moved Zotero API keys out of project `texforge.json` files into a server-side secret store (`<WORKSPACE_DIR>/.texforge/secrets.json`), with automatic legacy migration and API response redaction.
- Added symlink escape protection (`realpath` validation) across workspace reads, writes, uploads, and ZIP/folder imports.
- Blocked direct `/api/file` access to `.git/` and internal TeXForge state directories.
- Hardened Git CLI operations against flag injection (`--` separators, ref/URL validation, blocked `ext::`/`fd::` protocols), added `GIT_TERMINAL_PROMPT=0` and command timeouts.
- Added SVG sandbox CSP (`Content-Security-Policy: sandbox`), `X-Content-Type-Options: nosniff`, sanitized `Content-Disposition` headers, and upload/archive size limits.
- Masked Git token and Zotero API key inputs (`type="password"`) in dialogs, with Escape-to-close and dialog ARIA attributes.
- Bound Docker Compose port mapping to `127.0.0.1:${TEXFORGE_PORT:-3000}:3000` by default.

### LaTeX Build, Glossaries, SyncTeX & Diagnostics
- Added configurable and auto-detected build support for LaTeX engines (`pdflatex`, `xelatex`, `lualatex`), glossaries/acronyms/nomenclature (`makeglossaries`, `nomencl`), indices (`makeindex`), and bibliography modes (`auto`, `biber`, `bibtex`, `disabled`).
- Added **Clean & Rebuild** action (`POST /api/compile` with `clean: true`, Topbar button, and Console recovery button).
- Upgraded LaTeX diagnostic parsing with multiline TeX/package errors, Biber/BibTeX/glossary errors, source snippets, actionable hints, `.log` fallback enrichment, and Console filter tabs.
- Fixed bidirectional SyncTeX (PDF Y-axis mapping, double-click word-selection handling, PDF.js v6 text layer alignment, kerning-safe PDF search, and ResizeObserver stability).
- Hardened `latexmk` process management with bounded log buffers and process-group termination (`SIGTERM` + `SIGKILL` fallback).

### Editor, Project Import & UI/UX Polish
- Upgraded **Import existing project** to support importing external **local folders** (native OS folder picker), **ZIP archives** (native OS file picker), and existing workspace folders.
- Expanded LaTeX autocompletion to ~115 commands, ~46 environments, full reference variants (`\ref`, `\eqref`, `\autoref`, `\cref`, `\Cref`, `\pageref`, `\nameref`), project-wide glossary/acronym keys (`\gls`, `\acrshort`, etc.), and project-defined `\newcommand` / `\DeclareMathOperator` macros.
- Replaced the bloated Command Palette with a focused `Ctrl+P` / `Ctrl+K` Quick-Open for files, full-text search, and citations.
- Restructured Settings from 7 tabs into 4 clean, actionable sections (`Project & Build`, `Editor & Export`, `Citations & Zotero`, `Git`) with a single navigation rail and Escape-to-close.
- Hid LaTeX intermediate build files in the Explorer by default (with synced `Build files` toggle), styled the PDF viewer toolbar in the dark obsidian theme with Fit-Width/Fit-Page icons, widened the default Explorer layout, and fixed narrow-window alignment across Topbar, Projects modal, Review composer, and Git panel.
- Bundled Monaco Editor locally (`/monaco/vs`) for true offline operation without CDN dependencies.
- Switched default `docker-compose.yml` to the stable production build (`target: prod`), added `docker-compose.dev.yml`, fixed the review comment undo/duplicate-comment bug, added Git `abort-merge`, UTF-8 ZIP filenames, and Next.js error boundaries.

### Documentation & CI
- Added full user guide (`docs/user-guide.md`), desktop/release packaging guide (`docs/packaging-executable.md`), `LICENSE` (MIT), `CONTRIBUTING.md`, and `SECURITY.md`.
- Updated GitHub Actions CI (`.github/workflows/ci.yml`) to verify `app` (typecheck, lint, 101 tests, build), `desktop` tests, and Docker production builds on `main` and `master`.
