"use client";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import dynamic from "next/dynamic";
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

const PdfDocumentViewer = dynamic(() => import("@/components/PdfDocumentViewer"), {
  ssr: false,
});

export default function PdfViewer() {
  const [isBuildControlsOpen, setIsBuildControlsOpen] = useState(false);
  const {
    autoCompileEnabled,
    compileTarget,
    documentLifecycle,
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
  const hasPreviewTarget = compileTarget.length > 0 && previewPdfFile.length > 0;

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-panel)] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <div className="shrink-0 border-b border-[var(--tf-border)] bg-[linear-gradient(180deg,_rgba(255,255,255,0.02),_transparent)] px-2 py-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="min-w-0 flex-1">
            <div className="max-w-full rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1 text-[12px] font-medium text-[var(--tf-text)]">
              <span className="truncate">{compileTarget || "No project open"}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsBuildControlsOpen((currentValue) => !currentValue)}
            className="flex items-center gap-1 rounded-md border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)]"
          >
            <span>Build setup</span>
            {isBuildControlsOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1 text-[9px] uppercase tracking-[0.12em] text-[var(--tf-text-muted)]">
          <span>{documentLifecycle.label}</span>
          {previewPdfFile ? (
            <span className="truncate">{previewPdfFile}</span>
          ) : (
            <span className="truncate">Open or create a project to preview a PDF.</span>
          )}
        </div>

        {isBuildControlsOpen ? (
          <div className="mt-2 rounded-[12px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] p-2">
            <div className="grid gap-2">
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]" htmlFor="compile-target">
                  Compile root
                </label>
                <select
                  id="compile-target"
                  value={compileTarget}
                  onChange={(event) => setCompileTarget(event.target.value)}
                  disabled={project.compileTargets.length === 0}
                  className="w-full rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-2 py-1 text-[12px] font-medium text-[var(--tf-text)] outline-none transition hover:border-[var(--tf-border-strong)]"
                >
                  {project.compileTargets.length === 0 ? (
                    <option value="">No compile targets available</option>
                  ) : null}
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
                className={`justify-self-start rounded-md border px-2 py-1 text-[10px] uppercase tracking-[0.12em] transition ${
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
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1">
        <div className="h-full overflow-hidden bg-white">
          {hasPreviewTarget ? (
            <PdfDocumentViewer
              clearPreviewJumpTarget={clearPreviewJumpTarget}
              documentId={previewDocumentId}
              key={previewDocumentId}
              missingLabel="PDF output is not available yet. Run a build to populate the preview."
              onPreviewClick={revealPreviewPositionInSource}
              previewJumpTarget={previewJumpTarget}
              pdfUrl={pdfUrl}
            />
          ) : (
            <div className="flex h-full items-center justify-center px-6 text-center">
              <div className="max-w-sm">
                <div className="text-xs uppercase tracking-[0.22em] text-[#7b8796]">
                  No PDF preview
                </div>
                <p className="mt-3 text-sm leading-6 text-[#5f6977]">
                  Create, import, or open a project first. Once a compile target is
                  available, the PDF preview will appear here.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
