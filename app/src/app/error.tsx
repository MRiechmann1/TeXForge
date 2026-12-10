"use client";

import { useEffect } from "react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[TeXForge] Unhandled application error:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#090c12] px-6 py-12 text-[#e6edf6]">
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#111622] p-6 shadow-2xl">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-[#e7913a]">
          TeXForge Recovery
        </div>
        <h2 className="mt-2 font-serif text-2xl text-white">
          Something went wrong in the workbench
        </h2>
        <p className="mt-2 text-sm leading-6 text-[#9aa6b8]">
          {error.message || "An unexpected client error occurred. Your saved workspace files on disk are safe."}
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-[#e7913a] px-4 py-2 text-xs font-semibold text-[#111622] transition hover:brightness-105"
          >
            Try recovering view
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-white transition hover:bg-white/10"
          >
            Reload workbench
          </button>
        </div>
      </div>
    </div>
  );
}
