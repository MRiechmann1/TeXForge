import { describe, expect, test, vi } from "vitest";

import { runDocumentLifecycleFlow } from "@/features/workspace/workspace-regression-flows";

describe("workspace regression flows", () => {
  test("save-triggered compile saves the active file, compiles, and refreshes artifacts", async () => {
    const events: string[] = [];
    const saveFileSession = vi.fn(async () => {
      events.push("save-active");
      return true;
    });
    const saveDirtyOpenFiles = vi.fn(async (excludedPaths?: string[]) => {
      events.push(`save-dirty:${excludedPaths?.join(",") ?? ""}`);
      return true;
    });
    const performCompile = vi.fn(async () => {
      events.push("compile");
      return { ok: true };
    });
    const refreshArtifacts = vi.fn(async () => {
      events.push("refresh");
    });

    const result = await runDocumentLifecycleFlow({
      activeFileSave: {
        filePath: "main.tex",
        value: "Updated",
      },
      applyCompileResponse: () => {
        events.push("apply-response");
      },
      compileState: "idle",
      onCompileStateChange: (state) => {
        events.push(`compile-state:${state}`);
      },
      onDiagnosticsReset: () => {
        events.push("diagnostics-reset");
      },
      onLifecycleChange: (_phase, _source, label) => {
        events.push(`lifecycle:${label}`);
      },
      onLogChange: (message) => {
        events.push(`log:${message}`);
      },
      performCompile,
      refreshArtifacts,
      saveDirtyOpenFiles,
      saveFileSession,
      source: "save",
      willSaveOtherDirtyFiles: true,
    });

    expect(result).toEqual({ cancelled: false, ok: true, skipped: false });
    expect(events).toEqual([
      "compile-state:running",
      "diagnostics-reset",
      "lifecycle:Saving",
      "log:Compiling project...",
      "save-active",
      "save-dirty:main.tex",
      "lifecycle:Compiling",
      "compile",
      "apply-response",
      "lifecycle:Refreshing",
      "refresh",
      "lifecycle:Compiled",
    ]);
  });

  test("failed save prevents compile from running", async () => {
    const performCompile = vi.fn(async () => ({ ok: true }));
    const refreshArtifacts = vi.fn(async () => {});

    const result = await runDocumentLifecycleFlow({
      activeFileSave: {
        filePath: "main.tex",
        value: "Updated",
      },
      applyCompileResponse: () => undefined,
      compileState: "idle",
      onCompileStateChange: () => undefined,
      onDiagnosticsReset: () => undefined,
      onLifecycleChange: () => undefined,
      onLogChange: () => undefined,
      performCompile,
      refreshArtifacts,
      saveDirtyOpenFiles: async () => true,
      saveFileSession: async () => false,
      source: "save",
      willSaveOtherDirtyFiles: false,
    });

    expect(result).toEqual({ cancelled: false, ok: false, skipped: false });
    expect(performCompile).not.toHaveBeenCalled();
    expect(refreshArtifacts).not.toHaveBeenCalled();
  });

  test("compile failure still refreshes integrated artifacts before reporting failure", async () => {
    const events: string[] = [];

    const result = await runDocumentLifecycleFlow({
      applyCompileResponse: () => {
        events.push("apply-response");
      },
      compileState: "idle",
      onCompileStateChange: () => undefined,
      onDiagnosticsReset: () => undefined,
      onLifecycleChange: (_phase, _source, label) => {
        events.push(label);
      },
      onLogChange: () => undefined,
      performCompile: async () => ({ ok: false }),
      refreshArtifacts: async () => {
        events.push("refresh");
      },
      saveDirtyOpenFiles: async () => true,
      saveFileSession: async () => true,
      source: "manual-compile",
      willSaveOtherDirtyFiles: false,
    });

    expect(result).toEqual({ cancelled: false, ok: false, skipped: false });
    expect(events).toEqual([
      "Compiling",
      "Compiling",
      "apply-response",
      "Refreshing",
      "refresh",
      "Failed",
    ]);
  });
});
