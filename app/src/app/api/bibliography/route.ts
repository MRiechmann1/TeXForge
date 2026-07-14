import { NextRequest, NextResponse } from "next/server";

import { handleRouteError } from "@/lib/server/api";
import {
  indexBibliography,
  readBibliographyWatchState,
} from "@/lib/server/bibliography";
import { resolvePreferredActiveWorkspaceRoot } from "@/lib/server/workspace";

export async function GET(req: NextRequest) {
  try {
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);

    if (req.nextUrl.searchParams.get("mode") === "status") {
      const watch = await readBibliographyWatchState(workspaceRoot);

      return NextResponse.json({
        ok: true,
        watch,
      });
    }

    const bibliography = await indexBibliography({ workspaceRoot });

    return NextResponse.json({
      bibliography,
      ok: true,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to index bibliography sources.");
  }
}
