import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";

export const MAX_IMAGES = 8, MAX_IMAGE_BYTES = 5 * 1024 * 1024, MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_REF_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 64;

const MIME_TYPES = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" } as const;
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const DATA_PREFIX = /^data:(image\/(?:png|jpeg|webp));base64,/;

export class ImageInputError extends Error {}
export interface ImageSource { readFilePaths: boolean }

function formatOf(b: Uint8Array): keyof typeof MIME_TYPES | null {
  if (b.length >= 8 && PNG_SIG.every((v, i) => b[i] === v)) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}

const tooLarge = (i: number) => new ImageInputError(`images[${i}] is over ${MAX_IMAGE_BYTES / 1024 / 1024} MiB`);

function validateDataUrl(url: string, index: number): { url: string; byteLength: number } {
  const prefix = DATA_PREFIX.exec(url);
  if (!prefix) throw new ImageInputError(`images[${index}] must be a base64 PNG, JPEG or WebP data URL`);
  const b64 = url.slice(prefix[0].length);
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  if (!b64.length || b64.length % 4 === 1 || (pad > 0 && b64.length % 4 !== 0) || b64.indexOf("-") >= 0 || b64.indexOf("_") >= 0 || b64.indexOf("=") !== (pad ? b64.length - pad : -1)) {
    throw new ImageInputError(`images[${index}] must be a base64 PNG, JPEG or WebP data URL`);
  }
  const byteLength = Math.floor((b64.length * 3) / 4) - pad;
  if (byteLength > MAX_IMAGE_BYTES) throw tooLarge(index);
  const decoded = Buffer.from(b64, "base64");
  if (decoded.length !== byteLength) throw new ImageInputError(`images[${index}] must be a base64 PNG, JPEG or WebP data URL`);
  const format = formatOf(decoded);
  if (format === null || MIME_TYPES[format] !== prefix[1]) throw new ImageInputError(`images[${index}] does not hold the ${prefix[1]} image its data URL declares`);
  const rem = b64.length % 4;
  return { url: rem === 0 ? url : `${url}${"=".repeat(4 - rem)}`, byteLength };
}

async function readImageFile(path: string, index: number): Promise<{ url: string; byteLength: number }> {
  if (!isAbsolute(path)) throw new ImageInputError(`images[${index}] must be an absolute file path or a data URL`);
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => { throw new ImageInputError(`images[${index}] could not be opened`); });
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new ImageInputError(`images[${index}] is not a regular file`);
    if (info.size > MAX_IMAGE_BYTES) throw tooLarge(index);
    const chunks: Buffer[] = [], stepSize = Math.min(Math.max(info.size, 65_536), MAX_IMAGE_BYTES + 1);
    let total = 0;
    for (;;) {
      const buf = Buffer.allocUnsafe(Math.min(stepSize, MAX_IMAGE_BYTES + 1 - total));
      const { bytesRead } = await handle.read(buf, 0, buf.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > MAX_IMAGE_BYTES) throw tooLarge(index);
      chunks.push(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
    const bytes = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, total);
    const format = formatOf(bytes);
    if (format === null) throw new ImageInputError(`images[${index}] is not a PNG, JPEG or WebP image`);
    return { url: `data:${MIME_TYPES[format]};base64,${bytes.toString("base64")}`, byteLength: bytes.length };
  } finally { await handle.close(); }
}

export async function loadImages(refs: readonly string[] | undefined, source: ImageSource): Promise<string[]> {
  if (!refs?.length) return [];
  if (refs.length > MAX_IMAGES) throw new ImageInputError(`At most ${MAX_IMAGES} images are allowed per call`);
  for (let i = 0; i < refs.length; i++) {
    if (!refs[i].startsWith("data:") && !source.readFilePaths) throw new ImageInputError(`images[${i}] must be a data URL; verdict-mcp reads image files only when it runs over stdio`);
  }
  const loaded = await Promise.all(refs.map((ref, i) => (ref.startsWith("data:") ? Promise.resolve(validateDataUrl(ref, i)) : readImageFile(ref, i))));
  let total = 0;
  for (const item of loaded) {
    total += item.byteLength;
    if (total > MAX_TOTAL_IMAGE_BYTES) throw new ImageInputError(`The images add up to over ${MAX_TOTAL_IMAGE_BYTES / 1024 / 1024} MiB`);
  }
  return loaded.map((item) => item.url);
}
