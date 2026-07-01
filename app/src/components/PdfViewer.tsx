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
    pdfVersion,
    project,
    previewPdfFile,
    workspacePath,
    ui: { isAutoCompilePending, previewJumpTarget },
    actions: {
      clearPreviewJumpTarget,
      revealPreviewPositionInSource,
      setAutoCompileEnabled,
      setCompileTarget,
    },
  } = useWorkspace();

  const previewDocumentId = `${workspacePath || "__root__"}:${compileTarget}:${previewPdfFile}`;
  const pdfUrl = `/api/pdf?v=${pdfVersion}&workspace=${encodeURIComponent(workspacePath)}&target=${encodeURIComponent(compileTarget)}&path=${encodeURIComponent(previewPdfFile)}`;

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-panel)] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <div className="shrink-0 border-b border-[var(--tf-border)] bg-[linear-gradient(180deg,_rgba(255,255,255,0.02),_transparent)] px-2 py-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="min-w-0 flex-1">
            <label className="sr-only" htmlFor="compile-target">
              Compile root file
            </label>
            <select
              id="compile-target"
              value={compileTarget}
              onChange={(event) => setCompileTarget(event.target.value)}
              className="max-w-full rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1 text-[12px] font-medium text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
            >
              {project.compileTargets.map((target) => (
                <option key={target} value={target}>
                  {target}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setAutoCompileEnabled(!autoCompileEnabled)}
            className={`rounded-md border px-2 py-1 text-[10px] uppercase tracking-[0.12em] transition ${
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
        </div>

        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1 text-[9px] uppercase tracking-[0.12em] text-[var(--tf-text-muted)]">
          <span>{compileState}</span>
          <span className="truncate">{previewPdfFile}</span>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <div className="h-full overflow-hidden bg-white">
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
