import {
  BlobSource, BufferTarget, Conversion, Input, MP4, OGG, QTFF, WEBM, Mp4OutputFormat, Output, WebMOutputFormat,
} from 'mediabunny';

export async function compressReviewVideo(file: File): Promise<Blob> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
    throw new Error('This browser cannot compress the video. Try an up-to-date Chrome, Edge, or Safari.');
  }
  const input = new Input({ formats: [MP4, QTFF, WEBM, OGG], source: new BlobSource(file) });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video) throw new Error('Choose a file with a video track.');
    const duration = await input.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0 || duration > 60.1) throw new Error('Choose a video up to 60 seconds.');
    const width = await video.getDisplayWidth();
    const height = await video.getDisplayHeight();
    const scale = Math.min(1, 1280 / Math.max(width, height));
    for (const mp4 of [true, false]) {
      const target = new BufferTarget();
      const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target });
      const conversion = await Conversion.init({
        input, output, tracks: 'primary', tags: {},
        video: {
          codec: mp4 ? 'avc' : 'vp9', bitrate: 850_000, frameRate: 30, forceTranscode: true,
          width: Math.max(2, Math.floor(width * scale / 2) * 2), height: Math.max(2, Math.floor(height * scale / 2) * 2), fit: 'contain',
        },
        audio: { codec: mp4 ? 'aac' : 'opus', bitrate: 96_000, forceTranscode: true, numberOfChannels: 2 },
      }).catch(() => null);
      if (!conversion?.isValid || conversion.discardedTracks.some(({ track }) => track === video || track === audio)) continue;
      try {
        await conversion.execute();
        if (target.buffer && target.buffer.byteLength <= 8 * 1024 * 1024) {
          return new Blob([target.buffer], { type: mp4 ? 'video/mp4' : 'video/webm' });
        }
      } catch {
        await conversion.cancel().catch(() => {});
      }
    }
    throw new Error('This browser could not compress the video. Try a shorter clip or another browser.');
  } finally {
    input.dispose();
  }
}
