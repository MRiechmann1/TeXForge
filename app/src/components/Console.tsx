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
    <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-[24px] border border-[var(--tf-border)] bg-[rgba(8,11,16,0.82)] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
        <div>
          <div className="text-[11px] uppercase tracking-[0.22em] text-[var(--tf-text-muted)]">
            Build console
          </div>
          <div className="mt-0.5 text-sm text-[var(--tf-text)]">
            Compiler output and diagnostic stream
          </div>
        </div>

        <div className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-soft)]">
          {compileState}
        </div>
      </div>

      {diagnostics.length > 0 ? (
        <div className="border-b border-white/[0.06] bg-[rgba(255,255,255,0.02)] px-4 py-2">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-[var(--tf-text-muted)]">
            <span className="rounded-full border border-[rgba(235,96,91,0.28)] bg-[rgba(235,96,91,0.12)] px-2 py-0.5 text-[#f1a29d]">
              {errorCount} error{errorCount === 1 ? "" : "s"}
            </span>
            <span className="rounded-full border border-[rgba(231,145,58,0.28)] bg-[rgba(231,145,58,0.12)] px-2 py-0.5 text-[#f3bf80]">
              {warningCount} warning{warningCount === 1 ? "" : "s"}
            </span>
          </div>

          <div className="max-h-28 space-y-1 overflow-auto pr-1">
            {diagnostics.map((diagnostic, index) => {
              const isNavigable =
                typeof diagnostic.path === "string" && diagnostic.line !== null;

              return (
                <div
                  key={`${diagnostic.severity}-${diagnostic.path ?? "unknown"}-${diagnostic.line ?? index}-${diagnostic.message}`}
                  className={`flex w-full items-start justify-between gap-3 rounded-2xl border px-3 py-2 text-left transition ${
                    diagnostic.severity === "error"
                      ? "border-[rgba(235,96,91,0.18)] bg-[rgba(235,96,91,0.08)]"
                      : "border-[rgba(231,145,58,0.18)] bg-[rgba(231,145,58,0.08)]"
                  } ${isNavigable ? "hover:border-[var(--tf-border-strong)]" : "opacity-90"}`}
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
                      className={`truncate text-xs text-[var(--tf-text)] ${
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
                          className="rounded-full border border-[var(--tf-border)] bg-[rgba(255,255,255,0.04)] px-2 py-1 text-[9px] uppercase tracking-[0.16em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.08]"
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
                          className="rounded-full border border-[var(--tf-border)] bg-[rgba(255,255,255,0.04)] px-2 py-1 text-[9px] uppercase tracking-[0.16em] text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.08]"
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

      <div className="min-h-0 flex-1 overflow-auto bg-[linear-gradient(180deg,_rgba(255,255,255,0.02),_transparent)] px-4 py-3 font-mono text-xs leading-6 whitespace-pre-wrap text-[#c5ccd5]">
        {log}
      </div>
    </section>
  );
}
