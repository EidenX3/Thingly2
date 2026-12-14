import crypto from 'node:crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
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

export type MediaStorageProvider = 'cloudinary' | 's3' | 'none';

export function getMediaStorageProvider(): MediaStorageProvider {
  if (
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  ) {
    return 'cloudinary';
  }
  if (
    process.env.STORAGE_S3_BUCKET &&
    process.env.STORAGE_S3_ACCESS_KEY_ID &&
    process.env.STORAGE_S3_SECRET_ACCESS_KEY &&
    process.env.STORAGE_PUBLIC_BASE_URL
  ) {
    return 's3';
  }
  return 'none';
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

async function uploadToCloudinary(
  buffer: Buffer,
  mimeType: string,
  folder: string,
  publicId: string,
  resourceType: 'image' | 'video',
): Promise<string> {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME!;
  const apiKey = process.env.CLOUDINARY_API_KEY!;
  const apiSecret = process.env.CLOUDINARY_API_SECRET!;
  const timestamp = Math.floor(Date.now() / 1000);

  const paramsToSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

  const form = new FormData();
  form.append('file', `data:${mimeType};base64,${buffer.toString('base64')}`);
  form.append('folder', folder);
  form.append('public_id', publicId);
  form.append('timestamp', String(timestamp));
  form.append('api_key', apiKey);
  form.append('signature', signature);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
    { method: 'POST', body: form },
  );

  const json = (await res.json().catch(() => ({}))) as {
    secure_url?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.secure_url) {
    throw new Error(json.error?.message || 'Cloudinary upload failed.');
  }
  return json.secure_url;
}

async function uploadToS3(
  buffer: Buffer,
  mimeType: string,
  key: string,
): Promise<string> {
  const bucket = process.env.STORAGE_S3_BUCKET!;
  const region = process.env.STORAGE_S3_REGION || 'us-east-1';
  const endpoint = process.env.STORAGE_S3_ENDPOINT || undefined;
  const publicBaseUrl = process.env.STORAGE_PUBLIC_BASE_URL!.replace(/\/+$/, '');

  const client = new S3Client({
    region,
    endpoint,
    forcePathStyle: Boolean(endpoint),
    credentials: {
      accessKeyId: process.env.STORAGE_S3_ACCESS_KEY_ID!,
      secretAccessKey: process.env.STORAGE_S3_SECRET_ACCESS_KEY!,
    },
  });

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );

  return `${publicBaseUrl}/${key.replace(/^\/+/, '')}`;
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
  const publicId = `${stem}-${uniqueSuffix}`;
  const fileName = `${publicId}.${parsed.ext}`;

  const provider = getMediaStorageProvider();
  if (provider === 'cloudinary') {
    const url = await uploadToCloudinary(
      parsed.buffer,
      parsed.mimeType,
      `thingly/${options.folder}`,
      publicId,
      parsed.mediaType,
    );
    return { url, fileName, mediaType: parsed.mediaType };
  }

  if (provider === 's3') {
    const url = await uploadToS3(parsed.buffer, parsed.mimeType, `thingly/${options.folder}/${fileName}`);
    return { url, fileName, mediaType: parsed.mediaType };
  }

  throw new Error(
    'External object storage is not configured. Configure CLOUDINARY_* or STORAGE_S3_* environment variables, or paste a direct HTTPS image URL.',
  );
}
