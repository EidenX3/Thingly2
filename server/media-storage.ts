import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeUploadStem } from '../src/lib/catalog-utils.ts';

const ALLOWED_IMAGE_MIMES = new Map<string, string>([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
]);

const ALLOWED_VIDEO_MIMES = new Map<string, string>([
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/ogg', 'ogg'],
  ['video/quicktime', 'mov'],
]);

const SAFE_UPLOAD_EXT_MIMES = new Map<string, string>([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.mp4', 'video/mp4'],
  ['.webm', 'video/webm'],
  ['.ogg', 'video/ogg'],
  ['.mov', 'video/quicktime'],
]);

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 8 * 1024 * 1024;
const SAFE_UPLOAD_BASENAME_RE = /^[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif|mp4|webm|ogg|mov)$/i;

export type MediaStorageProvider = 'hostinger-disk';

export function getMediaStorageProvider(): MediaStorageProvider {
  return 'hostinger-disk';
}

export function getUploadRootDir(): string {
  const configured = process.env.UPLOAD_DIR?.trim();
  return path.resolve(configured || path.join(process.cwd(), 'uploads'));
}

export function getUploadFolderDir(folder: 'products' | 'reviews'): string {
  return path.resolve(getUploadRootDir(), folder);
}

export function getSafeContentTypeForUpload(filePath: string): string | null {
  const ext = path.extname(filePath).toLowerCase();
  return SAFE_UPLOAD_EXT_MIMES.get(ext) ?? null;
}

function resolveConfinedFilePath(baseDir: string, fileName: string): string {
  const cleanName = path.basename(fileName);
  if (
    !cleanName ||
    cleanName !== fileName ||
    cleanName.includes('..') ||
    !SAFE_UPLOAD_BASENAME_RE.test(cleanName)
  ) {
    throw new Error('Invalid upload file path.');
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path traversal rejected.');
  }
  return resolvedTarget;
}

function validateMagicBytes(buffer: Buffer, kind: 'image' | 'video'): boolean {
  if (buffer.length < 12) return false;
  if (kind === 'image') {
    const isPng =
      buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isGif =
      buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('ascii') === 'GIF89a';
    const isWebp =
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    return isPng || isJpeg || isGif || isWebp;
  }

  // Video magic signatures: MP4/MOV ('ftyp'), WebM (EBML 0x1A 0x45 0xDF 0xA3), Ogg ('OggS')
  const isFtyp = buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  const isWebm =
    buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  const isOgg = buffer.subarray(0, 4).toString('ascii') === 'OggS';
  return isFtyp || isWebm || isOgg;
}

export function parseValidatedMediaDataUrl(
  dataUrl: string,
  allowedKind: 'image' | 'image-or-video',
): {
  buffer: Buffer;
  mimeType: string;
  ext: string;
  mediaType: 'image' | 'video';
} {
  const match = dataUrl.match(/^data:([a-z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new Error('Invalid base64 media data payload.');
  }
  const mimeType = match[1].toLowerCase();
  const base64Body = match[2];
  const buffer = Buffer.from(base64Body, 'base64');

  const imgExt = ALLOWED_IMAGE_MIMES.get(mimeType);
  if (imgExt) {
    if (buffer.length > MAX_IMAGE_BYTES) {
      throw new Error('Image exceeds the 5MB maximum upload limit.');
    }
    if (!validateMagicBytes(buffer, 'image')) {
      throw new Error('Uploaded file bytes do not match a valid PNG, JPEG, WebP, or GIF image.');
    }
    return { buffer, mimeType, ext: imgExt, mediaType: 'image' };
  }

  const vidExt = ALLOWED_VIDEO_MIMES.get(mimeType);
  if (allowedKind === 'image-or-video' && vidExt) {
    if (buffer.length > MAX_VIDEO_BYTES) {
      throw new Error('Video exceeds the 8MB maximum upload limit.');
    }
    if (!validateMagicBytes(buffer, 'video')) {
      throw new Error('Uploaded file bytes do not match a valid MP4, WebM, OGG, or MOV video.');
    }
    return { buffer, mimeType, ext: vidExt, mediaType: 'video' };
  }

  throw new Error('Unsupported media format.');
}

export async function uploadMediaAsset(options: {
  dataUrl: string;
  folder: 'products' | 'reviews';
  desiredName?: string;
  allowedKind: 'image' | 'image-or-video';
}): Promise<{ url: string; fileName: string; mediaType: 'image' | 'video' }> {
  const parsed = parseValidatedMediaDataUrl(options.dataUrl, options.allowedKind);
  const stem = sanitizeUploadStem(options.desiredName || `${options.folder}-${Date.now()}`);
  const uniqueSuffix = crypto.randomBytes(4).toString('hex');
  const fileName = `${stem}-${uniqueSuffix}.${parsed.ext}`;

  const targetDir = getUploadFolderDir(options.folder);
  await fs.promises.mkdir(targetDir, { recursive: true });
  const targetPath = resolveConfinedFilePath(targetDir, fileName);
  await fs.promises.writeFile(targetPath, parsed.buffer);

  return {
    url: `/uploads/${options.folder}/${fileName}`,
    fileName,
    mediaType: parsed.mediaType,
  };
}

export async function renameLocalProductMediaFile(
  currentUrl: string,
  newStemInput: string,
): Promise<{ oldUrl: string; newUrl: string; fileName: string }> {
  const cleanUrl = currentUrl.trim();
  const cleanStem = sanitizeUploadStem(newStemInput);

  if (!cleanUrl.startsWith('/uploads/products/')) {
    return {
      oldUrl: cleanUrl,
      newUrl: cleanUrl,
      fileName: newStemInput.trim().slice(0, 80) || cleanStem,
    };
  }

  const rawFileName = cleanUrl.slice('/uploads/products/'.length);
  const productsDir = getUploadFolderDir('products');
  const oldPath = resolveConfinedFilePath(productsDir, rawFileName);
  const ext = path.extname(rawFileName).toLowerCase().replace(/^\./, '');
  if (!ext || !['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
    throw new Error('Unsupported product image extension.');
  }

  let exists = false;
  try {
    const stat = await fs.promises.stat(oldPath);
    exists = stat.isFile();
  } catch {
    exists = false;
  }

  if (!exists) {
    return {
      oldUrl: cleanUrl,
      newUrl: cleanUrl,
      fileName: newStemInput.trim().slice(0, 80) || rawFileName,
    };
  }

  const uniqueSuffix = crypto.randomBytes(3).toString('hex');
  const nextFileName = `${cleanStem}-${uniqueSuffix}.${ext}`;
  const newPath = resolveConfinedFilePath(productsDir, nextFileName);

  await fs.promises.rename(oldPath, newPath);

  return {
    oldUrl: cleanUrl,
    newUrl: `/uploads/products/${nextFileName}`,
    fileName: nextFileName,
  };
}

export async function deleteLocalProductMediaFile(url: string): Promise<boolean> {
  const cleanUrl = url.trim();
  if (!cleanUrl.startsWith('/uploads/products/')) {
    return false;
  }
  const rawFileName = cleanUrl.slice('/uploads/products/'.length);
  const productsDir = getUploadFolderDir('products');
  const targetPath = resolveConfinedFilePath(productsDir, rawFileName);
  try {
    await fs.promises.unlink(targetPath);
    return true;
  } catch {
    return false;
  }
}
