export type LatexImportFormat = "llm" | "markdown" | "plain";

const REVIEW_MARKDOWN_COMMENT_PATTERN =
  /<!-- TEXFORGE REVIEW COMMENT START\b[^>]*-->[\s\S]*?<!-- TEXFORGE REVIEW COMMENT END\b[^>]*-->/g;
const REVIEW_MARKDOWN_MARKER_PATTERN =
  /<!-- TEXFORGE REVIEW (?:START|END)\b[^>]*-->/g;
const REVIEW_PLAIN_COMMENT_PATTERN =
  /\[\[TEXFORGE REVIEW COMMENT START\b[^\]]*\]\][\s\S]*?\[\[TEXFORGE REVIEW COMMENT END\b[^\]]*\]\]/g;
const REVIEW_PLAIN_MARKER_PATTERN =
  /\[\[TEXFORGE REVIEW (?:START|END)\b[^\]]*\]\]/g;

export function createLatexImport(source: string, format: LatexImportFormat) {
  const normalizedSource = stripReviewExportAnnotations(
    source.replace(/\r\n?/g, "\n")
  ).trim();

  if (!normalizedSource) {
    return "";
  }

  if (format === "plain") {
    return convertPlainTextToLatex(normalizedSource);
  }

  const markdownSource =
    format === "llm" ? stripLlmExportEnvelope(normalizedSource) : normalizedSource;

  return convertMarkdownToLatex(markdownSource);
}

function stripReviewExportAnnotations(value: string) {
  return value
    .replace(/<!-- TeXForge review notation:[\s\S]*?-->/gi, "")
    .replace(/^TeXForge review notation:.*(?:\n|$)/gim, "")
    .replace(/<\/review>\[Comment by [^\]]*\]/gi, "</review>")
    .replace(/<\/?review>/gi, "")
    .replace(REVIEW_MARKDOWN_COMMENT_PATTERN, "")
    .replace(REVIEW_MARKDOWN_MARKER_PATTERN, "")
    .replace(REVIEW_PLAIN_COMMENT_PATTERN, "")
    .replace(REVIEW_PLAIN_MARKER_PATTERN, "")
    .replace(/\n{3,}/g, "\n\n");
}

function stripLlmExportEnvelope(value: string) {
  const markedContent = value.match(
    /<!-- TEXFORGE CONTENT START -->([\s\S]*?)<!-- TEXFORGE CONTENT END -->/
  )?.[1];

  if (markedContent !== undefined) {
    return markedContent.trim();
  }

  if (!value.startsWith("# LLM Export")) {
    return value;
  }

  const lines = value.split("\n");
  const knownMetadataHeadings = new Set([
    "## Abstract",
    "## Bibliography Sources",
    "## Citation Keys",
    "## Citation Usage",
    "## Labels",
  ]);
  let bodyStart = -1;

  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index]?.trim() ?? "";

    if (/^#{2,6}\s+/.test(line) && !knownMetadataHeadings.has(line)) {
      bodyStart = index;
      break;
    }
  }

  return bodyStart >= 0 ? lines.slice(bodyStart).join("\n") : "";
}

function convertPlainTextToLatex(value: string) {
  const protectedBlocks: string[] = [];
  let output = protectLatexSemantics(value, protectedBlocks);

  output = escapeLatexText(output, { preserveTilde: true });
  output = restoreImportBlocks(output, protectedBlocks);

  return cleanupLatexImport(output);
}

function convertMarkdownToLatex(value: string) {
  const protectedBlocks: string[] = [];
  let output = protectMarkdownCodeAndMath(value, protectedBlocks);
  const lines = output.split("\n");
  const convertedLines: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const unorderedMatch = line.match(/^\s*[-+*]\s+(.+)$/);
    const orderedMatch = line.match(/^\s*\d+[.)]\s+(.+)$/);

    if (unorderedMatch || orderedMatch) {
      const ordered = Boolean(orderedMatch);
      const items: string[] = [];

      while (index < lines.length) {
        const candidate = lines[index] ?? "";
        const match = ordered
          ? candidate.match(/^\s*\d+[.)]\s+(.+)$/)
          : candidate.match(/^\s*[-+*]\s+(.+)$/);

        if (!match) {
          break;
        }

        items.push(`\\item ${convertMarkdownInline(match[1] ?? "", protectedBlocks)}`);
        index += 1;
      }

      index -= 1;
      convertedLines.push(
        `\\begin{${ordered ? "enumerate" : "itemize"}}`,
        ...items,
        `\\end{${ordered ? "enumerate" : "itemize"}}`
      );
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);

    if (headingMatch) {
      const command = markdownHeadingCommand(headingMatch[1]?.length ?? 1);
      convertedLines.push(
        `\\${command}{${convertMarkdownInline(headingMatch[2] ?? "", protectedBlocks)}}`
      );
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];

      while (index < lines.length && /^>\s?/.test(lines[index] ?? "")) {
        quoteLines.push(
          convertMarkdownInline(
            (lines[index] ?? "").replace(/^>\s?/, ""),
            protectedBlocks
          )
        );
        index += 1;
      }

      index -= 1;
      convertedLines.push(
        "\\begin{quote}",
        quoteLines.join("\n"),
        "\\end{quote}"
      );
      continue;
    }

    convertedLines.push(convertMarkdownInline(line, protectedBlocks));
  }

  output = convertedLines.join("\n");
  output = restoreImportBlocks(output, protectedBlocks);

  return cleanupLatexImport(output);
}

function protectMarkdownCodeAndMath(value: string, protectedBlocks: string[]) {
  return value
    .replace(/```[^\n]*\n([\s\S]*?)```/g, (_, body: string) =>
      protectImportBlock(
        `\\begin{verbatim}\n${body.replace(/\n$/, "")}\n\\end{verbatim}`,
        protectedBlocks
      )
    )
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, body: string) =>
      protectImportBlock(`\\[\n${body.trim()}\n\\]`, protectedBlocks)
    )
    .replace(/\$([^$\n]+)\$/g, (_, body: string) =>
      protectImportBlock(`$${body}$`, protectedBlocks)
    );
}

function convertMarkdownInline(value: string, protectedBlocks: string[]) {
  let output = protectLatexSemantics(value, protectedBlocks);

  output = output
    .replace(/&nbsp;/gi, () => protectImportBlock("~", protectedBlocks))
    .replace(/`([^`]+)`/g, (_, body: string) =>
      protectImportBlock(
        `\\texttt{${escapeLatexText(body)}}`,
        protectedBlocks
      )
    )
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, url: string) =>
      protectImportBlock(
        `\\href{${escapeLatexUrl(url)}}{${escapeLatexText(label)}}`,
        protectedBlocks
      )
    )
    .replace(/\*\*([^*]+)\*\*/g, (_, body: string) =>
      protectImportBlock(
        `\\textbf{${escapeLatexText(body)}}`,
        protectedBlocks
      )
    )
    .replace(/__([^_]+)__/g, (_, body: string) =>
      protectImportBlock(
        `\\textbf{${escapeLatexText(body)}}`,
        protectedBlocks
      )
    )
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, (_, body: string) =>
      protectImportBlock(
        `\\emph{${escapeLatexText(body)}}`,
        protectedBlocks
      )
    );

  output = escapeLatexText(output);
  return restoreImportBlocks(output, protectedBlocks);
}

function protectLatexSemantics(value: string, protectedBlocks: string[]) {
  return value
    .replace(
      /\[((?:[A-Za-z]*cite[A-Za-z]*|nocite)\*?)(?::\s*([^\]]+))?\]/g,
      (_, command: string, rawKeys?: string) => {
        const keys = normalizeLatexKeys(rawKeys);
        return protectImportBlock(
          keys ? `\\${command}{${keys}}` : `\\${command}{}`,
          protectedBlocks
        );
      }
    )
    .replace(
      /\[(equation|reference|references|page reference|page references|named reference|named references):\s*([^\]]+)\]/g,
      (_, kind: string, rawKeys: string) => {
        const keys = normalizeLatexKeys(rawKeys);
        const command = kind === "equation"
          ? "eqref"
          : kind.startsWith("page")
            ? "pageref"
            : kind.startsWith("named")
              ? "nameref"
              : "ref";
        return protectImportBlock(`\\${command}{${keys}}`, protectedBlocks);
      }
    )
    .replace(/\[label:\s*([^\]]+)\]/g, (_, key: string) =>
      protectImportBlock(
        `\\label{${normalizeLatexKeys(key)}}`,
        protectedBlocks
      )
    )
    .replace(/\[bibliography resource:\s*([^\]]+)\]/g, (_, source: string) =>
      protectImportBlock(
        `\\addbibresource{${source.trim()}}`,
        protectedBlocks
      )
    )
    .replace(/\[bibliography style:\s*([^\]]+)\]/g, (_, style: string) =>
      protectImportBlock(
        `\\bibliographystyle{${style.trim()}}`,
        protectedBlocks
      )
    )
    .replace(/\[bibliography:\s*([^\]]+)\]/g, (_, sources: string) =>
      protectImportBlock(
        `\\bibliography{${normalizeLatexKeys(sources)}}`,
        protectedBlocks
      )
    )
    .replace(/\[bibliography\]/g, () =>
      protectImportBlock("\\printbibliography", protectedBlocks)
    );
}

function markdownHeadingCommand(depth: number) {
  switch (depth) {
    case 1:
      return "section";
    case 2:
      return "chapter";
    case 3:
      return "section";
    case 4:
      return "subsection";
    case 5:
      return "subsubsection";
    default:
      return "paragraph";
  }
}

function normalizeLatexKeys(value?: string) {
  return (value ?? "")
    .split(",")
    .map((entry) => entry.trim().replace(/[^A-Za-z0-9:._/+\-]/g, ""))
    .filter(Boolean)
    .join(",");
}

function escapeLatexText(
  value: string,
  options?: { preserveTilde?: boolean }
) {
  const tildeReplacement = options?.preserveTilde ? "~" : "\\textasciitilde{}";

  return value.replace(/[\\{}%#&_$^~]/g, (character) => {
    switch (character) {
      case "\\":
        return "\\textbackslash{}";
      case "^":
        return "\\textasciicircum{}";
      case "~":
        return tildeReplacement;
      default:
        return `\\${character}`;
    }
  });
}

function escapeLatexUrl(value: string) {
  return value.trim().replace(/[{}%]/g, (character) => `\\${character}`);
}

function protectImportBlock(value: string, protectedBlocks: string[]) {
  const token = `@@TEXFORGEIMPORTBLOCK${protectedBlocks.length}TOKEN@@`;
  protectedBlocks.push(value);
  return token;
}

function restoreImportBlocks(value: string, protectedBlocks: string[]) {
  let output = value;
  let previousOutput = "";

  while (output !== previousOutput) {
    previousOutput = output;
    output = protectedBlocks.reduce(
      (currentOutput, block, index) =>
        currentOutput.replaceAll(`@@TEXFORGEIMPORTBLOCK${index}TOKEN@@`, block),
      output
    );
  }

  return output;
}

function cleanupLatexImport(value: string) {
  return value
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
