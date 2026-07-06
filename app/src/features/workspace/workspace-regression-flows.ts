import type { DocumentLifecycleSource } from "@/features/workspace/workspace-core";

type CompileState = "error" | "idle" | "running" | "success";
type LifecyclePhase = "compiling" | "error" | "ready" | "refreshing" | "saving";

export type CompileLifecycleResponse = {
  cancelled?: boolean;
  ok?: boolean;
};

export async function runDocumentLifecycleFlow<TResponse extends CompileLifecycleResponse>(options: {
  activeFileSave?: {
    filePath: string;
    value: string;
  };
  applyCompileResponse: (response: TResponse) => Promise<void> | void;
  compileState: CompileState;
  onCompileStateChange: (state: CompileState) => void;
  onDiagnosticsReset: () => void;
  onLifecycleChange: (
    phase: LifecyclePhase,
    source: DocumentLifecycleSource,
    label: string
  ) => void;
  onLogChange: (message: string) => void;
  performCompile: () => Promise<TResponse>;
  refreshArtifacts: () => Promise<void>;
  saveDirtyOpenFiles: (excludedPaths?: string[]) => Promise<boolean>;
  saveFileSession: (filePath: string, value: string) => Promise<boolean>;
  source: DocumentLifecycleSource;
  willSaveOtherDirtyFiles: boolean;
}) {
  if (options.compileState === "running") {
    return { cancelled: false, ok: false, skipped: true as const };
  }

  const willSaveActiveFile = Boolean(options.activeFileSave);
  options.onCompileStateChange("running");
  options.onDiagnosticsReset();
  options.onLifecycleChange(
    willSaveActiveFile || options.willSaveOtherDirtyFiles ? "saving" : "compiling",
    options.source,
    willSaveActiveFile || options.willSaveOtherDirtyFiles ? "Saving" : "Compiling"
  );
  options.onLogChange("Compiling project...");

  if (options.activeFileSave) {
    const savedActiveFile = await options.saveFileSession(
      options.activeFileSave.filePath,
      options.activeFileSave.value
    );

    if (!savedActiveFile) {
      options.onCompileStateChange("error");
      options.onLifecycleChange("error", options.source, "Save failed");
      return { cancelled: false, ok: false, skipped: false as const };
    }
  }

  const savedAllDirtyFiles = await options.saveDirtyOpenFiles(
    options.activeFileSave ? [options.activeFileSave.filePath] : []
  );

  if (!savedAllDirtyFiles) {
    options.onCompileStateChange("error");
    options.onLifecycleChange("error", options.source, "Save failed");
    return { cancelled: false, ok: false, skipped: false as const };
  }

  try {
    options.onLifecycleChange("compiling", options.source, "Compiling");
    const response = await options.performCompile();
    const ok = response.ok === true;
    const cancelled = response.cancelled === true;

    await options.applyCompileResponse(response);
    options.onLifecycleChange("refreshing", options.source, "Refreshing");
    await options.refreshArtifacts();
    options.onLifecycleChange(
      ok ? "ready" : "error",
      options.source,
      cancelled ? "Cancelled" : ok ? "Compiled" : "Failed"
    );

    return {
      cancelled,
      ok,
      skipped: false as const,
    };
  } catch (error) {
    options.onCompileStateChange("error");
    options.onLifecycleChange("error", options.source, "Failed");
    options.onLogChange(
      error instanceof Error
        ? error.message
        : "An unknown compile error occurred."
    );
    return { cancelled: false, ok: false, skipped: false as const };
  }
}
