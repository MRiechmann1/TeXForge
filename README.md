# TeXForge

TeXForge is a self-hosted, browser-based LaTeX development environment that aims to combine the editing ergonomics of Overleaf with the workflow power of VS Code.

The current codebase is an early alpha focused on the core local loop:

- Browse project files inside a mounted workspace
- Edit LaTeX sources in Monaco
- Compile with `latexmk`
- Preview the generated PDF in-browser
- Inspect compiler output without leaving the app

## Current Shape

Today the project is strongest as a vertical slice, not yet as a full platform:

- The app shell is in place and now presents a clearer product identity
- The file API can read, write, and list workspace files
- The compile route runs `latexmk` against `main.tex`
- The preview route serves the generated PDF
- Docker Compose already mounts the workspace and starts the app in one command

What is still missing is the deeper workflow layer that makes the product match the vision: Git workflows, bibliography workflows, richer PDF interactions, and a real command surface beyond a thin demo.

## Local Development

Run the app with Docker:

```bash
docker compose up
```

The web app is exposed on `http://localhost:3000`.

## Product Direction

TeXForge is optimized for individual researchers, students, and technical writers who want:

- Local-first project ownership
- Browser convenience without cloud lock-in
- Git as a first-class feature
- Smooth bibliography management with Zotero and Better BibTeX
- Fast compile and preview feedback loops

## Next Steps

The implementation roadmap lives in [ROADMAP.md](./ROADMAP.md).
