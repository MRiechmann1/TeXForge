"use client";

import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import dynamic from "next/dynamic";

const PdfDocumentViewer = dynamic(() => import("@/components/PdfDocumentViewer"), {
  ssr: false,
});

export default function PdfViewer() {
  const {
    compileTarget,
    documentLifecycle,
    pdfVersion,
    project,
    previewPdfFile,
    workspacePath,
    ui: { previewJumpTarget },
    actions: {
      clearPreviewJumpTarget,
      revealPreviewPositionInSource,
      requestChoice,
    },
  } = useWorkspace();

  const previewDocumentId = `${workspacePath || "__root__"}:${compileTarget}:${previewPdfFile}`;
  const pdfUrl = `/api/pdf?v=${pdfVersion}&workspace=${encodeURIComponent(workspacePath)}&target=${encodeURIComponent(compileTarget)}&path=${encodeURIComponent(previewPdfFile)}`;
  const hasPreviewTarget = compileTarget.length > 0 && previewPdfFile.length > 0;

  async function openExportFlow() {
    if (!compileTarget || typeof window === "undefined") {
      return;
    }

    const exportChoice = await requestChoice<"pdf" | "project-build" | "project-source">({
      choices: [
        { label: "Download PDF", value: "pdf" },
        { label: "Project ZIP", value: "project-source" },
        { label: "ZIP + build", value: "project-build" },
      ],
      message:
        "Download the current PDF or export the active project as a ZIP archive.",
      title: "Export project",
    });

    if (!exportChoice) {
      return;
    }

    const url =
      exportChoice === "pdf"
        ? `/api/export?mode=pdf&target=${encodeURIComponent(compileTarget)}`
        : `/api/export?mode=project&includeBuildOutputs=${
            exportChoice === "project-build" ? "true" : "false"
          }`;
    const link = document.createElement("a");
    link.href = url;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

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
            onClick={() => void openExportFlow()}
            disabled={!compileTarget}
            className="rounded-md border border-[var(--tf-border)] bg-[var(--tf-surface)] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--tf-text-muted)] transition hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)] disabled:cursor-default disabled:opacity-45"
          >
            Export
          </button>
        </div>

        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1 text-[9px] uppercase tracking-[0.12em] text-[var(--tf-text-muted)]">
          <span>{documentLifecycle.label}</span>
          {previewPdfFile ? (
            <span className="truncate">{previewPdfFile}</span>
          ) : (
            <span className="truncate">Open or create a project to preview a PDF.</span>
          )}
          {project.compileTargets.length > 1 ? (
            <span>{project.compileTargets.length} targets</span>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <div className="h-full overflow-hidden bg-white">
          {hasPreviewTarget ? (
            <PdfDocumentViewer
              clearPreviewJumpTarget={clearPreviewJumpTarget}
              documentId={previewDocumentId}
              key={previewDocumentId}
              missingLabel="PDF output is not available yet. Run a compile to populate the preview."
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
