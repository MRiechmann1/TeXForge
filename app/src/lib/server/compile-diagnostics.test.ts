import { describe, expect, test } from "vitest";

import { parseCompileDiagnostics } from "@/lib/server/compile-diagnostics";

describe("compile diagnostics parser", () => {
  test("extracts latex errors with file and line references", () => {
    const log = [
      "(./paper.tex",
      "! Undefined control sequence.",
      "l.14 \\unknowcommand",
      ")",
    ].join("\n");

    expect(parseCompileDiagnostics(log, "paper.tex")).toEqual([
      expect.objectContaining({
        line: 14,
        message: "Undefined control sequence",
        path: "paper.tex",
        severity: "error",
      }),
    ]);
  });

  test("extracts warnings with input line references", () => {
    const log = [
      "(./chapters/results.tex",
      "LaTeX Warning: Reference `fig:overview' on page 3 undefined on input line 27.",
      "Package hyperref Warning: Token not allowed in a PDF string on input line 31.",
    ].join("\n");

    expect(parseCompileDiagnostics(log, "main.tex")).toEqual([
      expect.objectContaining({
        line: 27,
        path: "chapters/results.tex",
        severity: "warning",
      }),
      expect.objectContaining({
        line: 31,
        path: "chapters/results.tex",
        severity: "warning",
        source: "package:hyperref",
      }),
    ]);
  });

  test("extracts direct file-line diagnostics from tool output", () => {
    const log = "appendix.tex:8: Missing $ inserted";

    expect(parseCompileDiagnostics(log, "main.tex")).toEqual([
      expect.objectContaining({
        line: 8,
        message: "Missing $ inserted",
        path: "appendix.tex",
        severity: "error",
        source: "latexmk",
      }),
    ]);
  });
});
