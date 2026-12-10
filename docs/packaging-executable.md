# Desktop Executables & Release Packaging (Windows, macOS, Linux & Docker)

TeXForge ships in two first-class distributions:

1. **Native Desktop Executables** (`desktop/`): Electron wrapper bundling the Next.js standalone server + offline Monaco editor, generating Windows `.exe` (NSIS installer) & `.zip` (portable), macOS `.dmg` & `.zip` (Apple Silicon + Intel), and Linux `.AppImage` & `.tar.gz`.
2. **Docker Container** (`app/Dockerfile`, `docker-compose.yml`, and `ghcr.io`): Batteries-included production container with full TeX Live preinstalled.

## How the Desktop Executable Works

- **No external Node.js or Docker required**: The packaged Electron app launches `resources/app-bundle/server.js` using Electron's embedded Node runtime (`ELECTRON_RUN_AS_NODE=1`) on `http://127.0.0.1:<free-port>`.
- **Automatic LaTeX detection**: Before starting the server, `desktop/src/tex-env.mjs` scans `PATH` plus standard TeX distribution locations (`C:\texlive\*\bin\windows`, `%LOCALAPPDATA%\TeXForge\texlive\bin\windows`, MiKTeX, `/Library/TeX/texbin`, `/usr/local/texlive/*/bin/*`) and injects the detected TeX `bin` directory into the embedded server's `PATH`.
- **Built-in Full LaTeX Installer**: If no local LaTeX installation (`latexmk` + `pdflatex`) is found, TeXForge opens the **LaTeX Setup** window (`desktop/src/setup.html`) where users can:
  - **Install the full TeX distribution** (Full TeX Live `scheme-full` on Windows/Linux via official CTAN net-installer into user space without admin privileges; Full `MacTeX.pkg` downloaded from CTAN and launched in the native macOS Installer),
  - Pick an existing TeX `bin` folder manually, or
  - Continue into the editor without local compilation.
- **Native Menus & Workspace Picker**: Users can switch `WORKSPACE_DIR` (`File -> Choose Workspace Folder...`) or reopen LaTeX Setup (`TeX -> LaTeX Environment & Full Installer...`) anytime.

## Building Locally

### 1. Build the Next.js standalone app
```bash
cd app
npm ci
npm run build
```

### 2. Build Desktop Executables (`desktop/`)
```bash
cd desktop
npm ci
npm test
```

- **Windows** (`.exe` installer + portable `.zip`):
  ```bash
  npm run dist:win
  ```
- **macOS** (`.dmg` + `.zip` for `arm64` and `x64`):
  ```bash
  npm run dist:mac
  ```
- **Linux** (`.AppImage` + `.tar.gz`):
  ```bash
  npm run dist:linux
  ```

Icons (`.png`, `.ico`, `.icns`) are generated automatically from `assets/texforge-icon.svg` via `desktop/scripts/generate-icons.mjs`. Artifacts are written to `desktop/dist/`.

## Automated GitHub Releases

Pushing a version tag (e.g. `git tag v1.0.0 && git push origin v1.0.0`) or triggering `.github/workflows/release.yml` manually builds and publishes:

- Windows `.exe` + `.zip`
- macOS `arm64` & `x64` `.dmg` + `.zip`
- Linux `.AppImage` + `.tar.gz`
- `SHA256SUMS.txt`
- Docker production image pushed to `ghcr.io/<owner>/texforge`
