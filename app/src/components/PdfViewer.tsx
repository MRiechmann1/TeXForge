"use client";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import dynamic from "next/dynamic";

const PdfDocumentViewer = dynamic(() => import("@/components/PdfDocumentViewer"), {
  ssr: false,
});

export default function PdfViewer() {
  const {
    autoCompileEnabled,
    compileTarget,
    compileState,
    lastCompiledLabel,
    pdfVersion,
    project,
    previewPdfFile,
    workspacePath,
    ui: { isAutoCompilePending, previewJumpTarget },
    actions: {
      cancelCompile,
      clearPreviewJumpTarget,
      compileProject,
      revealPreviewPositionInSource,
      retryCompile,
      setAutoCompileEnabled,
      setCompileTarget,
    },
  } = useWorkspace();

  const statusCopy = {
    idle: "Preview ready for the first build.",
    running: "latexmk is running with nonstop mode enabled.",
    success: "Preview refreshed from the latest successful build.",
    error: "Build failed. Review the console for the exact error.",
  }[compileState];
  const previewDocumentId = `${workspacePath || "__root__"}:${compileTarget}:${previewPdfFile}`;
  const pdfUrl = `/api/pdf?v=${pdfVersion}&workspace=${encodeURIComponent(workspacePath)}&target=${encodeURIComponent(compileTarget)}&path=${encodeURIComponent(previewPdfFile)}`;

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-[24px] border border-[var(--tf-border)] bg-[var(--tf-panel)] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <div className="flex min-h-[128px] flex-col justify-between border-b border-[var(--tf-border)] bg-[linear-gradient(180deg,_rgba(255,255,255,0.02),_transparent)] px-2.5 py-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[9px] uppercase tracking-[0.2em] text-[var(--tf-text-muted)]">
              Preview
            </div>
            <div className="mt-0.5 text-[14px] font-medium text-[var(--tf-text)]">
              PDF output
            </div>
            <div className="mt-2">
              <label className="sr-only" htmlFor="compile-target">
                Compile root file
              </label>
              <select
                id="compile-target"
                value={compileTarget}
                onChange={(event) => setCompileTarget(event.target.value)}
                className="max-w-full rounded-full border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2.5 py-1 text-[11px] text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
              >
                {project.compileTargets.map((target) => (
                  <option key={target} value={target}>
                    {target}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                void (compileState === "running" ? cancelCompile() : compileProject())
              }
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                compileState === "running"
                  ? "border border-[rgba(235,96,91,0.24)] bg-[rgba(235,96,91,0.14)] text-[#ffd2ce] hover:bg-[rgba(235,96,91,0.2)]"
                  : "bg-[var(--tf-accent)] text-[var(--tf-accent-ink)] shadow-[0_16px_28px_rgba(231,145,58,0.16)] hover:brightness-105"
              }`}
            >
              {compileState === "running" ? "Cancel" : "Build"}
            </button>
            <button
              type="button"
              onClick={() => void retryCompile()}
              disabled={compileState === "running"}
              className="rounded-full border border-[var(--tf-border)] bg-white/[0.03] px-2.5 py-0.5 text-[11px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
            >
              Retry
            </button>
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
          <span className="rounded-full border border-[var(--tf-border)] bg-[var(--tf-surface)] px-1.5 py-0.5">
            {compileState}
          </span>
          <button
            type="button"
            onClick={() => setAutoCompileEnabled(!autoCompileEnabled)}
            className={`rounded-full border px-1.5 py-0.5 transition ${
              autoCompileEnabled
                ? "border-[rgba(231,145,58,0.26)] bg-[rgba(231,145,58,0.12)] text-[var(--tf-accent)]"
                : "border-[var(--tf-border)] bg-[var(--tf-surface)] text-[var(--tf-text-muted)]"
            }`}
          >
            {isAutoCompilePending
              ? "Auto compile pending"
              : autoCompileEnabled
                ? "Auto compile on"
                : "Auto compile off"}
          </button>
          <span className="truncate">{previewPdfFile}</span>
          <span className="truncate">{statusCopy}</span>
          <span>Last compile {lastCompiledLabel}</span>
        </div>
      </div>

      <div className="min-h-0 flex-1 p-3">
        <div className="h-full overflow-hidden rounded-[22px] border border-[rgba(16,20,27,0.16)] bg-white shadow-[0_28px_60px_rgba(5,8,12,0.22)]">
          <PdfDocumentViewer
            clearPreviewJumpTarget={clearPreviewJumpTarget}
            documentId={previewDocumentId}
            key={previewDocumentId}
            missingLabel="PDF output is not available yet. Run a build to populate the preview."
            onPreviewClick={revealPreviewPositionInSource}
            previewJumpTarget={previewJumpTarget}
            pdfUrl={pdfUrl}
          />
        </div>
      </div>
    </section>
  );
}
