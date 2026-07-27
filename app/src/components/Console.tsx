"use client";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";

export default function Console() {
  const {
    compileState,
    diagnostics,
    log,
    actions: { openFileAtPosition, revealSourceInPreview },
  } = useWorkspace();
  const errorCount = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  ).length;
  const warningCount = diagnostics.length - errorCount;

  return (
    <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-[14px] border border-[var(--tf-border)] bg-[rgba(8,11,16,0.82)]">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            Compile console
          </div>
          {diagnostics.length > 0 ? (
            <div className="truncate text-[11px] text-[var(--tf-text-soft)]">
              {errorCount} error{errorCount === 1 ? "" : "s"}, {warningCount} warning
              {warningCount === 1 ? "" : "s"}
            </div>
          ) : null}
        </div>

        <div className="rounded-md border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-soft)]">
          {compileState}
        </div>
      </div>

      {diagnostics.length > 0 ? (
        <div className="border-b border-white/[0.06] bg-[rgba(255,255,255,0.015)] px-3 py-2">
          <div className="max-h-24 space-y-0.5 overflow-auto pr-1">
            {diagnostics.map((diagnostic, index) => {
              const isNavigable =
                typeof diagnostic.path === "string" && diagnostic.line !== null;

              return (
                <div
                  key={`${diagnostic.severity}-${diagnostic.path ?? "unknown"}-${diagnostic.line ?? index}-${diagnostic.message}`}
                  className={`flex w-full items-start justify-between gap-3 rounded-md px-2 py-1.5 text-left transition ${
                    diagnostic.severity === "error"
                      ? "bg-[rgba(235,96,91,0.08)]"
                      : "bg-[rgba(231,145,58,0.08)]"
                  } ${isNavigable ? "hover:bg-white/[0.06]" : "opacity-90"}`}
                >
                  <div className="min-w-0">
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
                      className={`truncate text-[11px] text-[var(--tf-text)] ${
                        isNavigable ? "hover:text-white" : "cursor-default"
                      }`}
                    >
                      {diagnostic.message}
                    </button>
                    <div className="mt-1 truncate text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                      {diagnostic.path
                        ? diagnostic.line !== null
                          ? `${diagnostic.path}:${diagnostic.line}`
                          : diagnostic.path
                        : diagnostic.source}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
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
                          className="rounded-md px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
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
                          className="rounded-md px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-[var(--tf-text)] transition hover:bg-white/[0.08]"
                        >
                          Preview
                        </button>
                      </>
                    ) : null}
                    <span className="shrink-0 text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-soft)]">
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
