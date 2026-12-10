import { mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import sharp from "sharp";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(currentDir, "..");
const repoRoot = path.resolve(desktopRoot, "..");
const svgPath = path.join(repoRoot, "assets", "texforge-icon.svg");
const buildDir = path.join(desktopRoot, "build");

mkdirSync(buildDir, { recursive: true });
const svgBuffer = readFileSync(svgPath);

async function renderPng(size) {
  return sharp(svgBuffer, { density: 384 })
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * Builds a standards-compliant multi-resolution Windows .ico file containing
 * PNG-encoded icon frames (supported on Windows Vista through Windows 11).
 */
function buildIcoBuffer(frames) {
  const headerSize = 6;
  const entrySize = 16;
  const directorySize = frames.length * entrySize;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type: 1 = ICO
  header.writeUInt16LE(frames.length, 4);

  const entries = [];
  let offset = headerSize + directorySize;

  for (const { size, data } of frames) {
    const entry = Buffer.alloc(entrySize);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // Width (0 = 256)
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // Height (0 = 256)
    entry.writeUInt8(0, 2); // Color palette
    entry.writeUInt8(0, 3); // Reserved
    entry.writeUInt16LE(1, 4); // Color planes
    entry.writeUInt16LE(32, 6); // Bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }

  return Buffer.concat([header, ...entries, ...frames.map((frame) => frame.data)]);
}

/**
 * Builds a valid Apple .icns container with PNG icon chunks (ic07..ic10).
 */
function buildIcnsBuffer(chunks) {
  const encodedChunks = chunks.map(({ type, data }) => {
    const chunkHeader = Buffer.alloc(8);
    chunkHeader.write(type, 0, 4, "ascii");
    chunkHeader.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([chunkHeader, data]);
  });

  const totalLength =
    8 + encodedChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const fileHeader = Buffer.alloc(8);
  fileHeader.write("icns", 0, 4, "ascii");
  fileHeader.writeUInt32BE(totalLength, 4);

  return Buffer.concat([fileHeader, ...encodedChunks]);
}

const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const pngBySize = new Map();

for (const size of sizes) {
  pngBySize.set(size, await renderPng(size));
}

// 1024x1024 master PNG (Linux + Electron BrowserWindow icon)
writeFileSync(path.join(buildDir, "icon.png"), pngBySize.get(1024));

// Multi-resolution Windows ICO
const icoBuffer = buildIcoBuffer(
  [16, 24, 32, 48, 64, 128, 256].map((size) => ({
    size,
    data: pngBySize.get(size),
  }))
);
writeFileSync(path.join(buildDir, "icon.ico"), icoBuffer);

// Multi-resolution macOS ICNS
const icnsBuffer = buildIcnsBuffer([
  { type: "ic07", data: pngBySize.get(128) },
  { type: "ic08", data: pngBySize.get(256) },
  { type: "ic09", data: pngBySize.get(512) },
  { type: "ic10", data: pngBySize.get(1024) },
]);
writeFileSync(path.join(buildDir, "icon.icns"), icnsBuffer);

console.log(
  `[TeXForge Desktop] Generated icons from ${path.relative(repoRoot, svgPath)} -> desktop/build/{icon.png,icon.ico,icon.icns}`
);
