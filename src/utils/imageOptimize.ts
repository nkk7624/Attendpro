export interface OptimizedWebpResult {
  webpDataUrl: string;
  originalBytes: number;
  optimizedBytes: number;
  width: number;
  height: number;
  format: 'image/webp';
}

const MAX_INPUT_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const MAX_WEBP_DATA_URL_CHARS = 58000; // Fits safely under 65,536 char Firestore rule limit

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((base64.length * 3) / 4);
}

async function decodeImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall through to HTMLImageElement fallback (e.g. SVG)
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode this image file.'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width || 192,
      height: img.naturalHeight || img.height || 192,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Automatically converts any browser-readable image format (JPG, PNG, GIF, BMP, SVG, AVIF, etc.)
 * into a small, fast-loading square WebP avatar optimized for quick rendering and Firestore storage.
 */
export async function optimizeEmployeePhotoToWebp(file: File): Promise<OptimizedWebpResult> {
  if (!file) {
    throw new Error('No image file selected.');
  }
  const hasImageMime = file.type.startsWith('image/');
  const hasImageExt = /\.(jpe?g|png|webp|gif|bmp|svg|avif|heic|heif|tiff?)$/i.test(file.name);
  if (!hasImageMime && !hasImageExt) {
    throw new Error('Please choose a valid image file (JPG, PNG, WebP, GIF, SVG, etc.).');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('Image is larger than 25 MB. Please select a smaller photograph.');
  }

  const decoded = await decodeImageSource(file);

  try {
    const srcW = Math.max(1, decoded.width);
    const srcH = Math.max(1, decoded.height);

    // Top-biased square crop for portrait photos so faces/heads remain well framed
    const side = Math.min(srcW, srcH);
    const sx = Math.max(0, Math.floor((srcW - side) / 2));
    const sy =
      srcH > srcW
        ? Math.max(0, Math.floor((srcH - side) * 0.2))
        : Math.max(0, Math.floor((srcH - side) / 2));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas image conversion is unavailable in this browser.');
    }

    const attempts: Array<{ size: number; quality: number }> = [
      { size: 192, quality: 0.82 },
      { size: 192, quality: 0.7 },
      { size: 192, quality: 0.56 },
      { size: 160, quality: 0.55 },
      { size: 128, quality: 0.5 },
      { size: 128, quality: 0.36 },
    ];

    let bestDataUrl = '';
    let finalSize = 192;

    for (const attempt of attempts) {
      canvas.width = attempt.size;
      canvas.height = attempt.size;
      ctx.clearRect(0, 0, attempt.size, attempt.size);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(decoded.source, sx, sy, side, side, 0, 0, attempt.size, attempt.size);

      const candidate = canvas.toDataURL('image/webp', attempt.quality);
      if (!candidate.startsWith('data:image/webp;base64,')) {
        throw new Error('WebP image conversion is not supported by this browser.');
      }
      bestDataUrl = candidate;
      finalSize = attempt.size;
      if (candidate.length <= MAX_WEBP_DATA_URL_CHARS) {
        break;
      }
    }

    if (!bestDataUrl || bestDataUrl.length > MAX_WEBP_DATA_URL_CHARS) {
      throw new Error('Unable to compress photograph small enough. Please choose another photo.');
    }

    return {
      webpDataUrl: bestDataUrl,
      originalBytes: file.size,
      optimizedBytes: estimateDataUrlBytes(bestDataUrl),
      width: finalSize,
      height: finalSize,
      format: 'image/webp',
    };
  } finally {
    decoded.cleanup();
  }
}
