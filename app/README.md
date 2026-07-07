# TeXForge App

This directory contains the Next.js application that powers TeXForge.

## Commands

```bash
npm ci
npm run dev
npm run lint -- .
npm test
npm run build
npm run start
```

## Key Areas

- `src/app/api/`: route handlers for workspace, compile, PDF, Git, bibliography, Zotero, export, and health flows
- `src/components/`: shell UI, editor, sidebar, preview, console, and project switcher
- `src/features/workspace/`: client-side workspace state, persistence, dialogs, and interaction flows
- `src/lib/server/`: filesystem, compile, bibliography, Git, SyncTeX, export, and workspace services
- `src/test/`: shared test helpers for route-level integration tests

For product-level setup and roadmap details, see the repository root [README.md](../README.md) and [ROADMAP.md](../ROADMAP.md).
