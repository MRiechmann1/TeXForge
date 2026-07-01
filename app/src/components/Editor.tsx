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
    ui: { editorJumpTarget },
    actions: {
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
    <section className="flex h-full flex-col overflow-hidden rounded-[24px] border border-[var(--tf-border)] bg-[var(--tf-panel)] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <div className="flex min-h-[128px] flex-col border-b border-[var(--tf-border)] bg-[linear-gradient(180deg,_rgba(255,255,255,0.02),_transparent)]">
        <div className="flex gap-1 overflow-auto px-2 pb-1 pt-2">
          {openTabs.map((file) => {
            const active = file.path === activeFile;
            const dirty = dirtyOpenFiles.includes(file.path);

            return (
              <div
                key={file.path}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 transition ${
                  active
                    ? "border-[var(--tf-border-strong)] bg-[rgba(231,145,58,0.14)] shadow-[0_12px_28px_rgba(231,145,58,0.08)]"
                    : "border-[var(--tf-border)] bg-[var(--tf-surface)] hover:border-[rgba(255,255,255,0.14)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => void openFile(file.path)}
                  className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--tf-text)]"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      dirty ? "bg-[var(--tf-accent)]" : "bg-[var(--tf-border)]"
                    }`}
                  />
                  {file.name}
                </button>
                {openTabs.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => void closeActiveFile(file.path)}
                    className="flex h-4 w-4 items-center justify-center rounded-full text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)] transition hover:bg-white/[0.07] hover:text-[var(--tf-text)]"
                  >
                    x
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="flex flex-1 flex-col justify-between gap-1.5 px-2 py-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[9px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
                Editor
              </div>
              <div className="mt-0.5 truncate text-[13px] font-medium text-[var(--tf-text)]">
                {activeFile || "No active file"}
              </div>
            </div>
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
              className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5 text-[10px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
            >
              Reveal in PDF
            </button>
            <button
              type="button"
              onClick={() => void saveActiveFile()}
              disabled={!hasActiveFile || isLoading}
              className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2 py-0.5 text-[10px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
            >
              {isSaving ? "Saving..." : isDirty ? "Save" : "Synced"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
            <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-1.5 py-0.5">
              LaTeX source
            </span>
            <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-1.5 py-0.5">
              {isDirty ? "Modified" : "Saved"}
            </span>
            <span>{openTabs.length} open tab{openTabs.length === 1 ? "" : "s"}</span>
            <span>{dirtyOpenFiles.length} unsaved</span>
            <span className="rounded-full border border-[rgba(235,96,91,0.18)] bg-[rgba(235,96,91,0.08)] px-1.5 py-0.5 text-[#f1a29d]">
              {activeFileErrorCount} error{activeFileErrorCount === 1 ? "" : "s"}
            </span>
            <span className="rounded-full border border-[rgba(231,145,58,0.18)] bg-[rgba(231,145,58,0.08)] px-1.5 py-0.5 text-[#f3bf80]">
              {activeFileWarningCount} warning{activeFileWarningCount === 1 ? "" : "s"}
            </span>
            <span>Last saved {lastSavedLabel}</span>
          </div>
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
