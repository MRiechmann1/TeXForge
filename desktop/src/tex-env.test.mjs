import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "fs";
import os from "os";
import path from "path";

import {
  buildEnrichedEnv,
  buildTexLiveFullProfile,
  findExecutableInDirs,
  getFullTexInstallDescriptor,
  getManagedTexLiveRoot,
} from "./tex-env.mjs";

test("buildEnrichedEnv prepends extra directories and deduplicates PATH", () => {
  const { pathValue } = buildEnrichedEnv(
    { Path: "C:\\Windows\\System32;C:\\texlive\\2026\\bin\\windows" },
    ["C:\\texlive\\2026\\bin\\windows", "C:\\Custom\\TeX"],
    "win32"
  );

  assert.equal(
    pathValue,
    "C:\\texlive\\2026\\bin\\windows;C:\\Custom\\TeX;C:\\Windows\\System32"
  );
});

test("buildTexLiveFullProfile configures scheme-full with forward slashes", () => {
  const profile = buildTexLiveFullProfile(
    "C:\\Users\\demo\\AppData\\Local\\TeXForge\\texlive",
    "C:\\Users\\demo"
  );

  assert.match(profile, /^selected_scheme scheme-full/m);
  assert.match(
    profile,
    /^TEXDIR C:\/Users\/demo\/AppData\/Local\/TeXForge\/texlive$/m
  );
  assert.match(profile, /^instopt_adjustpath 0$/m);
});

test("findExecutableInDirs locates Windows and POSIX binaries", () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "texforge-env-test-"));
  try {
    const winBin = path.join(tmpDir, "win");
    mkdirSync(winBin);
    writeFileSync(path.join(winBin, "latexmk.exe"), "");

    const foundWin = findExecutableInDirs("latexmk", [winBin], "win32");
    assert.equal(foundWin?.binDir, winBin);

    const macBin = path.join(tmpDir, "mac");
    mkdirSync(macBin);
    writeFileSync(path.join(macBin, "latexmk"), "");

    const foundMac = findExecutableInDirs("latexmk", [macBin], "darwin");
    assert.equal(foundMac?.binDir, macBin);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("getFullTexInstallDescriptor targets full TeX Live on Windows and MacTeX on macOS", () => {
  const win = getFullTexInstallDescriptor("win32", { LOCALAPPDATA: "C:\\Local" }, "C:\\Users\\u");
  assert.match(win.distributionName, /Full TeX Live/i);
  assert.match(win.downloadUrl, /install-tl-windows\.exe$/);

  const mac = getFullTexInstallDescriptor("darwin", {}, "/Users/u");
  assert.match(mac.distributionName, /Full MacTeX/i);
  assert.match(mac.downloadUrl, /MacTeX\.pkg$/);
  assert.equal(getManagedTexLiveRoot("darwin", {}, "/Users/u"), "/Library/TeX/texbin");
});
