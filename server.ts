import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  ANALYZE_SYSTEM_INSTRUCTION,
  ANALYSIS_RESPONSE_SCHEMA,
  DEFAULT_DISCLAIMER,
  EXTRACT_SYSTEM_INSTRUCTION,
  FOLLOWUP_SYSTEM_INSTRUCTION,
  MAX_DOCUMENT_CHARS,
  detectDocumentCategory,
  extractJsonFromText,
  normalizeAnalysisResponse,
  prepareDocumentText,
  type FollowupTurn,
  type MediaAttachment,
} from './src/lib/legal.ts';

const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
]);

// Free-tier resilient failover chain (no paid-only models).
// gemini-3.5-flash-lite leads because gemini-helium has a tight 20 RPD free-tier cap.
const MODEL_CANDIDATES = Array.from(
  new Set([PRIMARY_MODEL, 'gemini-3.5-flash-lite', 'gemini-helium', 'gemini-4-hydrogen'])
);

// Per-model cooldown tracker so rate-limited models are skipped immediately (0ms delay)
const modelCooldownUntil = new Map<string, number>();

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseRetryCooldownMs(message: string): number {
  const hours = message.match(/(\d+)h/);
  const mins = message.match(/(\d+)m/);
  const secs = message.match(/(\d+)s/);
  if (hours || mins || secs) {
    const totalMs =
      (hours ? Number(hours[1]) * 3600 : 0) * 1000 +
      (mins ? Number(mins[1]) * 60 : 0) * 1000 +
      (secs ? Number(secs[1]) : 0) * 1000;
    // Cap in-memory cooldown at 15 minutes so recovering tiers get re-probed automatically
    return Math.min(Math.max(totalMs, 15_000), 15 * 60 * 1000);
  }
  return 60_000;
}

function extractErrorStatus(err: unknown): number {
  if (err && typeof err === 'object' && 'status' in err) {
    const s = Number((err as { status?: unknown }).status);
    if (Number.isFinite(s) && s >= 400 && s < 600) return s;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/\b(400|401|403|404|413|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : 0;
}

function getPreferredThinkingLevel(model: string, task: 'extract' | 'analyze' | 'followup'): 'minimal' | 'low' {
  // gemini-4-hydrogen rejects "minimal"; always use "low" there.
  if (model === 'gemini-4-hydrogen') return 'low';
  if (task === 'extract') return 'minimal';
  return model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low';
}

type InteractionContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string };

function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as Record<string, unknown>;
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const parts = obj.outputs
      .map((item) =>
        item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string'
          ? String((item as Record<string, unknown>).text)
          : ''
      )
      .filter(Boolean);
    if (parts.length > 0) return parts.join('\n').trim();
  }
  if (Array.isArray(obj.output)) {
    const parts: string[] = [];
    for (const block of obj.output) {
      if (!block || typeof block !== 'object') continue;
      const content = (block as Record<string, unknown>).content;
      if (!Array.isArray(content)) continue;
      for (const piece of content) {
        if (piece && typeof piece === 'object' && typeof (piece as Record<string, unknown>).text === 'string') {
          parts.push(String((piece as Record<string, unknown>).text));
        }
      }
    }
    if (parts.length > 0) return parts.join('\n').trim();
  }
  return '';
}

async function runGeminiWithFailover(params: {
  ai: GoogleGenAI;
  task: 'extract' | 'analyze' | 'followup';
  input: string | InteractionContentBlock[];
  systemInstruction: string;
  jsonSchema?: typeof ANALYSIS_RESPONSE_SCHEMA;
}): Promise<{ text: string; modelUsed: string }> {
  const { ai, task, input, systemInstruction, jsonSchema } = params;
  const now = Date.now();

  // Order non-cooled-down models first; still try cooled-down ones as last resort
  const available = MODEL_CANDIDATES.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);
  const ordered = available.length > 0 ? available : MODEL_CANDIDATES;

  let lastErr: unknown;

  for (const model of ordered) {
    const thinkingLevel = getPreferredThinkingLevel(model, task);

    try {
      const requestPayload: Record<string, unknown> = {
        model,
        input,
        system_instruction: systemInstruction,
        store: false,
        stream: false,
        generation_config: {
          thinking_level: thinkingLevel,
        },
        ...(jsonSchema
          ? {
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: jsonSchema,
              },
            }
          : {}),
      };

      // maxRetries: 0 fails over immediately on 429 instead of stalling 33s inside SDK retries
      const interaction = await ai.interactions.create(
        requestPayload as unknown as Parameters<typeof ai.interactions.create>[0],
        { maxRetries: 0 } as unknown as Parameters<typeof ai.interactions.create>[1]
      );

      const outputText = extractInteractionText(interaction);
      if (!outputText) {
        lastErr = new Error(`Model ${model} returned an empty response.`);
        continue;
      }

      // Clear any stale cooldown on success
      modelCooldownUntil.delete(model);
      return { text: outputText, modelUsed: model };
    } catch (err) {
      lastErr = err;
      const status = extractErrorStatus(err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      const lower = rawMsg.toLowerCase();

      // Invalid/unauthorized API key fails across every model — stop immediately
      if (
        status === 401 ||
        status === 403 ||
        lower.includes('api_key_invalid') ||
        lower.includes('permission_denied')
      ) {
        throw err;
      }

      if (status === 429 || lower.includes('resource_exhausted') || lower.includes('rate limit')) {
        const cooldownMs = parseRetryCooldownMs(rawMsg);
        modelCooldownUntil.set(model, Date.now() + cooldownMs);
        console.warn(`[gemini-failover] ${model} rate-limited (429), cooling down ${Math.round(cooldownMs / 1000)}s; trying next model.`);
        continue;
      }

      // If schema or thinking_level caused a 400 on this model, try plain fallback once
      if (status === 400 && (jsonSchema || thinkingLevel === 'minimal')) {
        try {
          const fallbackPayload: Record<string, unknown> = {
            model,
            input,
            system_instruction: jsonSchema
              ? `${systemInstruction}\n\nRespond with valid JSON ONLY matching keys: summary, key_clauses, risks, action_items, disclaimer.`
              : systemInstruction,
            store: false,
            stream: false,
          };
          const retryInteraction = await ai.interactions.create(
            fallbackPayload as unknown as Parameters<typeof ai.interactions.create>[0],
            { maxRetries: 0 } as unknown as Parameters<typeof ai.interactions.create>[1]
          );
          const text = extractInteractionText(retryInteraction);
          if (text) {
            return { text, modelUsed: model };
          }
        } catch (innerErr) {
          lastErr = innerErr;
        }
      }

      console.warn(`[gemini-failover] ${model} failed (${status || 'err'}): ${rawMsg.slice(0, 180)}; trying next model.`);
      continue;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('All available Gemini models failed to respond.');
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const status = extractErrorStatus(err);
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied')
  ) {
    return {
      status: 502,
      message: 'The Gemini API key could not be authorized. Please check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'All available AI models have temporarily reached their rate limit. Please wait a minute and try again.',
    };
  }
  if (status === 504 || lower.includes('timeout') || lower.includes('deadline')) {
    return {
      status: 504,
      message: 'The analysis took too long to respond. Try uploading fewer pages at a time or retrying.',
    };
  }
  if (status === 413 || lower.includes('too large') || lower.includes('payload')) {
    return {
      status: 413,
      message: 'The uploaded document pages are too large for a single request. Please retry with fewer pages per batch.',
    };
  }

  return {
    status: 502,
    message: 'Could not complete the document analysis right now. Please try again in a moment.',
  };
}

function sanitizeAttachments(raw: unknown): MediaAttachment[] {
  if (!Array.isArray(raw)) return [];
  const valid: MediaAttachment[] = [];

  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawMime = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : '';
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const data = typeof obj.data === 'string' ? obj.data.trim() : '';
    if (!ALLOWED_MIME_TYPES.has(mimeType) || data.length < 16) continue;

    valid.push({
      name: typeof obj.name === 'string' ? obj.name.trim().slice(0, 120) : 'document-page',
      mimeType,
      data,
      ...(typeof obj.pageNumber === 'number' && Number.isFinite(obj.pageNumber)
        ? { pageNumber: Math.max(1, Math.floor(obj.pageNumber)) }
        : {}),
    });
  }

  return valid;
}

function buildMediaBlocks(attachments: MediaAttachment[]): InteractionContentBlock[] {
  const blocks: InteractionContentBlock[] = [];
  for (const att of attachments) {
    if (att.pageNumber) {
      blocks.push({ type: 'text', text: `[Page ${att.pageNumber}${att.name ? ` — ${att.name}` : ''}]` });
    }
    if (att.mimeType === 'application/pdf') {
      blocks.push({
        type: 'document',
        mime_type: 'application/pdf',
        data: att.data,
      });
    } else {
      blocks.push({
        type: 'image',
        mime_type: att.mimeType,
        data: att.data,
      });
    }
  }
  return blocks;
}

function formatConversationHistory(history: unknown): string {
  if (!Array.isArray(history) || history.length === 0) {
    return '';
  }

  const validTurns = history
    .filter(
      (item): item is FollowupTurn =>
        Boolean(item) &&
        typeof item === 'object' &&
        (item as FollowupTurn).role !== undefined &&
        typeof (item as FollowupTurn).text === 'string' &&
        ((item as FollowupTurn).role === 'user' || (item as FollowupTurn).role === 'assistant')
    )
    .slice(-6);

  if (validTurns.length === 0) {
    return '';
  }

  return validTurns
    .map((turn) => `${turn.role === 'user' ? 'User' : 'LegalSaathi'}: ${turn.text.trim()}`)
    .join('\n');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '35mb' }));

  // Always return JSON (never Express HTML error pages) for body size / malformed JSON errors
  app.use((err: { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err && (err.status === 413 || err.type === 'entity.too.large')) {
      res.status(413).json({
        error: 'The uploaded payload is too large for a single request. Please upload fewer pages or compress the file.',
      });
      return;
    }
    if (err && err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      maxChars: MAX_DOCUMENT_CHARS,
      maxPages: 100,
      primaryModel: PRIMARY_MODEL,
      fallbackModels: MODEL_CANDIDATES,
    });
  });

  app.post('/api/extract', async (req: Request, res: Response) => {
    const attachments = sanitizeAttachments(req.body?.attachments);
    if (attachments.length === 0) {
      res.status(400).json({ error: 'No readable PDF or image pages were provided to extract.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to read scanned PDFs and images.',
      });
      return;
    }

    const input: InteractionContentBlock[] = [
      ...buildMediaBlocks(attachments),
      {
        type: 'text',
        text: 'Transcribe all visible text from the attached page(s) in exact order, keeping every number, date, Rupee amount, table row, clause heading, and fine print intact.',
      },
    ];

    try {
      const { text } = await runGeminiWithFailover({
        ai,
        task: 'extract',
        input,
        systemInstruction: EXTRACT_SYSTEM_INSTRUCTION,
      });

      res.json({ text });
    } catch (err) {
      console.error('[/api/extract] Error:', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/analyze', async (req: Request, res: Response) => {
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const attachments = sanitizeAttachments(req.body?.attachments);
    const pageCount =
      typeof req.body?.pageCount === 'number' && Number.isFinite(req.body.pageCount)
        ? Math.max(1, Math.floor(req.body.pageCount))
        : undefined;
    const scannedPages =
      typeof req.body?.scannedPages === 'number' && Number.isFinite(req.body.scannedPages)
        ? Math.max(0, Math.floor(req.body.scannedPages))
        : undefined;

    const hasAttachments = attachments.length > 0;
    const hasText = rawText.trim().length > 0;

    if (!hasText && !hasAttachments) {
      res.status(400).json({
        error: 'Please paste your document text or upload a PDF or image before analyzing.',
      });
      return;
    }

    let textToAnalyze = '';
    let originalLength = 0;
    let analyzedLength = 0;
    let truncated = false;

    if (hasText && !hasAttachments) {
      const prepared = prepareDocumentText(rawText);
      if (!prepared.ok) {
        res.status(400).json({ error: prepared.error });
        return;
      }
      textToAnalyze = prepared.text;
      originalLength = prepared.originalLength;
      analyzedLength = prepared.analyzedLength;
      truncated = prepared.truncated;
    } else if (hasText) {
      const normalized = rawText.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
      originalLength = normalized.length;
      truncated = normalized.length > MAX_DOCUMENT_CHARS;
      textToAnalyze = truncated ? normalized.slice(0, MAX_DOCUMENT_CHARS) : normalized;
      analyzedLength = textToAnalyze.length;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable document analysis.',
      });
      return;
    }

    const documentCategory = detectDocumentCategory(textToAnalyze);
    const truncationNote = truncated
      ? `\n\n[Note: The document exceeded ${MAX_DOCUMENT_CHARS.toLocaleString('en-IN')} characters. Only the first ${MAX_DOCUMENT_CHARS.toLocaleString('en-IN')} characters are included below.]`
      : '';
    const pageNote = pageCount ? ` (${pageCount} page${pageCount === 1 ? '' : 's'})` : '';

    const promptParts: string[] = [
      `Analyze this entire Indian legal document${pageNote}${documentCategory !== 'Legal Document' ? ` (likely a ${documentCategory})` : ''}—read every page and attachment carefully—and return the structured JSON explanation.${truncationNote}`,
    ];

    if (textToAnalyze) {
      promptParts.push('', `DOCUMENT TEXT:\n"""\n${textToAnalyze}\n"""`);
    } else {
      promptParts.push('', 'The document content is provided in the attached PDF/image page(s). Read every visible clause, number, date, stamp, and table carefully.');
    }

    const input: string | InteractionContentBlock[] = hasAttachments
      ? [
          ...buildMediaBlocks(attachments),
          { type: 'text', text: promptParts.join('\n') },
        ]
      : promptParts.join('\n');

    try {
      const { text: rawOutput } = await runGeminiWithFailover({
        ai,
        task: 'analyze',
        input,
        systemInstruction: ANALYZE_SYSTEM_INSTRUCTION,
        jsonSchema: ANALYSIS_RESPONSE_SCHEMA,
      });

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(extractJsonFromText(rawOutput));
      } catch {
        // One clean JSON recovery retry without strict schema wrapper
        const { text: repaired } = await runGeminiWithFailover({
          ai,
          task: 'analyze',
          input: `Convert the following legal analysis into strictly valid JSON with keys "summary", "key_clauses" (array of {clause, meaning}), "risks" (array of {risk, severity}), "action_items" (string array), and "disclaimer". Output JSON only.\n\n${rawOutput}`,
          systemInstruction: 'Output strictly valid JSON only. No markdown or commentary.',
        });
        parsed = JSON.parse(extractJsonFromText(repaired));
      }

      const detectedCategory =
        documentCategory !== 'Legal Document'
          ? documentCategory
          : detectDocumentCategory(
              `${String(parsed?.summary || '')} ${
                Array.isArray(parsed?.key_clauses)
                  ? parsed.key_clauses
                      .map((c: { clause?: string }) => c?.clause || '')
                      .join(' ')
                  : ''
              }`
            );

      const result = normalizeAnalysisResponse(parsed, {
        originalLength,
        analyzedLength,
        truncated,
        documentCategory: detectedCategory,
        ...(pageCount ? { pageCount } : {}),
        ...(typeof scannedPages === 'number' && scannedPages > 0 ? { scannedPages } : {}),
      });

      res.json(result);
    } catch (err) {
      console.error('[/api/analyze] Error:', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/followup', async (req: Request, res: Response) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (question.length < 3) {
      res.status(400).json({ error: 'Please type a question about your document.' });
      return;
    }

    if (question.length > 1000) {
      res.status(400).json({ error: 'Please keep your question under 1,000 characters.' });
      return;
    }

    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const summary =
      typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 3000) : '';
    const attachments = sanitizeAttachments(req.body?.attachments);

    if (!rawText && !summary && attachments.length === 0) {
      res.status(400).json({ error: 'Document context is missing. Please analyze a document first.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to ask follow-up questions.',
      });
      return;
    }

    const contextText = rawText ? rawText.slice(0, MAX_DOCUMENT_CHARS) : '';
    const historyBlock = formatConversationHistory(req.body?.history);

    const promptParts: string[] = [];
    if (contextText) {
      promptParts.push('DOCUMENT TEXT:', `"""\n${contextText}\n"""`);
    }
    if (summary) {
      promptParts.push('', 'PRIOR SUMMARY:', summary);
    }
    if (historyBlock) {
      promptParts.push('', 'PREVIOUS FOLLOW-UP CHAT:', historyBlock);
    }
    promptParts.push('', `USER QUESTION:\n${question}`);

    const input: string | InteractionContentBlock[] =
      attachments.length > 0
        ? [
            ...buildMediaBlocks(attachments),
            { type: 'text', text: promptParts.join('\n') },
          ]
        : promptParts.join('\n');

    try {
      const { text: answer } = await runGeminiWithFailover({
        ai,
        task: 'followup',
        input,
        systemInstruction: FOLLOWUP_SYSTEM_INSTRUCTION,
      });

      res.json({
        answer,
        disclaimer: DEFAULT_DISCLAIMER,
      });
    } catch (err) {
      console.error('[/api/followup] Error:', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LegalSaathi server running on http://localhost:${PORT} (models: ${MODEL_CANDIDATES.join(' -> ')})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LegalSaathi server:', err);
  process.exit(1);
});
