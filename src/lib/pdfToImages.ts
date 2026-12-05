import {
  computePdfPageRenderDimensions,
  estimateBase64ByteSize,
  SCANNED_PDF_JPEG_QUALITY,
  SCANNED_PDF_MAX_DIMENSION,
  SCANNED_PDF_MAX_PAGES,
  SCANNED_PDF_MAX_TOTAL_BYTES,
  type VisionImageInput,
} from '../shared/smartExtractor.ts';

type PdfJsModule = typeof import('pdfjs-dist');

let pdfJsPromise: Promise<PdfJsModule> | null = null;

/**
 * Lazily loads pdfjs-dist via dynamic import() and configures its locally bundled
 * Vite worker (?url asset) so scanned PDF rendering works 100% offline with zero CDN calls.
 */
async function loadOfflinePdfJs(): Promise<PdfJsModule> {
  if (!pdfJsPromise) {
    pdfJsPromise = (async () => {
      const [pdfjsLib, workerModule] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      const localWorkerUrl =
        typeof workerModule?.default === 'string' ? workerModule.default : '';
      if (pdfjsLib.GlobalWorkerOptions && localWorkerUrl) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = localWorkerUrl;
      }
      return pdfjsLib;
    })().catch((err) => {
      pdfJsPromise = null;
      throw err;
    });
  }
  return pdfJsPromise;
}

export type PreparedPdfIntakeResult =
  | {
      kind: 'pdf_text';
      text: string;
      totalPages: number;
    }
  | {
      kind: 'pdf_vision';
      images: VisionImageInput[];
      totalPages: number;
      renderedPages: number;
      truncatedPagesCount: number;
      totalBytes: number;
    };

/**
 * Inspects a PDF locally in the browser via dynamically imported pdfjs-dist (bundled Vite worker, zero CDN):
 * 1. Extracts selectable text across pages. If meaningful text >= 80 chars, routes as `pdf_text`.
 * 2. Otherwise treats the PDF as scanned/image-only and renders up to 5 pages (`SCANNED_PDF_MAX_PAGES`)
 *    into compressed JPEGs capped at 1400px longest side and <= 8 MB total payload for free Z.AI Vision.
 */
export async function inspectAndPreparePdfForIntake(
  file: File,
  onProgress?: (label: string) => void,
  isFa = true,
): Promise<PreparedPdfIntakeResult> {
  const pdfjsLib = await loadOfflinePdfJs();
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdfDoc = await loadingTask.promise;

  try {
    const totalPages = pdfDoc.numPages || 0;
    if (totalPages === 0) {
      throw new Error(isFa ? 'فایل PDF صفحه‌ای ندارد.' : 'PDF file contains no pages.');
    }

    // Step 1: Try fast local text extraction first (up to 20 pages)
    onProgress?.(
      isFa ? 'در حال بررسی لایه متنی فایل PDF...' : 'Checking selectable text layer in PDF...',
    );
    const maxTextPages = Math.min(totalPages, 20);
    const textPages: string[] = [];
    for (let p = 1; p <= maxTextPages; p += 1) {
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';
      for (const item of content.items) {
        if ('str' in item) {
          const piece = String(item.str || '');
          currentLine += piece;
          if ('hasEOL' in item && item.hasEOL) {
            if (currentLine.trim()) lines.push(currentLine.trim());
            currentLine = '';
          } else {
            currentLine += ' ';
          }
        }
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      if (lines.length > 0) {
        textPages.push(lines.join('\n'));
      }
      page.cleanup();
    }

    const fullText = textPages.join('\n\n').trim();
    const meaningfulChars = (fullText.match(/[A-Za-z0-9\u0600-\u06FF]/g) || []).length;
    if (meaningfulChars >= 80) {
      return {
        kind: 'pdf_text',
        text: fullText.slice(0, 48000),
        totalPages,
      };
    }

    // Step 2: Scanned/image-only PDF -> render up to SCANNED_PDF_MAX_PAGES (5) pages to compressed JPEGs
    const pagesToRender = Math.min(totalPages, SCANNED_PDF_MAX_PAGES);
    const truncatedPagesCount = Math.max(0, totalPages - pagesToRender);
    const images: VisionImageInput[] = [];
    let totalBytes = 0;

    // Adaptive per-page budget so total stays strictly within SCANNED_PDF_MAX_TOTAL_BYTES
    const qualitySteps = [SCANNED_PDF_JPEG_QUALITY, 0.65, 0.52, 0.4];

    for (let p = 1; p <= pagesToRender; p += 1) {
      onProgress?.(
        isFa
          ? `در حال تبدیل صفحه ${p.toLocaleString('fa-IR')} از ${pagesToRender.toLocaleString('fa-IR')} PDF اسکن‌شده به تصویر فشرده...`
          : `Rendering scanned PDF page ${p} of ${pagesToRender} to compressed JPEG...`,
      );
      const page = await pdfDoc.getPage(p);
      const baseViewport = page.getViewport({ scale: 1 });
      const dims = computePdfPageRenderDimensions(
        baseViewport.width,
        baseViewport.height,
        SCANNED_PDF_MAX_DIMENSION,
      );
      const renderViewport = page.getViewport({ scale: dims.scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.min(SCANNED_PDF_MAX_DIMENSION, Math.round(renderViewport.width)));
      canvas.height = Math.max(1, Math.min(SCANNED_PDF_MAX_DIMENSION, Math.round(renderViewport.height)));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        page.cleanup();
        throw new Error(isFa ? 'مرورگر امکان رندر تصویر PDF را ندارد.' : 'Canvas 2D context is unavailable.');
      }

      // White background so transparent PDFs convert cleanly to JPEG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: ctx,
        canvas,
        viewport: renderViewport,
      }).promise;
      page.cleanup();

      const remainingPagesAfterThis = pagesToRender - p;
      const remainingBudget = SCANNED_PDF_MAX_TOTAL_BYTES - totalBytes;
      const targetPageCap = Math.max(
        250 * 1024,
        Math.floor(remainingBudget / (remainingPagesAfterThis + 1)),
      );

      let chosenBase64 = '';
      let chosenBytes = 0;
      for (const q of qualitySteps) {
        const dataUrl = canvas.toDataURL('image/jpeg', q);
        const commaIdx = dataUrl.indexOf(',');
        const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        const byteLen = estimateBase64ByteSize(b64);
        chosenBase64 = b64;
        chosenBytes = byteLen;
        if (byteLen <= targetPageCap) break;
      }

      // Release canvas bitmap memory promptly
      canvas.width = 0;
      canvas.height = 0;

      if (totalBytes + chosenBytes > SCANNED_PDF_MAX_TOTAL_BYTES) {
        break;
      }

      images.push({
        mimeType: 'image/jpeg',
        base64Data: chosenBase64,
      });
      totalBytes += chosenBytes;
    }

    if (images.length === 0) {
      throw new Error(
        isFa
          ? 'تبدیل صفحات PDF اسکن‌شده به تصویر با سقف حجم مجاز ممکن نشد.'
          : 'Could not rasterize scanned PDF within payload size limits.',
      );
    }

    return {
      kind: 'pdf_vision',
      images,
      totalPages,
      renderedPages: images.length,
      truncatedPagesCount: Math.max(truncatedPagesCount, totalPages - images.length),
      totalBytes,
    };
  } finally {
    await loadingTask.destroy();
  }
}
