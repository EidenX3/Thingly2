import crypto from 'node:crypto';
import os from 'node:os';
import { mkdir, rm, writeFile } from 'node:fs/promises';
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
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 8 * 1024 * 1024;
const STORAGE_FOLDER_PATTERN = /^(products|reviews)\/[a-z0-9][a-z0-9._-]{0,159}\.(png|jpg|webp|gif|mp4|webm|ogg|mov)$/i;

export type MediaStorageProvider = 'hostinger-filesystem';

function resolveConfiguredDirectory(configured: string): string {
  const expanded = configured === '~'
    ? os.homedir()
    : configured.startsWith('~/') || configured.startsWith('~\\')
      ? path.join(os.homedir(), configured.slice(2))
      : configured;
  if (!path.isAbsolute(expanded)) {
    throw new Error('MEDIA_STORAGE_DIR must be an absolute path or start with ~/.');
  }
  return path.resolve(expanded);
}

function isWithinDirectory(parent: string, candidate: string): boolean {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

export function getMediaStorageDirectory(): string {
  const configured = process.env.MEDIA_STORAGE_DIR?.trim();
  if (process.env.NODE_ENV === 'production' && !configured) {
    throw new Error('Set MEDIA_STORAGE_DIR to a writable Hostinger folder outside the deploy directory.');
  }
  const root = configured
    ? resolveConfiguredDirectory(configured)
    : path.resolve(path.join(process.cwd(), 'storage', 'media'));
  if (process.env.NODE_ENV === 'production' && isWithinDirectory(process.cwd(), root)) {
    throw new Error('MEDIA_STORAGE_DIR must be outside the deploy directory so redeploys do not replace uploads.');
  }
  return root;
}

export function isMediaStorageConfigured(): boolean {
  if (process.env.NODE_ENV !== 'production') return true;
  const configured = process.env.MEDIA_STORAGE_DIR?.trim();
  if (!configured) return false;
  try {
    return !isWithinDirectory(process.cwd(), resolveConfiguredDirectory(configured));
  } catch {
    return false;
  }
}

export function getMediaStorageProvider(): MediaStorageProvider {
  return 'hostinger-filesystem';
}

export function getStorageKeyFromUrl(rawUrl: string): string | undefined {
  if (!rawUrl.startsWith('/uploads/')) return undefined;
  const key = rawUrl.slice('/uploads/'.length);
  if (!STORAGE_FOLDER_PATTERN.test(key) || key.includes('..') || key.includes('\\')) return undefined;
  return key;
}

function getFilePath(storageKey: string): string {
  if (!STORAGE_FOLDER_PATTERN.test(storageKey) || storageKey.includes('..') || storageKey.includes('\\')) {
    throw new Error('Invalid media storage key.');
  }
  const root = getMediaStorageDirectory();
  const filePath = path.resolve(root, storageKey);
  if (!isWithinDirectory(root, filePath) || filePath === root) throw new Error('Invalid media storage path.');
  return filePath;
}

export function validateMagicBytes(buffer: Buffer, kind: 'image' | 'video'): boolean {
  if (buffer.length < 12) return false;
  if (kind === 'image') {
    const png = buffer[0] === 0x89 && buffer.subarray(1, 4).toString('ascii') === 'PNG';
    const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const gif = ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'));
    const webp = buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    return png || jpeg || gif || webp;
  }
  const ftyp = buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  const webm = buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  const ogg = buffer.subarray(0, 4).toString('ascii') === 'OggS';
  return ftyp || webm || ogg;
}

export function parseValidatedMediaDataUrl(
  dataUrl: string,
  allowedKind: 'image' | 'image-or-video',
): { buffer: Buffer; mimeType: string; ext: string; mediaType: 'image' | 'video' } {
  const match = dataUrl.match(/^data:([a-z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) throw new Error('Invalid base64 media data payload.');
  const mimeType = match[1].toLowerCase();
  const encoded = match[2];
  const imageExt = ALLOWED_IMAGE_MIMES.get(mimeType);
  const videoExt = ALLOWED_VIDEO_MIMES.get(mimeType);
  const mediaType = imageExt ? 'image' : videoExt && allowedKind === 'image-or-video' ? 'video' : null;
  if (!mediaType) throw new Error('Unsupported media format.');
  const maxBytes = mediaType === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (encoded.length > Math.ceil(maxBytes * 4 / 3) + 8) {
    throw new Error(mediaType === 'image' ? 'Image exceeds the 5MB maximum upload limit.' : 'Video exceeds the 8MB maximum upload limit.');
  }
  const buffer = Buffer.from(encoded, 'base64');
  if (buffer.length > maxBytes || !validateMagicBytes(buffer, mediaType)) {
    throw new Error(`Uploaded bytes do not match a valid ${mediaType} file or exceed its upload limit.`);
  }
  return { buffer, mimeType, ext: imageExt ?? videoExt!, mediaType };
}

export async function uploadMediaAsset(options: {
  dataUrl: string;
  folder: 'products' | 'reviews';
  desiredName?: string;
  allowedKind: 'image' | 'image-or-video';
}): Promise<{ url: string; fileName: string; mediaType: 'image' | 'video'; storageKey: string }> {
  const parsed = parseValidatedMediaDataUrl(options.dataUrl, options.allowedKind);
  return storeMediaAsset(parsed, options);
}

export async function storeMediaAsset(
  parsed: { buffer: Buffer; ext: string; mediaType: 'image' | 'video' },
  options: { folder: 'products' | 'reviews'; desiredName?: string },
) {
  const stem = sanitizeUploadStem(options.desiredName || `${options.folder}-${Date.now()}`);
  const fileName = `${stem}-${crypto.randomBytes(8).toString('hex')}.${parsed.ext}`;
  const storageKey = `${options.folder}/${fileName}`;
  const filePath = getFilePath(storageKey);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, parsed.buffer, { flag: 'wx', mode: 0o644 });
  return {
    url: `/uploads/${storageKey}`,
    fileName,
    mediaType: parsed.mediaType,
    storageKey,
  };
}

export async function deleteStoredMediaAsset(storageKey: string): Promise<boolean> {
  const filePath = getFilePath(storageKey);
  try {
    await rm(filePath);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return true;
    return false;
  }
}
