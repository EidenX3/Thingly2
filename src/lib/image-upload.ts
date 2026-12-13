import { isSafeReviewVideoSource, isSafeUploadedImageDataUrl } from './catalog-utils.ts';
import type { ReviewMediaItem } from './types.ts';

const MAX_VIDEO_BYTES = 8 * 1024 * 1024; // 8MB max per uploaded video

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read media file.'));
    reader.readAsDataURL(file);
  });
}

function compressViaCanvas(dataUrl: string, maxDimension = 960, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('Could not decode image.'));
    img.src = dataUrl;
  });
}

export async function readAndCompressReviewImages(
  fileList: FileList | File[],
  maxImages = 3,
): Promise<string[]> {
  const files = Array.from(fileList).slice(0, maxImages);
  const results: string[] = [];

  for (const file of files) {
    if (!file.type.startsWith('image/')) {
      throw new Error(`"${file.name}" is not a supported image file.`);
    }
    const rawDataUrl = await readFileAsDataUrl(file);
    try {
      const compressed = await compressViaCanvas(rawDataUrl);
      if (isSafeUploadedImageDataUrl(compressed)) {
        results.push(compressed);
        continue;
      }
    } catch {
      // Fallback to validated raster data URL if canvas fails
    }
    if (isSafeUploadedImageDataUrl(rawDataUrl)) {
      results.push(rawDataUrl);
    } else {
      throw new Error(`"${file.name}" format is unsupported. Please use PNG, JPG, or WebP.`);
    }
  }

  return results;
}

const ALLOWED_VIDEO_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
]);

async function uploadMediaToServer(
  dataUrl: string,
  mimeType: string,
  authToken: string,
): Promise<ReviewMediaItem> {
  const res = await fetch('/api/uploads/review-media', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ dataUrl, mimeType }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    media?: ReviewMediaItem;
    error?: string;
  };
  if (!res.ok || !data.media) {
    throw new Error(data.error || 'Could not upload media file.');
  }
  return data.media;
}

export async function readReviewMediaFiles(
  fileList: FileList | File[],
  maxItems = 3,
  authToken?: string | null,
): Promise<ReviewMediaItem[]> {
  const files = Array.from(fileList).slice(0, maxItems);
  const results: ReviewMediaItem[] = [];

  for (const file of files) {
    const isImage = file.type.startsWith('image/');
    const normalizedType = file.type.toLowerCase();
    const isVideo =
      ALLOWED_VIDEO_TYPES.has(normalizedType) ||
      /\.(mp4|webm|mov|ogg)$/i.test(file.name);

    if (!isImage && !isVideo) {
      throw new Error(`"${file.name}" is unsupported. Upload PNG/JPG/WebP pictures or MP4/WebM videos.`);
    }

    if (isVideo) {
      if (file.size > MAX_VIDEO_BYTES) {
        throw new Error(`"${file.name}" exceeds the 8MB video upload limit.`);
      }
      const rawDataUrl = await readFileAsDataUrl(file);
      const effectiveMime = ALLOWED_VIDEO_TYPES.has(normalizedType) ? normalizedType : 'video/mp4';

      if (authToken) {
        const uploaded = await uploadMediaToServer(rawDataUrl, effectiveMime, authToken);
        results.push(uploaded);
      } else if (isSafeReviewVideoSource(rawDataUrl)) {
        results.push({
          id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'video',
          url: rawDataUrl,
        });
      } else {
        throw new Error(`"${file.name}" must be MP4 or WebM format.`);
      }
      continue;
    }

    // Handle Image
    const rawDataUrl = await readFileAsDataUrl(file);
    let finalImage = '';
    try {
      const compressed = await compressViaCanvas(rawDataUrl);
      if (isSafeUploadedImageDataUrl(compressed)) {
        finalImage = compressed;
      }
    } catch {
      // Fallback below
    }
    if (!finalImage && isSafeUploadedImageDataUrl(rawDataUrl)) {
      finalImage = rawDataUrl;
    }
    if (!finalImage) {
      throw new Error(`"${file.name}" format is unsupported. Please use PNG, JPG, or WebP.`);
    }

    if (authToken) {
      try {
        const uploaded = await uploadMediaToServer(finalImage, 'image/jpeg', authToken);
        results.push(uploaded);
        continue;
      } catch {
        // Fallback to inline raster data URL if server upload fails
      }
    }
    results.push({
      id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'image',
      url: finalImage,
    });
  }

  return results;
}

export async function uploadProductImageFiles(
  fileList: FileList | File[],
  authToken: string,
  desiredStem?: string,
): Promise<{ url: string; fileName: string }[]> {
  const files = Array.from(fileList).slice(0, 8);
  const uploaded: { url: string; fileName: string }[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (!file.type.startsWith('image/')) {
      throw new Error(`"${file.name}" is not a supported image file.`);
    }
    const rawDataUrl = await readFileAsDataUrl(file);
    let dataUrl = rawDataUrl;
    let mimeType = file.type.toLowerCase();

    // Compress oversized photos cleanly while keeping PNG/WebP format if desired
    if (file.size > 1_500_000 || !isSafeUploadedImageDataUrl(rawDataUrl)) {
      try {
        const compressed = await compressViaCanvas(rawDataUrl, 1400, 0.86);
        if (isSafeUploadedImageDataUrl(compressed)) {
          dataUrl = compressed;
          mimeType = 'image/jpeg';
        }
      } catch {
        // Fallback below
      }
    }

    if (!isSafeUploadedImageDataUrl(dataUrl)) {
      throw new Error(`"${file.name}" format is unsupported. Use PNG, JPG, WebP, or GIF.`);
    }

    const baseName = desiredStem && files.length === 1 ? desiredStem : desiredStem ? `${desiredStem}-${i + 1}` : file.name;
    const res = await fetch('/api/admin/uploads/product-media', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ dataUrl, mimeType, fileName: baseName }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      url?: string;
      fileName?: string;
      error?: string;
    };
    if (!res.ok || !data.url || !data.fileName) {
      throw new Error(data.error || `Could not upload "${file.name}".`);
    }
    uploaded.push({ url: data.url, fileName: data.fileName });
  }

  return uploaded;
}

export async function renameUploadedProductMedia(
  currentUrl: string,
  newName: string,
  authToken: string,
): Promise<{ oldUrl: string; newUrl: string; fileName: string }> {
  const res = await fetch('/api/admin/media/rename', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ currentUrl, newName }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    oldUrl?: string;
    newUrl?: string;
    fileName?: string;
    error?: string;
  };
  if (!res.ok || !data.newUrl || !data.fileName) {
    throw new Error(data.error || 'Could not rename uploaded image file.');
  }
  return {
    oldUrl: data.oldUrl || currentUrl,
    newUrl: data.newUrl,
    fileName: data.fileName,
  };
}

