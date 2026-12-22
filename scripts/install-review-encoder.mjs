import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { chmod, mkdtemp, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { extract } from 'tar';

const assets = {
  x64: ['ffmpeg-alpine-x86_64.tar.gz', 'b29b9d64111410a322e5e5558d1c4f968864ca44630329dc6cd31295997999a3'],
  arm64: ['ffmpeg-alpine-aarch64.tar.gz', '3ed1724533921b6b54d1fd35802af62abd29e8672e0afb94bb2f8c18158323a3'],
};
const release = 'https://github.com/homebridge/ffmpeg-for-homebridge/releases/download/v2.2.2/';
const target = fileURLToPath(new URL('../dist-server/review-encoder/ffmpeg', import.meta.url));
const run = promisify(execFile);

export async function installReviewEncoder(arch, output, download = fetch, verify = async (binary) => {
  const { stdout } = await run(binary, ['-hide_banner', '-encoders'], { timeout: 5000 });
  if (!/\blibx264\b/.test(stdout) || !/\baac\b/.test(stdout)) throw new Error('FFmpeg requires H.264 and AAC encoders');
}) {
  const asset = assets[arch];
  if (!asset) throw new Error(`No review encoder available for Linux ${arch}`);
  const [filename, checksum] = asset;
  const folder = dirname(output);
  await mkdir(folder, { recursive: true });
  const temporary = await mkdtemp(join(folder, '.install-'));
  try {
    const archive = join(temporary, filename);
    const response = await download(release + filename, { signal: AbortSignal.timeout(90_000) });
    if (!response.ok || !response.body) throw new Error(`FFmpeg archive download failed (HTTP ${response.status})`);
    const hash = createHash('sha256');
    let bytes = 0;
    const check = new Transform({ transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > 96 * 1024 * 1024) return callback(new Error('FFmpeg archive exceeds the download limit'));
      hash.update(chunk);
      callback(null, chunk);
    } });
    await pipeline(Readable.fromWeb(response.body), check, createWriteStream(archive, { mode: 0o600 }));
    if (hash.digest('hex') !== checksum) throw new Error('FFmpeg archive checksum mismatch');

    await extract({
      file: archive, cwd: temporary, strict: true,
      filter: (name, entry) => name.replace(/^\.\//, '') === 'usr/local/bin/ffmpeg' && entry.type === 'File',
    });
    const binary = join(temporary, 'usr', 'local', 'bin', 'ffmpeg');
    await chmod(binary, 0o755);
    await verify(binary);
    await rename(binary, output);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

if (process.platform === 'linux' && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.env.REVIEW_FFMPEG_PATH) {
    await run(process.env.REVIEW_FFMPEG_PATH, ['-version'], { timeout: 5000 });
  } else {
    await installReviewEncoder(process.arch, target);
  }
  console.log('Review video encoder ready');
}
