import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfExtractionResult {
  text: string;
  pageCount: number;
}

export async function extractTextFromPdf(file: File): Promise<PdfExtractionResult> {
  if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
    throw new Error('Please upload a PDF file (.pdf).');
  }

  const maxSizeBytes = 12 * 1024 * 1024;
  if (file.size > maxSizeBytes) {
    throw new Error('This PDF is larger than 12 MB. Please paste the key sections instead.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const pageTexts: string[] = [];
  const maxPages = Math.min(pdf.numPages, 25);

  for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const lines = content.items
      .map((item) => {
        if ('str' in item && typeof item.str === 'string') {
          return item.str + (item.hasEOL ? '\n' : ' ');
        }
        return '';
      })
      .join('');
    if (lines.trim()) {
      pageTexts.push(lines.trim());
    }
  }

  const fullText = pageTexts.join('\n\n').replace(/[ \t]+\n/g, '\n').trim();
  if (!fullText) {
    throw new Error(
      'No readable text was found in this PDF. It may be a scanned image — please paste the text directly instead.'
    );
  }

  return {
    text: fullText,
    pageCount: pdf.numPages,
  };
}
