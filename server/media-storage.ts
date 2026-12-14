import crypto from 'node:crypto';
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

export type MediaStorageProvider = 'cloudinary';
export function getMediaStorageProvider(): MediaStorageProvider {
  return 'cloudinary';
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME?.trim() &&
      process.env.CLOUDINARY_API_KEY?.trim() &&
      process.env.CLOUDINARY_API_SECRET?.trim(),
  );
}

export function getCloudinaryPublicIdFromUrl(rawUrl: string): string | undefined {
  try {
    const url = new URL(rawUrl);
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'res.cloudinary.com' ||
      !cloudName ||
      url.pathname.split('/')[1] !== cloudName
    ) return undefined;
    const parts = url.pathname.split('/');
    const uploadAt = parts.indexOf('upload');
    if (uploadAt < 0 || uploadAt + 1 >= parts.length) return undefined;
    let publicPath = parts.slice(uploadAt + 1).join('/');
    publicPath = publicPath.replace(/^v\d+\//, '');
    publicPath = publicPath.replace(/\.[a-z0-9]+$/i, '');
    return publicPath && !publicPath.includes('..') ? decodeURIComponent(publicPath) : undefined;
  } catch {
    return undefined;
  }
}

function getCloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error('Cloudinary media storage is not configured.');
  }
  return { cloudName, apiKey, apiSecret };
}

function cloudinarySignature(params: Record<string, string>, apiSecret: string): string {
  const canonical = Object.entries(params)
    .filter(([key, value]) => key !== 'file' && key !== 'api_key' && key !== 'resource_type' && value !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  return crypto.createHash('sha1').update(`${canonical}${apiSecret}`).digest('hex');
}

function validateMagicBytes(buffer: Buffer, kind: 'image' | 'video'): boolean {
  if (buffer.length < 12) return false;
  if (kind === 'image') {
    const png = buffer[0] === 0x89 && buffer.subarray(1, 4).toString('ascii') === 'PNG';
    const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const gif = ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'));
    const webp =
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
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
}): Promise<{ url: string; fileName: string; mediaType: 'image' | 'video'; publicId: string }> {
  const config = getCloudinaryConfig();
  const parsed = parseValidatedMediaDataUrl(options.dataUrl, options.allowedKind);
  const stem = sanitizeUploadStem(options.desiredName || `${options.folder}-${Date.now()}`);
  const publicId = `thingly/${options.folder}/${stem}-${crypto.randomBytes(6).toString('hex')}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const resourceType = parsed.mediaType === 'video' ? 'video' : 'image';
  const signatureParams = { folder: `thingly/${options.folder}`, public_id: publicId, timestamp };
  const form = new FormData();
  form.set('file', options.dataUrl);
  form.set('api_key', config.apiKey);
  form.set('folder', signatureParams.folder);
  form.set('public_id', publicId);
  form.set('timestamp', timestamp);
  form.set('signature', cloudinarySignature(signatureParams, config.apiSecret));

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/${resourceType}/upload`,
    { method: 'POST', body: form },
  );
  const result = (await response.json().catch(() => ({}))) as {
    secure_url?: string;
    public_id?: string;
    format?: string;
    error?: { message?: string };
  };
  if (!response.ok || !result.secure_url || !result.public_id || !result.secure_url.startsWith('https://')) {
    throw new Error(result.error?.message || 'Cloudinary could not store this media file.');
  }
  return {
    url: result.secure_url,
    fileName: `${stem}.${result.format || parsed.ext}`,
    mediaType: parsed.mediaType,
    publicId: result.public_id,
  };
}

export async function deleteCloudinaryMediaAsset(
  publicId: string,
  mediaType: 'image' | 'video',
): Promise<boolean> {
  const config = getCloudinaryConfig();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signatureParams = { public_id: publicId, timestamp };
  const form = new FormData();
  form.set('public_id', publicId);
  form.set('timestamp', timestamp);
  form.set('api_key', config.apiKey);
  form.set('signature', cloudinarySignature(signatureParams, config.apiSecret));
  const resourceType = mediaType === 'video' ? 'video' : 'image';
  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/${resourceType}/destroy`,
    { method: 'POST', body: form },
  );
  const result = (await response.json().catch(() => ({}))) as { result?: string };
  return response.ok && (result.result === 'ok' || result.result === 'not found');
}
