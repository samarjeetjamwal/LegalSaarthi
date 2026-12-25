import {
  chunkAttachments,
  type AnalysisResult,
  type FollowupResponse,
  type FollowupTurn,
  type MediaAttachment,
} from '../lib/legal';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function extractBatch(attachments: MediaAttachment[]): Promise<string> {
  const response = await fetch(apiUrl('/api/extract'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ attachments }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      payload?.error || 'Could not read text from the uploaded pages. Please try again.'
    );
  }

  return typeof payload?.text === 'string' ? payload.text : '';
}

export async function analyzeDocument(params: {
  text?: string;
  attachments?: MediaAttachment[];
  pageCount?: number;
  scannedPages?: number;
  onProgress?: (status: string) => void;
}): Promise<AnalysisResult> {
  const { text = '', attachments = [], pageCount, scannedPages, onProgress } = params;

  const hasAttachments = attachments.length > 0;
  const batches = hasAttachments ? chunkAttachments(attachments) : [];

  // Single-request fast path: text only, or a small set of scanned pages / images
  if (!hasAttachments || batches.length === 1) {
    if (hasAttachments) {
      onProgress?.(
        pageCount && pageCount > 1
          ? `Reading and analyzing all ${pageCount} pages...`
          : 'Reading and analyzing your document...'
      );
    } else {
      onProgress?.('Analyzing your document text...');
    }

    const response = await fetch(apiUrl('/api/analyze'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        attachments: hasAttachments ? batches[0] : undefined,
        pageCount,
        scannedPages,
      }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        payload?.error || 'Could not analyze the document. Please try again in a moment.'
      );
    }

    return {
      ...(payload as AnalysisResult),
      extractedText: text,
    };
  }

  // Multi-batch path for long scanned PDFs (10–100 pages) or large multi-image uploads
  const extractedSections: string[] = [];
  if (text.trim()) {
    extractedSections.push(text.trim());
  }

  for (let i = 0; i < batches.length; i += 1) {
    const batch = batches[i];
    const firstPage = batch[0]?.pageNumber;
    const lastPage = batch[batch.length - 1]?.pageNumber;
    const rangeLabel =
      firstPage && lastPage && firstPage !== lastPage
        ? `pages ${firstPage}–${lastPage}`
        : firstPage
          ? `page ${firstPage}`
          : `batch ${i + 1}`;
    onProgress?.(
      `Reading scanned ${rangeLabel}${pageCount ? ` of ${pageCount}` : ''} (${i + 1}/${batches.length})...`
    );

    const chunkText = await extractBatch(batch);
    if (chunkText.trim()) {
      extractedSections.push(chunkText.trim());
    }
  }

  const combinedText = extractedSections.join('\n\n').trim();
  onProgress?.(
    pageCount
      ? `Analyzing full ${pageCount}-page document for clauses and risks...`
      : 'Analyzing full document for clauses and risks...'
  );

  const response = await fetch(apiUrl('/api/analyze'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: combinedText,
      pageCount,
      scannedPages,
    }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      payload?.error || 'Could not analyze the combined document. Please try again.'
    );
  }

  return {
    ...(payload as AnalysisResult),
    extractedText: combinedText,
  };
}

export async function askFollowupQuestion(params: {
  question: string;
  text: string;
  summary: string;
  attachments?: MediaAttachment[];
  history: FollowupTurn[];
}): Promise<FollowupResponse> {
  const response = await fetch(apiUrl('/api/followup'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      payload?.error || 'Could not answer your question right now. Please try again.'
    );
  }

  return payload as FollowupResponse;
}
