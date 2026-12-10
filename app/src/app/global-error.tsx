"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-[#090c12] px-6 py-12 text-[#e6edf6]">
        <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#111622] p-6 shadow-2xl">
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-[#e7913a]">
            TeXForge
          </div>
          <h2 className="mt-2 text-xl font-semibold text-white">
            Unexpected application error
          </h2>
          <p className="mt-2 text-sm leading-6 text-[#9aa6b8]">
            {error.message || "A critical UI error occurred. Your workspace files on disk remain intact."}
          </p>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={reset}
              className="rounded-lg bg-[#e7913a] px-4 py-2 text-xs font-semibold text-[#111622]"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-white"
            >
              Reload
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
