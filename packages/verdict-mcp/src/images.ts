import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";

export const MAX_IMAGES = 8;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_REF_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 64;

const MIME_TYPES = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" } as const;
type ImageFormat = keyof typeof MIME_TYPES;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

export class ImageInputError extends Error {}

export interface ImageSource {
  readFilePaths: boolean;
}

function formatOf(bytes: Buffer): ImageFormat | null {
  if (bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

interface Image {
  bytes: Buffer;
  format: ImageFormat;
}

function decodeDataUrl(url: string, index: number): Image {
  const match = DATA_URL.exec(url);
  if (!match) throw new ImageInputError(`images[${index}] must be a base64 PNG, JPEG or WebP data URL`);
  const bytes = Buffer.from(match[2], "base64");
  const format = formatOf(bytes);
  if (format === null || MIME_TYPES[format] !== match[1]) {
    throw new ImageInputError(`images[${index}] does not hold the ${match[1]} image its data URL declares`);
  }
  return { bytes, format };
}

async function readImageFile(path: string, index: number): Promise<Image> {
  if (!isAbsolute(path)) throw new ImageInputError(`images[${index}] must be an absolute file path or a data URL`);
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => {
    throw new ImageInputError(`images[${index}] could not be opened`);
  });
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new ImageInputError(`images[${index}] is not a regular file`);
    if (info.size > MAX_IMAGE_BYTES) throw tooLarge(index);
    const bytes = await handle.readFile();
    const format = formatOf(bytes);
    if (format === null) throw new ImageInputError(`images[${index}] is not a PNG, JPEG or WebP image`);
    return { bytes, format };
  } finally {
    await handle.close();
  }
}

function tooLarge(index: number): ImageInputError {
  return new ImageInputError(`images[${index}] is over ${MAX_IMAGE_BYTES / 1024 / 1024} MiB`);
}

export async function loadImages(refs: readonly string[] | undefined, source: ImageSource): Promise<string[]> {
  if (!refs?.length) return [];
  if (refs.length > MAX_IMAGES) throw new ImageInputError(`At most ${MAX_IMAGES} images are allowed per call`);
  const urls: string[] = [];
  let total = 0;
  for (const [index, ref] of refs.entries()) {
    if (!ref.startsWith("data:") && !source.readFilePaths) {
      throw new ImageInputError(
        `images[${index}] must be a data URL; verdict-mcp reads image files only when it runs over stdio`,
      );
    }
    const { bytes, format } = ref.startsWith("data:") ? decodeDataUrl(ref, index) : await readImageFile(ref, index);
    if (bytes.length > MAX_IMAGE_BYTES) throw tooLarge(index);
    total += bytes.length;
    if (total > MAX_TOTAL_IMAGE_BYTES) {
      throw new ImageInputError(`The images add up to over ${MAX_TOTAL_IMAGE_BYTES / 1024 / 1024} MiB`);
    }
    urls.push(`data:${MIME_TYPES[format]};base64,${bytes.toString("base64")}`);
  }
  return urls;
}
