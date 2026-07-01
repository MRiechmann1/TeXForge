"use client";

import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import MonacoEditor from "@monaco-editor/react";
import type * as MonacoNamespace from "monaco-editor";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import type { CompileDiagnostic } from "@/lib/workspace/types";

type MonacoEditorInstance = Parameters<
  NonNullable<ComponentProps<typeof MonacoEditor>["onMount"]>
>[0];
type MonacoInstance = typeof MonacoNamespace;

function normalizeModelPath(modelPath: string) {
  return modelPath.replace(/^\/+/, "");
}

function buildMarkerMessage(diagnostic: CompileDiagnostic) {
  return diagnostic.source === "latex"
    ? diagnostic.message
    : `${diagnostic.source}: ${diagnostic.message}`;
}

export default function Editor() {
  const {
    activeFile,
    content,
    diagnostics,
    dirtyOpenFiles,
    files,
    isDirty,
    isLoading,
    isSaving,
    lastSavedLabel,
    openFiles,
    ui: { editorJumpTarget, pendingCitationInsert },
    actions: {
      clearPendingCitationInsert,
      clearEditorJumpTarget,
      closeActiveFile,
      openFile,
      revealSourceInPreview,
      saveActiveFile,
      setContent,
    },
  } = useWorkspace();
  const editorRef = useRef<MonacoEditorInstance | null>(null);
  const [monaco, setMonaco] = useState<MonacoInstance | null>(null);
  const [cursorPosition, setCursorPosition] = useState({ column: 1, line: 1 });

  const openTabs = openFiles.map((path) => {
    const matchingFile = files.find((file) => file.path === path);

    return {
      name: matchingFile?.name ?? path.split("/").at(-1) ?? path,
      path,
    };
  });

  const hasActiveFile = activeFile.length > 0;
  const diagnosticsByPath = useMemo(() => {
    const nextValue = new Map<string, CompileDiagnostic[]>();

    diagnostics.forEach((diagnostic) => {
      if (!diagnostic.path) {
        return;
      }

      const existingValue = nextValue.get(diagnostic.path) ?? [];
      existingValue.push(diagnostic);
      nextValue.set(diagnostic.path, existingValue);
    });

    return nextValue;
  }, [diagnostics]);
  const activeFileDiagnostics = diagnosticsByPath.get(activeFile) ?? [];
  const activeFileErrorCount = activeFileDiagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  ).length;
  const activeFileWarningCount =
    activeFileDiagnostics.length - activeFileErrorCount;

  useEffect(() => {
    if (
      !editorRef.current ||
      !editorJumpTarget ||
      editorJumpTarget.path !== activeFile
    ) {
      return;
    }

    editorRef.current.focus();
    editorRef.current.setSelection({
      endColumn: editorJumpTarget.endColumn,
      endLineNumber: editorJumpTarget.line,
      startColumn: editorJumpTarget.column,
      startLineNumber: editorJumpTarget.line,
    });
    editorRef.current.revealLineInCenter(editorJumpTarget.line);
    clearEditorJumpTarget();
  }, [activeFile, clearEditorJumpTarget, editorJumpTarget]);

  useEffect(() => {
    if (!editorRef.current || !pendingCitationInsert) {
      return;
    }

    const editor = editorRef.current;
    const selection = editor.getSelection();
    const position = editor.getPosition();

    if (!selection && !position) {
      return;
    }

    const range =
      selection ??
      {
        endColumn: position?.column ?? 1,
        endLineNumber: position?.lineNumber ?? 1,
        startColumn: position?.column ?? 1,
        startLineNumber: position?.lineNumber ?? 1,
      };

    editor.focus();
    editor.executeEdits("texforge-citation", [
      {
        forceMoveMarkers: true,
        range,
        text: `\\cite{${pendingCitationInsert.citationKey}}`,
      },
    ]);
    clearPendingCitationInsert(pendingCitationInsert.id);
  }, [clearPendingCitationInsert, pendingCitationInsert]);

  useEffect(() => {
    if (!monaco) {
      return;
    }

    const diagnosticsOwner = "texforge-compile";
    const diagnosticsMap = new Map<string, CompileDiagnostic[]>();

    diagnostics.forEach((diagnostic) => {
      if (!diagnostic.path || diagnostic.line === null) {
        return;
      }

      const existingValue = diagnosticsMap.get(diagnostic.path) ?? [];
      existingValue.push(diagnostic);
      diagnosticsMap.set(diagnostic.path, existingValue);
    });

    monaco.editor.getModels().forEach((model) => {
      const modelPath = normalizeModelPath(model.uri.path);
      const markers =
        diagnosticsMap.get(modelPath)?.map((diagnostic) => ({
          endColumn: 999,
          endLineNumber: diagnostic.line ?? 1,
          message: buildMarkerMessage(diagnostic),
          severity:
            diagnostic.severity === "error"
              ? monaco.MarkerSeverity.Error
              : monaco.MarkerSeverity.Warning,
          startColumn: 1,
          startLineNumber: diagnostic.line ?? 1,
        })) ?? [];

      monaco.editor.setModelMarkers(model, diagnosticsOwner, markers);
    });
  }, [diagnostics, monaco]);

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-panel)] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <div className="shrink-0 border-b border-[var(--tf-border)] bg-[rgba(255,255,255,0.015)]">
        <div className="flex items-center gap-2 px-2 py-1.5">
          <div className="flex min-w-0 flex-1 gap-1 overflow-auto">
            {openTabs.map((file) => {
              const active = file.path === activeFile;
              const dirty = dirtyOpenFiles.includes(file.path);

              return (
                <div
                  key={file.path}
                  className={`flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 transition ${
                    active
                      ? "bg-white/[0.07] text-[var(--tf-text)]"
                      : "text-[var(--tf-text-muted)] hover:bg-white/[0.04] hover:text-[var(--tf-text)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void openFile(file.path)}
                    className="flex items-center gap-1.5 text-[13px] font-medium"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        dirty ? "bg-[var(--tf-accent)]" : "bg-[var(--tf-border)]"
                      }`}
                    />
                    {file.name}
                  </button>
                  {openTabs.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => void closeActiveFile(file.path)}
                      className="flex h-4 w-4 items-center justify-center rounded text-[9px] text-[var(--tf-text-muted)] transition hover:bg-white/[0.07] hover:text-[var(--tf-text)]"
                    >
                      x
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() =>
                void revealSourceInPreview({
                  column: cursorPosition.column,
                  line: cursorPosition.line,
                  path: activeFile,
                })
              }
              disabled={!hasActiveFile || isLoading}
              className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
            >
              Reveal
            </button>
            <button
              type="button"
              onClick={() => void saveActiveFile()}
              disabled={!hasActiveFile || isLoading}
              className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
            >
              {isSaving ? "Saving..." : isDirty ? "Save" : "Synced"}
            </button>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-white/[0.04] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--tf-text-muted)]">
          <span>{isDirty ? "Modified" : "Saved"}</span>
          <span>{dirtyOpenFiles.length} unsaved</span>
          <span className={activeFileErrorCount > 0 ? "text-[#f1a29d]" : ""}>
            {activeFileErrorCount} error{activeFileErrorCount === 1 ? "" : "s"}
          </span>
          <span className={activeFileWarningCount > 0 ? "text-[#f3bf80]" : ""}>
            {activeFileWarningCount} warning{activeFileWarningCount === 1 ? "" : "s"}
          </span>
          <span className="truncate">Saved {lastSavedLabel}</span>
        </div>
      </div>

      <div className="min-h-0 flex-1 bg-[#17191d]">
        {hasActiveFile ? (
          <MonacoEditor
            height="100%"
            language="latex"
            path={activeFile}
            saveViewState
            beforeMount={(monaco) => {
              monaco.editor.defineTheme("texforge-nocturne", {
                base: "vs-dark",
                inherit: true,
                rules: [
                  { token: "comment", foreground: "7D8693" },
                  { token: "keyword", foreground: "E7913A" },
                  { token: "string", foreground: "D7E5B3" },
                ],
                colors: {
                  "editor.background": "#17191d",
                  "editor.lineHighlightBackground": "#21252d",
                  "editorLineNumber.foreground": "#5B6470",
                  "editorLineNumber.activeForeground": "#E5E7EB",
                  "editorCursor.foreground": "#F6C177",
                  "editor.selectionBackground": "#2B3240",
                },
              });
            }}
            onMount={(editor, nextMonaco) => {
              editorRef.current = editor;
              setMonaco(nextMonaco);
              const position = editor.getPosition();

              if (position) {
                setCursorPosition({
                  column: position.column,
                  line: position.lineNumber,
                });
              }

              editor.onDidChangeCursorPosition((event) => {
                setCursorPosition({
                  column: event.position.column,
                  line: event.position.lineNumber,
                });
              });
            }}
            theme="texforge-nocturne"
            value={content}
            onChange={(value) => setContent(value ?? "")}
            options={{
              minimap: { enabled: false },
              fontFamily:
                '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace',
              fontSize: 15,
              lineHeight: 24,
              padding: { top: 18 },
              smoothScrolling: true,
              wordWrap: "bounded",
              scrollBeyondLastLine: false,
              overviewRulerBorder: false,
              renderLineHighlight: "gutter",
              tabSize: 2,
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center">
            <div className="max-w-sm">
              <div className="text-xs uppercase tracking-[0.22em] text-[var(--tf-text-muted)]">
                No file selected
              </div>
              <p className="mt-3 text-sm leading-6 text-[var(--tf-text-soft)]">
                Open a `.tex`, `.bib`, or project file from the workspace tree to
                start editing.
              </p>
            </div>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="border-t border-[var(--tf-border)] bg-[var(--tf-surface)] px-4 py-2 text-sm text-[var(--tf-text-soft)]">
          Loading file contents...
        </div>
      ) : null}
    </section>
  );
}
