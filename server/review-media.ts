import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BufferSource, Input, MP4, WEBM } from 'mediabunny';
import { storeMediaAsset, validateMagicBytes } from './media-storage.ts';
import { AppError } from './store-repository.ts';

const run = promisify(execFile);
const bundledEncoder = fileURLToPath(new URL('./review-encoder/ffmpeg', import.meta.url));
const maxBytes = 8 * 1024 * 1024;
let activeUploads = 0;
let encoderReady: Promise<boolean> | undefined;

export function reviewVideoEncoder() {
  return process.env.REVIEW_FFMPEG_PATH || (existsSync(bundledEncoder) ? bundledEncoder : 'ffmpeg');
}

export function isReviewVideoEncoderReady(): Promise<boolean> {
  return encoderReady ??= run(reviewVideoEncoder(), ['-hide_banner', '-encoders'], {
    timeout: 3000, maxBuffer: 128 * 1024, windowsHide: true,
  }).then(({ stdout }) => /\blibx264\b/.test(stdout) && /\baac\b/.test(stdout), () => false);
}

function videoFormat(bytes: Buffer) {
  if (bytes.subarray(4, 8).toString('ascii') === 'ftyp') return 'mov';
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'matroska';
  if (bytes.subarray(0, 4).toString('ascii') === 'OggS') return 'ogg';
}

async function compressVideo(bytes: Buffer, format: string) {
  const directory = await mkdtemp(join(tmpdir(), 'thingly-review-'));
  try {
    const input = join(directory, 'source');
    const output = join(directory, 'review.mp4');
    await writeFile(input, bytes, { mode: 0o600 });
    const { stdout } = await run(reviewVideoEncoder(), [
      '-nostdin', '-hide_banner', '-v', 'error', '-progress', 'pipe:1',
      '-threads', '2', '-max_pixels', '16777216', '-protocol_whitelist', 'file', '-f', format, '-i', input,
      '-map', '0:V:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1',
      '-filter_threads', '1', '-vf', "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30",
      '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '25', '-maxrate', '900k', '-bufsize', '900k',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', '-b:a', '96k', '-movflags', '+faststart', '-t', '61', output,
    ], { timeout: 40_000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024, windowsHide: true });
    const time = Math.max(0, ...Array.from(stdout.matchAll(/^out_time_us=(\d+)$/gm), match => Number(match[1])));
    if (!time || time > 60_100_000 || (await stat(output)).size > maxBytes) {
      throw new AppError(422, 'Use a review video up to 60 seconds and 8 MB.');
    }
    return await readFile(output);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (['ENOENT', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      throw new AppError(503, 'Video processing is temporarily unavailable. Please try again later.');
    }
    throw new AppError(422, 'Could not process this video. Try a shorter MP4, MOV, or WebM clip.');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function saveBrowserEncodedVideo(bytes: Buffer, format: 'mp4' | 'webm') {
  const container = format === 'mp4' ? MP4 : WEBM;
  const input = new Input({ formats: [container], source: new BufferSource(bytes) });
  try {
    if (await input.getFormat() !== container) throw new Error('Unexpected video format');
    const tracks = await input.getTracks();
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video || tracks.length !== (audio ? 2 : 1)) throw new Error('Unexpected video tracks');
    const [videoCodec, width, height, audioCodec, duration] = await Promise.all([
      video.getCodec(), video.getCodedWidth(), video.getCodedHeight(), audio?.getCodec(), input.computeDuration(),
    ]);
    if (videoCodec !== (format === 'mp4' ? 'avc' : 'vp9') || (audio && audioCodec !== (format === 'mp4' ? 'aac' : 'opus')) ||
      width < 2 || height < 2 || width > 1280 || height > 1280 || !Number.isFinite(duration) || duration <= 0 || duration > 60.2) {
      throw new Error('Unsupported video encoding');
    }
  } catch {
    throw new AppError(422, 'This video could not be verified. Try uploading a shorter clip.');
  } finally {
    input.dispose();
  }
  return storeMediaAsset({ buffer: bytes, ext: format, mediaType: 'video' }, { folder: 'reviews' });
}

export async function processReviewMedia(bytes: Buffer, browserEncoding?: 'mp4' | 'webm') {
  if (bytes.length < 12 || bytes.length > maxBytes) throw new AppError(413, 'Upload a photo or video up to 8 MB.');
  if (activeUploads >= 2) throw new AppError(503, 'Media processing is busy. Try uploading again in a moment.');
  activeUploads++;
  try {
    if (browserEncoding) return await saveBrowserEncodedVideo(bytes, browserEncoding);
    const format = videoFormat(bytes);
    if (format) {
      if (!await isReviewVideoEncoderReady()) {
        throw new AppError(503, 'This browser could not prepare the video. Try an up-to-date Chrome, Edge, or Safari.');
      }
      const buffer = await compressVideo(bytes, format);
      return await storeMediaAsset({ buffer, ext: 'mp4', mediaType: 'video' }, { folder: 'reviews' });
    }

    if (!validateMagicBytes(bytes, 'image')) throw new AppError(422, 'Upload a JPEG, PNG, WebP, or GIF photo.');
    const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'error' });
    let buffer: Buffer;
    try {
      const metadata = await image.metadata();
      if (!['jpeg', 'png', 'webp', 'gif'].includes(metadata.format ?? '')) throw new Error('Unsupported photo format');
      buffer = await image.rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 }).toBuffer();
    } catch {
      throw new AppError(422, 'Could not process this photo. Upload a JPEG, PNG, WebP, or GIF.');
    }
    return await storeMediaAsset({ buffer, ext: 'webp', mediaType: 'image' }, { folder: 'reviews' });
  } finally {
    activeUploads--;
  }
}
