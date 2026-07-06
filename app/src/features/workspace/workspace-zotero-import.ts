import type { ZoteroRemoteItem } from "@/lib/workspace/types";

type BibliographyFileTarget = {
  name: string;
  path: string;
};

type ChoiceOption = {
  label: string;
  value: string;
};

function escapeBibtexValue(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll("{", "\\{").replaceAll("}", "\\}");
}

export function createBibtexEntryFromZoteroItem(item: ZoteroRemoteItem) {
  const entryType =
    item.itemType.toLowerCase().includes("article")
      ? "article"
      : item.itemType.toLowerCase().includes("book")
        ? "book"
        : item.itemType.toLowerCase().includes("inproceedings")
          ? "inproceedings"
          : "misc";
  const fields = [
    item.title ? `  title = {${escapeBibtexValue(item.title)}}` : null,
    item.authors.length > 0
      ? `  author = {${escapeBibtexValue(item.authors.join(" and "))}}`
      : null,
    item.containerTitle
      ? `  journal = {${escapeBibtexValue(item.containerTitle)}}`
      : null,
    item.publisher
      ? `  publisher = {${escapeBibtexValue(item.publisher)}}`
      : null,
    item.place ? `  address = {${escapeBibtexValue(item.place)}}` : null,
    item.year ? `  year = {${escapeBibtexValue(item.year)}}` : null,
    item.volume ? `  volume = {${escapeBibtexValue(item.volume)}}` : null,
    item.issue ? `  number = {${escapeBibtexValue(item.issue)}}` : null,
    item.pages ? `  pages = {${escapeBibtexValue(item.pages)}}` : null,
    item.doi ? `  doi = {${escapeBibtexValue(item.doi)}}` : null,
    item.isbn ? `  isbn = {${escapeBibtexValue(item.isbn)}}` : null,
    item.url ? `  url = {${escapeBibtexValue(item.url)}}` : null,
    item.publication
      ? `  howpublished = {${escapeBibtexValue(item.publication)}}`
      : null,
    item.abstractNote
      ? `  abstract = {${escapeBibtexValue(item.abstractNote)}}`
      : null,
    item.tags.length > 0
      ? `  keywords = {${escapeBibtexValue(item.tags.join(", "))}}`
      : null,
    item.formattedReference
      ? `  annote = {${escapeBibtexValue(item.formattedReference)}}`
      : null,
    `  note = {Imported from Zotero live library}`,
  ].filter((value): value is string => Boolean(value));

  return `@${entryType}{${item.citationKey},\n${fields.join(",\n")}\n}\n`;
}

export async function importZoteroItemToLocalBibliography(options: {
  bibliographyFiles: BibliographyFileTarget[];
  configuredSources: string[];
  createFile: (path: string, content: string) => Promise<boolean>;
  exportItem: (itemKey: string) => Promise<string | null>;
  item: ZoteroRemoteItem;
  readFile: (path: string) => Promise<string>;
  refreshBibliographyIndex: () => Promise<void>;
  requestChoice: (input: {
    choices: ChoiceOption[];
    message: string;
    title: string;
  }) => Promise<string | null>;
  requestConfirmation: (input: {
    confirmLabel: string;
    message: string;
    title: string;
  }) => Promise<boolean>;
  writeFile: (path: string, content: string) => Promise<boolean>;
}) {
  const bibliographyFiles = [...options.bibliographyFiles].sort((left, right) =>
    left.path.localeCompare(right.path)
  );
  let targetPath =
    options.configuredSources.find((source) => source.endsWith(".bib")) ??
    bibliographyFiles[0]?.path ??
    null;

  if (bibliographyFiles.length > 1) {
    const selectedTarget = await options.requestChoice({
      choices: bibliographyFiles.slice(0, 12).map((file) => ({
        label: file.name,
        value: file.path,
      })),
      message: "Choose the local bibliography file that should receive this entry.",
      title: "Add citation to .bib",
    });

    if (!selectedTarget) {
      return { ok: false, reason: "cancelled" as const, targetPath: null };
    }

    targetPath = selectedTarget;
  }

  let entryContent =
    (await options.exportItem(options.item.itemKey)) ??
    createBibtexEntryFromZoteroItem(options.item);
  entryContent = entryContent.trim();

  if (!targetPath) {
    const createDefaultFile = await options.requestConfirmation({
      confirmLabel: "Create",
      message:
        "No local `.bib` file exists yet. Create `references.bib` and add this citation to it?",
      title: "Create bibliography file?",
    });

    if (!createDefaultFile) {
      return { ok: false, reason: "cancelled" as const, targetPath: null };
    }

    targetPath = "references.bib";
    const created = await options.createFile(targetPath, `${entryContent}\n`);

    if (!created) {
      return { ok: false, reason: "write-failed" as const, targetPath };
    }

    await options.refreshBibliographyIndex();
    return { ok: true, reason: "created" as const, targetPath };
  }

  const currentContent = await options.readFile(targetPath);
  const nextContent = `${currentContent.trimEnd()}\n\n${entryContent}\n`;
  const updated = await options.writeFile(targetPath, nextContent);

  if (!updated) {
    return { ok: false, reason: "write-failed" as const, targetPath };
  }

  await options.refreshBibliographyIndex();
  return { ok: true, reason: "updated" as const, targetPath };
}
