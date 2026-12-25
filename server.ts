import 'dotenv/config';
import express, { type Request, type Response } from 'express';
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
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-helium';
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
]);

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

function mapGeminiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 502,
      message: 'The Gemini API key could not be authorized. Please check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'Analysis quota is temporarily reached. Please wait a moment and try again.',
    };
  }
  if (lower.includes('timeout') || lower.includes('deadline')) {
    return {
      status: 504,
      message: 'The analysis took too long to respond. Try uploading fewer pages at a time or retrying.',
    };
  }
  if (lower.includes('too large') || lower.includes('payload')) {
    return {
      status: 413,
      message: 'The uploaded document pages are too large for a single request. Please retry with fewer pages per batch.',
    };
  }

  return {
    status: 502,
    message: 'Could not analyze the document right now. Please try again in a moment.',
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

type InteractionContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string };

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
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, maxChars: MAX_DOCUMENT_CHARS, maxPages: 100 });
  });

  // Batch OCR / multimodal page transcription for scanned PDFs and multi-page image uploads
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
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input,
        system_instruction: EXTRACT_SYSTEM_INSTRUCTION,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
      });

      const text = interaction.output_text?.trim() || '';
      if (!text) {
        res.status(502).json({
          error: 'Could not read text from the attached page(s). Please ensure the scan or photo is clear.',
        });
        return;
      }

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
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input,
        system_instruction: ANALYZE_SYSTEM_INSTRUCTION,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ANALYSIS_RESPONSE_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({
          error: 'The analyzer returned an empty response. Please try again.',
        });
        return;
      }

      const jsonText = extractJsonFromText(rawOutput);
      const parsed = JSON.parse(jsonText);
      const detectedCategory =
        documentCategory !== 'Legal Document'
          ? documentCategory
          : detectDocumentCategory(
              `${parsed?.summary || ''} ${(parsed?.key_clauses || []).map((c: { clause?: string }) => c?.clause || '').join(' ')}`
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
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input,
        system_instruction: FOLLOWUP_SYSTEM_INSTRUCTION,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        res.status(502).json({
          error: 'Could not generate an answer. Please try rephrasing your question.',
        });
        return;
      }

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
    console.log(`LegalSaathi server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LegalSaathi server:', err);
  process.exit(1);
});
