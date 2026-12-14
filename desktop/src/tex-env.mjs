import { execFile, execFileSync } from "child_process";
import { existsSync, readdirSync } from "fs";
import os from "os";
import path from "path";

export const CTAN_TEXLIVE_WINDOWS_URL =
  "https://mirror.ctan.org/systems/texlive/tlnet/install-tl-windows.exe";
export const CTAN_MACTEX_PKG_URL =
  "https://mirror.ctan.org/systems/mac/mactex/MacTeX.pkg";
export const CTAN_TEXLIVE_UNIX_URL =
  "https://mirror.ctan.org/systems/texlive/tlnet/install-tl-unx.tar.gz";

function readYearSubdirectoriesDesc(baseDir) {
  if (!existsSync(baseDir)) {
    return [];
  }

  try {
    return readdirSync(baseDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^\d{4}$/.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => Number(b) - Number(a));
  } catch {
    return [];
  }
}

export function getManagedTexLiveRoot(
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir()
) {
  if (platform === "win32") {
    const localAppData =
      env.LOCALAPPDATA || path.join(homeDir, "AppData", "Local");
    return path.join(localAppData, "TeXForge", "texlive");
  }

  if (platform === "darwin") {
    return "/Library/TeX/texbin";
  }

  return path.join(homeDir, ".local", "share", "texforge", "texlive");
}

export function discoverTexBinCandidates({
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir(),
  customTexBinDir = null,
} = {}) {
  const candidates = [];

  if (customTexBinDir) {
    candidates.push(customTexBinDir);
  }

  if (platform === "win32") {
    const managedRoot = getManagedTexLiveRoot(platform, env, homeDir);
    candidates.push(
      path.join(managedRoot, "bin", "windows"),
      path.join(managedRoot, "bin", "win32")
    );

    const localAppData =
      env.LOCALAPPDATA || path.join(homeDir, "AppData", "Local");
    const programFiles = env.ProgramFiles || "C:\\Program Files";

    for (const root of ["C:\\texlive", path.join(localAppData, "texlive")]) {
      for (const year of readYearSubdirectoriesDesc(root)) {
        candidates.push(
          path.join(root, year, "bin", "windows"),
          path.join(root, year, "bin", "win32")
        );
      }
    }

    candidates.push(
      path.join(programFiles, "MiKTeX", "miktex", "bin", "x64"),
      path.join(localAppData, "Programs", "MiKTeX", "miktex", "bin", "x64"),
      path.join(programFiles, "Git", "cmd"),
      path.join(programFiles, "Git", "bin")
    );
  } else if (platform === "darwin") {
    candidates.push("/Library/TeX/texbin");

    for (const year of readYearSubdirectoriesDesc("/usr/local/texlive")) {
      candidates.push(
        path.join("/usr/local/texlive", year, "bin", "universal-darwin"),
        path.join("/usr/local/texlive", year, "bin", "arm64-darwin"),
        path.join("/usr/local/texlive", year, "bin", "x86_64-darwin")
      );
    }

    candidates.push("/opt/homebrew/bin", "/usr/local/bin");
  } else {
    const managedRoot = getManagedTexLiveRoot(platform, env, homeDir);
    candidates.push(
      path.join(managedRoot, "bin", "x86_64-linux"),
      path.join(managedRoot, "bin", "aarch64-linux")
    );

    for (const year of readYearSubdirectoriesDesc("/usr/local/texlive")) {
      candidates.push(
        path.join("/usr/local/texlive", year, "bin", "x86_64-linux"),
        path.join("/usr/local/texlive", year, "bin", "aarch64-linux")
      );
    }

    candidates.push("/usr/local/bin", "/usr/bin");
  }

  const seen = new Set();
  const uniqueExisting = [];

  for (const dir of candidates) {
    if (!dir) {
      continue;
    }

    const key = platform === "win32" ? dir.toLowerCase() : dir;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    if (existsSync(dir)) {
      uniqueExisting.push(dir);
    }
  }

  return uniqueExisting;
}

export function buildEnrichedEnv(
  baseEnv = process.env,
  extraDirs = [],
  platform = process.platform
) {
  const delimiter = platform === "win32" ? ";" : ":";
  const pathKey =
    platform === "win32"
      ? Object.keys(baseEnv).find((key) => key.toLowerCase() === "path") || "Path"
      : "PATH";
  const currentEntries = (baseEnv[pathKey] || "")
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);

  const merged = [];
  const seen = new Set();

  for (const entry of [...extraDirs, ...currentEntries]) {
    const key = platform === "win32" ? entry.toLowerCase() : entry;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(entry);
  }

  const nextPath = merged.join(delimiter);
  const nextEnv = { ...baseEnv, [pathKey]: nextPath };

  if (platform === "win32" && pathKey !== "PATH") {
    nextEnv.PATH = nextPath;
  }

  return {
    env: nextEnv,
    pathValue: nextPath,
  };
}

export function findExecutableInDirs(
  binaryName,
  dirs,
  platform = process.platform
) {
  const names =
    platform === "win32"
      ? [`${binaryName}.exe`, `${binaryName}.cmd`, `${binaryName}.bat`, binaryName]
      : [binaryName];

  for (const dir of dirs) {
    for (const fileName of names) {
      const fullPath = path.join(dir, fileName);
      if (existsSync(fullPath)) {
        return { binDir: dir, executablePath: fullPath };
      }
    }
  }

  return null;
}

const TOOL_CHECKS = [
  { name: "latexmk", args: ["-v"], strictExitZero: true, required: true },
  { name: "pdflatex", args: ["--version"], strictExitZero: true, required: true },
  { name: "biber", args: ["--version"], strictExitZero: true, required: true },
  {
    name: "makeglossaries",
    args: ["--version"],
    strictExitZero: false,
    required: false,
  },
  { name: "xelatex", args: ["--version"], strictExitZero: true, required: false },
  { name: "lualatex", args: ["--version"], strictExitZero: true, required: false },
  { name: "synctex", args: ["help"], strictExitZero: false, required: false },
  { name: "git", args: ["--version"], strictExitZero: true, required: false },
];

function checkCommand(command, args, env, strictExitZero = false) {
  try {
    execFileSync(command, args, {
      env,
      stdio: "ignore",
      timeout: 12000,
      windowsHide: true,
    });
    return true;
  } catch (error) {
    if (strictExitZero) {
      return false;
    }

    return typeof error?.status === "number";
  }
}

function checkCommandAsync(command, args, env, strictExitZero = false) {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      {
        env,
        timeout: 12000,
        windowsHide: true,
      },
      (error) => {
        if (!error) {
          resolve(true);
          return;
        }
        if (strictExitZero) {
          resolve(false);
          return;
        }
        resolve(typeof error.code === "number");
      }
    );
  });
}

export function buildTexLiveFullProfile(installRoot, homeDir = os.homedir()) {
  const normalize = (targetPath) => targetPath.replace(/\\/g, "/");
  const root = normalize(installRoot);
  const home = normalize(homeDir);

  return [
    "selected_scheme scheme-full",
    `TEXDIR ${root}`,
    `TEXMFLOCAL ${root}/texmf-local`,
    `TEXMFSYSVAR ${root}/texmf-var`,
    `TEXMFSYSCONFIG ${root}/texmf-config`,
    `TEXMFHOME ${home}/texmf`,
    `TEXMFVAR ${home}/.texlive/texmf-var`,
    `TEXMFCONFIG ${home}/.texlive/texmf-config`,
    "instopt_adjustpath 0",
    "instopt_adjustrepo 1",
    "instopt_letter 0",
    "instopt_portable 0",
    "instopt_write18_restricted 1",
    "tlpdbopt_autobackup 0",
    "tlpdbopt_create_formats 1",
    "tlpdbopt_desktop_integration 0",
    "tlpdbopt_file_assocs 0",
    "tlpdbopt_generate_updmap 0",
    "tlpdbopt_install_docfiles 0",
    "tlpdbopt_install_srcfiles 0",
    "tlpdbopt_post_code 1",
    "",
  ].join("\n");
}

export function getFullTexInstallDescriptor(
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir()
) {
  if (platform === "win32") {
    const targetDir = getManagedTexLiveRoot(platform, env, homeDir);
    return {
      distributionName: "Full TeX Live (scheme-full)",
      downloadUrl: CTAN_TEXLIVE_WINDOWS_URL,
      estimatedSize: "~5 GB",
      notes: `Installs complete TeX Live (pdfLaTeX, XeLaTeX, LuaLaTeX, Biber, Glossaries, German/English & all CTAN packages) into ${targetDir} without requiring administrator privileges.`,
      platform,
      targetDir,
    };
  }

  if (platform === "darwin") {
    return {
      distributionName: "Full MacTeX (MacTeX.pkg)",
      downloadUrl: CTAN_MACTEX_PKG_URL,
      estimatedSize: "~5.5 GB",
      notes:
        "Downloads the official signed MacTeX.pkg from CTAN and launches the macOS Installer so all LaTeX engines, Biber, Glossaries, and CTAN packages are installed into /Library/TeX/texbin.",
      platform,
      targetDir: "/Library/TeX/texbin",
    };
  }

  const targetDir = getManagedTexLiveRoot(platform, env, homeDir);
  return {
    distributionName: "Full TeX Live (scheme-full)",
    downloadUrl: CTAN_TEXLIVE_UNIX_URL,
    estimatedSize: "~5 GB",
    notes: `Installs complete TeX Live via official CTAN net-installer into ${targetDir} (no root required).`,
    platform,
    targetDir,
  };
}

function buildBaseEnvironment({
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir(),
  customTexBinDir = null,
} = {}) {
  const discoveredDirs = discoverTexBinCandidates({
    platform,
    env,
    homeDir,
    customTexBinDir,
  });
  const { env: enrichedEnv, pathValue } = buildEnrichedEnv(
    env,
    discoveredDirs,
    platform
  );
  const delimiter = platform === "win32" ? ";" : ":";
  const allSearchDirs = pathValue.split(delimiter).filter(Boolean);

  const latexmkLocation = findExecutableInDirs("latexmk", allSearchDirs, platform);
  const pdflatexLocation = findExecutableInDirs(
    "pdflatex",
    allSearchDirs,
    platform
  );

  return {
    allSearchDirs,
    customTexBinDir,
    detectedTexBin: latexmkLocation?.binDir ?? pdflatexLocation?.binDir ?? null,
    discoveredDirs,
    enrichedEnv,
    enrichedPath: pathValue,
    installInfo: getFullTexInstallDescriptor(platform, env, homeDir),
    latexmkLocation,
    pdflatexLocation,
    platform,
  };
}

function finalizeEnvironmentReport(base, tools) {
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool.ok]));
  const texReady = Boolean(byName.latexmk && byName.pdflatex);
  const fullReady = Boolean(
    byName.latexmk &&
      byName.pdflatex &&
      byName.biber &&
      byName.xelatex &&
      byName.lualatex
  );

  return {
    customTexBinDir: base.customTexBinDir,
    detectedTexBin: base.detectedTexBin,
    discoveredDirs: base.discoveredDirs,
    enrichedEnv: base.enrichedEnv,
    enrichedPath: base.enrichedPath,
    fullReady,
    installInfo: base.installInfo,
    platform: base.platform,
    texReady,
    tools,
  };
}

/**
 * Fast filesystem-only startup check (~2-5 ms) that avoids spawning TeX/Perl
 * binaries during desktop launch.
 */
export function quickDetectEnvironment(options = {}) {
  const base = buildBaseEnvironment(options);
  const texReady = Boolean(base.latexmkLocation && base.pdflatexLocation);

  return {
    customTexBinDir: base.customTexBinDir,
    detectedTexBin: base.detectedTexBin,
    discoveredDirs: base.discoveredDirs,
    enrichedEnv: base.enrichedEnv,
    enrichedPath: base.enrichedPath,
    installInfo: base.installInfo,
    platform: base.platform,
    texReady,
  };
}

export function detectEnvironment(options = {}) {
  const base = buildBaseEnvironment(options);
  const tools = TOOL_CHECKS.map((tool) => {
    const location = findExecutableInDirs(
      tool.name,
      base.allSearchDirs,
      base.platform
    );
    return {
      name: tool.name,
      ok: location
        ? checkCommand(
            location.executablePath,
            tool.args,
            base.enrichedEnv,
            tool.strictExitZero
          )
        : false,
      required: tool.required,
    };
  });

  return finalizeEnvironmentReport(base, tools);
}

export async function detectEnvironmentAsync(options = {}) {
  const base = buildBaseEnvironment(options);
  const tools = await Promise.all(
    TOOL_CHECKS.map(async (tool) => {
      const location = findExecutableInDirs(
        tool.name,
        base.allSearchDirs,
        base.platform
      );
      const ok = location
        ? await checkCommandAsync(
            location.executablePath,
            tool.args,
            base.enrichedEnv,
            tool.strictExitZero
          )
        : false;
      return {
        name: tool.name,
        ok,
        required: tool.required,
      };
    })
  );

  return finalizeEnvironmentReport(base, tools);
}
