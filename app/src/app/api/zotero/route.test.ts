import { afterEach, describe, expect, test, vi } from "vitest";

import {
  createWorkspace,
  importRouteModule,
  jsonRequest,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

type ZoteroRouteModule = typeof import("./route");

describe("zotero route integration", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("discovers libraries, collections, and live items from the Zotero API", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n",
      "texforge.json": JSON.stringify({
        bibliography: {
          sources: [],
          zotero: {
            apiKey: "secret-token",
            betterBibtexExportPaths: [],
            libraryId: "42",
            libraryLabel: "My Zotero Library",
            libraryType: "user",
          },
        },
        build: {
          latexmkArgs: ["-pdf", "-interaction=nonstopmode", "-halt-on-error"],
          pdfFile: "main.pdf",
          timeoutMs: 30000,
        },
        mainFile: "main.tex",
        projectName: "Zotero Demo",
        schemaVersion: 1,
      }),
    });

    setWorkspaceRoot(workspaceRoot);
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = input.toString();

      if (url.includes("/keys/secret-token")) {
        return Response.json({
          access: { user: { library: true } },
          userID: 42,
        });
      }

      if (url.includes("/users/42/groups")) {
        return Response.json([
          {
            data: {
              id: 77,
              name: "Research Group",
            },
          },
        ]);
      }

      if (url.includes("/users/42/collections/COLL1/items/top")) {
        return Response.json([
          {
            bib: "<div>Knuth. Literate Programming.</div>",
            data: {
              DOI: "10.1093/comjnl/27.2.97",
              ISBN: "9780201541991",
              abstractNote: "A classic paper about literate programming.",
              creators: [{ firstName: "Donald", lastName: "Knuth" }],
              date: "1984",
              issue: "2",
              itemType: "journalArticle",
              key: "ITEM1",
              pages: "97-111",
              place: "Oxford",
              publicationTitle: "The Computer Journal",
              publisher: "Oxford University Press",
              tags: [{ tag: "classic" }],
              title: "Literate Programming",
              url: "https://example.com/knuth",
              volume: "27",
            },
          },
        ]);
      }

      if (url.includes("/users/42/items/ITEM1?format=bibtex")) {
        return new Response(
          "@article{ITEM1,\n  title = {Literate Programming},\n  author = {Donald Knuth},\n  year = {1984}\n}\n",
          {
            headers: {
              "Content-Type": "application/x-bibtex; charset=utf-8",
            },
          }
        );
      }

      if (url.includes("/users/42/collections")) {
        return Response.json([
          {
            data: {
              key: "COLL1",
              name: "Thesis",
              numItems: 12,
            },
          },
        ]);
      }

      throw new Error(`Unexpected Zotero request: ${url}`);
    });

    vi.stubGlobal("fetch", fetchMock);
    const route = await importRouteModule<ZoteroRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const librariesResponse = await route.POST(
      jsonRequest("POST", "/api/zotero", { action: "discover-libraries" })
    );
    const librariesBody = (await librariesResponse.json()) as {
      libraries: Array<{ id: string; label: string; type: string }>;
      ok: boolean;
    };

    expect(librariesResponse.status).toBe(200);
    expect(librariesBody.ok).toBe(true);
    expect(librariesBody.libraries).toEqual([
      { id: "42", label: "My Zotero Library", type: "user" },
      { id: "77", label: "Research Group", type: "group" },
    ]);

    const collectionsResponse = await route.POST(
      jsonRequest("POST", "/api/zotero", { action: "browse-collections" })
    );
    const collectionsBody = (await collectionsResponse.json()) as {
      collections: Array<{
        itemCount: number | null;
        key: string;
        label: string;
        parentKey: string | null;
      }>;
      ok: boolean;
    };

    expect(collectionsResponse.status).toBe(200);
    expect(collectionsBody.ok).toBe(true);
    expect(collectionsBody.collections).toEqual([
      {
        itemCount: 12,
        key: "COLL1",
        label: "Thesis",
        parentKey: null,
      },
    ]);

    const itemsResponse = await route.POST(
      jsonRequest("POST", "/api/zotero", {
        action: "preview-items",
        collectionKey: "COLL1",
      })
    );
    const itemsBody = (await itemsResponse.json()) as {
      items: Array<{
        abstractNote: string | null;
        authors: string[];
        containerTitle: string | null;
        citationKey: string;
        date: string | null;
        doi: string | null;
        formattedReference: string | null;
        isbn: string | null;
        issue: string | null;
        itemKey: string;
        itemType: string;
        pages: string | null;
        place: string | null;
        publication: string | null;
        publisher: string | null;
        tags: string[];
        title: string | null;
        url: string | null;
        volume: string | null;
        year: string | null;
      }>;
      ok: boolean;
    };

    expect(itemsResponse.status).toBe(200);
    expect(itemsBody.ok).toBe(true);
    expect(itemsBody.items).toEqual([
      {
        abstractNote: "A classic paper about literate programming.",
        authors: ["Donald Knuth"],
        containerTitle: "The Computer Journal",
        citationKey: "ITEM1",
        date: "1984",
        doi: "10.1093/comjnl/27.2.97",
        formattedReference: "Knuth. Literate Programming.",
        isbn: "9780201541991",
        issue: "2",
        itemKey: "ITEM1",
        itemType: "journalArticle",
        pages: "97-111",
        place: "Oxford",
        publication: "The Computer Journal",
        publisher: "Oxford University Press",
        tags: ["classic"],
        title: "Literate Programming",
        url: "https://example.com/knuth",
        volume: "27",
        year: "1984",
      },
    ]);

    const exportResponse = await route.POST(
      jsonRequest("POST", "/api/zotero", {
        action: "export-item",
        itemKey: "ITEM1",
      })
    );
    const exportBody = (await exportResponse.json()) as {
      entry: string;
      ok: boolean;
    };

    expect(exportResponse.status).toBe(200);
    expect(exportBody.ok).toBe(true);
    expect(exportBody.entry).toContain("@article{ITEM1");
    expect(exportBody.entry).toContain("title = {Literate Programming}");
  });
});
