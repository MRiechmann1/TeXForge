# Contributing to TeXForge

Thanks for your interest in contributing to TeXForge!

## Local Development

### Option A: Docker (Recommended)
```bash
docker compose -f docker-compose.dev.yml up --build
```
Open `http://127.0.0.1:3000`.

### Option B: Native Node.js (v22+)
```bash
cd app
npm ci
npm run dev
```
Ensure `git`, `latexmk`, `biber`, and `makeglossaries` are installed on your `PATH` if testing compilation or Git flows natively.

## Quality Checks

Before opening a pull request, run all checks from `app/`:

```bash
npm run typecheck
npm run lint -- .
npm test
npm run build
```

## Architecture Overview

See [docs/architecture-diagrams.md](./docs/architecture-diagrams.md) for the frontend, API route, and server service architecture, and [docs/packaging-executable.md](./docs/packaging-executable.md) for standalone packaging notes.
