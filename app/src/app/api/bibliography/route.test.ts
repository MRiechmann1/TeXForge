import { describe, expect, test } from "vitest";

import {
  createWorkspace,
  getRequest,
  importRouteModule,
  setWorkspaceRoot,
} from "@/test/workspace-test-utils";

type BibliographyRouteModule = typeof import("./route");

describe("bibliography route integration", () => {
  test("detects bib files and indexes citation entries", async () => {
    const workspaceRoot = await createWorkspace({
      "references.bib": `@article{knuth1984,
  author = {Donald E. Knuth},
  title = {Literate Programming},
  journal = {The Computer Journal},
  keywords = {programming, tools},
  groups = {Foundations; Writing},
  file = {Paper:attachments/knuth.pdf:application/pdf;Publisher:https://example.com/knuth:link},
  year = {1984},
  doi = {10.1093/comjnl/27.2.97}
}

@book{lamport1994,
  author = "Leslie Lamport",
  title = "LaTeX: A Document Preparation System",
  publisher = "Addison-Wesley",
  year = "1994"
}
`,
      "sections/ignored.tex": "\\cite{knuth1984}\n",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<BibliographyRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/bibliography"));
    const body = (await response.json()) as {
      bibliography: {
        entries: Array<{
          attachments: Array<{
            kind: string;
            label: string | null;
            mimeType: string | null;
            target: string;
          }>;
          authors: string[];
          collections: string[];
          citationKey: string;
          doi: string | null;
          entryType: string;
          path: string;
          publication: string | null;
          tags: string[];
          title: string | null;
          venue: string | null;
          year: string | null;
        }>;
        files: Array<{ entries: number; path: string }>;
        issues: unknown[];
        totalEntries: number;
        totalFiles: number;
        totalIssues: number;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.bibliography.totalFiles).toBe(1);
    expect(body.bibliography.totalEntries).toBe(2);
    expect(body.bibliography.totalIssues).toBe(0);
    expect(body.bibliography.issues).toEqual([]);
    expect(body.bibliography.files).toEqual([
      {
        entries: 2,
        path: "references.bib",
      },
    ]);
    expect(body.bibliography.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          attachments: [
            {
              kind: "file",
              label: "Paper",
              mimeType: "application/pdf",
              target: "attachments/knuth.pdf",
            },
            {
              kind: "url",
              label: "Publisher",
              mimeType: "link",
              target: "https://example.com/knuth",
            },
          ],
          authors: ["Donald E. Knuth"],
          collections: ["Foundations", "Writing"],
          citationKey: "knuth1984",
          doi: "10.1093/comjnl/27.2.97",
          entryType: "article",
          path: "references.bib",
          publication: "The Computer Journal",
          tags: ["programming", "tools"],
          title: "Literate Programming",
          venue: "The Computer Journal",
          year: "1984",
        }),
        expect.objectContaining({
          attachments: [],
          authors: ["Leslie Lamport"],
          citationKey: "lamport1994",
          entryType: "book",
          publication: "Addison-Wesley",
          tags: [],
          collections: [],
          title: "LaTeX: A Document Preparation System",
          venue: "Addison-Wesley",
          year: "1994",
        }),
      ])
    );
  });

  test("honors configured bibliography sources", async () => {
    const workspaceRoot = await createWorkspace({
      "texforge.json": JSON.stringify({
        bibliography: {
          sources: ["primary.bib"],
        },
        mainFile: "main.tex",
        schemaVersion: 1,
      }),
      "main.tex": "\\documentclass{article}\n",
      "primary.bib": "@article{primary2026, title = {Primary}, year = {2026}}\n",
      "secondary.bib": "@article{secondary2026, title = {Secondary}, year = {2026}}\n",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<BibliographyRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/bibliography"));
    const body = (await response.json()) as {
      bibliography: {
        entries: Array<{ citationKey: string }>;
        files: Array<{ path: string }>;
        issues: unknown[];
        totalEntries: number;
        totalFiles: number;
        totalIssues: number;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.bibliography.totalFiles).toBe(1);
    expect(body.bibliography.totalEntries).toBe(1);
    expect(body.bibliography.totalIssues).toBe(0);
    expect(body.bibliography.issues).toEqual([]);
    expect(body.bibliography.files).toEqual([{ entries: 1, path: "primary.bib" }]);
    expect(body.bibliography.entries).toEqual([
      expect.objectContaining({ citationKey: "primary2026" }),
    ]);
  });

  test("includes configured Better BibTeX export paths in the index", async () => {
    const workspaceRoot = await createWorkspace({
      "texforge.json": JSON.stringify({
        bibliography: {
          sources: ["primary.bib"],
          zotero: {
            betterBibtexExportPaths: ["zotero/export.bib"],
            libraryType: "user",
          },
        },
        mainFile: "main.tex",
        schemaVersion: 1,
      }),
      "main.tex": "\\documentclass{article}\n",
      "primary.bib": "@article{primary2026, title = {Primary}, year = {2026}}\n",
      "zotero/export.bib":
        "@book{zotero2026, title = {Zotero Export}, year = {2026}}\n",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<BibliographyRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/bibliography"));
    const body = (await response.json()) as {
      bibliography: {
        entries: Array<{ citationKey: string }>;
        files: Array<{ path: string }>;
        totalEntries: number;
        totalFiles: number;
        watch: {
          availableExportPaths: string[];
          enabled: boolean;
          exportPaths: string[];
          fingerprint: string;
        };
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.bibliography.totalFiles).toBe(2);
    expect(body.bibliography.totalEntries).toBe(2);
    expect(body.bibliography.files).toEqual([
      { entries: 1, path: "primary.bib" },
      { entries: 1, path: "zotero/export.bib" },
    ]);
    expect(body.bibliography.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ citationKey: "primary2026" }),
        expect.objectContaining({ citationKey: "zotero2026" }),
      ])
    );
    expect(body.bibliography.watch).toEqual(
      expect.objectContaining({
        availableExportPaths: ["zotero/export.bib"],
        enabled: true,
        exportPaths: ["zotero/export.bib"],
      })
    );
    expect(body.bibliography.watch.fingerprint.length).toBeGreaterThan(0);
  });

  test("returns bibliography watch status without rebuilding the whole index", async () => {
    const workspaceRoot = await createWorkspace({
      "texforge.json": JSON.stringify({
        bibliography: {
          sources: [],
          zotero: {
            betterBibtexExportPaths: ["zotero/export.bib", "zotero/missing.bib"],
            libraryType: "user",
          },
        },
        mainFile: "main.tex",
        schemaVersion: 1,
      }),
      "main.tex": "\\documentclass{article}\n",
      "zotero/export.bib":
        "@book{zotero2026, title = {Zotero Export}, year = {2026}}\n",
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<BibliographyRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/bibliography?mode=status"));
    const body = (await response.json()) as {
      ok: boolean;
      watch: {
        availableExportPaths: string[];
        enabled: boolean;
        exportPaths: string[];
        fingerprint: string;
        newestUpdateAt: string | null;
      };
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.watch.enabled).toBe(true);
    expect(body.watch.exportPaths).toEqual([
      "zotero/export.bib",
      "zotero/missing.bib",
    ]);
    expect(body.watch.availableExportPaths).toEqual(["zotero/export.bib"]);
    expect(body.watch.fingerprint).toContain("zotero/export.bib");
    expect(body.watch.newestUpdateAt).not.toBeNull();
  });

  test("reports duplicate keys, missing citations, and malformed entries", async () => {
    const workspaceRoot = await createWorkspace({
      "main.tex": "\\cite{known2026,missing2026}\n",
      "references.bib": `@article{known2026,
  title = {Known},
  year = {2026}
}

@book{known2026,
  title = {Duplicate},
  year = {2026}
}

@article{broken2026,
  title = {Broken}
`,
    });

    setWorkspaceRoot(workspaceRoot);
    const route = await importRouteModule<BibliographyRouteModule>(
      new URL("./route.ts", import.meta.url)
    );

    const response = await route.GET(getRequest("/api/bibliography"));
    const body = (await response.json()) as {
      bibliography: {
        issues: Array<{
          citationKey: string | null;
          kind: string;
          line: number;
          message: string;
          path: string;
          severity: string;
        }>;
        totalIssues: number;
      };
      ok: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.bibliography.totalIssues).toBe(4);
    expect(body.bibliography.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          citationKey: "missing2026",
          kind: "missing-key",
          line: 1,
          path: "main.tex",
          severity: "warning",
        }),
        expect.objectContaining({
          citationKey: "known2026",
          kind: "duplicate-key",
          path: "references.bib",
          severity: "error",
        }),
        expect.objectContaining({
          citationKey: "broken2026",
          kind: "malformed-entry",
          path: "references.bib",
          severity: "error",
        }),
      ])
    );
  });
});
