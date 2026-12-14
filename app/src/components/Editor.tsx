"use client";

import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type WheelEvent,
} from "react";
import MonacoEditor, { loader as monacoLoader } from "@monaco-editor/react";
import type * as MonacoNamespace from "monaco-editor";

if (typeof window !== "undefined") {
  monacoLoader.config({
    paths: {
      vs: "/monaco/vs",
    },
  });
}

import type { ReviewThreadRange } from "@/features/workspace/workspace-core";
import { useWorkspace } from "@/features/workspace/WorkspaceProvider";
import { getWorkspacePreviewKind } from "@/features/workspace/workspace-client";
import {
  EDITOR_VIEW_STATE_STORAGE_KEY,
  normalizeWorkspaceStorageKey,
} from "@/features/workspace/workspace-persistence";
import {
  createExportFileName,
  createLlmExportFileName,
  createLlmLatexExport,
  createReadableLatexExport,
  type LatexExportFormat,
  type LatexExportSourceRange,
} from "@/lib/latex-export";
import {
  createLatexImport,
  type LatexImportFormat,
} from "@/lib/latex-import";
import type {
  BibliographyEntry,
  CompileDiagnostic,
  WorkspaceFile,
  ZoteroRemoteItem,
} from "@/lib/workspace/types";

type MonacoEditorInstance = Parameters<
  NonNullable<ComponentProps<typeof MonacoEditor>["onMount"]>
>[0];
type MonacoInstance = typeof MonacoNamespace;
type MonacoBeforeMount = NonNullable<ComponentProps<typeof MonacoEditor>["beforeMount"]>;

type LatexCompletion = {
  detail: string;
  insertText: string;
  kind: "class" | "command" | "constant" | "environment" | "function";
  label: string;
};

type WorkspaceLabel = {
  path: string;
  value: string;
};

type WorkspaceAssistIndex = {
  customCommands: WorkspaceLabel[];
  glossaryKeys: WorkspaceLabel[];
  labels: WorkspaceLabel[];
};

type StoredEditorViewStateMap = Record<string, Record<string, unknown>>;

const LATEX_COMMAND_COMPLETIONS: LatexCompletion[] = [
  // Document structure & metadata
  { label: "\\documentclass", insertText: "\\documentclass[${1:11pt}]{${2:article}}", detail: "Define document class", kind: "class" },
  { label: "\\usepackage", insertText: "\\usepackage{${1:package}}", detail: "Load package", kind: "command" },
  { label: "\\title", insertText: "\\title{${1:Document title}}", detail: "Set document title", kind: "command" },
  { label: "\\author", insertText: "\\author{${1:Author Name}}", detail: "Set document author", kind: "command" },
  { label: "\\date", insertText: "\\date{${1:\\today}}", detail: "Set document date", kind: "command" },
  { label: "\\maketitle", insertText: "\\maketitle", detail: "Render title block", kind: "command" },
  { label: "\\tableofcontents", insertText: "\\tableofcontents", detail: "Insert table of contents", kind: "command" },
  { label: "\\listoffigures", insertText: "\\listoffigures", detail: "Insert list of figures", kind: "command" },
  { label: "\\listoftables", insertText: "\\listoftables", detail: "Insert list of tables", kind: "command" },
  { label: "\\part", insertText: "\\part{${1:Part title}}", detail: "Part heading", kind: "command" },
  { label: "\\chapter", insertText: "\\chapter{${1:Chapter title}}", detail: "Chapter heading", kind: "command" },
  { label: "\\section", insertText: "\\section{${1:Section title}}", detail: "Section heading", kind: "command" },
  { label: "\\subsection", insertText: "\\subsection{${1:Subsection title}}", detail: "Subsection heading", kind: "command" },
  { label: "\\subsubsection", insertText: "\\subsubsection{${1:Subsubsection title}}", detail: "Subsubsection heading", kind: "command" },
  { label: "\\paragraph", insertText: "\\paragraph{${1:Heading}}", detail: "Paragraph heading", kind: "command" },
  { label: "\\subparagraph", insertText: "\\subparagraph{${1:Heading}}", detail: "Subparagraph heading", kind: "command" },
  { label: "\\appendix", insertText: "\\appendix", detail: "Start appendix sections", kind: "command" },
  { label: "\\begin", insertText: "\\begin{${1:environment}}\n\t${0}\n\\end{$1}", detail: "Insert environment block", kind: "command" },
  { label: "\\end", insertText: "\\end{${1:environment}}", detail: "Close environment", kind: "command" },
  { label: "\\input", insertText: "\\input{${1:section-file}}", detail: "Input external .tex file", kind: "command" },
  { label: "\\include", insertText: "\\include{${1:chapter-file}}", detail: "Include external .tex file", kind: "command" },
  { label: "\\newcommand", insertText: "\\newcommand{\\${1:cmd}}[${2:1}]{${3:definition}}", detail: "Define new macro", kind: "command" },
  { label: "\\renewcommand", insertText: "\\renewcommand{\\${1:cmd}}{${2:definition}}", detail: "Redefine macro", kind: "command" },
  { label: "\\DeclareMathOperator", insertText: "\\DeclareMathOperator{\\${1:op}}{${2:Op}}", detail: "Define math operator", kind: "command" },

  // Cross-references & labels
  { label: "\\label", insertText: "\\label{${1:key}}", detail: "Create label", kind: "command" },
  { label: "\\ref", insertText: "\\ref{${1:label}}", detail: "Reference label", kind: "command" },
  { label: "\\eqref", insertText: "\\eqref{${1:eq:label}}", detail: "Reference equation", kind: "command" },
  { label: "\\autoref", insertText: "\\autoref{${1:label}}", detail: "Auto-prefixed reference (hyperref)", kind: "command" },
  { label: "\\cref", insertText: "\\cref{${1:label}}", detail: "Clever reference (cleveref)", kind: "command" },
  { label: "\\Cref", insertText: "\\Cref{${1:label}}", detail: "Capitalized clever reference", kind: "command" },
  { label: "\\pageref", insertText: "\\pageref{${1:label}}", detail: "Reference page number", kind: "command" },
  { label: "\\nameref", insertText: "\\nameref{${1:label}}", detail: "Reference section title", kind: "command" },

  // Citations & bibliography
  { label: "\\cite", insertText: "\\cite{${1:key}}", detail: "Insert citation", kind: "command" },
  { label: "\\parencite", insertText: "\\parencite{${1:key}}", detail: "Parenthetical citation (biblatex)", kind: "command" },
  { label: "\\textcite", insertText: "\\textcite{${1:key}}", detail: "In-text citation (biblatex)", kind: "command" },
  { label: "\\autocite", insertText: "\\autocite{${1:key}}", detail: "Automatic citation (biblatex)", kind: "command" },
  { label: "\\footcite", insertText: "\\footcite{${1:key}}", detail: "Footnote citation (biblatex)", kind: "command" },
  { label: "\\nocite", insertText: "\\nocite{${1:*}}", detail: "Include entry without inline citation", kind: "command" },
  { label: "\\addbibresource", insertText: "\\addbibresource{${1:references.bib}}", detail: "Attach BibLaTeX file", kind: "command" },
  { label: "\\bibliography", insertText: "\\bibliography{${1:references}}", detail: "Attach BibTeX bibliography", kind: "command" },
  { label: "\\printbibliography", insertText: "\\printbibliography", detail: "Render BibLaTeX bibliography", kind: "command" },

  // Glossaries & acronyms
  { label: "\\makeglossaries", insertText: "\\makeglossaries", detail: "Initialize glossaries package", kind: "command" },
  { label: "\\printglossaries", insertText: "\\printglossaries", detail: "Print all glossaries and acronyms", kind: "command" },
  { label: "\\printglossary", insertText: "\\printglossary[type=${1:acronym}]", detail: "Print specific glossary", kind: "command" },
  { label: "\\newglossaryentry", insertText: "\\newglossaryentry{${1:key}}{\n\tname=${2:Name},\n\tdescription={${3:Description}}\n}", detail: "Define glossary entry", kind: "command" },
  { label: "\\newacronym", insertText: "\\newacronym{${1:key}}{${2:SHORT}}{${3:Long Form}}", detail: "Define acronym", kind: "command" },
  { label: "\\gls", insertText: "\\gls{${1:key}}", detail: "Reference glossary/acronym entry", kind: "command" },
  { label: "\\glspl", insertText: "\\glspl{${1:key}}", detail: "Plural glossary/acronym entry", kind: "command" },
  { label: "\\Gls", insertText: "\\Gls{${1:key}}", detail: "Capitalized glossary entry", kind: "command" },
  { label: "\\acrshort", insertText: "\\acrshort{${1:key}}", detail: "Short acronym form", kind: "command" },
  { label: "\\acrlong", insertText: "\\acrlong{${1:key}}", detail: "Long acronym form", kind: "command" },
  { label: "\\acrfull", insertText: "\\acrfull{${1:key}}", detail: "Full acronym form", kind: "command" },

  // Formatting, links, layout, floats & tables
  { label: "\\textbf", insertText: "\\textbf{${1:text}}", detail: "Bold text", kind: "command" },
  { label: "\\textit", insertText: "\\textit{${1:text}}", detail: "Italic text", kind: "command" },
  { label: "\\texttt", insertText: "\\texttt{${1:text}}", detail: "Monospace text", kind: "command" },
  { label: "\\textsc", insertText: "\\textsc{${1:text}}", detail: "Small caps text", kind: "command" },
  { label: "\\emph", insertText: "\\emph{${1:text}}", detail: "Emphasize text", kind: "command" },
  { label: "\\underline", insertText: "\\underline{${1:text}}", detail: "Underlined text", kind: "command" },
  { label: "\\textcolor", insertText: "\\textcolor{${1:color}}{${2:text}}", detail: "Colored text", kind: "command" },
  { label: "\\footnote", insertText: "\\footnote{${1:Footnote}}", detail: "Insert footnote", kind: "command" },
  { label: "\\url", insertText: "\\url{${1:https://}}", detail: "Format URL (hyperref)", kind: "command" },
  { label: "\\href", insertText: "\\href{${1:https://}}{${2:label}}", detail: "Hyperlink with text (hyperref)", kind: "command" },
  { label: "\\item", insertText: "\\item ${1:item text}", detail: "List item", kind: "command" },
  { label: "\\caption", insertText: "\\caption{${1:Caption}}", detail: "Figure or table caption", kind: "command" },
  { label: "\\centering", insertText: "\\centering", detail: "Center float content", kind: "command" },
  { label: "\\includegraphics", insertText: "\\includegraphics[width=${1:0.8\\linewidth}]{${2:figure}}", detail: "Insert graphic", kind: "command" },
  { label: "\\toprule", insertText: "\\toprule", detail: "Top table rule (booktabs)", kind: "command" },
  { label: "\\midrule", insertText: "\\midrule", detail: "Middle table rule (booktabs)", kind: "command" },
  { label: "\\bottomrule", insertText: "\\bottomrule", detail: "Bottom table rule (booktabs)", kind: "command" },
  { label: "\\multicolumn", insertText: "\\multicolumn{${1:2}}{${2:c}}{${3:text}}", detail: "Span table columns", kind: "command" },
  { label: "\\multirow", insertText: "\\multirow{${1:2}}{${2:*}}{${3:text}}", detail: "Span table rows", kind: "command" },
  { label: "\\newpage", insertText: "\\newpage", detail: "Start new page", kind: "command" },
  { label: "\\clearpage", insertText: "\\clearpage", detail: "Flush floats and start new page", kind: "command" },
  { label: "\\noindent", insertText: "\\noindent ", detail: "Suppress paragraph indentation", kind: "command" },
  { label: "\\vspace", insertText: "\\vspace{${1:1em}}", detail: "Vertical space", kind: "command" },
  { label: "\\hspace", insertText: "\\hspace{${1:1em}}", detail: "Horizontal space", kind: "command" },

  // Math, operators, Greek & units
  { label: "\\frac", insertText: "\\frac{${1:numerator}}{${2:denominator}}", detail: "Fraction", kind: "function" },
  { label: "\\dfrac", insertText: "\\dfrac{${1:numerator}}{${2:denominator}}", detail: "Display-style fraction", kind: "function" },
  { label: "\\sqrt", insertText: "\\sqrt{${1:x}}", detail: "Square root", kind: "function" },
  { label: "\\sum", insertText: "\\sum_{${1:i=1}}^{${2:n}} ", detail: "Summation", kind: "function" },
  { label: "\\prod", insertText: "\\prod_{${1:i=1}}^{${2:n}} ", detail: "Product", kind: "function" },
  { label: "\\int", insertText: "\\int_{${1:a}}^{${2:b}} ${3:f(x)}\\,\\mathrm{d}x", detail: "Integral", kind: "function" },
  { label: "\\lim", insertText: "\\lim_{${1:x \\to \\infty}} ", detail: "Limit", kind: "function" },
  { label: "\\text", insertText: "\\text{${1:text}}", detail: "Text inside math mode", kind: "function" },
  { label: "\\mathrm", insertText: "\\mathrm{${1:x}}", detail: "Roman math font", kind: "function" },
  { label: "\\mathbf", insertText: "\\mathbf{${1:x}}", detail: "Bold math font", kind: "function" },
  { label: "\\mathcal", insertText: "\\mathcal{${1:X}}", detail: "Calligraphic math font", kind: "function" },
  { label: "\\mathbb", insertText: "\\mathbb{${1:R}}", detail: "Blackboard bold math font", kind: "function" },
  { label: "\\left", insertText: "\\left(${1:expr}\\right)", detail: "Auto-sized delimiters", kind: "function" },
  { label: "\\vec", insertText: "\\vec{${1:v}}", detail: "Vector accent", kind: "function" },
  { label: "\\hat", insertText: "\\hat{${1:x}}", detail: "Hat accent", kind: "function" },
  { label: "\\bar", insertText: "\\bar{${1:x}}", detail: "Bar accent", kind: "function" },
  { label: "\\cdot", insertText: "\\cdot", detail: "Multiplication dot", kind: "function" },
  { label: "\\times", insertText: "\\times", detail: "Cross / times operator", kind: "function" },
  { label: "\\leq", insertText: "\\leq", detail: "Less than or equal", kind: "function" },
  { label: "\\geq", insertText: "\\geq", detail: "Greater than or equal", kind: "function" },
  { label: "\\neq", insertText: "\\neq", detail: "Not equal", kind: "function" },
  { label: "\\approx", insertText: "\\approx", detail: "Approximately equal", kind: "function" },
  { label: "\\infty", insertText: "\\infty", detail: "Infinity symbol", kind: "function" },
  { label: "\\partial", insertText: "\\partial", detail: "Partial derivative", kind: "function" },
  { label: "\\nabla", insertText: "\\nabla", detail: "Nabla / gradient", kind: "function" },
  { label: "\\forall", insertText: "\\forall", detail: "Universal quantifier", kind: "function" },
  { label: "\\exists", insertText: "\\exists", detail: "Existential quantifier", kind: "function" },
  { label: "\\in", insertText: "\\in", detail: "Element of", kind: "function" },
  { label: "\\to", insertText: "\\to", detail: "Right arrow", kind: "function" },
  { label: "\\Rightarrow", insertText: "\\Rightarrow", detail: "Implies arrow", kind: "function" },
  { label: "\\Leftrightarrow", insertText: "\\Leftrightarrow", detail: "If and only if arrow", kind: "function" },
  { label: "\\alpha", insertText: "\\alpha", detail: "Greek alpha", kind: "function" },
  { label: "\\beta", insertText: "\\beta", detail: "Greek beta", kind: "function" },
  { label: "\\gamma", insertText: "\\gamma", detail: "Greek gamma", kind: "function" },
  { label: "\\delta", insertText: "\\delta", detail: "Greek delta", kind: "function" },
  { label: "\\epsilon", insertText: "\\epsilon", detail: "Greek epsilon", kind: "function" },
  { label: "\\varepsilon", insertText: "\\varepsilon", detail: "Greek varepsilon", kind: "function" },
  { label: "\\theta", insertText: "\\theta", detail: "Greek theta", kind: "function" },
  { label: "\\lambda", insertText: "\\lambda", detail: "Greek lambda", kind: "function" },
  { label: "\\mu", insertText: "\\mu", detail: "Greek mu", kind: "function" },
  { label: "\\pi", insertText: "\\pi", detail: "Greek pi", kind: "function" },
  { label: "\\sigma", insertText: "\\sigma", detail: "Greek sigma", kind: "function" },
  { label: "\\tau", insertText: "\\tau", detail: "Greek tau", kind: "function" },
  { label: "\\varphi", insertText: "\\varphi", detail: "Greek varphi", kind: "function" },
  { label: "\\omega", insertText: "\\omega", detail: "Greek omega", kind: "function" },
  { label: "\\Delta", insertText: "\\Delta", detail: "Uppercase Delta", kind: "function" },
  { label: "\\Sigma", insertText: "\\Sigma", detail: "Uppercase Sigma", kind: "function" },
  { label: "\\Omega", insertText: "\\Omega", detail: "Uppercase Omega", kind: "function" },
  { label: "\\qty", insertText: "\\qty{${1:value}}{${2:\\unit}}", detail: "SI quantity (siunitx v3)", kind: "function" },
  { label: "\\SI", insertText: "\\SI{${1:value}}{${2:\\unit}}", detail: "SI quantity (siunitx)", kind: "function" },
  { label: "\\num", insertText: "\\num{${1:1.23e4}}", detail: "Formatted number (siunitx)", kind: "function" },
];

const LATEX_ENVIRONMENT_COMPLETIONS: LatexCompletion[] = [
  { label: "abstract", insertText: "abstract", detail: "Abstract environment", kind: "environment" },
  { label: "algorithm", insertText: "algorithm", detail: "Algorithm float", kind: "environment" },
  { label: "algorithmic", insertText: "algorithmic", detail: "Algorithm pseudocode", kind: "environment" },
  { label: "align", insertText: "align", detail: "Numbered aligned equations", kind: "environment" },
  { label: "align*", insertText: "align*", detail: "Unnumbered aligned equations", kind: "environment" },
  { label: "array", insertText: "array", detail: "Math array", kind: "environment" },
  { label: "block", insertText: "block", detail: "Beamer block", kind: "environment" },
  { label: "bmatrix", insertText: "bmatrix", detail: "Bracketed matrix", kind: "environment" },
  { label: "cases", insertText: "cases", detail: "Piecewise math cases", kind: "environment" },
  { label: "center", insertText: "center", detail: "Centered content", kind: "environment" },
  { label: "columns", insertText: "columns", detail: "Beamer columns container", kind: "environment" },
  { label: "column", insertText: "column", detail: "Beamer column", kind: "environment" },
  { label: "corollary", insertText: "corollary", detail: "Corollary environment", kind: "environment" },
  { label: "definition", insertText: "definition", detail: "Definition environment", kind: "environment" },
  { label: "description", insertText: "description", detail: "Description list", kind: "environment" },
  { label: "enumerate", insertText: "enumerate", detail: "Numbered list", kind: "environment" },
  { label: "equation", insertText: "equation", detail: "Numbered equation block", kind: "environment" },
  { label: "equation*", insertText: "equation*", detail: "Unnumbered equation block", kind: "environment" },
  { label: "example", insertText: "example", detail: "Example environment", kind: "environment" },
  { label: "figure", insertText: "figure", detail: "Figure float", kind: "environment" },
  { label: "figure*", insertText: "figure*", detail: "Two-column figure float", kind: "environment" },
  { label: "frame", insertText: "frame", detail: "Beamer slide frame", kind: "environment" },
  { label: "gather", insertText: "gather", detail: "Centered multi-line equations", kind: "environment" },
  { label: "itemize", insertText: "itemize", detail: "Bullet list", kind: "environment" },
  { label: "lemma", insertText: "lemma", detail: "Lemma environment", kind: "environment" },
  { label: "longtable", insertText: "longtable", detail: "Multi-page table", kind: "environment" },
  { label: "lstlisting", insertText: "lstlisting", detail: "Source code listing", kind: "environment" },
  { label: "matrix", insertText: "matrix", detail: "Matrix environment", kind: "environment" },
  { label: "minipage", insertText: "minipage", detail: "Minipage environment", kind: "environment" },
  { label: "minted", insertText: "minted", detail: "Syntax-highlighted code block", kind: "environment" },
  { label: "multline", insertText: "multline", detail: "Wrapped long equation", kind: "environment" },
  { label: "pmatrix", insertText: "pmatrix", detail: "Parenthesized matrix", kind: "environment" },
  { label: "proof", insertText: "proof", detail: "Proof environment (amsthm)", kind: "environment" },
  { label: "proposition", insertText: "proposition", detail: "Proposition environment", kind: "environment" },
  { label: "quote", insertText: "quote", detail: "Quote block", kind: "environment" },
  { label: "remark", insertText: "remark", detail: "Remark environment", kind: "environment" },
  { label: "split", insertText: "split", detail: "Split equation alignment", kind: "environment" },
  { label: "subfigure", insertText: "subfigure", detail: "Subfigure (subcaption)", kind: "environment" },
  { label: "table", insertText: "table", detail: "Table float", kind: "environment" },
  { label: "table*", insertText: "table*", detail: "Two-column table float", kind: "environment" },
  { label: "tabular", insertText: "tabular", detail: "Tabular layout", kind: "environment" },
  { label: "tabularx", insertText: "tabularx", detail: "Auto-width tabular layout", kind: "environment" },
  { label: "thebibliography", insertText: "thebibliography", detail: "Manual bibliography", kind: "environment" },
  { label: "theorem", insertText: "theorem", detail: "Theorem environment", kind: "environment" },
  { label: "tikzpicture", insertText: "tikzpicture", detail: "TikZ drawing", kind: "environment" },
  { label: "titlepage", insertText: "titlepage", detail: "Custom title page", kind: "environment" },
  { label: "verbatim", insertText: "verbatim", detail: "Verbatim block", kind: "environment" },
];

let latexCompletionProviderRegistered = false;

function normalizeModelPath(modelPath: string) {
  return modelPath.replace(/^\/+/, "");
}

function buildMarkerMessage(diagnostic: CompileDiagnostic) {
  return diagnostic.source === "latex"
    ? diagnostic.message
    : `${diagnostic.source}: ${diagnostic.message}`;
}

function normalizeLookupValue(value: string) {
  return value.trim().toLowerCase();
}

function createBibliographyLookupText(entry: BibliographyEntry) {
  return [
    entry.citationKey,
    entry.title,
    entry.publication,
    entry.venue,
    entry.year,
    entry.path,
    ...entry.authors,
    ...entry.tags,
    ...entry.collections,
  ]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" ")
    .toLowerCase();
}

function createZoteroLookupText(item: ZoteroRemoteItem) {
  return [
    item.citationKey,
    item.title,
    item.publication,
    item.year,
    item.itemType,
    ...item.authors,
    ...item.tags,
  ]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" ")
    .toLowerCase();
}

function formatBibliographyMeta(entry: BibliographyEntry) {
  const author = entry.authors[0] ?? "Unknown author";
  const year = entry.year ?? "n.d.";
  const publication = entry.publication ? `, ${entry.publication}` : "";

  return `${author}, ${year}${publication}`;
}

function formatZoteroMeta(item: ZoteroRemoteItem) {
  const author = item.authors[0] ?? "Unknown author";
  const year = item.year ?? "n.d.";
  const publication = item.publication ? `, ${item.publication}` : "";

  return `${author}, ${year}${publication}`;
}

function extractLabelsFromText(content: string, path: string) {
  const labels: WorkspaceLabel[] = [];
  const seen = new Set<string>();
  const labelPattern = /\\label\{([^}]+)\}/g;
  let match: RegExpExecArray | null = null;

  while ((match = labelPattern.exec(content)) !== null) {
    const value = match[1]?.trim();

    if (!value || seen.has(value)) {
      continue;
    }

    seen.add(value);
    labels.push({ path, value });
  }

  return labels;
}

function extractGlossaryKeysFromText(content: string, path: string) {
  const keys: WorkspaceLabel[] = [];
  const seen = new Set<string>();
  const pattern =
    /\\(?:(?:long)?newglossaryentry|newacronym|newabbreviation|newdualentry)(?:\[[^\]]*\])*\{([^}]+)\}/g;
  let match: RegExpExecArray | null = null;

  while ((match = pattern.exec(content)) !== null) {
    const value = match[1]?.trim();

    if (!value || seen.has(value)) {
      continue;
    }

    seen.add(value);
    keys.push({ path, value });
  }

  return keys;
}

function extractCustomCommandsFromText(content: string, path: string) {
  const commands: WorkspaceLabel[] = [];
  const seen = new Set<string>();
  const pattern =
    /\\(?:(?:re|provide)?newcommand\*?|DeclareMathOperator\*?)\s*\{?(\\[A-Za-z@]+)\}?/g;
  let match: RegExpExecArray | null = null;

  while ((match = pattern.exec(content)) !== null) {
    const value = match[1]?.trim();

    if (!value || seen.has(value)) {
      continue;
    }

    seen.add(value);
    commands.push({ path, value });
  }

  return commands;
}

function getTexIncludeTargets(
  files: WorkspaceFile[],
  command: "addbibresource" | "bibliography" | "include" | "input"
) {
  return files
    .filter(
      (file) => {
        const extension = file.extension.toLowerCase();

        if (file.path.startsWith(".texforge/")) {
          return false;
        }

        if (command === "bibliography" || command === "addbibresource") {
          return extension === ".bib";
        }

        return [".tex", ".sty", ".cls"].includes(extension);
      }
    )
    .map((file) => {
      const withoutExtension =
        command === "bibliography"
          ? file.path.replace(/\.bib$/i, "")
          : file.path.replace(/\.[^.]+$/, "");
      const insertText =
        command === "addbibresource" ? file.path : withoutExtension;

      return {
        detail: file.path,
        insertText,
        kind: file.extension.toLowerCase() === ".bib" ? "constant" : "command",
        label: insertText,
      } satisfies LatexCompletion;
    });
}

function scoreLookupMatch(value: string, query: string) {
  if (!query) {
    return 1;
  }

  const normalizedValue = normalizeLookupValue(value);

  if (normalizedValue.startsWith(query)) {
    return 4;
  }

  if (normalizedValue.includes(query)) {
    return 2;
  }

  return 0;
}

function completionKindFor(
  monaco: MonacoInstance,
  kind: LatexCompletion["kind"]
) {
  switch (kind) {
    case "class":
      return monaco.languages.CompletionItemKind.Class;
    case "constant":
      return monaco.languages.CompletionItemKind.Constant;
    case "environment":
      return monaco.languages.CompletionItemKind.EnumMember;
    case "function":
      return monaco.languages.CompletionItemKind.Function;
    default:
      return monaco.languages.CompletionItemKind.Keyword;
  }
}

function readStoredEditorViewStates() {
  if (typeof window === "undefined") {
    return {} as StoredEditorViewStateMap;
  }

  try {
    const rawValue = window.localStorage.getItem(EDITOR_VIEW_STATE_STORAGE_KEY);

    if (!rawValue) {
      return {};
    }

    const parsedValue = JSON.parse(rawValue) as unknown;
    return typeof parsedValue === "object" && parsedValue !== null
      ? (parsedValue as StoredEditorViewStateMap)
      : {};
  } catch {
    return {};
  }
}

function writeStoredEditorViewState(
  workspaceStorageKey: string,
  filePath: string,
  viewState: unknown
) {
  if (typeof window === "undefined" || !filePath) {
    return;
  }

  try {
    const currentStates = readStoredEditorViewStates();
    currentStates[workspaceStorageKey] = {
      ...(currentStates[workspaceStorageKey] ?? {}),
      [filePath]: viewState,
    };
    window.localStorage.setItem(
      EDITOR_VIEW_STATE_STORAGE_KEY,
      JSON.stringify(currentStates)
    );
  } catch {}
}

function readStoredEditorViewState(workspaceStorageKey: string, filePath: string) {
  return readStoredEditorViewStates()[workspaceStorageKey]?.[filePath] ?? null;
}

function getSelectionReviewRange(
  selection: MonacoNamespace.Selection | MonacoNamespace.Range | null | undefined,
  model?: MonacoNamespace.editor.ITextModel | null
): ReviewThreadRange | null {
  if (!selection) {
    return null;
  }

  const startLine = Math.min(selection.startLineNumber, selection.endLineNumber);
  const endLine = Math.max(selection.startLineNumber, selection.endLineNumber);
  const sameDirection =
    selection.startLineNumber < selection.endLineNumber ||
    (selection.startLineNumber === selection.endLineNumber &&
      selection.startColumn <= selection.endColumn);
  const startColumn = sameDirection ? selection.startColumn : selection.endColumn;
  const endColumn = sameDirection ? selection.endColumn : selection.startColumn;

  if (startLine === endLine && startColumn === endColumn) {
    return null;
  }

  if (model && endLine > startLine && endColumn === 1) {
    const adjustedEndLine = endLine - 1;

    if (adjustedEndLine >= startLine) {
      return {
        endColumn: model.getLineMaxColumn(adjustedEndLine),
        endLine: adjustedEndLine,
        startColumn,
        startLine,
      };
    }
  }

  return {
    endColumn,
    endLine,
    startColumn,
    startLine,
  };
}

function formatReviewRangeLabel(
  range: ReviewThreadRange | null | undefined,
  fallbackLine: number | null | undefined
) {
  if (range) {
    return `${range.startLine}:${range.startColumn}-${range.endLine}:${range.endColumn}`;
  }

  return typeof fallbackLine === "number" ? String(fallbackLine) : null;
}

function buildReviewHoverMessage(
  thread: {
    body: string;
    line: number | null;
    path: string | null;
    range: ReviewThreadRange | null;
    title: string;
  }
) {
  return {
    value: [
      `**${thread.title}**`,
      thread.body,
      thread.path
        ? `Source: \`${thread.path}${formatReviewRangeLabel(thread.range, thread.line) ? `:${formatReviewRangeLabel(thread.range, thread.line)}` : ""}\``
        : null,
      "Double click to jump to the comment.",
    ]
      .filter((value): value is string => Boolean(value))
      .join("\n\n"),
  };
}

function buildReviewGutterTooltip(
  thread: {
    body: string;
    line: number | null;
    path: string | null;
    range: ReviewThreadRange | null;
    title: string;
  }
) {
  return [
    thread.title,
    thread.body,
    thread.path
      ? `Source: ${thread.path}${formatReviewRangeLabel(thread.range, thread.line) ? `:${formatReviewRangeLabel(thread.range, thread.line)}` : ""}`
      : null,
    "Double click to jump to the comment.",
  ]
    .filter((value): value is string => Boolean(value))
    .join("\n\n");
}

function threadContainsPosition(
  thread: {
    line: number | null;
    range: ReviewThreadRange | null;
  },
  position: { column: number; lineNumber: number }
) {
  if (thread.range) {
    const { endColumn, endLine, startColumn, startLine } = thread.range;

    if (
      position.lineNumber < startLine ||
      position.lineNumber > endLine
    ) {
      return false;
    }

    if (position.lineNumber === startLine && position.column < startColumn) {
      return false;
    }

    if (position.lineNumber === endLine && position.column > endColumn) {
      return false;
    }

    return true;
  }

  return thread.line === position.lineNumber;
}

function toSnippetSuggestion(
  monaco: MonacoInstance,
  completion: LatexCompletion,
  range: MonacoNamespace.IRange
) {
  return {
    detail: completion.detail,
    documentation: completion.detail,
    insertText: completion.insertText,
    insertTextRules:
      monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
    kind: completionKindFor(monaco, completion.kind),
    label: completion.label,
    range,
  };
}

function resolveEditorLanguage(filePath: string) {
  const extension = filePath.split(".").at(-1)?.toLowerCase() ?? "";

  if (extension === "bib") {
    return "texforge-bibtex";
  }

  if (["cls", "sty", "tex"].includes(extension)) {
    return "texforge-latex";
  }

  if (extension === "json") {
    return "json";
  }

  if (extension === "md") {
    return "markdown";
  }

  return "plaintext";
}

function renderPreviewLabel(filePath: string) {
  const extension = filePath.split(".").at(-1)?.toUpperCase() ?? "FILE";
  return extension;
}

const registerEditorLanguages: MonacoBeforeMount = (monaco) => {
  if (
    !monaco.languages
      .getLanguages()
      .some((language: { id: string }) => language.id === "texforge-latex")
  ) {
    monaco.languages.register({
      extensions: [".tex", ".cls", ".sty"],
      id: "texforge-latex",
    });
    monaco.languages.setMonarchTokensProvider("texforge-latex", {
      defaultToken: "",
      tokenizer: {
        root: [
          [/%.*$/, "comment"],
          [/\\begin(?=\{)/, "keyword.environment"],
          [/\\end(?=\{)/, "keyword.environment"],
          [/\\[a-zA-Z@]+[*]?/, "keyword.command"],
          [/\\./, "keyword.command"],
          [/\$\$/, { next: "@displayMath", token: "delimiter.math" }],
          [/\$/, { next: "@inlineMath", token: "delimiter.math" }],
          [/[\[\]]/, "delimiter.square"],
          [/[{}()]/, "delimiter.brace"],
          [/#\d/, "parameter"],
          [/([_^])(\{)/, ["operator", { next: "@group", token: "delimiter.brace" }]],
          [/[_^&#~]/, "operator"],
          [/\d+/, "number"],
        ],
        group: [
          [/\{/, { token: "delimiter.brace", next: "@push" }],
          [/\}/, { token: "delimiter.brace", next: "@pop" }],
          [/%.*$/, "comment"],
          [/\\[a-zA-Z@]+[*]?/, "keyword.command"],
          [/\\./, "keyword.command"],
          [/\$\$/, { next: "@displayMath", token: "delimiter.math" }],
          [/\$/, { next: "@inlineMath", token: "delimiter.math" }],
          [/[^\\%${}]+/, "string.argument"],
          [/[{}]/, "delimiter.brace"],
        ],
        inlineMath: [
          [/\$/, { next: "@pop", token: "delimiter.math" }],
          [/%.*$/, "comment"],
          [/\\[a-zA-Z@]+[*]?/, "keyword.command"],
          [/\\./, "keyword.command"],
          [/[{}[\]()]/, "delimiter.math"],
          [/[-+*/=<>!,:;]+/, "operator.math"],
          [/\d+(\.\d+)?/, "number"],
          [/[^\\$%]+/, "string.math"],
        ],
        displayMath: [
          [/\$\$/, { next: "@pop", token: "delimiter.math" }],
          [/%.*$/, "comment"],
          [/\\[a-zA-Z@]+[*]?/, "keyword.command"],
          [/\\./, "keyword.command"],
          [/[{}[\]()]/, "delimiter.math"],
          [/[-+*/=<>!,:;]+/, "operator.math"],
          [/\d+(\.\d+)?/, "number"],
          [/[^\\$%]+/, "string.math"],
        ],
      },
    });
  }

  if (
    !monaco.languages
      .getLanguages()
      .some((language: { id: string }) => language.id === "texforge-bibtex")
  ) {
    monaco.languages.register({
      extensions: [".bib"],
      id: "texforge-bibtex",
    });
    monaco.languages.setMonarchTokensProvider("texforge-bibtex", {
      defaultToken: "",
      tokenizer: {
        root: [
          [/%.*$/, "comment"],
          [/@[a-zA-Z]+/, "keyword.entry"],
          [/[{}]/, "delimiter.brace"],
          [/=/, "operator"],
          [/,/, "delimiter"],
          [/"([^"\\\\]|\\\\.)*"/, "string"],
          [/\d{4}/, "number"],
          [/[a-zA-Z_][\w:-]*(?=\s*=)/, "attribute.name"],
          [/[a-zA-Z0-9_:+-]+/, "identifier"],
        ],
      },
    });
  }

  if (!latexCompletionProviderRegistered) {
    latexCompletionProviderRegistered = true;
    monaco.languages.registerCompletionItemProvider("texforge-latex", {
      triggerCharacters: ["\\", "{", ","],
      provideCompletionItems(
        model: MonacoNamespace.editor.ITextModel,
        position: MonacoNamespace.Position
      ) {
        const linePrefix = model
          .getValueInRange({
            endColumn: position.column,
            endLineNumber: position.lineNumber,
            startColumn: 1,
            startLineNumber: position.lineNumber,
          });

        const commandMatch = linePrefix.match(/\\[a-zA-Z@]*$/);
        if (commandMatch) {
          const startColumn = position.column - commandMatch[0].length;
          const range = {
            endColumn: position.column,
            endLineNumber: position.lineNumber,
            startColumn,
            startLineNumber: position.lineNumber,
          };

          const commandPrefix = commandMatch[0].toLowerCase();
          return {
            suggestions: LATEX_COMMAND_COMPLETIONS.filter((completion) =>
              completion.label.toLowerCase().startsWith(commandPrefix)
            ).map((completion) => toSnippetSuggestion(monaco, completion, range)),
          };
        }

        const environmentMatch = linePrefix.match(
          /\\(?:begin|end)\{([^}]*)$/
        );
        if (environmentMatch) {
          const typedEnvironment = environmentMatch[1] ?? "";
          const range = {
            endColumn: position.column,
            endLineNumber: position.lineNumber,
            startColumn: position.column - typedEnvironment.length,
            startLineNumber: position.lineNumber,
          };
          const environmentPrefix = typedEnvironment.toLowerCase();

          return {
            suggestions: LATEX_ENVIRONMENT_COMPLETIONS.filter((completion) =>
              completion.label.toLowerCase().startsWith(environmentPrefix)
            ).map((completion) => ({
              detail: completion.detail,
              documentation: completion.detail,
              insertText: completion.insertText,
              kind: completionKindFor(monaco, completion.kind),
              label: completion.label,
              range,
            })),
          };
        }

        return { suggestions: [] };
      },
    });
  }

  monaco.editor.defineTheme("texforge-nocturne", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "6E7681", fontStyle: "italic" },
      { token: "keyword", foreground: "E7913A" },
      { token: "keyword.command", foreground: "F0A84B" },
      { token: "keyword.environment", foreground: "F6C177", fontStyle: "bold" },
      { token: "keyword.entry", foreground: "F0A84B", fontStyle: "bold" },
      { token: "string", foreground: "C7DCA8" },
      { token: "string.argument", foreground: "D8E0A5" },
      { token: "string.math", foreground: "89C2FF" },
      { token: "delimiter.math", foreground: "5FB3FF" },
      { token: "delimiter.brace", foreground: "AAB2BD" },
      { token: "delimiter.square", foreground: "8EAFD2" },
      { token: "operator", foreground: "C792EA" },
      { token: "operator.math", foreground: "7DCFFF" },
      { token: "number", foreground: "7DCFFF" },
      { token: "parameter", foreground: "FF9E64" },
      { token: "attribute.name", foreground: "8BD5CA" },
      { token: "identifier", foreground: "D6D8DE" },
    ],
    colors: {
      "editor.background": "#17191d",
      "editor.lineHighlightBackground": "#21252d",
      "editorLineNumber.foreground": "#5B6470",
      "editorLineNumber.activeForeground": "#E5E7EB",
      "editorCursor.foreground": "#F6C177",
      "editor.selectionBackground": "#2B3240",
    },
  });
};

export default function Editor() {
  const {
    activeFile,
    bibliography,
    content,
    diagnostics,
    dirtyOpenFiles,
    files,
    hasActiveProject,
    isDirty,
    isLoading,
    isSaving,
    lastSavedLabel,
    openFiles,
    project,
    reviewThreads,
    workspacePath,
    wordSuggestionsEnabled,
    zotero,
    ui: { editorJumpTarget, pendingCitationInsert },
    actions: {
      clearPendingCitationInsert,
      clearEditorJumpTarget,
      closeActiveFile,
      closeOpenFiles,
      highlightReviewThread,
      openFile,
      openProjectSwitcher,
      revealSourceInPreview,
      saveActiveFile,
      setContent,
    },
  } = useWorkspace();
  const editorRef = useRef<MonacoEditorInstance | null>(null);
  const completionProviderDisposableRef = useRef<{ dispose: () => void } | null>(null);
  const applyingExternalContentRef = useRef(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const tabContextMenuRef = useRef<HTMLDivElement | null>(null);
  const reviewDecorationsRef = useRef<string[]>([]);
  const lastRestoredViewStateKeyRef = useRef<string | null>(null);
  const persistViewStateTimeoutRef = useRef<number | null>(null);
  const [monaco, setMonaco] = useState<MonacoInstance | null>(null);
  const [cursorPosition, setCursorPosition] = useState({ column: 1, line: 1 });
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [tabContextMenu, setTabContextMenu] = useState<{
    path: string;
    x: number;
    y: number;
  } | null>(null);
  const [workspaceAssistIndex, setWorkspaceAssistIndex] = useState<WorkspaceAssistIndex>({
    customCommands: [],
    glossaryKeys: [],
    labels: [],
  });
  const activeFileRef = useRef(activeFile);
  const bibliographyEntriesRef = useRef(bibliography.entries);
  const contentRef = useRef(content);
  const filesRef = useRef(files);
  const workspaceCustomCommandsRef = useRef<WorkspaceLabel[]>([]);
  const workspaceGlossaryKeysRef = useRef<WorkspaceLabel[]>([]);
  const workspaceLabelsRef = useRef<WorkspaceLabel[]>([]);
  const zoteroItemsRef = useRef(zotero.items);
  const zoteroSearchCacheRef = useRef(new Map<string, ZoteroRemoteItem[]>());

  const openTabs = openFiles.map((path) => {
    const matchingFile = files.find((file) => file.path === path);

    return {
      name: matchingFile?.name ?? path.split("/").at(-1) ?? path,
      path,
    };
  });

  const hasActiveFile = activeFile.length > 0;
  const diagnosticsByPath = useMemo(() => {
    const nextValue = new Map<string, CompileDiagnostic[]>();

    diagnostics.forEach((diagnostic) => {
      if (!diagnostic.path) {
        return;
      }

      const existingValue = nextValue.get(diagnostic.path) ?? [];
      existingValue.push(diagnostic);
      nextValue.set(diagnostic.path, existingValue);
    });

    return nextValue;
  }, [diagnostics]);
  const activeFileDiagnostics = diagnosticsByPath.get(activeFile) ?? [];
  const activeFileErrorCount = activeFileDiagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  ).length;
  const activeFileWarningCount =
    activeFileDiagnostics.length - activeFileErrorCount;
  const activeFileReviewThreads = useMemo(
    () =>
      reviewThreads.filter(
        (thread) =>
          thread.path === activeFile &&
          thread.line !== null
      ),
    [activeFile, reviewThreads]
  );
  const editorLanguage = useMemo(
    () => resolveEditorLanguage(activeFile),
    [activeFile]
  );
  const activePreviewKind = useMemo(
    () => getWorkspacePreviewKind(activeFile),
    [activeFile]
  );
  const isPreviewFile = activePreviewKind !== "text";
  const rawFileUrl = activeFile
    ? `/api/file?mode=raw&path=${encodeURIComponent(activeFile)}`
    : "";
  const canEditText = hasActiveFile && !isPreviewFile;
  const workspaceStorageKey = useMemo(
    () => normalizeWorkspaceStorageKey(workspacePath),
    [workspacePath]
  );

  function persistCurrentEditorViewState() {
    const editor = editorRef.current;
    const model = editor?.getModel();

    if (!editor || !model) {
      return;
    }

    const currentPath = normalizeModelPath(model.uri.path);

    if (!currentPath) {
      return;
    }

    const viewState = editor.saveViewState();

    if (!viewState) {
      return;
    }

    writeStoredEditorViewState(workspaceStorageKey, currentPath, viewState);
  }

  function schedulePersistCurrentEditorViewState() {
    if (typeof window === "undefined") {
      return;
    }

    if (persistViewStateTimeoutRef.current !== null) {
      window.clearTimeout(persistViewStateTimeoutRef.current);
    }

    persistViewStateTimeoutRef.current = window.setTimeout(() => {
      persistViewStateTimeoutRef.current = null;
      persistCurrentEditorViewState();
    }, 180);
  }

  useEffect(() => {
    activeFileRef.current = activeFile;
  }, [activeFile]);

  const persistViewStateOnCleanup = useEffectEvent(() => {
    persistCurrentEditorViewState();
  });

  useEffect(() => {
    return () => {
      if (persistViewStateTimeoutRef.current !== null) {
        window.clearTimeout(persistViewStateTimeoutRef.current);
      }

      persistViewStateOnCleanup();
    };
  }, [workspaceStorageKey]);

  useEffect(() => {
    bibliographyEntriesRef.current = bibliography.entries;
  }, [bibliography.entries]);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  useEffect(() => {
    if (!tabContextMenu) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (
        tabContextMenuRef.current &&
        event.target instanceof Node &&
        tabContextMenuRef.current.contains(event.target)
      ) {
        return;
      }

      setTabContextMenu(null);
    };

    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [tabContextMenu]);

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();

    if (!editor || !model || normalizeModelPath(model.uri.path) !== activeFile) {
      return;
    }

    if (model.getValue() === content) {
      return;
    }

    const selections = editor.getSelections();
    const position = editor.getPosition();
    const scrollLeft = editor.getScrollLeft();
    const scrollTop = editor.getScrollTop();

    applyingExternalContentRef.current = true;
    model.pushEditOperations(
      selections ?? [],
      [
        {
          range: model.getFullModelRange(),
          text: content,
        },
      ],
      () => selections ?? null
    );

    if (selections) {
      editor.setSelections(selections);
    } else if (position) {
      editor.setPosition(position);
    }

    editor.setScrollLeft(scrollLeft);
    editor.setScrollTop(scrollTop);
    queueMicrotask(() => {
      applyingExternalContentRef.current = false;
    });
  }, [activeFile, content]);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  useEffect(() => {
    zoteroItemsRef.current = zotero.items;
  }, [zotero.items]);

  useEffect(() => {
    if (!isExportMenuOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (!exportMenuRef.current?.contains(event.target as Node)) {
        setIsExportMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [isExportMenuOpen]);

  useEffect(() => {
    workspaceLabelsRef.current = workspaceAssistIndex.labels;
    workspaceGlossaryKeysRef.current = workspaceAssistIndex.glossaryKeys;
    workspaceCustomCommandsRef.current = workspaceAssistIndex.customCommands;
  }, [workspaceAssistIndex]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch("/api/editor/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "workspace-index" }),
        });
        const data = (await response.json().catch(() => null)) as
          | { index?: Partial<WorkspaceAssistIndex>; ok?: boolean }
          | null;

        if (cancelled || !response.ok || !data?.index) {
          return;
        }

        setWorkspaceAssistIndex({
          customCommands: Array.isArray(data.index.customCommands)
            ? data.index.customCommands
            : [],
          glossaryKeys: Array.isArray(data.index.glossaryKeys)
            ? data.index.glossaryKeys
            : [],
          labels: Array.isArray(data.index.labels) ? data.index.labels : [],
        });
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [files]);

  useEffect(() => {
    if (
      !editorRef.current ||
      !editorJumpTarget ||
      editorJumpTarget.path !== activeFile
    ) {
      return;
    }

    editorRef.current.focus();
    editorRef.current.setSelection({
      endColumn: editorJumpTarget.endColumn,
      endLineNumber: editorJumpTarget.line,
      startColumn: editorJumpTarget.column,
      startLineNumber: editorJumpTarget.line,
    });
    editorRef.current.revealLineInCenter(editorJumpTarget.line);
    clearEditorJumpTarget();
  }, [activeFile, clearEditorJumpTarget, editorJumpTarget]);

  useEffect(() => {
    if (!editorRef.current || !pendingCitationInsert) {
      return;
    }

    const editor = editorRef.current;
    const selection = editor.getSelection();
    const position = editor.getPosition();

    if (!selection && !position) {
      return;
    }

    const range =
      selection ??
      {
        endColumn: position?.column ?? 1,
        endLineNumber: position?.lineNumber ?? 1,
        startColumn: position?.column ?? 1,
        startLineNumber: position?.lineNumber ?? 1,
      };

    editor.focus();
    editor.executeEdits("texforge-citation", [
      {
        forceMoveMarkers: true,
        range,
        text: `\\cite{${pendingCitationInsert.citationKey}}`,
      },
    ]);
    clearPendingCitationInsert(pendingCitationInsert.id);
  }, [clearPendingCitationInsert, pendingCitationInsert]);

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();

    if (
      !editor ||
      !model ||
      !activeFile ||
      isLoading ||
      isPreviewFile ||
      normalizeModelPath(model.uri.path) !== activeFile
    ) {
      return;
    }

    const restoreKey = `${workspaceStorageKey}:${activeFile}`;

    if (lastRestoredViewStateKeyRef.current === restoreKey) {
      return;
    }

    const storedViewState = readStoredEditorViewState(workspaceStorageKey, activeFile);

    if (storedViewState) {
      editor.restoreViewState(
        storedViewState as Parameters<typeof editor.restoreViewState>[0]
      );
    }

    const position = editor.getPosition();

    if (position) {
      setCursorPosition({
        column: position.column,
        line: position.lineNumber,
      });
    }

    lastRestoredViewStateKeyRef.current = restoreKey;
  }, [activeFile, isLoading, isPreviewFile, workspaceStorageKey]);

  useEffect(() => {
    if (!monaco) {
      return;
    }

    const diagnosticsOwner = "texforge-compile";
    const diagnosticsMap = new Map<string, CompileDiagnostic[]>();

    diagnostics.forEach((diagnostic) => {
      if (!diagnostic.path || diagnostic.line === null) {
        return;
      }

      const existingValue = diagnosticsMap.get(diagnostic.path) ?? [];
      existingValue.push(diagnostic);
      diagnosticsMap.set(diagnostic.path, existingValue);
    });

    monaco.editor.getModels().forEach((model) => {
      const modelPath = normalizeModelPath(model.uri.path);
      const markers =
        diagnosticsMap.get(modelPath)?.map((diagnostic) => ({
          endColumn: 999,
          endLineNumber: diagnostic.line ?? 1,
          message: buildMarkerMessage(diagnostic),
          severity:
            diagnostic.severity === "error"
              ? monaco.MarkerSeverity.Error
              : monaco.MarkerSeverity.Warning,
          startColumn: 1,
          startLineNumber: diagnostic.line ?? 1,
        })) ?? [];

      monaco.editor.setModelMarkers(model, diagnosticsOwner, markers);
    });
  }, [diagnostics, monaco]);

  useEffect(() => {
    const editor = editorRef.current;

    if (!editor || !monaco) {
      return;
    }

    const model = editor.getModel();

    if (!model || normalizeModelPath(model.uri.path) !== activeFile) {
      return;
    }

    reviewDecorationsRef.current = editor.deltaDecorations(
      reviewDecorationsRef.current,
      activeFileReviewThreads.map((thread) => ({
        options: {
          description: "texforge-review-thread",
          className:
            thread.status === "resolved"
              ? "texforge-review-line-highlight-resolved"
              : "texforge-review-line-highlight",
          glyphMarginClassName:
            thread.status === "resolved"
              ? "texforge-review-line-glyph-resolved"
              : "texforge-review-line-glyph",
          glyphMarginHoverMessage: buildReviewHoverMessage(thread),
          hoverMessage: buildReviewHoverMessage(thread),
          isWholeLine: thread.range === null,
          linesDecorationsClassName:
            thread.status === "resolved"
              ? "texforge-review-line-gutter-resolved"
              : "texforge-review-line-gutter",
          linesDecorationsTooltip: buildReviewGutterTooltip(thread),
          overviewRuler: {
            color:
              thread.status === "resolved"
                ? "rgba(150, 159, 173, 0.42)"
                : thread.status === "working"
                ? "rgba(132,184,255,0.85)"
                : "rgba(231,145,58,0.82)",
            position: monaco.editor.OverviewRulerLane.Right,
          },
        },
        range: thread.range
          ? new monaco.Range(
              thread.range.startLine,
              thread.range.startColumn,
              thread.range.endLine,
              thread.range.endColumn
            )
          : new monaco.Range(thread.line ?? 1, 1, thread.line ?? 1, 1),
      }))
    );

    return () => {
      reviewDecorationsRef.current = editor.deltaDecorations(
        reviewDecorationsRef.current,
        []
      );
    };
  }, [activeFile, activeFileReviewThreads, content, isLoading, monaco]);

  const copySelectedEditorExport = useEffectEvent(
    async (format: LatexExportFormat) => {
      if (!activeFile) {
        return;
      }

      const selectionExport = readSelectedEditorText();

      if (!selectionExport) {
        return;
      }

      const exportedContent = readSelectionExport(
        selectionExport.source,
        format,
        selectionExport.sourceRange
      );

      try {
        await navigator.clipboard.writeText(exportedContent);
        showExportStatus(
          format === "markdown"
            ? "Copied selection as Markdown"
            : "Copied selection as plain text"
        );
      } catch {
        showExportStatus("Clipboard unavailable");
      }
    }
  );

  const copySelectedEditorLlmExport = useEffectEvent(async () => {
    if (!activeFile) {
      return;
    }

    const selectionExport = readSelectedEditorText();

    if (!selectionExport) {
      return;
    }

    const exportedContent = readSelectionLlmExport(
      selectionExport.source,
      selectionExport.sourceRange
    );

    try {
      await navigator.clipboard.writeText(exportedContent);
      showExportStatus("Copied selection as LLM export");
    } catch {
      showExportStatus("Clipboard unavailable");
    }
  });

  const importClipboardToEditor = useEffectEvent(
    async (format: LatexImportFormat) => {
      const editor = editorRef.current;
      const model = editor?.getModel();
      const selection = editor?.getSelection();

      if (!editor || !model || !selection) {
        return;
      }

      let clipboardContent = "";

      try {
        clipboardContent = await navigator.clipboard.readText();
      } catch {
        showExportStatus("Clipboard unavailable");
        return;
      }

      if (!clipboardContent.trim()) {
        showExportStatus("Clipboard is empty");
        return;
      }

      const latex = createLatexImport(clipboardContent, format);

      if (!latex) {
        showExportStatus("No importable text found");
        return;
      }

      const startOffset = model.getOffsetAt(selection.getStartPosition());
      editor.pushUndoStop();
      editor.executeEdits(`texforge-import-${format}`, [
        {
          forceMoveMarkers: true,
          range: selection,
          text: latex,
        },
      ]);
      editor.pushUndoStop();
      editor.setPosition(model.getPositionAt(startOffset + latex.length));
      editor.focus();
      showExportStatus(
        format === "markdown"
          ? "Imported Markdown as LaTeX"
          : format === "llm"
            ? "Imported LLM text as LaTeX"
            : "Imported plain text as LaTeX"
      );
    }
  );

  useEffect(() => {
    const editor = editorRef.current;

    if (!editor || !monaco) {
      return;
    }

    const mouseDownDisposable = editor.onMouseDown((event) => {
      if (
        event.event.detail < 2 ||
        !event.target.position
      ) {
        return;
      }

      const supportedTargetTypes = new Set([
        monaco.editor.MouseTargetType.CONTENT_EMPTY,
        monaco.editor.MouseTargetType.CONTENT_TEXT,
        monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN,
        monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS,
        monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS,
      ]);

      if (!supportedTargetTypes.has(event.target.type)) {
        return;
      }

      const matchingThread = activeFileReviewThreads.find(
        (thread) =>
          threadContainsPosition(thread, {
            column: event.target.position?.column ?? 1,
            lineNumber: event.target.position?.lineNumber ?? 1,
          })
      );

      if (!matchingThread) {
        return;
      }

      highlightReviewThread(matchingThread.id);
    });

    const addReviewActionDisposable = editor.addAction({
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.5,
      id: "texforge-add-review-note",
      label: "New review comment",
      run: async () => {
        const position = editor.getPosition();

        if (!position || !activeFileRef.current) {
          return;
        }

        window.dispatchEvent(
          new CustomEvent("texforge:start-source-review-note", {
            detail: {
              line: position.lineNumber,
              path: activeFileRef.current,
              range: getSelectionReviewRange(
                editor.getSelection(),
                editor.getModel()
              ),
              title: "Source note",
            },
          })
        );
      },
    });
    const exportSelectionMarkdownActionDisposable = editor.addAction({
      contextMenuGroupId: "9_cutcopypaste",
      contextMenuOrder: 2.1,
      id: "texforge-export-selection-markdown",
      label: "Export selection as Markdown",
      precondition: "editorHasSelection",
      run: async () => {
        await copySelectedEditorExport("markdown");
      },
    });
    const exportSelectionPlainActionDisposable = editor.addAction({
      contextMenuGroupId: "9_cutcopypaste",
      contextMenuOrder: 2.2,
      id: "texforge-export-selection-plain",
      label: "Export selection as plain text",
      precondition: "editorHasSelection",
      run: async () => {
        await copySelectedEditorExport("plain");
      },
    });
    const exportSelectionLlmActionDisposable = editor.addAction({
      contextMenuGroupId: "9_cutcopypaste",
      contextMenuOrder: 2.3,
      id: "texforge-export-selection-llm",
      label: "Export selection as LLM handoff",
      precondition: "editorHasSelection",
      run: async () => {
        await copySelectedEditorLlmExport();
      },
    });
    const importMarkdownActionDisposable = editor.addAction({
      contextMenuGroupId: "9_cutcopypaste",
      contextMenuOrder: 3.1,
      id: "texforge-import-markdown",
      label: "Import Markdown from clipboard",
      run: async () => {
        await importClipboardToEditor("markdown");
      },
    });
    const importPlainActionDisposable = editor.addAction({
      contextMenuGroupId: "9_cutcopypaste",
      contextMenuOrder: 3.2,
      id: "texforge-import-plain",
      label: "Import plain text from clipboard",
      run: async () => {
        await importClipboardToEditor("plain");
      },
    });
    const importLlmActionDisposable = editor.addAction({
      contextMenuGroupId: "9_cutcopypaste",
      contextMenuOrder: 3.3,
      id: "texforge-import-llm",
      label: "Import LLM text from clipboard",
      run: async () => {
        await importClipboardToEditor("llm");
      },
    });

    return () => {
      mouseDownDisposable.dispose();
      addReviewActionDisposable.dispose();
      exportSelectionMarkdownActionDisposable.dispose();
      exportSelectionPlainActionDisposable.dispose();
      exportSelectionLlmActionDisposable.dispose();
      importMarkdownActionDisposable.dispose();
      importPlainActionDisposable.dispose();
      importLlmActionDisposable.dispose();
    };
  }, [activeFileReviewThreads, highlightReviewThread, monaco]);

  useEffect(() => {
    if (!monaco) {
      return;
    }

    completionProviderDisposableRef.current?.dispose();

    completionProviderDisposableRef.current = monaco.languages.registerCompletionItemProvider(
      "texforge-latex",
      {
        triggerCharacters: ["\\", "{", ",", "/"],
        async provideCompletionItems(
          model: MonacoNamespace.editor.ITextModel,
          position: MonacoNamespace.Position
        ) {
          const linePrefix = model.getValueInRange({
            endColumn: position.column,
            endLineNumber: position.lineNumber,
            startColumn: 1,
            startLineNumber: position.lineNumber,
          });

          const citeMatch = linePrefix.match(
            /\\(?:[A-Za-z]*cite[A-Za-z]*|nocite)\*?(?:\[[^\]]*\])*\{([^}]*)$/
          );

          if (citeMatch) {
            const rawCiteQuery = citeMatch[1] ?? "";
            const activeSegment = rawCiteQuery.split(",").at(-1)?.trimStart() ?? "";
            const normalizedQuery = normalizeLookupValue(activeSegment);
            const startColumn = position.column - activeSegment.length;
            const range = {
              endColumn: position.column,
              endLineNumber: position.lineNumber,
              startColumn,
              startLineNumber: position.lineNumber,
            };
            const localSuggestions = bibliographyEntriesRef.current
              .map((entry) => ({
                entry,
                score: Math.max(
                  scoreLookupMatch(entry.citationKey, normalizedQuery),
                  scoreLookupMatch(createBibliographyLookupText(entry), normalizedQuery)
                ),
              }))
              .filter((candidate) => candidate.score > 0 || normalizedQuery.length === 0)
              .sort((left, right) => {
                if (right.score !== left.score) {
                  return right.score - left.score;
                }

                return left.entry.citationKey.localeCompare(right.entry.citationKey);
              })
              .slice(0, 8)
              .map((candidate) => ({
                detail: formatBibliographyMeta(candidate.entry),
                documentation: {
                  isTrusted: true,
                  value: [
                    `**${candidate.entry.citationKey}**`,
                    candidate.entry.title ? candidate.entry.title : null,
                    formatBibliographyMeta(candidate.entry),
                    `Source: \`${candidate.entry.path}\``,
                  ]
                    .filter((value): value is string => Boolean(value))
                    .join("\n\n"),
                },
                insertText: candidate.entry.citationKey,
                kind: monaco.languages.CompletionItemKind.Reference,
                label: candidate.entry.citationKey,
                range,
                sortText: `0-${candidate.entry.citationKey}`,
              }));

            let zoteroSuggestions: Array<{
              detail: string;
              documentation: { isTrusted: true; value: string };
              insertText: string;
              kind: MonacoNamespace.languages.CompletionItemKind;
              label: string;
              range: MonacoNamespace.IRange;
              sortText: string;
            }> = [];

            const zoteroSeedItems =
              normalizedQuery.length === 0
                ? zoteroItemsRef.current
                : zoteroItemsRef.current.filter((item) =>
                    createZoteroLookupText(item).includes(normalizedQuery)
                  );

            if (normalizedQuery.length > 0) {
              if (!zoteroSearchCacheRef.current.has(normalizedQuery)) {
                try {
                  const response = await fetch("/api/editor/completions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "zotero-search",
                      limit: 8,
                      query: activeSegment.trim(),
                    }),
                  });
                  const data = (await response.json().catch(() => null)) as
                    | { items?: ZoteroRemoteItem[]; ok?: boolean }
                    | null;

                  if (response.ok) {
                    zoteroSearchCacheRef.current.set(
                      normalizedQuery,
                      Array.isArray(data?.items) ? data.items : []
                    );
                  }
                } catch {}
              }
            }

            const mergedZoteroItems = [
              ...zoteroSeedItems,
              ...(zoteroSearchCacheRef.current.get(normalizedQuery) ?? []),
            ].filter(
              (item, index, collection) =>
                collection.findIndex(
                  (candidate) => candidate.citationKey === item.citationKey
                ) === index
            );

            zoteroSuggestions = mergedZoteroItems
              .map((item) => ({
                item,
                score: Math.max(
                  scoreLookupMatch(item.citationKey, normalizedQuery),
                  scoreLookupMatch(createZoteroLookupText(item), normalizedQuery)
                ),
              }))
              .filter((candidate) => candidate.score > 0 || normalizedQuery.length === 0)
              .sort((left, right) => {
                if (right.score !== left.score) {
                  return right.score - left.score;
                }

                return left.item.citationKey.localeCompare(right.item.citationKey);
              })
              .slice(0, 8)
              .map((candidate) => ({
                detail: `${formatZoteroMeta(candidate.item)} · Zotero`,
                documentation: {
                  isTrusted: true as const,
                  value: [
                    `**${candidate.item.citationKey}**`,
                    candidate.item.title ? candidate.item.title : null,
                    formatZoteroMeta(candidate.item),
                    candidate.item.formattedReference,
                  ]
                    .filter((value): value is string => Boolean(value))
                    .join("\n\n"),
                },
                insertText: candidate.item.citationKey,
                kind: monaco.languages.CompletionItemKind.Reference,
                label: candidate.item.citationKey,
                range,
                sortText: `1-${candidate.item.citationKey}`,
              }));

            return {
              suggestions: [...localSuggestions, ...zoteroSuggestions].filter(
                (item, index, collection) =>
                  collection.findIndex(
                    (candidate) => candidate.label === item.label
                  ) === index
              ),
            };
          }

          const referenceMatch = linePrefix.match(
            /\\(?:auto|eq|page|name|v|full|[cC])?ref\*?\{([^}]*)$/
          );

          if (referenceMatch) {
            const rawRefQuery = referenceMatch[1] ?? "";
            const typedLabel = rawRefQuery.split(",").at(-1)?.trimStart() ?? "";
            const normalizedQuery = normalizeLookupValue(typedLabel);
            const localLabels = extractLabelsFromText(
              contentRef.current,
              activeFileRef.current
            );
            const allLabels = [...workspaceLabelsRef.current, ...localLabels].filter(
              (label, index, collection) =>
                collection.findIndex(
                  (candidate) => candidate.value === label.value
                ) === index
            );

            return {
              suggestions: allLabels
                .filter((label) =>
                  normalizedQuery.length === 0
                    ? true
                    : normalizeLookupValue(label.value).includes(normalizedQuery)
                )
                .sort((left, right) => left.value.localeCompare(right.value))
                .slice(0, 32)
                .map((label) => ({
                  detail: label.path,
                  documentation: {
                    isTrusted: true as const,
                    value: `Label from \`${label.path}\``,
                  },
                  insertText: label.value,
                  kind: monaco.languages.CompletionItemKind.Reference,
                  label: label.value,
                  range: {
                    endColumn: position.column,
                    endLineNumber: position.lineNumber,
                    startColumn: position.column - typedLabel.length,
                    startLineNumber: position.lineNumber,
                  },
                })),
            };
          }

          const glossaryMatch = linePrefix.match(
            /\\(?:[gG]ls(?:pl)?|acr(?:short|long|full)|ac(?:s|l|f|p)?)\*?(?:\[[^\]]*\])*\{([^}]*)$/
          );

          if (glossaryMatch) {
            const typedKey = glossaryMatch[1] ?? "";
            const normalizedQuery = normalizeLookupValue(typedKey);
            const localKeys = extractGlossaryKeysFromText(
              contentRef.current,
              activeFileRef.current
            );
            const allKeys = [
              ...workspaceGlossaryKeysRef.current,
              ...localKeys,
            ].filter(
              (entry, index, collection) =>
                collection.findIndex(
                  (candidate) => candidate.value === entry.value
                ) === index
            );

            return {
              suggestions: allKeys
                .filter((entry) =>
                  normalizedQuery.length === 0
                    ? true
                    : normalizeLookupValue(entry.value).includes(normalizedQuery)
                )
                .sort((left, right) => left.value.localeCompare(right.value))
                .slice(0, 32)
                .map((entry) => ({
                  detail: `Glossary / Acronym · ${entry.path}`,
                  documentation: {
                    isTrusted: true as const,
                    value: `Defined in \`${entry.path}\``,
                  },
                  insertText: entry.value,
                  kind: monaco.languages.CompletionItemKind.Constant,
                  label: entry.value,
                  range: {
                    endColumn: position.column,
                    endLineNumber: position.lineNumber,
                    startColumn: position.column - typedKey.length,
                    startLineNumber: position.lineNumber,
                  },
                })),
            };
          }

          const includeMatch = linePrefix.match(
            /\\(input|include|bibliography|addbibresource)\{([^}]*)$/
          );

          if (includeMatch) {
            const includeCommand = includeMatch[1] as
              | "addbibresource"
              | "bibliography"
              | "include"
              | "input";
            const typedPath = includeMatch[2] ?? "";
            const normalizedQuery = normalizeLookupValue(typedPath);
            const includeTargets = getTexIncludeTargets(
              filesRef.current,
              includeCommand
            );

            return {
              suggestions: includeTargets
                .filter((target) =>
                  normalizedQuery.length === 0
                    ? true
                    : normalizeLookupValue(target.label).includes(normalizedQuery) ||
                      normalizeLookupValue(target.detail).includes(normalizedQuery)
                )
                .sort((left, right) => left.label.localeCompare(right.label))
                .slice(0, 24)
                .map((target) => ({
                  detail: target.detail,
                  documentation: {
                    isTrusted: true as const,
                    value: `Project file: \`${target.detail}\``,
                  },
                  insertText: target.insertText,
                  kind: completionKindFor(monaco, target.kind),
                  label: target.label,
                  range: {
                    endColumn: position.column,
                    endLineNumber: position.lineNumber,
                    startColumn: position.column - typedPath.length,
                    startLineNumber: position.lineNumber,
                  },
                })),
            };
          }

          const customCommandMatch = linePrefix.match(/\\[a-zA-Z@]+$/);
          if (customCommandMatch) {
            const commandPrefix = customCommandMatch[0].toLowerCase();
            const builtInSet = new Set(
              LATEX_COMMAND_COMPLETIONS.map((item) => item.label.toLowerCase())
            );
            const localCommands = extractCustomCommandsFromText(
              contentRef.current,
              activeFileRef.current
            );
            const allCustomCommands = [
              ...workspaceCustomCommandsRef.current,
              ...localCommands,
            ].filter(
              (entry, index, collection) =>
                !builtInSet.has(entry.value.toLowerCase()) &&
                collection.findIndex(
                  (candidate) => candidate.value === entry.value
                ) === index
            );

            return {
              suggestions: allCustomCommands
                .filter((entry) =>
                  entry.value.toLowerCase().startsWith(commandPrefix)
                )
                .slice(0, 20)
                .map((entry) => ({
                  detail: `Project macro · ${entry.path}`,
                  documentation: {
                    isTrusted: true as const,
                    value: `Custom command defined in \`${entry.path}\``,
                  },
                  insertText: entry.value,
                  kind: monaco.languages.CompletionItemKind.Function,
                  label: entry.value,
                  range: {
                    endColumn: position.column,
                    endLineNumber: position.lineNumber,
                    startColumn: position.column - customCommandMatch[0].length,
                    startLineNumber: position.lineNumber,
                  },
                })),
            };
          }

          return { suggestions: [] };
        },
      }
    );

    return () => {
      completionProviderDisposableRef.current?.dispose();
      completionProviderDisposableRef.current = null;
    };
  }, [monaco]);

  function readExport(format: LatexExportFormat) {
    return createReadableLatexExport(content, format, {
      exportConfig: project.config.export,
      reviewThreads: activeFileReviewThreads,
    });
  }

  function readSelectionExport(
    source: string,
    format: LatexExportFormat,
    sourceRange: LatexExportSourceRange
  ) {
    return createReadableLatexExport(source, format, {
      exportConfig: project.config.export,
      reviewThreads: activeFileReviewThreads,
      sourceRange,
    });
  }

  function readLlmExport() {
    return createLlmLatexExport(content, {
      exportConfig: project.config.export,
      filePath: activeFile,
      projectName: project.config.projectName,
      reviewThreads: activeFileReviewThreads,
    });
  }

  function readSelectionLlmExport(
    source: string,
    sourceRange: LatexExportSourceRange
  ) {
    return createLlmLatexExport(source, {
      exportConfig: project.config.export,
      filePath: activeFile,
      includeMetadata: false,
      projectName: project.config.projectName,
      reviewThreads: activeFileReviewThreads,
      sourceRange,
    });
  }

  function readSelectedEditorText() {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const selection = editor?.getSelection();

    if (!editor || !model || !selection || selection.isEmpty()) {
      showExportStatus("Select text to export");
      return null;
    }

    const selectedText = model.getValueInRange(selection);

    if (!selectedText.trim()) {
      return null;
    }

    return {
      source: selectedText,
      sourceRange: {
        endColumn: selection.endColumn,
        endLine: selection.endLineNumber,
        startColumn: selection.startColumn,
        startLine: selection.startLineNumber,
      },
    };
  }

  function showExportStatus(message: string) {
    setExportStatus(message);
    window.setTimeout(() => {
      setExportStatus((currentValue) => (currentValue === message ? null : currentValue));
    }, 2400);
  }

  async function copyActiveFileExport(format: LatexExportFormat) {
    if (!activeFile) {
      return;
    }

    const exportedContent = readExport(format);

    try {
      await navigator.clipboard.writeText(exportedContent);
      setIsExportMenuOpen(false);
      showExportStatus(format === "markdown" ? "Copied Markdown" : "Copied plain text");
    } catch {
      setIsExportMenuOpen(false);
      showExportStatus("Clipboard unavailable");
    }
  }

  async function copyActiveFileLlmExport() {
    if (!activeFile) {
      return;
    }

    const exportedContent = readLlmExport();

    try {
      await navigator.clipboard.writeText(exportedContent);
      setIsExportMenuOpen(false);
      showExportStatus("Copied LLM export");
    } catch {
      setIsExportMenuOpen(false);
      showExportStatus("Clipboard unavailable");
    }
  }

  function downloadActiveFileExport(format: LatexExportFormat) {
    if (!activeFile) {
      return;
    }

    const exportedContent = readExport(format);
    const blob = new Blob([exportedContent], {
      type: format === "markdown" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8",
    });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = createExportFileName(activeFile, format);
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
    setIsExportMenuOpen(false);
    showExportStatus(format === "markdown" ? "Downloaded Markdown" : "Downloaded plain text");
  }

  function downloadActiveFileLlmExport() {
    if (!activeFile) {
      return;
    }

    const exportedContent = readLlmExport();
    const blob = new Blob([exportedContent], {
      type: "text/markdown;charset=utf-8",
    });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = createLlmExportFileName(activeFile);
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
    setIsExportMenuOpen(false);
    showExportStatus("Downloaded LLM export");
  }

  function handleTabWheel(event: WheelEvent<HTMLDivElement>) {
    const container = tabListRef.current;

    if (!container || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
      return;
    }

    event.preventDefault();
    container.scrollLeft += event.deltaY;
  }

  async function handleTabCloseAction(
    action: "all" | "left" | "others" | "right",
    path: string
  ) {
    const tabIndex = openTabs.findIndex((tab) => tab.path === path);

    if (tabIndex < 0) {
      setTabContextMenu(null);
      return;
    }

    let targetPaths: string[] = [];

    switch (action) {
      case "all":
        targetPaths = openTabs.map((tab) => tab.path);
        break;
      case "left":
        targetPaths = openTabs.slice(0, tabIndex).map((tab) => tab.path);
        break;
      case "others":
        targetPaths = openTabs
          .filter((tab) => tab.path !== path)
          .map((tab) => tab.path);
        break;
      case "right":
        targetPaths = openTabs.slice(tabIndex + 1).map((tab) => tab.path);
        break;
    }

    setTabContextMenu(null);

    if (targetPaths.length === 0) {
      return;
    }

    await closeOpenFiles(targetPaths);
  }

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-[14px] border border-[var(--tf-border)] bg-[var(--tf-panel)] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <div className="shrink-0 border-b border-[var(--tf-border)] bg-[rgba(255,255,255,0.015)]">
        <div className="flex items-center gap-2 px-2 py-1.5">
          <div
            ref={tabListRef}
            onWheel={handleTabWheel}
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden pb-0.5"
          >
            {openTabs.map((file) => {
              const active = file.path === activeFile;
              const dirty = dirtyOpenFiles.includes(file.path);

              return (
                <div
                  key={file.path}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setTabContextMenu({
                      path: file.path,
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                  className={`flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 transition ${
                    active
                      ? "bg-white/[0.07] text-[var(--tf-text)]"
                      : "text-[var(--tf-text-muted)] hover:bg-white/[0.04] hover:text-[var(--tf-text)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void openFile(file.path)}
                    className="flex items-center gap-1.5 text-[13px] font-medium"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        dirty ? "bg-[var(--tf-accent)]" : "bg-[var(--tf-border)]"
                      }`}
                    />
                    {file.name}
                  </button>
                  {openTabs.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => void closeActiveFile(file.path)}
                      className="flex h-4 w-4 items-center justify-center rounded text-[9px] text-[var(--tf-text-muted)] transition hover:bg-white/[0.07] hover:text-[var(--tf-text)]"
                    >
                      x
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>

          {tabContextMenu ? (
            <div
              ref={tabContextMenuRef}
              className="fixed z-40 w-40 rounded-[14px] border border-[var(--tf-border)] bg-[rgba(17,21,28,0.98)] p-1.5 shadow-[0_20px_45px_rgba(0,0,0,0.35)] backdrop-blur"
              style={{ left: tabContextMenu.x, top: tabContextMenu.y }}
            >
              <button
                type="button"
                onClick={() => void handleTabCloseAction("all", tabContextMenu.path)}
                className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
              >
                Close all
              </button>
              <button
                type="button"
                onClick={() => void handleTabCloseAction("left", tabContextMenu.path)}
                className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
              >
                Close to the left
              </button>
              <button
                type="button"
                onClick={() => void handleTabCloseAction("right", tabContextMenu.path)}
                className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
              >
                Close to the right
              </button>
              <button
                type="button"
                onClick={() => void handleTabCloseAction("others", tabContextMenu.path)}
                className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
              >
                Close others
              </button>
            </div>
          ) : null}

          <div className="flex shrink-0 items-center gap-1">
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setIsExportMenuOpen((currentValue) => !currentValue)}
                disabled={!canEditText || isLoading}
                className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
              >
                File export
              </button>

              {isExportMenuOpen ? (
                <div className="absolute right-0 top-7 z-20 w-44 rounded-[14px] border border-[var(--tf-border)] bg-[rgba(17,21,28,0.98)] p-1.5 shadow-[0_20px_45px_rgba(0,0,0,0.35)] backdrop-blur">
                  <button
                    type="button"
                    onClick={() => void copyActiveFileExport("markdown")}
                    className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
                  >
                    Copy as Markdown
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyActiveFileExport("plain")}
                    className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
                  >
                    Copy as plain text
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyActiveFileLlmExport()}
                    className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
                  >
                    Copy LLM export
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadActiveFileExport("markdown")}
                    className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
                  >
                    Download Markdown
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadActiveFileExport("plain")}
                    className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
                  >
                    Download plain text
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadActiveFileLlmExport()}
                    className="w-full rounded-[10px] px-2.5 py-2 text-left text-[11px] text-[var(--tf-text)] transition hover:bg-white/[0.05]"
                  >
                    Download LLM export
                  </button>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() =>
                void revealSourceInPreview({
                  column: cursorPosition.column,
                  line: cursorPosition.line,
                  path: activeFile,
                })
              }
              disabled={!canEditText || isLoading}
              className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
            >
              Reveal
            </button>
            <button
              type="button"
              onClick={() => void saveActiveFile()}
              disabled={!canEditText || isLoading}
              className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-60"
            >
              {canEditText ? (isSaving ? "Saving..." : isDirty ? "Save" : "Saved") : "Preview"}
            </button>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2.5 border-t border-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--tf-text-muted)]">
          <span className={isDirty ? "text-[#f3bf80]" : ""}>
            {canEditText ? (isDirty ? "Unsaved changes" : "Saved") : "Preview"}
          </span>
          {dirtyOpenFiles.length > 1 ? (
            <span>{dirtyOpenFiles.length} unsaved tabs</span>
          ) : null}
          {activeFileErrorCount > 0 ? (
            <span className="text-[#f1a29d]">
              {activeFileErrorCount} error{activeFileErrorCount === 1 ? "" : "s"}
            </span>
          ) : null}
          {activeFileWarningCount > 0 ? (
            <span className="text-[#f3bf80]">
              {activeFileWarningCount} warning{activeFileWarningCount === 1 ? "" : "s"}
            </span>
          ) : null}
          {lastSavedLabel && lastSavedLabel !== "Not yet" ? (
            <span className="truncate">Saved {lastSavedLabel}</span>
          ) : null}
          {exportStatus ? <span className="text-[#b7d6ff]">{exportStatus}</span> : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 bg-[#17191d]">
        {hasActiveFile ? (
          isPreviewFile ? (
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-between border-b border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] px-4 py-2">
                <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--tf-text-muted)]">
                  {renderPreviewLabel(activeFile)} preview
                </div>
                <a
                  href={rawFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                >
                  Open raw
                </a>
              </div>
              <div className="min-h-0 flex-1 overflow-auto p-4">
                {activePreviewKind === "pdf" ? (
                  <iframe
                    key={rawFileUrl}
                    src={rawFileUrl}
                    title={activeFile}
                    className="h-full w-full rounded-[14px] border border-[var(--tf-border)] bg-white"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      key={rawFileUrl}
                      src={rawFileUrl}
                      alt={activeFile}
                      className="max-h-full max-w-full rounded-[14px] border border-[var(--tf-border)] bg-[rgba(255,255,255,0.02)] object-contain shadow-[0_18px_48px_rgba(0,0,0,0.3)]"
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <MonacoEditor
              height="100%"
              language={editorLanguage}
              path={activeFile}
              saveViewState
              beforeMount={registerEditorLanguages}
              onMount={(editor, nextMonaco) => {
                editorRef.current = editor;
                setMonaco(nextMonaco);
                const position = editor.getPosition();

                if (position) {
                  setCursorPosition({
                    column: position.column,
                    line: position.lineNumber,
                  });
                }

                editor.onDidChangeCursorPosition((event) => {
                  setCursorPosition({
                    column: event.position.column,
                    line: event.position.lineNumber,
                  });
                  schedulePersistCurrentEditorViewState();
                });
                editor.onDidScrollChange(() => {
                  schedulePersistCurrentEditorViewState();
                });
                editor.onDidBlurEditorText(() => {
                  persistCurrentEditorViewState();
                });
              }}
              theme="texforge-nocturne"
              defaultValue={content}
              onChange={(value, event) => {
                if (!applyingExternalContentRef.current) {
                  setContent(
                    value ?? "",
                    event.changes.map((change) => ({
                      range: {
                        endColumn: change.range.endColumn,
                        endLineNumber: change.range.endLineNumber,
                        startColumn: change.range.startColumn,
                        startLineNumber: change.range.startLineNumber,
                      },
                      text: change.text,
                    }))
                  );
                }

                schedulePersistCurrentEditorViewState();
              }}
              options={{
                quickSuggestions: {
                  comments: false,
                  other: true,
                  strings: true,
                },
                fixedOverflowWidgets: true,
                minimap: { enabled: false },
                fontFamily:
                  '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace',
                fontSize: 15,
                lineHeight: 24,
                padding: { top: 18 },
                smoothScrolling: true,
                wordWrap: "bounded",
                scrollBeyondLastLine: false,
                overviewRulerBorder: false,
                renderLineHighlight: "gutter",
                glyphMargin: true,
                snippetSuggestions: "top",
                suggestOnTriggerCharacters: true,
                tabSize: 2,
                wordBasedSuggestions: wordSuggestionsEnabled ? "currentDocument" : "off",
              }}
            />
          )
        ) : !hasActiveProject ? (
          <div className="flex h-full items-center justify-center px-6 text-center">
            <div className="max-w-md rounded-2xl border border-[var(--tf-border)] bg-[rgba(9,12,18,0.42)] px-6 py-7">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[var(--tf-accent)]">
                No active project
              </div>
              <h2 className="mt-2 font-serif text-xl text-[var(--tf-text)]">
                Open or create a LaTeX project
              </h2>
              <p className="mt-2 text-xs leading-5 text-[var(--tf-text-soft)]">
                Files, Git version control, citations, and builds belong to a project
                folder. Choose a project from the Explorer or start a new one below.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openProjectSwitcher("create")}
                  className="rounded-lg bg-[var(--tf-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--tf-accent-ink)] transition hover:brightness-105"
                >
                  Create project
                </button>
                <button
                  type="button"
                  onClick={() => openProjectSwitcher("import")}
                  className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                >
                  Import project
                </button>
                <button
                  type="button"
                  onClick={() => openProjectSwitcher("clone")}
                  className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text)] transition hover:border-[var(--tf-border-strong)] hover:bg-white/[0.06]"
                >
                  Clone repository
                </button>
                <button
                  type="button"
                  onClick={() => openProjectSwitcher()}
                  className="rounded-lg border border-[var(--tf-border)] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[var(--tf-text-soft)] transition hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)]"
                >
                  Browse projects
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center">
            <div className="max-w-sm">
              <div className="text-xs uppercase tracking-[0.22em] text-[var(--tf-text-muted)]">
                No file selected
              </div>
              <p className="mt-3 text-sm leading-6 text-[var(--tf-text-soft)]">
                Open a `.tex`, `.bib`, `.pdf`, or image file from the workspace tree
                to edit or inspect it.
              </p>
            </div>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="border-t border-[var(--tf-border)] bg-[var(--tf-surface)] px-4 py-2 text-sm text-[var(--tf-text-soft)]">
          Loading file contents...
        </div>
      ) : null}
    </section>
  );
}
