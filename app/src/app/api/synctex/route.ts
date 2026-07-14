import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  parseJsonBody,
  readLiteral,
  RouteError,
  requireString,
} from "@/lib/server/api";
import {
  resolvePreviewToSourceSync,
  resolveSourceToPreviewSync,
} from "@/lib/server/synctex";
import { resolvePreferredActiveWorkspaceRoot } from "@/lib/server/workspace";

function readRequiredNumber(body: Record<string, unknown>, key: string) {
  const value = body[key];

  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new RouteError(`${key} must be a finite number.`, {
      code: "INVALID_FIELD",
      status: 400,
    });
  }

  return value;
}

export async function POST(req: NextRequest) {
  try {
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const body = await parseJsonBody(req);
    const direction = readLiteral(body, "direction", ["forward", "backward"]);
    const pdfPath = requireString(body, "pdfPath");

    if (direction === "forward") {
      const inputPath = requireString(body, "inputPath");
      const line = readRequiredNumber(body, "line");
      const column = readRequiredNumber(body, "column");
      const result = await resolveSourceToPreviewSync({
        column,
        inputPath,
        line,
        pdfPath,
        workspaceRoot,
      });

      return NextResponse.json({ ok: true, ...result });
    }

    const page = readRequiredNumber(body, "page");
    const x = readRequiredNumber(body, "x");
    const y = readRequiredNumber(body, "y");
    const result = await resolvePreviewToSourceSync({
      page,
      pdfPath,
      workspaceRoot,
      x,
      y,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return handleRouteError(error, "Unable to resolve the SyncTeX location.");
  }
}
