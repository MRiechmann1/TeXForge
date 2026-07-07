import { readFile } from "fs/promises";
import path from "path";

import { GENERATED_EXTENSIONS } from "@/features/workspace/workspace-defaults";
import { listWorkspaceEntries, resolveWorkspacePath } from "@/lib/server/workspace";
import type { WorkspaceFile } from "@/lib/workspace/types";

const crc32Table = new Uint32Array(256).map((_, index) => {
  let value = index;

  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }

  return value >>> 0;
});

function sanitizeDownloadName(value: string) {
  const normalized = value
    .trim()
    .replaceAll(/[<>:"/\\|?*\x00-\x1f]+/g, "-")
    .replaceAll(/\s+/g, "-")
    .replaceAll(/-+/g, "-")
    .replaceAll(/^-|-$/g, "")
    .toLowerCase();

  return normalized || "texforge-project";
}

function createDosDateTime(date: Date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2) & 0x1f) << 0);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);

  return { dosDate, dosTime };
}

function crc32(buffer: Buffer) {
  let value = 0xffffffff;

  for (const byte of buffer) {
    value = crc32Table[(value ^ byte) & 0xff] ^ (value >>> 8);
  }

  return (value ^ 0xffffffff) >>> 0;
}

function createZipArchive(
  files: Array<{ content: Buffer; modifiedAt?: Date; path: string }>
) {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const fileNameBuffer = Buffer.from(file.path.replaceAll("\\", "/"), "utf8");
    const content = file.content;
    const { dosDate, dosTime } = createDosDateTime(file.modifiedAt ?? new Date());
    const checksum = crc32(content);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(content.length, 18);
    localHeader.writeUInt32LE(content.length, 22);
    localHeader.writeUInt16LE(fileNameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(content.length, 20);
    centralHeader.writeUInt32LE(content.length, 24);
    centralHeader.writeUInt16LE(fileNameBuffer.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, fileNameBuffer, content);
    centralParts.push(centralHeader, fileNameBuffer);

    offset += localHeader.length + fileNameBuffer.length + content.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralDirectory.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, endRecord]);
}

export async function createWorkspaceZip(options: {
  includeBuildOutputs: boolean;
  projectLabel: string;
  workspaceRoot: string;
}) {
  const entries = await listWorkspaceEntries(options.workspaceRoot);
  const fileEntries = entries.filter(
    (entry): entry is WorkspaceFile => entry.kind === "file"
  );
  const exportableFiles = fileEntries.filter((file) => {
    if (!options.includeBuildOutputs && GENERATED_EXTENSIONS.has(file.extension.toLowerCase())) {
      return false;
    }

    return true;
  });
  const zipRoot = sanitizeDownloadName(options.projectLabel);
  const zipFiles = await Promise.all(
    exportableFiles.map(async (file) => {
      const { resolvedPath } = resolveWorkspacePath(file.path, {
        workspaceRoot: options.workspaceRoot,
      });
      const content = await readFile(resolvedPath);

      return {
        content,
        path: path.posix.join(zipRoot, file.path.replaceAll("\\", "/")),
      };
    })
  );

  return createZipArchive(zipFiles);
}

export function createDownloadName(projectLabel: string, extension: "pdf" | "zip") {
  return `${sanitizeDownloadName(projectLabel)}.${extension}`;
}
