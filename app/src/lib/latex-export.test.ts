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
    expect(output).toContain("<!-- TEXFORGE CONTENT START -->");
    expect(output).toContain("<!-- TEXFORGE CONTENT END -->");
  });

  test("embeds review comments around the matching exported text", () => {
    const output = createReadableLatexExport(
      ["Before text.", "A reviewed passage.", "After text."].join("\n"),
      "markdown",
      {
        exportConfig: { includeReviewComments: true },
        reviewThreads: [
          {
            author: "Reviewer",
            body: "Please clarify this passage.",
            comments: [{ author: "Author", body: "Updated in the next pass." }],
            id: "review-1",
            line: 2,
            range: {
              endColumn: 11,
              endLine: 2,
              startColumn: 3,
              startLine: 2,
            },
            status: "working",
            title: "Clarify",
          },
        ],
      }
    );

    expect(output).toContain("TeXForge review notation:");
    expect(output).toContain("<review>reviewed</review>");
    expect(output).toContain(
      "[Comment by Reviewer: Please clarify this passage.; status: working; replies: Author: Updated in the next pass.]"
    );
  });

  test("only exports review comments overlapping a selection", () => {
    const output = createReadableLatexExport("reviewed", "plain", {
      exportConfig: { includeReviewComments: true },
      reviewThreads: [
        {
          author: "Reviewer",
          body: "Selection note",
          comments: [],
          id: "inside",
          line: 4,
          range: {
            endColumn: 13,
            endLine: 4,
            startColumn: 5,
            startLine: 4,
          },
          status: "open",
          title: "Inside",
        },
        {
          author: "Reviewer",
          body: "Outside note",
          comments: [],
          id: "outside",
          line: 8,
          range: null,
          status: "open",
          title: "Outside",
        },
      ],
      sourceRange: {
        endColumn: 13,
        endLine: 4,
        startColumn: 5,
        startLine: 4,
      },
    });

    expect(output).toContain("<review>reviewed</review>");
    expect(output).toContain("Selection note");
    expect(output).not.toContain("outside");
    expect(output).not.toContain("Outside note");
  });
});
