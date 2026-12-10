"use client";

import { useState } from "react";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";

type ConsoleFilter = "all" | "errors" | "log" | "warnings";

export default function Console() {
  const {
    compileState,
    diagnostics,
    log,
    actions: { openFileAtPosition, rebuildProject, revealSourceInPreview },
  } = useWorkspace();
  const [filter, setFilter] = useState<ConsoleFilter>("all");
  const errorCount = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  ).length;
  const warningCount = diagnostics.length - errorCount;
  const visibleDiagnostics =
    filter === "errors"
      ? diagnostics.filter((diagnostic) => diagnostic.severity === "error")
      : filter === "warnings"
        ? diagnostics.filter((diagnostic) => diagnostic.severity === "warning")
        : filter === "log"
          ? []
          : diagnostics;

  return (
    <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-[14px] border border-[var(--tf-border)] bg-[rgba(8,11,16,0.82)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            Compile console
          </div>
          {diagnostics.length > 0 ? (
            <div className="truncate text-[11px] text-[var(--tf-text-soft)]">
              <span className={errorCount > 0 ? "font-medium text-[#ff9f9a]" : ""}>
                {errorCount} error{errorCount === 1 ? "" : "s"}
              </span>
              {", "}
              <span className={warningCount > 0 ? "text-[#f2be7a]" : ""}>
                {warningCount} warning{warningCount === 1 ? "" : "s"}
              </span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {diagnostics.length > 0 ? (
            <div className="flex items-center rounded-md border border-[var(--tf-border)] bg-white/[0.02] p-0.5 text-[10px]">
              {(
                [
                  { id: "all", label: `All (${diagnostics.length})` },
                  { id: "errors", label: `Errors (${errorCount})` },
                  { id: "warnings", label: `Warnings (${warningCount})` },
                  { id: "log", label: "Raw log" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded px-2 py-0.5 transition ${
                    filter === tab.id
                      ? "bg-white/[0.1] text-[var(--tf-text)]"
                      : "text-[var(--tf-text-muted)] hover:text-[var(--tf-text)]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          ) : null}

          {compileState === "error" ? (
            <button
              type="button"
              onClick={() => void rebuildProject()}
              className="rounded-md border border-[rgba(231,145,58,0.28)] bg-[rgba(231,145,58,0.12)] px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[#ffd4a6] transition hover:bg-[rgba(231,145,58,0.2)]"
            >
              Clean &amp; Rebuild
            </button>
          ) : null}

          <div className="rounded-md border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-soft)]">
            {compileState}
          </div>
        </div>
      </div>

      {visibleDiagnostics.length > 0 ? (
        <div className="border-b border-white/[0.06] bg-[rgba(255,255,255,0.015)] px-3 py-2">
          <div className="max-h-44 space-y-1.5 overflow-auto pr-1">
            {visibleDiagnostics.map((diagnostic, index) => {
              const isNavigable =
                typeof diagnostic.path === "string" && diagnostic.line !== null;

              return (
                <div
                  key={`${diagnostic.severity}-${diagnostic.path ?? "unknown"}-${diagnostic.line ?? index}-${diagnostic.message}`}
                  className={`flex w-full items-start justify-between gap-3 rounded-md border px-2.5 py-2 text-left transition ${
                    diagnostic.severity === "error"
                      ? "border-[rgba(235,96,91,0.22)] bg-[rgba(235,96,91,0.08)]"
                      : "border-[rgba(231,145,58,0.2)] bg-[rgba(231,145,58,0.07)]"
                  } ${isNavigable ? "hover:bg-white/[0.06]" : "opacity-95"}`}
                >
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      disabled={!isNavigable}
                      onClick={() => {
                        if (!diagnostic.path || diagnostic.line === null) {
                          return;
                        }

                        void openFileAtPosition(diagnostic.path, {
                          line: diagnostic.line,
                        });
                      }}
                      className={`block w-full break-words text-left text-xs font-medium leading-4 text-[var(--tf-text)] ${
                        isNavigable ? "hover:text-white" : "cursor-default"
                      }`}
                    >
                      {diagnostic.message}
                    </button>

                    {diagnostic.detail ? (
                      <pre className="mt-1 overflow-x-auto rounded bg-black/30 px-2 py-1 font-mono text-[11px] leading-4 whitespace-pre-wrap text-[#d7dde6]">
                        {diagnostic.detail}
                      </pre>
                    ) : null}

                    {diagnostic.hint ? (
                      <div className="mt-1 text-[11px] leading-4 text-[#f5d2a7]">
                        Hint: {diagnostic.hint}
                      </div>
                    ) : null}

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
                      <span>
                        {diagnostic.path
                          ? diagnostic.line !== null
                            ? `${diagnostic.path}:${diagnostic.line}`
                            : diagnostic.path
                          : diagnostic.source}
                      </span>
                      <span>·</span>
                      <span>{diagnostic.source}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {isNavigable ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (!diagnostic.path || diagnostic.line === null) {
                              return;
                            }

                            void openFileAtPosition(diagnostic.path, {
                              line: diagnostic.line,
                            });
                          }}
                          className="rounded-md border border-white/[0.08] px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                        >
                          Source
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!diagnostic.path || diagnostic.line === null) {
                              return;
                            }

                            void revealSourceInPreview({
                              column: 1,
                              line: diagnostic.line,
                              path: diagnostic.path,
                            });
                          }}
                          className="rounded-md border border-white/[0.08] px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                        >
                          Preview
                        </button>
                      </>
                    ) : null}
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] ${
                        diagnostic.severity === "error"
                          ? "bg-[rgba(235,96,91,0.18)] text-[#ffb5b1]"
                          : "bg-[rgba(231,145,58,0.18)] text-[#ffd19a]"
                      }`}
                    >
                      {diagnostic.severity}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-[11px] leading-5 whitespace-pre-wrap text-[#c5ccd5]">
        {log}
      </div>
    </section>
  );
}
