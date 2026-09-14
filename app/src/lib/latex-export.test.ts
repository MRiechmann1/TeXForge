import { describe, expect, test } from "vitest";

import { createLlmLatexExport, createReadableLatexExport } from "./latex-export";

describe("latex readable export", () => {
  test("normalizes citations, references, labels, and bibliography commands", () => {
    const output = createReadableLatexExport(
      [
        "\\section{Methods}\\label{sec:methods}",
        "See \\citet{knuth1984, lamport1994} and Equation~\\eqref{eq:model}.",
        "\\hyperref[sec:appendix]{the appendix} expands on \\Cref{fig:one,tab:two}.",
        "\\addbibresource{references.bib}",
        "\\bibliographystyle{plain}",
        "\\printbibliography",
      ].join("\n"),
      "markdown"
    );

    expect(output).toContain("### Methods\n[label: sec:methods]");
    expect(output).toContain("[citet: knuth1984, lamport1994]");
    expect(output).toContain("Equation&nbsp;[equation: eq:model]");
    expect(output).toContain("the appendix [reference: sec:appendix]");
    expect(output).toContain("[references: fig:one, tab:two]");
    expect(output).toContain("[bibliography resource: references.bib]");
    expect(output).toContain("[bibliography style: plain]");
    expect(output).toContain("[bibliography]");
  });

  test("uses export handling settings for structured LaTeX content", () => {
    const output = createReadableLatexExport(
      [
        "Text % keep this",
        "\\begin{figure}\\includegraphics{plot}\\caption{Plot}\\end{figure}",
        "\\begin{equation}a=b\\end{equation}",
        "\\begin{verbatim}\\command{kept}\\end{verbatim}",
      ].join("\n"),
      "markdown",
      {
        exportConfig: {
          codeBlocks: "preserve",
          comments: "preserve",
          equations: "placeholder",
          figures: "remove",
          tables: "simplify",
        },
      }
    );

    expect(output).toContain("Text [comment: keep this]");
    expect(output).not.toContain("Plot");
    expect(output).toContain("[equation]");
    expect(output).toContain("```");
    expect(output).toContain("\\command{kept}");
  });

  test("creates prompt-friendly LLM export for a single file", () => {
    const output = createLlmLatexExport(
      [
        "\\title{Readable Systems}",
        "\\author{Ada Writer}",
        "\\begin{abstract}",
        "A short abstract.",
        "\\end{abstract}",
        "\\begin{document}",
        "\\section{Intro}",
        "Text with \\cite{alpha2026} and \\label{sec:intro}.",
        "\\bibliography{references}",
        "\\end{document}",
      ].join("\n"),
      {
        filePath: "main.tex",
        projectName: "Paper",
      }
    );

    expect(output).toContain("# LLM Export");
    expect(output).toContain("Project: Paper");
    expect(output).toContain("File: main.tex");
    expect(output).toContain("Title: Readable Systems");
    expect(output).toContain("Author: Ada Writer");
    expect(output).toContain("## Abstract\nA short abstract.");
    expect(output).toContain("## Citation Keys\nalpha2026");
    expect(output).toContain("## Citation Usage\n- cite: alpha2026");
    expect(output).toContain("## Labels\nsec:intro");
    expect(output).toContain("## Bibliography Sources\nreferences");
    expect(output).toContain("### Intro");
    expect(output).toContain("[cite: alpha2026]");
  });
});
