import { normalizeWorkspacePath } from "@/lib/server/workspace";
import type { CompileDiagnostic } from "@/lib/workspace/types";

const DIRECT_FILE_LINE_PATTERN =
  /^(?:\.\/)?([^:\r\n]+?\.(?:bib|cls|ltx|sty|tex)):(\d+):\s*(.+)$/;
const WARNING_WITH_LINE_PATTERN =
  /^(?:(LaTeX)|Package\s+([A-Za-z0-9@._-]+)|Class\s+([A-Za-z0-9@._-]+))\s+Warning:\s*(.+?) on input line (\d+)\.?$/;
const WARNING_PATTERN =
  /^(?:(LaTeX)|Package\s+([A-Za-z0-9@._-]+)|Class\s+([A-Za-z0-9@._-]+))\s+Warning:\s*(.+)$/;
const BIBER_LINE_PATTERN = /^(ERROR|WARN)\s+-\s+(.+)$/;
const BIBTEX_ERROR_PATTERN = /^(.+?)---line (\d+) of file (.+)$/;
const BIBTEX_WARNING_PATTERN = /^Warning--(.+)$/;
const BIBTEX_WARNING_LINE_PATTERN = /^--line (\d+) of file (.+)$/;
const MAKEGLOSSARIES_ERROR_PATTERN =
  /^(?:makeglossaries|xindy|makeindex)(?:\.exe)?:\s*(.+)$/i;
const MISSING_GLOSSARY_STYLE_PATTERN =
  /^\*{2,}\s*(Input (?:style|index) file\s+.+not found.*)$/i;
const OPEN_FILE_TOKEN_PATTERN =
  /\((?:\.\/)?([^\s()"']+\.(?:bib|cls|ltx|sty|tex))/g;

const LATEXMK_RUN_HEADER_PATTERN = /^Run number \d+ of rule '([^']+)'$/;

function filterFinalLatexmkPassLog(log: string) {
  const lines = log.split(/\r?\n/);
  const sections: Array<{ lines: string[]; rule: string }> = [];
  let currentSection: { lines: string[]; rule: string } | null = null;

  for (const line of lines) {
    const headerMatch = line.match(LATEXMK_RUN_HEADER_PATTERN);
    if (headerMatch) {
      currentSection = { lines: [line], rule: headerMatch[1].trim() };
      sections.push(currentSection);
      continue;
    }

    if (currentSection) {
      currentSection.lines.push(line);
    }
  }

  if (sections.length <= 1) {
    return log;
  }

  const lastIndexByRule = new Map<string, number>();
  sections.forEach((section, idx) => {
    lastIndexByRule.set(section.rule, idx);
  });

  return sections
    .filter((section, idx) => lastIndexByRule.get(section.rule) === idx)
    .flatMap((section) => section.lines)
    .join("\n");
}

export function parseCompileDiagnostics(log: string, fallbackPath: string) {
  const diagnostics: CompileDiagnostic[] = [];
  const lines = filterFinalLatexmkPassLog(log).split(/\r?\n/);
  const fileStack: string[] = [fallbackPath];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    updateFileStack(fileStack, line, fallbackPath);
    const currentFile = fileStack.at(-1) ?? fallbackPath;

    const directMatch = line.match(DIRECT_FILE_LINE_PATTERN);

    if (directMatch) {
      const message = directMatch[3].trim();
      const snippet = readFollowingContext(lines, index + 1);
      const isWarning = /warning/i.test(message);
      diagnostics.push({
        detail: snippet.detail,
        hint: inferDiagnosticHint(message, snippet.detail),
        line: Number(directMatch[2]),
        message,
        path: normalizeDiagnosticPath(directMatch[1]) ?? currentFile,
        raw: line,
        severity: isWarning ? "warning" : "error",
        source: "latexmk",
      });
      continue;
    }

    const warningWithLineMatch = line.match(WARNING_WITH_LINE_PATTERN);

    if (warningWithLineMatch) {
      const message = warningWithLineMatch[4].trim();
      const source = warningWithLineMatch[2]
        ? `package:${warningWithLineMatch[2]}`
        : warningWithLineMatch[3]
          ? `class:${warningWithLineMatch[3]}`
          : "latex";
      diagnostics.push({
        detail: null,
        hint: inferDiagnosticHint(message, null),
        line: Number(warningWithLineMatch[5]),
        message,
        path: currentFile,
        raw: line,
        severity: "warning",
        source,
      });
      continue;
    }

    const warningMatch = line.match(WARNING_PATTERN);

    if (warningMatch) {
      const message = collectContinuationWarning(lines, index, warningMatch[4].trim());
      const source = warningMatch[2]
        ? `package:${warningMatch[2]}`
        : warningMatch[3]
          ? `class:${warningMatch[3]}`
          : "latex";
      const embeddedLineMatch = message.match(/on input line (\d+)/);
      diagnostics.push({
        detail: null,
        hint: inferDiagnosticHint(message, null),
        line: embeddedLineMatch ? Number(embeddedLineMatch[1]) : null,
        message,
        path: currentFile,
        raw: line,
        severity: "warning",
        source,
      });
      continue;
    }

    const biberMatch = line.match(BIBER_LINE_PATTERN);

    if (biberMatch) {
      const severity = biberMatch[1] === "ERROR" ? "error" : "warning";
      const message = biberMatch[2].trim();
      diagnostics.push({
        detail: null,
        hint: inferDiagnosticHint(message, null),
        line: null,
        message: `Biber: ${message}`,
        path: currentFile,
        raw: line,
        severity,
        source: "biber",
      });
      continue;
    }

    const bibtexErrorMatch = line.match(BIBTEX_ERROR_PATTERN);

    if (bibtexErrorMatch) {
      const rawBibMessage = bibtexErrorMatch[1].trim();
      const lineNumber = Number(bibtexErrorMatch[2]);
      const bibPath =
        normalizeDiagnosticPath(bibtexErrorMatch[3]) ??
        bibtexErrorMatch[3].trim();
      const contextLines: string[] = [];

      for (
        let lookahead = index + 1;
        lookahead < Math.min(lines.length, index + 4);
        lookahead += 1
      ) {
        const nextLine = lines[lookahead];
        if (!nextLine.startsWith(" : ") && !nextLine.startsWith("I'm skipping")) {
          break;
        }
        contextLines.push(nextLine.trim());
      }

      const detail = contextLines.length > 0 ? contextLines.join("\n") : null;
      const isRepeated = /repeated entry/i.test(rawBibMessage);
      diagnostics.push({
        detail,
        hint: isRepeated
          ? "Remove or rename the duplicate citation key in this .bib file. BibTeX errors stop latexmk before citations and cross-references are resolved."
          : "Fix this BibTeX error in the .bib file so latexmk can finish subsequent LaTeX passes and resolve citations/references.",
        line: Number.isFinite(lineNumber) ? lineNumber : null,
        message: `BibTeX: ${rawBibMessage}`,
        path: bibPath,
        raw: line,
        severity: "error",
        source: "bibtex",
      });
      continue;
    }

    const bibtexWarningMatch = line.match(BIBTEX_WARNING_PATTERN);

    if (bibtexWarningMatch) {
      const message = bibtexWarningMatch[1].trim();
      const nextLineMatch = (lines[index + 1] ?? "").match(
        BIBTEX_WARNING_LINE_PATTERN
      );
      const lineNumber = nextLineMatch ? Number(nextLineMatch[1]) : null;
      const bibPath = nextLineMatch
        ? (normalizeDiagnosticPath(nextLineMatch[2]) ?? nextLineMatch[2].trim())
        : currentFile;
      diagnostics.push({
        detail: null,
        hint: null,
        line: lineNumber && Number.isFinite(lineNumber) ? lineNumber : null,
        message: `BibTeX: ${message}`,
        path: bibPath,
        raw: line,
        severity: "warning",
        source: "bibtex",
      });
      continue;
    }

    const glossaryMatch =
      line.match(MAKEGLOSSARIES_ERROR_PATTERN) ??
      line.match(MISSING_GLOSSARY_STYLE_PATTERN);

    if (glossaryMatch && /error|fail|not found|cannot|unable|abort/i.test(line)) {
      const message = glossaryMatch[1].trim();
      diagnostics.push({
        detail: line.trim(),
        hint:
          "Glossary/index generation failed. Ensure glossaries mode is enabled in Build settings and try a Clean & Rebuild.",
        line: null,
        message: `Glossary/Index: ${message}`,
        path: currentFile,
        raw: line,
        severity: "error",
        source: "glossaries",
      });
      continue;
    }

    if (line.startsWith("Runaway argument?")) {
      const runawayDetail = readRunawayDetail(lines, index + 1);
      const message = "Runaway argument (unclosed brace or environment)";
      diagnostics.push({
        detail: runawayDetail.detail,
        hint:
          "Check for a missing closing brace '}' or an unclosed LaTeX environment before this paragraph.",
        line: runawayDetail.line,
        message,
        path: currentFile,
        raw: line,
        severity: "error",
        source: "latex",
      });
      continue;
    }

    if (line.startsWith("!")) {
      const rawMessage = line.replace(/^!\s*/, "").replace(/\.$/, "").trim();
      const continuation = collectBangErrorContext(lines, index + 1);
      const packageErrorMatch = rawMessage.match(/^Package\s+([A-Za-z0-9@._-]+)\s+Error:\s*(.+)$/);
      const latexErrorMatch = rawMessage.match(/^LaTeX Error:\s*(.+)$/);
      let message = rawMessage;
      let source = "latex";

      if (packageErrorMatch) {
        source = `package:${packageErrorMatch[1]}`;
        message = `${packageErrorMatch[1]}: ${packageErrorMatch[2]}`;
      } else if (latexErrorMatch) {
        message = latexErrorMatch[1];
      }

      if (
        rawMessage === "Undefined control sequence" &&
        continuation.offendingToken
      ) {
        message = `Undefined control sequence: ${continuation.offendingToken}`;
      }

      const fullDetail = [
        ...continuation.extraMessageLines,
        continuation.sourceSnippet,
      ]
        .filter((entry): entry is string => Boolean(entry && entry.trim().length > 0))
        .join("\n") || null;

      diagnostics.push({
        detail: fullDetail,
        hint: inferDiagnosticHint(message, fullDetail),
        line: continuation.line,
        message,
        path: currentFile,
        raw: line,
        severity: "error",
        source,
      });
    }
  }

  return dedupeDiagnostics(diagnostics);
}

function updateFileStack(stack: string[], line: string, fallbackPath: string) {
  for (const match of line.matchAll(OPEN_FILE_TOKEN_PATTERN)) {
    const candidate = normalizeDiagnosticPath(match[1]);

    if (candidate && !candidate.startsWith("usr/") && !candidate.startsWith("var/")) {
      stack.push(candidate);
    }
  }

  const openParens = (line.match(/\(/g) ?? []).length;
  const closeParens = (line.match(/\)/g) ?? []).length;

  if (closeParens > openParens) {
    const pops = closeParens - openParens;

    for (let count = 0; count < pops && stack.length > 1; count += 1) {
      stack.pop();
    }
  }

  if (stack.length === 0) {
    stack.push(fallbackPath);
  }
}

function normalizeDiagnosticPath(inputPath: string) {
  const cleaned = inputPath
    .trim()
    .replaceAll("\\", "/")
    .replace(/^\.\/+/, "");

  if (
    cleaned.startsWith("/") ||
    /^[A-Za-z]:\//.test(cleaned) ||
    cleaned.includes("/texmf") ||
    cleaned.includes("/texlive/")
  ) {
    return null;
  }

  try {
    return normalizeWorkspacePath(cleaned);
  } catch {
    return null;
  }
}

function collectContinuationWarning(
  lines: string[],
  startIndex: number,
  initialMessage: string
) {
  const parts = [initialMessage];

  for (
    let index = startIndex + 1;
    index < Math.min(lines.length, startIndex + 4);
    index += 1
  ) {
    const nextLine = lines[index];

    if (/^\([A-Za-z0-9@._-]+\)\s+/.test(nextLine)) {
      parts.push(nextLine.replace(/^\([A-Za-z0-9@._-]+\)\s+/, "").trim());
      continue;
    }

    break;
  }

  return parts.join(" ");
}

function readFollowingContext(lines: string[], startIndex: number) {
  const collected: string[] = [];

  for (
    let index = startIndex;
    index < Math.min(lines.length, startIndex + 3);
    index += 1
  ) {
    const nextLine = lines[index]?.trim() ?? "";

    if (!nextLine || nextLine.startsWith("!") || DIRECT_FILE_LINE_PATTERN.test(nextLine)) {
      break;
    }

    if (nextLine.startsWith("l.") || nextLine.startsWith("<")) {
      collected.push(nextLine);
    }
  }

  return {
    detail: collected.length > 0 ? collected.join("\n") : null,
  };
}

function readRunawayDetail(lines: string[], startIndex: number) {
  const detailLines: string[] = [];
  let lineNumber: number | null = null;

  for (
    let index = startIndex;
    index < Math.min(lines.length, startIndex + 8);
    index += 1
  ) {
    const current = lines[index];

    if (!current.trim()) {
      break;
    }

    const lineMatch = current.match(/^l\.(\d+)\s*(.*)$/);

    if (lineMatch) {
      lineNumber = Number(lineMatch[1]);
      detailLines.push(current.trim());
      break;
    }

    if (detailLines.length < 3 && !current.startsWith("!")) {
      detailLines.push(current.trim());
    }
  }

  return {
    detail: detailLines.length > 0 ? detailLines.join("\n") : null,
    line: lineNumber,
  };
}

function collectBangErrorContext(lines: string[], startIndex: number) {
  let line: number | null = null;
  let sourceSnippet: string | null = null;
  let offendingToken: string | null = null;
  const extraMessageLines: string[] = [];

  for (
    let index = startIndex;
    index < Math.min(lines.length, startIndex + 10);
    index += 1
  ) {
    const current = lines[index];

    if (current.startsWith("!") || current.startsWith("Here is how much")) {
      break;
    }

    const lineMatch = current.match(/^l\.(\d+)\s*(.*)$/);

    if (lineMatch) {
      line = Number(lineMatch[1]);
      const trailing = lineMatch[2].trim();
      const nextContext = lines[index + 1]?.trim() ?? "";
      sourceSnippet = [
        `Line ${line}: ${trailing}`,
        nextContext && !nextContext.startsWith("!") && !nextContext.startsWith("?")
          ? nextContext
          : null,
      ]
        .filter(Boolean)
        .join("\n");

      const tokenMatch = trailing.match(/(\\[A-Za-z@]+|\\[^A-Za-z\s])\s*$/);

      if (tokenMatch) {
        offendingToken = tokenMatch[1];
      }

      break;
    }

    if (/^\([A-Za-z0-9@._-]+\)\s+/.test(current)) {
      extraMessageLines.push(current.replace(/^\([A-Za-z0-9@._-]+\)\s+/, "").trim());
    } else if (
      current.startsWith("See the LaTeX manual") ||
      current.startsWith("Type  H <return>")
    ) {
      continue;
    } else if (current.trim().startsWith("<") && extraMessageLines.length < 2) {
      extraMessageLines.push(current.trim());
    }
  }

  return {
    extraMessageLines,
    line,
    offendingToken,
    sourceSnippet,
  };
}

function inferDiagnosticHint(message: string, detail: string | null): string | null {
  const combined = `${message} ${detail ?? ""}`;

  if (/Undefined control sequence/i.test(message)) {
    const macro = message.match(/(\\[A-Za-z@]+)/)?.[1];
    return macro
      ? `Check the spelling of ${macro} or load the LaTeX package that defines it.`
      : "Check the command spelling or add the missing \\usepackage{...} in your preamble.";
  }

  if (/File [`']([^'`]+)[`'] not found/i.test(message)) {
    const fileName = message.match(/File [`']([^'`]+)[`'] not found/i)?.[1];
    return fileName?.endsWith(".sty")
      ? `The LaTeX package '${fileName}' is missing in this environment or project.`
      : `Verify that '${fileName ?? "the file"}' exists at the referenced path (case-sensitive on Linux/Docker).`;
  }

  if (/Environment\s+.+\s+undefined/i.test(message)) {
    return "Load the required package (for example amsmath, graphicx, listings, or booktabs) or check the environment name.";
  }

  if (/ended by \\end\{/i.test(message)) {
    return "An environment was closed in the wrong order or is missing a matching \\begin{...} / \\end{...}.";
  }

  if (/Missing \$ inserted/i.test(message)) {
    return "Wrap math operators (_, ^, \\alpha, etc.) in $...$, or escape literal underscores/carets as \\_ or \\^{}.";
  }

  if (/Extra \}, or forgotten \$/i.test(message)) {
    return "Check for unbalanced curly braces { } or an unclosed inline math expression $...$.";
  }

  if (/Citation .+ undefined/i.test(message)) {
    return "Check that the citation key exists in your .bib file and run a full Clean & Rebuild so Biber/BibTeX updates.";
  }

  if (/Reference .+ undefined/i.test(message)) {
    return "Verify the matching \\label{...} name or recompile once more to resolve cross-references.";
  }

  if (/csquotes/i.test(message)) {
    return "Add \\usepackage{csquotes} to your preamble for language-aware quotation marks with biblatex/babel.";
  }

  if (/\b(?:glossar\w*|makeglossaries)\b|\.(?:acn|glo|gls|ist)\b/i.test(combined)) {
    return "Enable Glossaries (Auto or Enabled) in Settings -> Preview & Build and run Clean & Rebuild.";
  }

  if (/Emergency stop/i.test(message)) {
    return "LaTeX stopped because of an earlier fatal error (often a missing file, unclosed brace, or syntax error above).";
  }

  return null;
}

function dedupeDiagnostics(diagnostics: CompileDiagnostic[]) {
  const seen = new Set<string>();

  return diagnostics.filter((diagnostic) => {
    const key = [
      diagnostic.severity,
      diagnostic.path ?? "",
      diagnostic.line ?? "",
      diagnostic.message,
    ].join("::");

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}
