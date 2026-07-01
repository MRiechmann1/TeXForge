import { NextRequest, NextResponse } from "next/server";

import { handleRouteError } from "@/lib/server/api";
import { indexBibliography } from "@/lib/server/bibliography";
import { resolveActiveWorkspaceRoot } from "@/lib/server/workspace";

export async function GET(req: NextRequest) {
  try {
    const { workspaceRoot } = resolveActiveWorkspaceRoot(req.cookies);
    const bibliography = await indexBibliography({ workspaceRoot });

    return NextResponse.json({
      bibliography,
      ok: true,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to index bibliography sources.");
  }
}
