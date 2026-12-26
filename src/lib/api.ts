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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class ApiHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function readErrorMessage(
  response: Response,
  fallback: string,
  endpointPath = '/api/extract'
): Promise<string> {
  const raw = await response.text().catch(() => '');
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
    } catch {
      // Non-JSON response (e.g. proxy HTML error page)
    }
  }

  if (response.status === 413) {
    return 'This page upload was too large for the server limit (HTTP 413). Retrying with fewer pages per batch...';
  }
  if (response.status === 429) {
    return 'Rate limit reached temporarily (HTTP 429). Waiting briefly before retrying...';
  }
  if (response.status === 404) {
    return `The ${endpointPath} endpoint was not found (HTTP 404). Make sure the backend or Cloudflare Worker (worker.js) is updated.`;
  }
  if (response.status === 504 || response.status === 502) {
    return `The server timed out while reading these pages (HTTP ${response.status}). Retrying with smaller batches...`;
  }
  if (response.status === 503) {
    return 'Server API key is not configured (HTTP 503). Check GEMINI_API_KEY in Secrets or Worker settings.';
  }

  return `${fallback} (HTTP ${response.status})`;
}

async function postAnalyzeWithRetry(
  body: Record<string, unknown>,
  onProgress?: (status: string) => void
): Promise<AnalysisResult> {
  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(apiUrl('/api/analyze'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const msg = await readErrorMessage(
          response,
          'Could not analyze the document. Please try again in a moment.',
          '/api/analyze'
        );
        throw new ApiHttpError(msg, response.status);
      }

      const payload = await response.json().catch(() => null);
      if (!payload) {
        throw new ApiHttpError(
          'The analyzer returned an unreadable response. Please try again.',
          502
        );
      }

      return payload as AnalysisResult;
    } catch (err) {
      lastError = err;
      const status = err instanceof ApiHttpError ? err.status : 0;
      const retryable = status === 0 || status === 429 || status === 502 || status === 504;
      if (!retryable || attempt >= maxAttempts) {
        throw err instanceof Error
          ? err
          : new Error('Could not analyze the document right now. Please try again.');
      }
      onProgress?.('Retrying analysis automatically...');
      await sleep(2200);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Could not analyze the document right now. Please try again.');
}

async function extractBatchOnce(attachments: MediaAttachment[]): Promise<string> {
  const response = await fetch(apiUrl('/api/extract'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ attachments }),
  });

  if (!response.ok) {
    const message = await readErrorMessage(
      response,
      'Could not read text from the uploaded pages.'
    );
    throw new ApiHttpError(message, response.status);
  }

  const payload = await response.json().catch(() => null);
  const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
  if (!text) {
    throw new ApiHttpError('No text was returned for these page(s).', 502);
  }
  return text;
}

function isFatalErrorStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 404 || status === 503;
}

async function extractBatchResilient(
  batch: MediaAttachment[],
  rangeLabel: string,
  onProgress?: (status: string) => void
): Promise<string> {
  const maxAttempts = 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await extractBatchOnce(batch);
    } catch (err) {
      lastError = err;
      const status = err instanceof ApiHttpError ? err.status : 0;

      // Never retry missing key / auth / missing route errors
      if (status && isFatalErrorStatus(status)) {
        throw err;
      }

      // If multiple pages hit payload/timeout/rate-limit, split right away down to single pages
      if (batch.length > 1 && (status === 413 || status === 504 || status === 502 || status === 429)) {
        break;
      }

      if (attempt < maxAttempts) {
        const waitMs = status === 429 ? 3500 * attempt : 1500 * attempt;
        onProgress?.(
          `Retrying ${rangeLabel} in ${Math.round(waitMs / 1000)}s (attempt ${attempt + 1}/${maxAttempts})...`
        );
        await sleep(waitMs);
      }
    }
  }

  // Recursive fallback: split multi-page batch into single pages so no big batch kills the whole upload
  if (batch.length > 1) {
    const mid = Math.ceil(batch.length / 2);
    const left = batch.slice(0, mid);
    const right = batch.slice(mid);

    onProgress?.(`Splitting ${rangeLabel} into smaller pages for clearer reading...`);
    const leftText = await extractBatchResilient(
      left,
      left[0]?.pageNumber ? `page ${left[0].pageNumber}` : 'part 1',
      onProgress
    );
    await sleep(400);
    const rightText = await extractBatchResilient(
      right,
      right[0]?.pageNumber ? `page ${right[0].pageNumber}` : 'part 2',
      onProgress
    );
    return [leftText, rightText].filter(Boolean).join('\n\n');
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Could not read ${rangeLabel}. Please try again.`);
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

  // Single-request fast path: text only, or 1–2 small scanned pages / images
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

    const payload = await postAnalyzeWithRetry(
      {
        text,
        attachments: hasAttachments ? batches[0] : undefined,
        pageCount,
        scannedPages,
      },
      onProgress
    );

    return {
      ...payload,
      extractedText: text,
    };
  }

  // Multi-batch path for longer scanned PDFs and multi-image uploads (up to 100 pages / 60 photos)
  const extractedSections: string[] = [];
  if (text.trim()) {
    extractedSections.push(text.trim());
  }

  let succeededBatches = 0;
  let lastBatchError: string | null = null;
  const skippedPages: string[] = [];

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
      `Reading ${rangeLabel}${pageCount ? ` of ${pageCount}` : ''} (${i + 1}/${batches.length})...`
    );

    try {
      const chunkText = await extractBatchResilient(batch, rangeLabel, onProgress);
      if (chunkText.trim()) {
        extractedSections.push(chunkText.trim());
        succeededBatches += 1;
      }
    } catch (err) {
      const status = err instanceof ApiHttpError ? err.status : 0;
      if (status && isFatalErrorStatus(status)) {
        throw err;
      }
      lastBatchError = err instanceof Error ? err.message : 'Unknown error';
      skippedPages.push(rangeLabel);
      extractedSections.push(`[Note: ${rangeLabel} could not be read automatically.]`);
    }

    // Small pacing delay keeps large 20–100 page PDFs well inside API rate limits
    if (i < batches.length - 1) {
      await sleep(450);
    }
  }

  if (succeededBatches === 0 && !text.trim()) {
    throw new Error(
      lastBatchError ||
        'Could not read text from the uploaded pages. Please check that the images or PDF pages are clear and try again.'
    );
  }

  const combinedText = extractedSections.join('\n\n').trim();
  onProgress?.(
    skippedPages.length > 0
      ? `Analyzing readable pages (${skippedPages.length} section(s) skipped)...`
      : pageCount
        ? `Analyzing full ${pageCount}-page document for clauses and risks...`
        : 'Analyzing full document for clauses and risks...'
  );

  const payload = await postAnalyzeWithRetry(
    {
      text: combinedText,
      pageCount,
      scannedPages,
    },
    onProgress
  );

  return {
    ...payload,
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

  if (!response.ok) {
    const msg = await readErrorMessage(
      response,
      'Could not answer your question right now. Please try again.',
      '/api/followup'
    );
    throw new Error(msg);
  }

  const payload = await response.json().catch(() => null);
  if (!payload || typeof payload.answer !== 'string') {
    throw new Error('Could not read the answer from the server. Please try again.');
  }

  return payload as FollowupResponse;
}
