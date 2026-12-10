import { describe, expect, test } from "vitest";

import { parseCompileDiagnostics } from "@/lib/server/compile-diagnostics";

describe("compile diagnostics parser", () => {
  test("extracts latex errors with file, line references, offending token, and actionable hints", () => {
    const log = [
      "(./paper.tex",
      "! Undefined control sequence.",
      "l.14 \\unknowcommand",
      ")",
    ].join("\n");

    expect(parseCompileDiagnostics(log, "paper.tex")).toEqual([
      expect.objectContaining({
        detail: expect.stringContaining("\\unknowcommand"),
        hint: expect.stringContaining("\\unknowcommand"),
        line: 14,
        message: "Undefined control sequence: \\unknowcommand",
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
        hint: expect.stringContaining("$...$"),
        line: 8,
        message: "Missing $ inserted",
        path: "appendix.tex",
        severity: "error",
        source: "latexmk",
      }),
    ]);
  });

  test("extracts multiline package, biber, runaway argument, and glossary errors", () => {
    const log = [
      "(./main.tex",
      "! Package glossaries Error: Glossary entry `api' has not been defined.",
      "(glossaries)                Check \\newglossaryentry definitions.",
      "l.42 \\gls{api}",
      "ERROR - BibTeX subsystem: references.bib, line 12, syntax error",
      "Runaway argument?",
      "{Unclosed heading",
      "l.55 \\section{Broken",
      "makeglossaries: Error: Input index file main.glo not found.",
      ")",
    ].join("\n");

    const diagnostics = parseCompileDiagnostics(log, "main.tex");

    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          detail: expect.stringContaining("Check \\newglossaryentry definitions."),
          line: 42,
          path: "main.tex",
          severity: "error",
          source: "package:glossaries",
        }),
        expect.objectContaining({
          message: expect.stringContaining("Biber:"),
          severity: "error",
          source: "biber",
        }),
        expect.objectContaining({
          line: 55,
          message: expect.stringContaining("Runaway argument"),
          severity: "error",
        }),
        expect.objectContaining({
          message: expect.stringContaining("Glossary/Index:"),
          severity: "error",
          source: "glossaries",
        }),
      ])
    );
  });

  test("extracts classic BibTeX errors and warnings with .bib file and line numbers", () => {
    const log = [
      "This is BibTeX, Version 0.99e (TeX Live 2026)",
      "Database file #1: references.bib",
      "Repeated entry---line 704 of file references.bib",
      " : @misc{chandan2022",
      " :                  ,",
      "I'm skipping whatever remains of this entry",
      'Warning--entry type for "suvarna2019" isn\'t style-file defined',
      "--line 3618 of file references.bib",
    ].join("\n");

    const diagnostics = parseCompileDiagnostics(log, "main.tex");

    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          detail: expect.stringContaining("@misc{chandan2022"),
          hint: expect.stringContaining("duplicate citation key"),
          line: 704,
          message: "BibTeX: Repeated entry",
          path: "references.bib",
          severity: "error",
          source: "bibtex",
        }),
        expect.objectContaining({
          line: 3618,
          message: expect.stringContaining("suvarna2019"),
          path: "references.bib",
          severity: "warning",
          source: "bibtex",
        }),
      ])
    );
  });

  test("ignores transient warnings from earlier latexmk passes when the final pass is clean", () => {
    const log = [
      "------------",
      "Run number 1 of rule 'pdflatex'",
      "------------",
      "(./main.tex",
      "LaTeX Warning: Reference `ch:intro' on page 1 undefined on input line 7.",
      "Package natbib Warning: Citation `knuth1984' on page 1 undefined on input line 12.",
      "LaTeX Warning: Label(s) may have changed. Rerun to get cross-references right.",
      ")",
      "------------",
      "Run number 1 of rule 'bibtex main'",
      "------------",
      "This is BibTeX, Version 0.99e",
      "------------",
      "Run number 2 of rule 'pdflatex'",
      "------------",
      "(./main.tex",
      "LaTeX Warning: Label(s) may have changed. Rerun to get cross-references right.",
      ")",
      "------------",
      "Run number 3 of rule 'pdflatex'",
      "------------",
      "(./main.tex",
      "Output written on main.pdf (10 pages).",
      ")",
      "Latexmk: All targets (main.pdf) are up-to-date",
    ].join("\n");

    expect(parseCompileDiagnostics(log, "main.tex")).toEqual([]);
  });
});
