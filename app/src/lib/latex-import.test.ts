import { describe, expect, test } from "vitest";

import { createLatexImport } from "./latex-import";

describe("latex import", () => {
  test("converts Markdown structure and exported LaTeX semantics", () => {
    const output = createLatexImport(
      [
        "### Methods",
        "Use **careful planning** with [citet: knuth1984] and Equation&nbsp;[equation: eq:model].",
        "",
        "- First item",
        "- Second item",
      ].join("\n"),
      "markdown"
    );

    expect(output).toContain("\\section{Methods}");
    expect(output).toContain("\\textbf{careful planning}");
    expect(output).toContain("\\citet{knuth1984}");
    expect(output).toContain("Equation~\\eqref{eq:model}");
    expect(output).toContain("\\begin{itemize}");
    expect(output).toContain("\\item First item");
  });

  test("removes exported review annotations while preserving their text", () => {
    const output = createLatexImport(
      [
        "<!-- TeXForge review notation: <review>text</review>[Comment by author: comment; status: status]. -->",
        "Reviewed <review>**text**</review>[Comment by Reviewer: This should not be imported.; status: open].",
      ].join("\n"),
      "markdown"
    );

    expect(output).toBe("Reviewed \\textbf{text}.");
    expect(output).not.toContain("Clarify");
    expect(output).not.toContain("Reviewer");
  });

  test("extracts the marked content from a full LLM export", () => {
    const output = createLatexImport(
      [
        "# LLM Export",
        "",
        "Project: Paper",
        "",
        "<!-- TEXFORGE CONTENT START -->",
        "",
        "### Result",
        "A 50% improvement with [citep: result2026].",
        "",
        "<!-- TEXFORGE CONTENT END -->",
      ].join("\n"),
      "llm"
    );

    expect(output).toContain("\\section{Result}");
    expect(output).toContain("A 50\\% improvement");
    expect(output).toContain("\\citep{result2026}");
    expect(output).not.toContain("Project: Paper");
  });

  test("escapes plain text while preserving exported non-breaking spaces", () => {
    expect(createLatexImport("A~reference & 50%", "plain")).toBe(
      "A~reference \\& 50\\%"
    );
  });
});
