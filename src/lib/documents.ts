import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  MAX_IMAGE_FILE_BYTES,
  MAX_PDF_FILE_BYTES,
  MAX_PDF_PAGES,
  MAX_UPLOAD_IMAGES,
  combinePageTexts,
  isSupportedDocumentFile,
  type MediaAttachment,
} from './legal';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface UploadedFileSummary {
  id: string;
  name: string;
  kind: 'pdf' | 'image';
  pageCount: number;
  textPages: number;
  scannedPages: number;
  sizeBytes: number;
}

export interface ProcessedBatchResult {
  extractedText: string;
  attachments: MediaAttachment[];
  summaries: UploadedFileSummary[];
  totalPages: number;
  totalScannedPages: number;
  usedNativePdfFallback: boolean;
}

const MIN_TEXT_CHARS_PER_PAGE = 40;
const PDF_RENDER_MAX_EDGE = 1150;
const IMAGE_MAX_EDGE = 1350;

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the uploaded file.'));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Could not read the uploaded file.'));
        return;
      }
      const commaIndex = result.indexOf(',');
      resolve(commaIndex !== -1 ? result.slice(commaIndex + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

function canvasToJpegBase64(canvas: HTMLCanvasElement, quality: number): string {
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const commaIndex = dataUrl.indexOf(',');
  return commaIndex !== -1 ? dataUrl.slice(commaIndex + 1) : dataUrl;
}

function applyReadableGrayscale(ctx: CanvasRenderingContext2D, width: number, height: number) {
  try {
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      // Slight contrast boost keeps printed text crisp while compressing paper grain cleanly
      const boosted = Math.max(0, Math.min(255, Math.round((gray - 128) * 1.18 + 134)));
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
    }
    ctx.putImageData(imageData, 0, 0);
  } catch {
    // Keep original colors if canvas pixel read is unavailable
  }
}

async function compressImageFile(file: File): Promise<MediaAttachment> {
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    throw new Error(`"${file.name}" is larger than 20 MB. Please choose a smaller image.`);
  }

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      const raw = await readBlobAsBase64(file);
      return { name: file.name, mimeType: file.type || 'image/jpeg', data: raw };
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const jpegData = canvasToJpegBase64(canvas, 0.72);
    canvas.width = 0;
    canvas.height = 0;

    return {
      name: file.name,
      mimeType: 'image/jpeg',
      data: jpegData,
    };
  } catch {
    const raw = await readBlobAsBase64(file);
    return {
      name: file.name,
      mimeType: file.type || 'image/jpeg',
      data: raw,
    };
  }
}

async function renderPdfPageToJpeg(
  page: pdfjsLib.PDFPageProxy,
  fileName: string,
  pageNumber: number
): Promise<MediaAttachment> {
  const baseViewport = page.getViewport({ scale: 1 });
  const longestEdge = Math.max(baseViewport.width, baseViewport.height, 1);
  const scale = Math.min(1.8, Math.max(0.75, PDF_RENDER_MAX_EDGE / longestEdge));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error(`Could not prepare page ${pageNumber} of "${fileName}" for scanning.`);
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  applyReadableGrayscale(ctx, canvas.width, canvas.height);
  const data = canvasToJpegBase64(canvas, 0.65);
  // Release memory promptly for 50–100 page PDFs
  canvas.width = 0;
  canvas.height = 0;

  return {
    name: `${fileName} (page ${pageNumber})`,
    mimeType: 'image/jpeg',
    data,
    pageNumber,
  };
}

async function extractPdfFile(
  file: File,
  pageOffset: number,
  onProgress?: (message: string) => void
): Promise<{
  pageTexts: Array<{ pageNumber: number; text: string }>;
  attachments: MediaAttachment[];
  pageCount: number;
  textPages: number;
  scannedPages: number;
  usedNativePdfFallback: boolean;
}> {
  if (file.size > MAX_PDF_FILE_BYTES) {
    throw new Error(
      `"${file.name}" exceeds the 50 MB limit. Please compress it or upload it in parts.`
    );
  }

  const arrayBuffer = await file.arrayBuffer();

  let pdf: pdfjsLib.PDFDocumentProxy | null = null;
  let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
  try {
    loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useSystemFonts: true,
    });
    pdf = await loadingTask.promise;
  } catch (err) {
    // If password-protected, tell the user clearly
    if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'PasswordException') {
      throw new Error(`"${file.name}" is password-protected. Please remove the password and re-upload.`);
    }

    // Fallback: send the raw PDF straight to Gemini native multimodal document reader
    if (file.size <= 18 * 1024 * 1024) {
      onProgress?.(`Preparing "${file.name}" for direct AI reading...`);
      const base64Pdf = await readBlobAsBase64(file);
      return {
        pageTexts: [],
        attachments: [
          {
            name: file.name,
            mimeType: 'application/pdf',
            data: base64Pdf,
            pageNumber: pageOffset + 1,
          },
        ],
        pageCount: 1,
        textPages: 0,
        scannedPages: 1,
        usedNativePdfFallback: true,
      };
    }

    throw new Error(
      `Could not open "${file.name}" in the browser. Please verify the PDF is not corrupted.`
    );
  }

  const totalToRead = Math.min(pdf.numPages, MAX_PDF_PAGES);
  const pageTexts: Array<{ pageNumber: number; text: string }> = [];
  const attachments: MediaAttachment[] = [];
  let textPages = 0;
  let scannedPages = 0;

  try {
    // Quick check: if a PDF <= 8 MB has no embedded text on its opening pages,
    // send the original PDF directly so Gemini reads all pages in a single call.
    if (file.size <= 8 * 1024 * 1024) {
      const sampleCount = Math.min(3, totalToRead);
      let sampleHasText = false;
      for (let s = 1; s <= sampleCount; s += 1) {
        const p = await pdf.getPage(s);
        try {
          const content = await p.getTextContent();
          const txt = content.items
            .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
            .join(' ')
            .trim();
          if (txt.length >= MIN_TEXT_CHARS_PER_PAGE) {
            sampleHasText = true;
          }
        } catch {
          // ignore probe error
        }
        p.cleanup();
        if (sampleHasText) break;
      }

      if (!sampleHasText) {
        onProgress?.(`Preparing all ${totalToRead} scanned pages for direct AI reading...`);
        const base64Pdf = await readBlobAsBase64(file);
        return {
          pageTexts: [],
          attachments: [
            {
              name: file.name,
              mimeType: 'application/pdf',
              data: base64Pdf,
              pageNumber: pageOffset + 1,
            },
          ],
          pageCount: totalToRead,
          textPages: 0,
          scannedPages: totalToRead,
          usedNativePdfFallback: true,
        };
      }
    }

    for (let i = 1; i <= totalToRead; i += 1) {
      const globalPageNum = pageOffset + i;
      onProgress?.(`Reading "${file.name}" — page ${i} of ${totalToRead}...`);

      const page = await pdf.getPage(i);
      let extracted = '';
      try {
        const content = await page.getTextContent();
        extracted = content.items
          .map((item) => {
            if ('str' in item && typeof item.str === 'string') {
              return item.str + (item.hasEOL ? '\n' : ' ');
            }
            return '';
          })
          .join('')
          .replace(/[ \t]+\n/g, '\n')
          .trim();
      } catch {
        extracted = '';
      }

      if (extracted.length >= MIN_TEXT_CHARS_PER_PAGE) {
        pageTexts.push({ pageNumber: globalPageNum, text: extracted });
        textPages += 1;
      } else {
        // Page appears to be scanned / image-only / table graphic — render to compressed grayscale JPEG
        try {
          const img = await renderPdfPageToJpeg(page, file.name, globalPageNum);
          attachments.push(img);
          scannedPages += 1;
        } catch {
          if (extracted.length > 0) {
            pageTexts.push({ pageNumber: globalPageNum, text: extracted });
            textPages += 1;
          }
        }
      }

      page.cleanup();
    }
  } finally {
    await loadingTask?.destroy();
  }

  return {
    pageTexts,
    attachments,
    pageCount: totalToRead,
    textPages,
    scannedPages,
    usedNativePdfFallback: false,
  };
}

export async function processUploadedFiles(
  files: File[],
  onProgress?: (message: string) => void
): Promise<ProcessedBatchResult> {
  if (files.length === 0) {
    throw new Error('Please choose a PDF or image file to upload.');
  }

  const supported = files.map((file) => ({
    file,
    kind: isSupportedDocumentFile(file),
  }));

  const unsupported = supported.find((item) => item.kind === null);
  if (unsupported) {
    throw new Error(
      `"${unsupported.file.name}" is not supported. Please upload PDF files or images (JPG, PNG, WEBP).`
    );
  }

  const imageCount = supported.filter((item) => item.kind === 'image').length;
  if (imageCount > MAX_UPLOAD_IMAGES) {
    throw new Error(`Please upload up to ${MAX_UPLOAD_IMAGES} images at a time.`);
  }

  const allPageTexts: Array<{ pageNumber: number; text: string }> = [];
  const allAttachments: MediaAttachment[] = [];
  const summaries: UploadedFileSummary[] = [];
  let runningPageOffset = 0;
  let totalScannedPages = 0;
  let usedNativePdfFallback = false;

  for (let idx = 0; idx < supported.length; idx += 1) {
    const { file, kind } = supported[idx];
    if (kind === 'pdf') {
      const pdfResult = await extractPdfFile(file, runningPageOffset, onProgress);
      allPageTexts.push(...pdfResult.pageTexts);
      allAttachments.push(...pdfResult.attachments);
      totalScannedPages += pdfResult.scannedPages;
      usedNativePdfFallback = usedNativePdfFallback || pdfResult.usedNativePdfFallback;

      summaries.push({
        id: `${file.name}-${file.size}-${idx}-${Date.now()}`,
        name: file.name,
        kind: 'pdf',
        pageCount: pdfResult.pageCount,
        textPages: pdfResult.textPages,
        scannedPages: pdfResult.scannedPages,
        sizeBytes: file.size,
      });

      runningPageOffset += pdfResult.pageCount;
    } else {
      onProgress?.(`Preparing image ${idx + 1} of ${supported.length}...`);
      const compressed = await compressImageFile(file);
      const pageNumber = runningPageOffset + 1;
      allAttachments.push({ ...compressed, pageNumber });
      totalScannedPages += 1;

      summaries.push({
        id: `${file.name}-${file.size}-${idx}-${Date.now()}`,
        name: file.name,
        kind: 'image',
        pageCount: 1,
        textPages: 0,
        scannedPages: 1,
        sizeBytes: file.size,
      });

      runningPageOffset += 1;
    }
  }

  if (allPageTexts.length === 0 && allAttachments.length === 0) {
    throw new Error('Could not read any pages from the uploaded files.');
  }

  return {
    extractedText: combinePageTexts(allPageTexts),
    attachments: allAttachments,
    summaries,
    totalPages: runningPageOffset,
    totalScannedPages,
    usedNativePdfFallback,
  };
}
