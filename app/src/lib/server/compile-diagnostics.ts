import { normalizeWorkspacePath } from "@/lib/server/workspace";
import type { CompileDiagnostic } from "@/lib/workspace/types";

const FILE_CONTEXT_PATTERN =
  /(?:^|[\s(])(?:\.\/)?([^\s()]+\.(?:bib|cls|ltx|sty|tex))/g;
const DIRECT_FILE_LINE_PATTERN =
  /^([^:]+?\.(?:bib|cls|ltx|sty|tex)):(\d+):\s*(.+)$/;
const WARNING_WITH_LINE_PATTERN =
  /^(?:(LaTeX)|Package\s+([A-Za-z0-9@._-]+)) Warning:\s*(.+?) on input line (\d+)\.?$/;
const WARNING_PATTERN =
  /^(?:(LaTeX)|Package\s+([A-Za-z0-9@._-]+)) Warning:\s*(.+)$/;

export function parseCompileDiagnostics(log: string, fallbackPath: string) {
  const diagnostics: CompileDiagnostic[] = [];
  const lines = log.split(/\r?\n/);
  let currentFile = fallbackPath;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const contextFiles = extractContextFiles(line);

    if (contextFiles.length > 0) {
      currentFile = contextFiles.at(-1) ?? currentFile;
    }

    const directMatch = line.match(DIRECT_FILE_LINE_PATTERN);

    if (directMatch) {
      diagnostics.push({
        line: Number(directMatch[2]),
        message: directMatch[3].trim(),
        path: normalizeDiagnosticPath(directMatch[1]),
        raw: line,
        severity: /warning/i.test(directMatch[3]) ? "warning" : "error",
        source: "latexmk",
      });
      continue;
    }

    const warningWithLineMatch = line.match(WARNING_WITH_LINE_PATTERN);

    if (warningWithLineMatch) {
      diagnostics.push({
        line: Number(warningWithLineMatch[4]),
        message: warningWithLineMatch[3].trim(),
        path: currentFile,
        raw: line,
        severity: "warning",
        source: warningWithLineMatch[2] ? `package:${warningWithLineMatch[2]}` : "latex",
      });
      continue;
    }

    const warningMatch = line.match(WARNING_PATTERN);

    if (warningMatch) {
      diagnostics.push({
        line: null,
        message: warningMatch[3].trim(),
        path: currentFile,
        raw: line,
        severity: "warning",
        source: warningMatch[2] ? `package:${warningMatch[2]}` : "latex",
      });
      continue;
    }

    if (line.startsWith("!")) {
      diagnostics.push({
        line: readNearbyLineNumber(lines, index + 1),
        message: line.replace(/^!\s*/, "").replace(/\.$/, "").trim(),
        path: currentFile,
        raw: line,
        severity: "error",
        source: "latex",
      });
    }
  }

  return dedupeDiagnostics(diagnostics);
}

function extractContextFiles(line: string) {
  return [...line.matchAll(FILE_CONTEXT_PATTERN)]
    .map((match) => normalizeDiagnosticPath(match[1]))
    .filter((value): value is string => value !== null);
}

function normalizeDiagnosticPath(inputPath: string) {
  try {
    return normalizeWorkspacePath(inputPath.replace(/^\.\/+/, ""));
  } catch {
    return null;
  }
}

function readNearbyLineNumber(lines: string[], startIndex: number) {
  for (
    let index = startIndex;
    index < Math.min(lines.length, startIndex + 4);
    index += 1
  ) {
    const lineMatch = lines[index].match(/^l\.(\d+)/);

    if (lineMatch) {
      return Number(lineMatch[1]);
    }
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
