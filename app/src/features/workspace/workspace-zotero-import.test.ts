import { describe, expect, test, vi } from "vitest";

import {
  createBibtexEntryFromZoteroItem,
  importZoteroItemToLocalBibliography,
} from "@/features/workspace/workspace-zotero-import";
import type { ZoteroRemoteItem } from "@/lib/workspace/types";

const ITEM: ZoteroRemoteItem = {
  abstractNote: "A classic paper.",
  attachments: [],
  authors: ["Donald Knuth"],
  citationKey: "knuth1984",
  collections: [],
  containerTitle: "The Computer Journal",
  date: "1984",
  doi: "10.1093/comjnl/27.2.97",
  formattedReference: "Knuth. Literate Programming.",
  isbn: null,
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
};

describe("zotero local bibliography import", () => {
  test("uses the Zotero export when available and appends it to the chosen bib file", async () => {
    const writeFile = vi.fn(async () => true);
    const refreshBibliographyIndex = vi.fn(async () => {});

    const result = await importZoteroItemToLocalBibliography({
      bibliographyFiles: [
        { name: "references.bib", path: "references.bib" },
        { name: "secondary.bib", path: "secondary.bib" },
      ],
      configuredSources: [],
      createFile: async () => true,
      exportItem: async () => "@article{ITEM1,\n  title = {Exported entry}\n}",
      item: ITEM,
      readFile: async () => "@article{existing,\n  title = {Existing}\n}\n",
      refreshBibliographyIndex,
      requestChoice: async ({ choices }) => choices[1]?.value ?? null,
      requestConfirmation: async () => true,
      writeFile,
    });

    expect(result).toEqual({
      ok: true,
      reason: "updated",
      targetPath: "secondary.bib",
    });
    expect(writeFile).toHaveBeenCalledWith(
      "secondary.bib",
      "@article{existing,\n  title = {Existing}\n}\n\n@article{ITEM1,\n  title = {Exported entry}\n}\n"
    );
    expect(refreshBibliographyIndex).toHaveBeenCalledTimes(1);
  });

  test("creates references.bib with a generated fallback entry when no local bibliography exists", async () => {
    const createFile = vi.fn(async () => true);
    const refreshBibliographyIndex = vi.fn(async () => {});

    const result = await importZoteroItemToLocalBibliography({
      bibliographyFiles: [],
      configuredSources: [],
      createFile,
      exportItem: async () => null,
      item: ITEM,
      readFile: async () => "",
      refreshBibliographyIndex,
      requestChoice: async () => null,
      requestConfirmation: async () => true,
      writeFile: async () => true,
    });

    expect(result).toEqual({
      ok: true,
      reason: "created",
      targetPath: "references.bib",
    });
    expect(createFile).toHaveBeenCalledWith(
      "references.bib",
      `${createBibtexEntryFromZoteroItem(ITEM).trim()}\n`
    );
    expect(refreshBibliographyIndex).toHaveBeenCalledTimes(1);
  });
});
