"use client";

import { useEffect, useState, type FormEvent } from "react";

import type { AppDialogRequest } from "@/features/workspace/workspace-core";

export function AppDialog({
  request,
  onClose,
}: {
  onClose: () => void;
  request: AppDialogRequest | null;
}) {
  if (!request) {
    return null;
  }

  return <AppDialogInner key={request.id} request={request} onClose={onClose} />;
}

function AppDialogInner({
  request,
  onClose,
}: {
  onClose: () => void;
  request: AppDialogRequest;
}) {
  const [inputValue, setInputValue] = useState(
    request.kind === "input" ? request.defaultValue ?? "" : ""
  );
  const [choiceValue, setChoiceValue] = useState(
    request.kind === "choice" ? request.choices[0]?.value ?? "" : ""
  );

  function resolve(value: boolean | string | null) {
    if (request.kind === "confirm") {
      request.resolve(value === true);
    } else {
      request.resolve(typeof value === "string" ? value : null);
    }

    onClose();
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (request.kind === "confirm") {
          request.resolve(false);
        } else {
          request.resolve(null);
        }
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, request]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (request.kind === "confirm") {
      resolve(true);
      return;
    }

    if (request.kind === "choice") {
      resolve(choiceValue || null);
      return;
    }

    const trimmedValue = inputValue.trim();
    resolve(trimmedValue.length > 0 ? trimmedValue : null);
  }

  const titleId = `texforge-dialog-title-${request.id}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 py-6 backdrop-blur-sm"
    >
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md overflow-hidden rounded-[14px] border border-[var(--tf-border-strong)] bg-[var(--tf-panel)] shadow-2xl"
      >
        <div className="border-b border-[var(--tf-border)] px-4 py-3">
          <h2 id={titleId} className="text-base font-semibold text-[var(--tf-text)]">
            {request.title}
          </h2>
          {request.message ? (
            <p className="mt-1 text-sm leading-5 text-[var(--tf-text-soft)]">
              {request.message}
            </p>
          ) : null}
        </div>

        {request.kind === "input" ? (
          <div className="px-4 py-3">
            <input
              autoFocus
              type={request.inputType ?? "text"}
              autoComplete={request.inputType === "password" ? "off" : undefined}
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              placeholder={request.placeholder}
              className="w-full rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-sm text-[var(--tf-text)] outline-none transition placeholder:text-[var(--tf-text-muted)] focus:border-[var(--tf-border-strong)]"
            />
          </div>
        ) : null}

        {request.kind === "choice" ? (
          <div className="px-4 py-3">
            <select
              autoFocus
              value={choiceValue}
              onChange={(event) => setChoiceValue(event.target.value)}
              className="w-full rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.72)] px-3 py-2 text-sm text-[var(--tf-text)] outline-none transition focus:border-[var(--tf-border-strong)]"
            >
              {request.choices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-[var(--tf-border)] px-4 py-3">
          <button
            type="button"
            onClick={() => resolve(null)}
            className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              request.kind === "confirm" && request.danger
                ? "border border-[rgba(235,96,91,0.24)] bg-[rgba(235,96,91,0.14)] text-[#ffd2ce] hover:bg-[rgba(235,96,91,0.2)]"
                : "bg-[var(--tf-accent)] text-[var(--tf-accent-ink)] hover:brightness-105"
            }`}
          >
            {request.kind === "confirm"
              ? request.confirmLabel ?? "Continue"
              : request.kind === "input"
                ? request.confirmLabel ?? "Submit"
                : "Select"}
          </button>
        </div>
      </form>
    </div>
  );
}
