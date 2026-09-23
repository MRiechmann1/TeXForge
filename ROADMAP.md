# TeXForge Roadmap

## Product Assessment

The current repository already proves the most important architectural bet: a browser UI can drive a local LaTeX workspace through Next.js route handlers and native CLI tools.

What it does well now:

- End-to-end edit, compile, preview loop
- Simple Dockerized setup
- Clear separation between UI and backend routes
- A practical starting point for a local-first workflow

What it lacks right now:

- No persistent app state model for files, builds, Git, and settings
- No repository introspection or Git actions
- No bibliography index or citation workflow
- No proper PDF engine beyond an iframe
- No project discovery, multi-file navigation, or compile target selection
- No hardening around security, path access, and process orchestration

## Recommended Delivery Phases

### 1. Foundation Hardening

Goal: turn the demo into a stable local alpha.

Steps:

1. Introduce a shared client-side workspace store for files, compile status, logs, and UI panels.
2. Expand the file API to support directory creation, rename, delete, and multi-file navigation.
3. Add route-level validation and explicit error handling for all filesystem and process actions.
4. Define a project config file such as `texforge.json` for main entrypoint, bibliography sources, and build settings.
5. Add integration tests around file read/write, compile success, and compile failure cases.

### 2. Workspace Manager

Goal: make project navigation feel like an actual editor.

Steps:

1. Build a real file tree with folders, expansion state, and inline actions.
2. Add tabs for open files and preserve editor state per file.
3. Support search across files and fuzzy file-open behavior.
4. Add recent projects and workspace switching.
5. Persist panel sizes and UI preferences locally.

### 3. Compilation Engine

Goal: make builds reliable, fast, and inspectable.

Steps:

1. Move compile execution into a dedicated service layer instead of a thin route handler.
2. Support configurable root files instead of assuming `main.tex`.
3. Parse `latexmk` output into structured diagnostics with file and line references.
4. Add cancel, retry, auto-compile, and debounce behavior.
5. Surface warnings, errors, and unresolved references directly in the editor UI.

### 4. PDF Engine

Goal: replace the passive preview with a true document panel.

Steps:

1. Replace the iframe with a PDF.js viewer component.
2. Add zoom, page navigation, search, and fit controls.
3. Store preview state between recompiles.
4. Implement SyncTeX for source-to-preview and preview-to-source jumps.
5. Add click-to-error navigation from diagnostics into both source and preview.

### 5. Git Engine

Goal: make Git a core workflow instead of an external tool.

Steps:

1. Detect whether the workspace is a Git repository and surface status immediately.
2. Implement status, staged changes, unstaged changes, and branch metadata.
3. Add commit, discard, stage, unstage, and checkout actions.
4. Build a diff viewer for text files.
5. Add pull, push, fetch, history, and branch switching with safe confirmations.

### 6. Bibliography Engine

Goal: make citation workflows feel native.

Steps:

1. Detect `.bib` files and index entries into a searchable cache.
2. Add citation search in the command palette.
3. Insert citation keys into the active editor at the cursor.
4. Validate missing or duplicate keys and malformed bibliography entries.
5. Add Better BibTeX export watching and optional Zotero API integration later.

### 7. Command Palette

Goal: centralize actions so the UI stays clean while remaining powerful.

Steps:

1. Expand the current palette into searchable commands and project actions.
2. Add file-open, compile, Git, citation, and navigation commands.
3. Support keyboard-first execution and ranked fuzzy results.
4. Group commands by context such as editor, preview, Git, and bibliography.
5. Add extension points so future features can register commands cleanly.

### 8. Multi-Project Workspace Flow

Goal: let TeXForge manage many local projects inside one mounted projects root while keeping one active project open at a time.

Steps:

1. Formalize the distinction between mounted projects root, discovered projects, and active workspace in the server and client types.
2. Add project creation APIs for empty projects and starter templates such as article, report, and beamer.
3. Add project import and registration flows for existing folders already present inside the mounted root.
4. Expand workspace discovery to support richer metadata such as last opened time, detected Git repo, bibliography sources, and entry file health.
5. Build a dedicated project switcher view with create, open, rename, and archive actions.
6. Add startup behavior that reopens the last active project and falls back to a project picker when no valid project exists.
7. Add safe project deletion and archive flows with explicit confirmation and filesystem guards.
8. Add docs and Compose examples for changing the mounted projects root on the host machine.

### 9. Zotero Integration

Goal: turn bibliography management into a first-class research workflow instead of a plain `.bib` file attachment.

Steps:

1. Add a Zotero settings flow for Better BibTeX export paths, library labels, and optional API credentials.
2. Watch configured Better BibTeX exports for changes and refresh the in-app bibliography index automatically.
3. Extend citation search with richer Zotero metadata such as creators, year, publication, tags, and collections.
4. Add citation detail actions such as copy key, copy formatted reference, open source file, and reveal linked PDF or attachment metadata where available.
5. Support optional direct Zotero API sync for library discovery, collection browsing, and item refresh without requiring manual export.
6. Add conflict handling and status reporting so TeXForge can explain stale exports, missing files, duplicate keys, and sync failures clearly.

### 10. Infrastructure And Release

Goal: make the project easy to run and contribute to.

Steps:

1. Split Docker images for development and production.
2. Pin TeX Live dependencies more intentionally to control image size.
3. Add health checks and startup validation.
4. Write contributor docs and architecture docs for frontend, routes, and services.
5. Set up CI for linting, type-checking, and route-level tests.

### 11. Stabilization Pass

Goal: turn the current feature set into a coherent, reliable alpha before expanding scope further.

Steps:

1. Refactor the save, compile, refresh, and diagnostics pipeline into one explicit document lifecycle shared by editor, preview, bibliography, console, and Git refresh behavior.
2. Split setup flows from daily work flows across the UI so each major panel defaults to the writing task first and hides secondary configuration behind compact setup sections.
3. Break the large client workspace state into clearer feature boundaries such as workspace data, editor session state, and shell UI state to reduce coupling and future regressions.
4. Make persistence rules explicit for project config, panel preferences, Git identity scope, Zotero credentials, and last-opened project behavior so Docker rebuilds and workspace switches stay predictable.
5. Add high-value regression coverage for the integrated user flows that now define the product, especially save-triggered compile, compile-triggered bibliography refresh, Git identity gating, SyncTeX jumps, and Zotero-to-local bibliography import.

### 12. Collaboration And Review

Goal: add lightweight multi-user collaboration on top of the remote Git workflow while keeping the interface approachable for non-experts.

Steps:

1. Rework the Git tab into a guided sync workspace with plain-language primary actions such as `Get updates`, `Save snapshot`, and `Share changes`, while still exposing the underlying Git branch, remote, and ahead/behind state.
2. Keep advanced Git controls available in compact secondary sections for checkout, remote management, identity, diff inspection, and other power-user tasks without making them the default workflow.
3. Replace the current Output tab with a Review tab that lists comment threads, general project notes, unresolved items, and quick navigation back to the referenced source location.
4. Store review threads as structured repo files under `.texforge/reviews/` so comments, replies, status changes, and authorship travel with the project through Git.
5. Support inline passage comments and general untethered review notes, with thread states such as `open`, `working on`, and `resolved`, plus simple reply actions directly in the review UI.
6. Add guided conflict awareness to the Git workflow by surfacing diverged state early, warning about stale local work, and introducing a lightweight conflict resolution view for common text-based project files.
7. Build anchor re-location for review comments so line-linked notes can survive moderate edits by using both line metadata and nearby text excerpts when reopening a project after changes.

### 13. Settings And UI Cleanup

Goal: declutter the daily writing interface by moving setup, preferences, and secondary explanations into a dedicated settings area while keeping core workflows fast.

Steps:

1. Add a dedicated Settings view for project, editor, preview/compile, bibliography/Zotero, Git, and review preferences.
2. Move persistent setup controls such as Git identity, remote configuration, Zotero library settings, compile target defaults, and UI preferences out of the daily workflow panels where possible.
3. Simplify the Citations tab into search, citation results, issue status, and immediate citation actions, with Zotero setup and preview-count options living in Settings.
4. Simplify the Git tab into branch/status, working-tree changes, commit/sync actions, and conflict alerts, with identity, remote management, history details, and advanced mode moved into Settings or compact secondary sections.
5. Simplify the Review tab into note creation, open-thread triage, replies, status changes, and source navigation, with storage explanations and review preferences moved into Settings.
6. Replace repeated explanatory cards, large badges, and nested panels with compact status rows, action strips, collapsible advanced sections, and consistent empty/error states.
7. Add command palette entries for opening Settings and jumping directly to common settings sections such as Git identity, Zotero, compile target, and editor preferences.

### 14. History And Restore

Goal: turn Git commit history into a safe, understandable time-travel workflow for browsing, comparison, and recovery.

Steps:

1. Add a read-only commit browser that lists project history with author, timestamp, and commit message in plain language.
2. Allow opening a past commit in snapshot mode with file tree browsing, source preview, and clear indicators that the user is not editing the live workspace.
3. Add compare-against-current and compare-between-commits flows for files and project state, starting with readable text diffs and changed-file summaries.
4. Add restore-file-from-history with explicit confirmation and a safety snapshot before overwriting the current working copy.
5. Add restore-project-from-history with strong confirmation language, a safety snapshot, and a clear path back if the restore was not intended.
6. Add guided history actions such as `Browse past version`, `Restore this file`, and `Restore project snapshot` so non-experts can use history without learning raw Git commands.

### 15. Knowledge Export And LLM Handoff

Goal: make TeXForge useful not only for writing LaTeX, but also for handing content cleanly to LLMs and other downstream tools.

Steps:

1. Add plain-text and Markdown export for the active file so users can quickly copy or download content without LaTeX control syntax getting in the way.
2. Add project-level Markdown and plain-text export that combines included files in reading order and preserves section structure where possible.
3. Normalize citations, references, and labels into readable inline placeholders so exported content remains understandable outside the LaTeX toolchain.
4. Add configurable handling for figures, tables, equations, comments, and code blocks, such as preserving them, replacing them with placeholders, or emitting simplified textual summaries.
5. Add an `LLM export` mode for a single file with cleaner formatting, prompt-friendly whitespace, and optional metadata blocks such as title, abstract, and bibliography summary.
6. Add an `LLM export` mode for the whole project that produces a structured bundle, for example overview, chapter order, cleaned content, citation appendix, and optional raw-source appendix.
7. Add quick actions such as `Copy as Markdown`, `Copy as plain text`, and `Export LLM bundle` in the editor, project tools, and command palette.

### 16. Better Autocomplete And QoL Writing Flow

Goal: make day-to-day writing faster and more forgiving through smarter completion, richer insert flows, and small workflow polish.

Steps:

1. Expand LaTeX autocomplete with command-aware suggestions, snippet completions, and environment templates for common structures such as sections, figures, tables, theorems, and equations.
2. Add paired environment support with automatic closing blocks and cursor placement for common LaTeX environments.
3. Add context-aware citation autocomplete inside commands such as `\\cite{...}` using the local bibliography index and Zotero-enriched metadata when available.
4. Add label and reference autocomplete for commands such as `\\label`, `\\ref`, `\\eqref`, and `\\autoref`, backed by indexed labels across the active project.
5. Add `.bib`-aware assistance such as entry templates, field suggestions, and duplicate-key prevention while editing bibliography files.
6. Improve save-and-build QoL with clearer inline status, faster error reveal, and better jump targets from diagnostics, citations, and review items back into source.
7. Add small writing-flow settings such as toggles for word-based suggestions, snippet behavior, auto-insert helpers, and preferred completion strictness so users can tune the editor without losing simplicity.

## Best Next Move

If you want the fastest path from "better-looking demo" to "credible alpha", build these next in order:

1. Shared workspace state and multi-file support
2. Structured compile diagnostics
3. PDF.js-based preview
4. Git status and commit flow
5. Bibliography search and citation insertion
6. support image and pdf preview in files

## Far future plans

1. Export as md
2. load from git repo (online) -> test
3. Check for supporting in merge conflict handling
4. Review comments: start work -> working
5. 

## Errors

1.  reveal in explorer
2.  export -> comments: also store citep and citet
3.  import from llm, plain text, md (marked region and entire file)
4.  Removing text and perssing strg z destroys comment anchors and add comments double

