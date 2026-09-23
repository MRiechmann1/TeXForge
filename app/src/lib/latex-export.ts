import {
  DEFAULT_TEXFORGE_CONFIG,
  type LatexExportHandlingMode,
  type TexforgeExportConfig,
} from "@/lib/project/config";

export type LatexExportFormat = "markdown" | "plain";
export type LatexExportSourceRange = {
  endColumn: number;
  endLine: number;
  startColumn: number;
  startLine: number;
};
export type LatexExportReviewThread = {
  author: string;
  body: string;
  comments: Array<{
    author: string;
    body: string;
  }>;
  id: string;
  line: number | null;
  range: LatexExportSourceRange | null;
  status: "open" | "resolved" | "working";
  title: string;
};
export type LatexExportOptions = {
  exportConfig?: Partial<TexforgeExportConfig>;
  preparedReviewMarkers?: LatexReviewExportMarker[];
  reviewThreads?: LatexExportReviewThread[];
  sourceRange?: LatexExportSourceRange;
};
export type LlmLatexExportOptions = LatexExportOptions & {
  filePath?: string;
  includeMetadata?: boolean;
  projectName?: string;
};

const SECTION_COMMANDS: Array<[string, number]> = [
  ["part", 2],
  ["chapter", 2],
  ["section", 3],
  ["subsection", 4],
  ["subsubsection", 5],
  ["paragraph", 6],
  ["subparagraph", 6],
];

const CITATION_COMMANDS = [
  "cite",
  "Cite",
  "citet",
  "Citet",
  "citep",
  "Citep",
  "citealp",
  "citealt",
  "citeauthor",
  "Citeauthor",
  "citeyear",
  "citeyearpar",
  "autocite",
  "Autocite",
  "parencite",
  "Parencite",
  "textcite",
  "Textcite",
  "footcite",
  "footcitetext",
  "smartcite",
  "Smartcite",
  "supercite",
  "fullcite",
  "nocite",
];

const REFERENCE_COMMANDS: Array<[string, string, string]> = [
  ["eqref", "equation", "equations"],
  ["pageref", "page reference", "page references"],
  ["nameref", "named reference", "named references"],
  ["autoref", "reference", "references"],
  ["ref", "reference", "references"],
  ["cref", "reference", "references"],
  ["Cref", "reference", "references"],
  ["vref", "reference", "references"],
  ["Vref", "reference", "references"],
  ["prettyref", "reference", "references"],
];

const CITATION_PATTERN = new RegExp(
  `\\\\(${CITATION_COMMANDS.join("|")})(\\*?)(?:\\[[^\\]]*\\]){0,2}\\{([^{}]*)\\}`,
  "g"
);

const SYMBOL_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\\&/g, "&"],
  [/\\%/g, "%"],
  [/\\_/g, "_"],
  [/\\#/g, "#"],
  [/\\\$/g, "$"],
  [/\\\{/g, "{"],
  [/\\\}/g, "}"],
  [/``/g, '"'],
  [/''/g, '"'],
  [/---/g, "-"],
  [/--/g, "-"],
];

export function createReadableLatexExport(
  source: string,
  format: LatexExportFormat,
  options?: LatexExportOptions
) {
  const markdown = format === "markdown";
  const exportConfig = normalizeExportConfig(options?.exportConfig);
  const protectedBlocks: string[] = [];
  const reviewExport = prepareLatexReviewExport(
    normalizeLineEndings(source),
    format,
    exportConfig.includeReviewComments ? options?.reviewThreads ?? [] : [],
    options?.sourceRange
  );
  let output = reviewExport.source;

  output = handleLatexComments(output, exportConfig.comments);
  output = output
    .replace(/\\documentclass(?:\[[^\]]*\])?\{[^}]*\}/g, "")
    .replace(/\\usepackage(?:\[[^\]]*\])?\{[^}]*\}/g, "")
    .replace(/\\(?:begin|end)\{document\}/g, "")
    .replace(/\\maketitle\b/g, "");

  output = replaceTitleMetadata(output, markdown);
  output = replaceSections(output, markdown);
  output = replaceStructuredBlocks(output, markdown, exportConfig, protectedBlocks);
  output = replaceLists(output, markdown);
  output = replaceMathDelimiters(
    output,
    markdown,
    exportConfig.equations,
    protectedBlocks
  );
  output = replaceInlineCommands(output, markdown);
  output = removeEnvironmentWrappers(output);
  output = replaceGenericLatexCommands(output);

  for (const [pattern, replacement] of SYMBOL_REPLACEMENTS) {
    output = output.replace(pattern, replacement);
  }

  output = replaceNonBreakingSpaces(output, markdown);
  output = restoreProtectedBlocks(output, protectedBlocks);

  return restoreReviewExportMarkers(
    cleanupExportWhitespace(output),
    [...(options?.preparedReviewMarkers ?? []), ...reviewExport.markers],
    format
  );
}

export function createExportFileName(filePath: string, format: LatexExportFormat) {
  const extension = format === "markdown" ? ".md" : ".txt";
  const leafName = filePath.split(/[\\/]/).pop() || "export";
  const baseName = leafName.replace(/\.[^.]+$/, "") || "export";

  return `${baseName}${extension}`;
}

export function createLlmLatexExport(
  source: string,
  options?: LlmLatexExportOptions
) {
  const normalizedSource = normalizeLineEndings(source);
  const includeMetadata = options?.includeMetadata !== false;
  const contentSource = includeMetadata
    ? stripLlmBodyMetadata(normalizedSource)
    : normalizedSource;
  const readableContent = createReadableLatexExport(contentSource, "markdown", {
    exportConfig: {
      ...options?.exportConfig,
      comments: options?.exportConfig?.comments ?? "remove",
    },
    reviewThreads: options?.reviewThreads,
    preparedReviewMarkers: options?.preparedReviewMarkers,
    sourceRange: options?.sourceRange,
  });
  const compactContent = cleanupLlmWhitespace(readableContent);

  if (!includeMetadata) {
    return `${compactContent}\n`;
  }

  const metadata = readLlmMetadata(normalizedSource, options);
  const metadataBlock = renderLlmMetadata(metadata);

  return metadataBlock
    ? `${metadataBlock}\n\n<!-- TEXFORGE CONTENT START -->\n\n${compactContent}\n\n<!-- TEXFORGE CONTENT END -->\n`
    : `${compactContent}\n`;
}

export function createLlmExportFileName(filePath: string) {
  const leafName = filePath.split(/[\\/]/).pop() || "export";
  const baseName = leafName.replace(/\.[^.]+$/, "") || "export";

  return `${baseName}.llm.md`;
}

function normalizeLineEndings(value: string) {
  return value.replace(/\r\n?/g, "\n");
}

export type LatexReviewExportMarker = {
  replacement: string;
  token: string;
};

export function prepareLatexReviewExport(
  source: string,
  format: LatexExportFormat,
  reviewThreads: LatexExportReviewThread[],
  requestedRange?: LatexExportSourceRange,
  namespace = "local"
) {
  if (reviewThreads.length === 0) {
    return { markers: [] as LatexReviewExportMarker[], source };
  }

  const sourceRange = requestedRange ?? createFullSourceRange(source);
  const insertions = new Map<number, Array<{ order: number; value: string }>>();
  const markers: LatexReviewExportMarker[] = [];
  const markerNamespace = namespace.replace(/[^A-Za-z0-9]/g, "") || "local";

  reviewThreads.forEach((thread, threadIndex) => {
    if (thread.line === null && thread.range === null) {
      return;
    }

    const threadRange = thread.range ?? {
      endColumn: Number.MAX_SAFE_INTEGER,
      endLine: thread.line ?? 1,
      startColumn: 1,
      startLine: thread.line ?? 1,
    };
    const overlapStart = maxSourcePosition(threadRange, sourceRange);
    const overlapEnd = minSourcePosition(
      {
        endColumn: threadRange.endColumn,
        endLine: threadRange.endLine,
        startColumn: threadRange.endColumn,
        startLine: threadRange.endLine,
      },
      {
        endColumn: sourceRange.endColumn,
        endLine: sourceRange.endLine,
        startColumn: sourceRange.endColumn,
        startLine: sourceRange.endLine,
      }
    );

    if (compareSourcePositions(overlapStart, overlapEnd) >= 0) {
      return;
    }

    const startOffset = sourcePositionToOffset(source, sourceRange, overlapStart);
    const endOffset = sourcePositionToOffset(source, sourceRange, overlapEnd);
    const startToken = `@@TEXFORGEREVIEWSTART${markerNamespace}${threadIndex}TOKEN@@`;
    const endToken = `@@TEXFORGEREVIEWEND${markerNamespace}${threadIndex}TOKEN@@`;

    markers.push(
      {
        replacement: renderReviewStartMarker(),
        token: startToken,
      },
      {
        replacement: renderReviewEndMarker(thread),
        token: endToken,
      }
    );
    addReviewInsertion(insertions, startOffset, {
      order: 1,
      value: startToken,
    });
    addReviewInsertion(insertions, endOffset, {
      order: 0,
      value: endToken,
    });
  });

  let annotatedSource = source;
  const insertionOffsets = [...insertions.keys()].sort((left, right) => right - left);

  for (const offset of insertionOffsets) {
    const insertion = (insertions.get(offset) ?? [])
      .sort((left, right) => left.order - right.order)
      .map((entry) => entry.value)
      .join("");
    annotatedSource = `${annotatedSource.slice(0, offset)}${insertion}${annotatedSource.slice(offset)}`;
  }

  return { markers, source: annotatedSource };
}

function createFullSourceRange(source: string): LatexExportSourceRange {
  const lines = source.split("\n");

  return {
    endColumn: (lines.at(-1)?.length ?? 0) + 1,
    endLine: lines.length,
    startColumn: 1,
    startLine: 1,
  };
}

function compareSourcePositions(
  left: { startColumn: number; startLine: number },
  right: { startColumn: number; startLine: number }
) {
  return left.startLine === right.startLine
    ? left.startColumn - right.startColumn
    : left.startLine - right.startLine;
}

function maxSourcePosition(
  left: LatexExportSourceRange,
  right: LatexExportSourceRange
) {
  const leftStart = {
    startColumn: left.startColumn,
    startLine: left.startLine,
  };
  const rightStart = {
    startColumn: right.startColumn,
    startLine: right.startLine,
  };

  return compareSourcePositions(leftStart, rightStart) >= 0 ? leftStart : rightStart;
}

function minSourcePosition(
  left: LatexExportSourceRange,
  right: LatexExportSourceRange
) {
  const leftStart = {
    startColumn: left.startColumn,
    startLine: left.startLine,
  };
  const rightStart = {
    startColumn: right.startColumn,
    startLine: right.startLine,
  };

  return compareSourcePositions(leftStart, rightStart) <= 0 ? leftStart : rightStart;
}

function sourcePositionToOffset(
  source: string,
  sourceRange: LatexExportSourceRange,
  position: { startColumn: number; startLine: number }
) {
  const lines = source.split("\n");
  const localLine = Math.max(
    0,
    Math.min(lines.length - 1, position.startLine - sourceRange.startLine)
  );
  const lineStartColumn = localLine === 0 ? sourceRange.startColumn : 1;
  const localColumn = Math.max(
    0,
    Math.min(
      lines[localLine]?.length ?? 0,
      position.startColumn - lineStartColumn
    )
  );
  let offset = localColumn;

  for (let lineIndex = 0; lineIndex < localLine; lineIndex += 1) {
    offset += (lines[lineIndex]?.length ?? 0) + 1;
  }

  return offset;
}

function addReviewInsertion(
  insertions: Map<number, Array<{ order: number; value: string }>>,
  offset: number,
  insertion: { order: number; value: string }
) {
  insertions.set(offset, [...(insertions.get(offset) ?? []), insertion]);
}

function renderReviewStartMarker() {
  return "<review>";
}

function renderReviewEndMarker(thread: LatexExportReviewThread) {
  const replies = thread.comments.length > 0
    ? `; replies: ${thread.comments
        .map(
          (comment) =>
            `${compactReviewText(comment.author)}: ${compactReviewText(comment.body)}`
        )
        .join(" | ")}`
    : "";

  return `</review>[Comment by ${compactReviewText(thread.author)}: ${compactReviewText(thread.body)}; status: ${thread.status}${replies}]`;
}

function compactReviewText(value: string) {
  return value.replace(/\s+/g, " ").replaceAll("]", ")").trim();
}

function restoreReviewExportMarkers(
  value: string,
  markers: LatexReviewExportMarker[],
  format: LatexExportFormat
) {
  if (markers.length === 0) {
    return value;
  }

  const output = markers.reduce(
    (output, marker) => output.replaceAll(marker.token, marker.replacement),
    value
  );
  const explanation =
    "TeXForge review notation: <review>text</review>[Comment by author: comment; status: status].";

  return format === "markdown"
    ? `<!-- ${explanation} -->\n\n${output}`
    : `${explanation}\n\n${output}`;
}

function stripLatexComments(value: string) {
  return value
    .split("\n")
    .map((line) => {
      let escaped = false;

      for (let index = 0; index < line.length; index += 1) {
        const character = line[index];

        if (character === "\\" && !escaped) {
          escaped = true;
          continue;
        }

        if (character === "%" && !escaped) {
          return line.slice(0, index).trimEnd();
        }

        escaped = false;
      }

      return line;
    })
    .join("\n");
}

function handleLatexComments(
  value: string,
  mode: LatexExportHandlingMode
) {
  if (mode === "remove") {
    return stripLatexComments(value);
  }

  return value
    .split("\n")
    .map((line) => replaceLatexLineComment(line, mode))
    .join("\n");
}

function replaceLatexLineComment(
  line: string,
  mode: LatexExportHandlingMode
) {
  let escaped = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];

    if (character === "\\" && !escaped) {
      escaped = true;
      continue;
    }

    if (character === "%" && !escaped) {
      const beforeComment = line.slice(0, index).trimEnd();
      const comment = line.slice(index + 1).trim();

      if (!comment || mode === "remove") {
        return beforeComment;
      }

      const marker =
        mode === "placeholder" ? "[comment]" : `[comment: ${comment}]`;

      return beforeComment ? `${beforeComment} ${marker}` : marker;
    }

    escaped = false;
  }

  return line;
}

function replaceTitleMetadata(value: string, markdown: boolean) {
  return value
    .replace(/\\title\{([^{}]*)\}/g, (_, title: string) =>
      markdown ? `# ${title}\n` : `${title}\n`
    )
    .replace(/\\author\{([^{}]*)\}/g, (_, author: string) =>
      markdown ? `\n${author}\n` : `${author}\n`
    )
    .replace(/\\date\{([^{}]*)\}/g, (_, date: string) =>
      date.trim() ? `${date}\n` : ""
    );
}

function replaceSections(value: string, markdown: boolean) {
  let output = value;

  for (const [command, depth] of SECTION_COMMANDS) {
    const pattern = new RegExp(`\\\\${command}\\*?\\{([^{}]*)\\}`, "g");
    output = output.replace(pattern, (_, title: string) => {
      if (!markdown) {
        return `\n${title}\n`;
      }

      return `\n${"#".repeat(depth)} ${title}\n`;
    });
  }

  return output;
}

function replaceLists(value: string, markdown: boolean) {
  return value
    .replace(/\\begin\{(?:itemize|enumerate)\}/g, "\n")
    .replace(/\\end\{(?:itemize|enumerate)\}/g, "\n")
    .replace(/^\s*\\item(?:\[[^\]]*\])?\s*/gm, markdown ? "- " : "- ");
}

function replaceStructuredBlocks(
  value: string,
  markdown: boolean,
  exportConfig: TexforgeExportConfig,
  protectedBlocks: string[]
) {
  let output = value;

  output = replaceLatexEnvironments(output, ["figure", "figure*"], exportConfig.figures, {
    markdown,
    placeholder: "figure",
    protectedBlocks,
  });
  output = replaceLatexEnvironments(
    output,
    ["table", "table*", "tabular", "tabular*", "longtable"],
    exportConfig.tables,
    { markdown, placeholder: "table", protectedBlocks }
  );
  output = replaceLatexEnvironments(
    output,
    ["equation", "equation*", "align", "align*", "gather", "gather*", "multline", "multline*", "eqnarray"],
    exportConfig.equations,
    { markdown, placeholder: "equation", protectedBlocks }
  );
  output = replaceLatexEnvironments(
    output,
    ["verbatim", "lstlisting", "minted"],
    exportConfig.codeBlocks,
    { fencedCode: true, markdown, placeholder: "code block", protectedBlocks }
  );

  return output;
}

function replaceLatexEnvironments(
  value: string,
  environments: string[],
  mode: LatexExportHandlingMode,
  options: {
    fencedCode?: boolean;
    markdown: boolean;
    placeholder: string;
    protectedBlocks?: string[];
  }
) {
  let output = value;

  for (const environment of environments) {
    const escapedEnvironment = environment.replace(/\*/g, "\\*");
    const pattern = new RegExp(
      `\\\\begin\\{${escapedEnvironment}\\}(?:\\[[^\\]]*\\])?(?:\\{[^{}]*\\})?([\\s\\S]*?)\\\\end\\{${escapedEnvironment}\\}`,
      "g"
    );
    output = output.replace(pattern, (_, body: string) =>
      renderStructuredBlock(body, mode, options)
    );
  }

  return output;
}

function renderStructuredBlock(
  body: string,
  mode: LatexExportHandlingMode,
  options: {
    fencedCode?: boolean;
    markdown: boolean;
    placeholder: string;
    protectedBlocks?: string[];
  }
) {
  const trimmedBody = body.trim();

  if (mode === "remove") {
    return "\n";
  }

  if (mode === "placeholder") {
    return `\n[${options.placeholder}]\n`;
  }

  if (mode === "preserve") {
    const block = options.fencedCode && options.markdown
      ? `\n\`\`\`\n${trimmedBody}\n\`\`\`\n`
      : `\n${trimmedBody}\n`;

    if (options.protectedBlocks) {
      return protectExportBlock(block, options.protectedBlocks);
    }

    return block;
  }

  return `\n${trimmedBody}\n`;
}

function replaceMathDelimiters(
  value: string,
  markdown: boolean,
  mode: LatexExportHandlingMode,
  protectedBlocks: string[]
) {
  if (mode === "remove") {
    return value
      .replace(/\\\(([\s\S]*?)\\\)/g, "")
      .replace(/\\\[([\s\S]*?)\\\]/g, "\n")
      .replace(/\$\$([\s\S]*?)\$\$/g, "\n")
      .replace(/\$([^$\n]+)\$/g, "");
  }

  if (mode === "placeholder") {
    return value
      .replace(/\\\(([\s\S]*?)\\\)/g, "[equation]")
      .replace(/\\\[([\s\S]*?)\\\]/g, "\n[equation]\n")
      .replace(/\$\$([\s\S]*?)\$\$/g, "\n[equation]\n")
      .replace(/\$([^$\n]+)\$/g, "[equation]");
  }

  if (mode === "preserve" && markdown) {
    return value
      .replace(/\\\(([\s\S]*?)\\\)/g, (_, body: string) =>
        protectExportBlock(`$${body}$`, protectedBlocks)
      )
      .replace(/\\\[([\s\S]*?)\\\]/g, (_, body: string) =>
        protectExportBlock(`\n$$\n${body}\n$$\n`, protectedBlocks)
      )
      .replace(/\$\$([\s\S]*?)\$\$/g, (_, body: string) =>
        protectExportBlock(`\n$$\n${body}\n$$\n`, protectedBlocks)
      )
      .replace(/\$([^$\n]+)\$/g, (_, body: string) =>
        protectExportBlock(`$${body}$`, protectedBlocks)
      );
  }

  if (mode === "preserve") {
    return value
      .replace(/\\\(([\s\S]*?)\\\)/g, (_, body: string) =>
        protectExportBlock(body, protectedBlocks)
      )
      .replace(/\\\[([\s\S]*?)\\\]/g, (_, body: string) =>
        protectExportBlock(`\n${body}\n`, protectedBlocks)
      )
      .replace(/\$\$([\s\S]*?)\$\$/g, (_, body: string) =>
        protectExportBlock(`\n${body}\n`, protectedBlocks)
      )
      .replace(/\$([^$\n]+)\$/g, (_, body: string) =>
        protectExportBlock(body, protectedBlocks)
      );
  }

  return value
    .replace(/\\\(([\s\S]*?)\\\)/g, "$1")
    .replace(/\\\[([\s\S]*?)\\\]/g, "\n$1\n")
    .replace(/\$\$([\s\S]*?)\$\$/g, "\n$1\n")
    .replace(/\$([^$\n]+)\$/g, "$1");
}

function replaceInlineCommands(value: string, markdown: boolean) {
  let output = value
    .replace(/\\(?:emph|textit)\{([^{}]*)\}/g, (_, text: string) =>
      markdown ? `*${text}*` : text
    )
    .replace(/\\(?:textbf|strong)\{([^{}]*)\}/g, (_, text: string) =>
      markdown ? `**${text}**` : text
    )
    .replace(/\\(?:texttt|verb)\{([^{}]*)\}/g, (_, text: string) =>
      markdown ? `\`${text}\`` : text
    )
    .replace(/\\(?:href|url)\{([^{}]*)\}(?:\{([^{}]*)\})?/g, (_, url: string, label?: string) =>
      markdown && label ? `[${label}](${url})` : label ?? url
    )
    .replace(/\\hyperref\[([^\]]*)\]\{([^{}]*)\}/g, (_, key: string, text: string) =>
      `${text} ${createPlaceholder("reference", "references", key)}`
    )
    .replace(CITATION_PATTERN, (_, command: string, starred: string, keys: string) =>
      createCitationPlaceholder(command, starred, keys)
    );

  output = replaceReferenceCommands(output);
  output = replaceBibliographyCommands(output);
  output = output.replace(/\\label\{([^{}]*)\}/g, (_, key: string) =>
    createPlaceholder("label", "labels", key)
  );

  output = output.replace(/\\begin\{abstract\}/g, markdown ? "\n## Abstract\n" : "\nAbstract\n");
  output = output.replace(/\\end\{abstract\}/g, "\n");

  return output;
}

function replaceReferenceCommands(value: string) {
  let output = value;

  for (const [command, singular, plural] of REFERENCE_COMMANDS) {
    const pattern = new RegExp(`\\\\${command}\\*?(?:\\[[^\\]]*\\])?\\{([^{}]*)\\}`, "g");
    output = output.replace(pattern, (_, keys: string) =>
      createPlaceholder(singular, plural, keys)
    );
  }

  return output;
}

function replaceBibliographyCommands(value: string) {
  return value
    .replace(/\\addbibresource(?:\[[^\]]*\])?\{([^{}]*)\}/g, (_, source: string) =>
      createPlaceholder("bibliography resource", "bibliography resources", source)
    )
    .replace(/\\bibliography\{([^{}]*)\}/g, (_, sources: string) =>
      createPlaceholder("bibliography", "bibliographies", sources)
    )
    .replace(/\\bibliographystyle\{([^{}]*)\}/g, (_, style: string) =>
      createPlaceholder("bibliography style", "bibliography styles", style)
    )
    .replace(/\\printbibliography(?:\[[^\]]*\])?/g, "[bibliography]")
    .replace(/\\bibitem(?:\[[^\]]*\])?\{([^{}]*)\}/g, (_, key: string) =>
      `\n- ${createPlaceholder("bibliography item", "bibliography items", key)} `
    );
}

function createPlaceholder(singular: string, plural: string, rawKeys: string) {
  const keys = rawKeys
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);

  if (keys.length === 0) {
    return `[${singular}]`;
  }

  return `[${keys.length === 1 ? singular : plural}: ${keys.join(", ")}]`;
}

function createCitationPlaceholder(
  command: string,
  starred: string,
  rawKeys: string
) {
  const keys = rawKeys
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);

  if (keys.length === 0) {
    return `[${command}${starred || ""}]`;
  }

  return `[${command}${starred || ""}: ${keys.join(", ")}]`;
}

function replaceNonBreakingSpaces(value: string, markdown: boolean) {
  return value.replace(/(^|[^\\])(~+)/g, (_, prefix: string, tildes: string) => {
    const replacement = markdown ? "&nbsp;".repeat(tildes.length) : tildes;
    return `${prefix}${replacement}`;
  });
}

function normalizeExportConfig(
  exportConfig?: Partial<TexforgeExportConfig>
): TexforgeExportConfig {
  return {
    ...DEFAULT_TEXFORGE_CONFIG.export,
    ...exportConfig,
  };
}

function readLlmMetadata(
  source: string,
  options?: LlmLatexExportOptions
) {
  const abstract = readEnvironmentBody(source, "abstract");
  const citations = readCommandKeys(
    source,
    CITATION_PATTERN
  );
  const citationUsages = readCitationUsages(source);
  const labels = readCommandKeys(source, /\\label\{([^{}]*)\}/g);
  const bibliographyResources = [
    ...readCommandKeys(source, /\\addbibresource(?:\[[^\]]*\])?\{([^{}]*)\}/g),
    ...readCommandKeys(source, /\\bibliography\{([^{}]*)\}/g),
  ];

  return {
    abstract: abstract
      ? cleanupLlmWhitespace(
          createReadableLatexExport(abstract, "plain", {
            exportConfig: options?.exportConfig,
          })
        )
      : null,
    author: readSingleCommandValue(source, "author"),
    bibliographyResources,
    citations,
    citationUsages,
    date: readSingleCommandValue(source, "date"),
    filePath: options?.filePath?.trim() || null,
    labels,
    projectName: options?.projectName?.trim() || null,
    title: readSingleCommandValue(source, "title"),
  };
}

function stripLlmBodyMetadata(source: string) {
  return source
    .replace(/\\(?:title|author|date)\{[^{}]*\}/g, "")
    .replace(/\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/g, "");
}

function renderLlmMetadata(metadata: ReturnType<typeof readLlmMetadata>) {
  const lines = ["# LLM Export", ""];

  if (metadata.projectName) {
    lines.push(`Project: ${metadata.projectName}`);
  }

  if (metadata.filePath) {
    lines.push(`File: ${metadata.filePath}`);
  }

  if (metadata.title) {
    lines.push(`Title: ${metadata.title}`);
  }

  if (metadata.author) {
    lines.push(`Author: ${metadata.author}`);
  }

  if (metadata.date) {
    lines.push(`Date: ${metadata.date}`);
  }

  if (metadata.abstract) {
    lines.push("", "## Abstract", cleanupLlmWhitespace(metadata.abstract));
  }

  if (metadata.citations.length > 0) {
    lines.push("", "## Citation Keys", metadata.citations.join(", "));
  }

  if (metadata.citationUsages.length > 0) {
    lines.push(
      "",
      "## Citation Usage",
      ...metadata.citationUsages.map((usage) => `- ${usage}`)
    );
  }

  if (metadata.labels.length > 0) {
    lines.push("", "## Labels", metadata.labels.join(", "));
  }

  if (metadata.bibliographyResources.length > 0) {
    lines.push(
      "",
      "## Bibliography Sources",
      metadata.bibliographyResources.join(", ")
    );
  }

  return lines.length > 2 ? lines.join("\n").trim() : "";
}

function readSingleCommandValue(source: string, command: string) {
  const pattern = new RegExp(`\\\\${command}\\{([^{}]*)\\}`);
  return source.match(pattern)?.[1]?.trim() || null;
}

function readEnvironmentBody(source: string, environment: string) {
  const pattern = new RegExp(
    `\\\\begin\\{${environment}\\}([\\s\\S]*?)\\\\end\\{${environment}\\}`
  );
  return source.match(pattern)?.[1]?.trim() || null;
}

function readCommandKeys(source: string, pattern: RegExp) {
  const keys = new Set<string>();
  let match: RegExpExecArray | null;

  pattern.lastIndex = 0;
  while ((match = pattern.exec(source)) !== null) {
    const rawKeys = match[match.length - 1] ?? "";

    for (const key of rawKeys.split(",")) {
      const trimmedKey = key.trim();

      if (trimmedKey) {
        keys.add(trimmedKey);
      }
    }
  }

  return [...keys].sort((left, right) => left.localeCompare(right));
}

function readCitationUsages(source: string) {
  const usages = new Set<string>();
  let match: RegExpExecArray | null;

  CITATION_PATTERN.lastIndex = 0;
  while ((match = CITATION_PATTERN.exec(source)) !== null) {
    const command = match[1]?.trim();
    const starred = match[2] ?? "";
    const rawKeys = match[3] ?? "";
    const keys = rawKeys
      .split(",")
      .map((key) => key.trim())
      .filter(Boolean);

    if (!command) {
      continue;
    }

    usages.add(
      keys.length > 0
        ? `${command}${starred}: ${keys.join(", ")}`
        : `${command}${starred}`
    );
  }

  return [...usages].sort((left, right) => left.localeCompare(right));
}

function cleanupLlmWhitespace(value: string) {
  return value
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

function restoreProtectedBlocks(value: string, protectedBlocks: string[]) {
  return protectedBlocks.reduce(
    (output, block, index) =>
      output.replaceAll(`@@TEXFORGE_EXPORT_BLOCK_${index}@@`, block),
    value
  );
}

function protectExportBlock(value: string, protectedBlocks: string[]) {
  const token = `@@TEXFORGE_EXPORT_BLOCK_${protectedBlocks.length}@@`;
  protectedBlocks.push(value);
  return token;
}

function removeEnvironmentWrappers(value: string) {
  return value
    .replace(/\\begin\{([^{}]*)\}(?:\[[^\]]*\])?/g, "\n")
    .replace(/\\end\{([^{}]*)\}/g, "\n");
}

function replaceGenericLatexCommands(value: string) {
  let output = value;
  let previousOutput = "";

  while (output !== previousOutput) {
    previousOutput = output;
    output = output.replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?\{([^{}]*)\}/g, "$1");
  }

  return output
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, "")
    .replace(/[{}]/g, "");
}

function cleanupExportWhitespace(value: string) {
  return value
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .concat("\n");
}
