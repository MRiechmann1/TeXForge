import { NextRequest, NextResponse } from "next/server";

import { handleRouteError, parseOptionalJsonBody, readLiteral } from "@/lib/server/api";
import { loadProjectConfig } from "@/lib/server/project-config";
import {
  discoverZoteroLibraries,
  fetchZoteroItemBibtex,
  fetchZoteroCollections,
  fetchZoteroItems,
} from "@/lib/server/zotero";
import { resolvePreferredActiveWorkspaceRoot } from "@/lib/server/workspace";

export async function POST(req: NextRequest) {
  try {
    const body = await parseOptionalJsonBody(req);
    const action = readLiteral(body, "action", [
      "browse-collections",
      "discover-libraries",
      "export-item",
      "preview-items",
    ]);
    const { workspaceRoot } = await resolvePreferredActiveWorkspaceRoot(req.cookies);
    const project = await loadProjectConfig(workspaceRoot);
    const zoteroConfig = project.config.bibliography.zotero;

    if (action === "discover-libraries") {
      const libraries = await discoverZoteroLibraries(zoteroConfig);

      return NextResponse.json({
        libraries,
        ok: true,
      });
    }

    if (action === "browse-collections") {
      const collections = await fetchZoteroCollections(zoteroConfig);

      return NextResponse.json({
        collections,
        ok: true,
      });
    }

    if (action === "export-item") {
      const itemKey =
        typeof body.itemKey === "string" && body.itemKey.trim().length > 0
          ? body.itemKey.trim()
          : null;

      if (!itemKey) {
        return NextResponse.json(
          {
            code: "INVALID_QUERY",
            error: "A Zotero item key is required.",
            ok: false,
          },
          { status: 400 }
        );
      }

      const entry = await fetchZoteroItemBibtex(zoteroConfig, itemKey);

      return NextResponse.json({
        entry,
        ok: true,
      });
    }

    const collectionKey =
      typeof body.collectionKey === "string" && body.collectionKey.trim().length > 0
        ? body.collectionKey.trim()
        : null;
    const limit =
      typeof body.limit === "number" && Number.isFinite(body.limit) && body.limit > 0
        ? Math.min(25, Math.floor(body.limit))
        : undefined;
    const query =
      typeof body.query === "string" && body.query.trim().length > 0
        ? body.query.trim()
        : null;
    const items = await fetchZoteroItems(zoteroConfig, { collectionKey, limit, query });

    return NextResponse.json({
      items,
      ok: true,
    });
  } catch (error) {
    return handleRouteError(error, "Unable to sync with Zotero.");
  }
}
