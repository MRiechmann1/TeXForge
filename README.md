# TeXForge

![TeXForge README hero](./assets/readme-hero.png)

TeXForge is a local-first, browser-based LaTeX workbench that combines an Overleaf-like writing flow with Git-aware project management and a self-hosted deployment model.

This repository now contains a usable first alpha for individual researchers, students, and technical writers who want to edit, compile, preview, version, and annotate LaTeX projects without relying on a cloud service.

## Current Feature Set

- Multi-project workspace browser with create, import, clone, rename, archive, and delete flows
- Monaco-based editor with LaTeX syntax highlighting, completions, search, and review markers
- Structured compilation flow using `latexmk`, diagnostics, auto-compile, and build console output
- PDF.js preview with zoom, search, page navigation, persisted preview state, and SyncTeX jumps
- Git-aware workflow with guided sync actions, advanced controls, diffs, identity setup, and history
- Bibliography indexing with `.bib` validation, citation search, Zotero export support, and optional live Zotero API sync
- Lightweight review threads stored inside the project under `.texforge/reviews/`
- ZIP export for the active project and generated PDF download

## Repository Layout

- [app/](./app): Next.js application, API routes, UI, tests, and container image
- [workspace/](./workspace): local mounted projects root used during development
- [ROADMAP.md](./ROADMAP.md): implementation roadmap and future work

The main TeXForge repository now ignores the contents of `workspace/` so local test projects are not committed accidentally.

## Quick Start

Run the development stack:

```bash
docker compose up --build
```

Open `http://localhost:3000`.

The app mounts the local [workspace/](./workspace) directory into the container as `/workspace`.

## Health And Validation

TeXForge exposes a basic runtime health endpoint at `/api/health`.

It verifies:

- the mounted workspace directory is reachable
- `git` is available
- `latexmk` is available
- `biber` is available

## Development Commands

From [app/](./app):

```bash
npm ci
npm run lint -- .
npm test
npm run build
```

## Container Modes

The Dockerfile now exposes separate targets:

- `dev`: used by `docker compose up` for live development
- `prod`: production-oriented image that builds the app and serves it with `next start`

## Notes For First Release

TeXForge is still an alpha. The architecture is in place, but there is still room to improve:

- contributor documentation
- conflict-resolution UX for collaboration-heavy Git flows
- broader regression coverage for integrated UI behavior
- image size and TeX Live dependency trimming

## Roadmap

The implementation roadmap lives in [ROADMAP.md](./ROADMAP.md).
