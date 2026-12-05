import { estimateBase64ByteSize } from '../shared/smartExtractor.ts';
import {
  VISUAL_SEARCH_CLIENT_JPEG_QUALITY,
  VISUAL_SEARCH_CLIENT_MAX_EDGE,
  VISUAL_SEARCH_MAX_IMAGE_BYTES,
} from '../shared/visualSearch.ts';

export interface CompressedVisualQueryImage {
  id: string;
  fileName: string;
  mimeType: 'image/jpeg';
  base64Data: string;
  previewDataUrl: string;
  width: number;
  height: number;
  byteSize: number;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode image file'));
    };
    img.src = objectUrl;
  });
}

/**
 * Compresses an uploaded or camera-captured query photo client-side to:
 * - max 1024px longest edge (`VISUAL_SEARCH_CLIENT_MAX_EDGE`)
 * - JPEG quality ~0.75 (`VISUAL_SEARCH_CLIENT_JPEG_QUALITY`), stepping down adaptively if needed
 * Works reliably on Desktop Chrome/Firefox/Edge and iPhone Safari PWA.
 */
export async function compressQueryPhotoForVisualSearch(
  file: File,
  index = 0,
): Promise<CompressedVisualQueryImage> {
  const mimeLower = String(file.type || '').toLowerCase();
  const nameLower = String(file.name || '').toLowerCase();
  const isImageByExt = /\.(jpe?g|png|webp|heic|heif)$/i.test(nameLower);
  if (mimeLower && !mimeLower.startsWith('image/') && !isImageByExt) {
    throw new Error('Unsupported file type: please select JPEG, PNG, or WEBP image files.');
  }

  const img = await loadImageElement(file);
  const srcW = Math.max(1, img.naturalWidth || img.width || 1);
  const srcH = Math.max(1, img.naturalHeight || img.height || 1);
  const longest = Math.max(srcW, srcH);
  const scale = longest > VISUAL_SEARCH_CLIENT_MAX_EDGE ? VISUAL_SEARCH_CLIENT_MAX_EDGE / longest : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable in this browser.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const qualitySteps = [VISUAL_SEARCH_CLIENT_JPEG_QUALITY, 0.65, 0.55, 0.45];
  let chosenDataUrl = '';
  let chosenB64 = '';
  let chosenBytes = 0;

  for (const q of qualitySteps) {
    const dataUrl = canvas.toDataURL('image/jpeg', q);
    const commaIdx = dataUrl.indexOf(',');
    const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    const byteLen = estimateBase64ByteSize(b64);
    chosenDataUrl = dataUrl;
    chosenB64 = b64;
    chosenBytes = byteLen;
    if (byteLen <= VISUAL_SEARCH_MAX_IMAGE_BYTES) break;
  }

  canvas.width = 0;
  canvas.height = 0;

  return {
    id: `vq-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
    fileName: file.name || `photo-${index + 1}.jpg`,
    mimeType: 'image/jpeg',
    base64Data: chosenB64,
    previewDataUrl: chosenDataUrl,
    width: targetW,
    height: targetH,
    byteSize: chosenBytes,
  };
}
