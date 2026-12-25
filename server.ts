import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  ANALYZE_SYSTEM_INSTRUCTION,
  ANALYSIS_RESPONSE_SCHEMA,
  DEFAULT_DISCLAIMER,
  FOLLOWUP_SYSTEM_INSTRUCTION,
  MAX_DOCUMENT_CHARS,
  detectDocumentCategory,
  extractJsonFromText,
  normalizeAnalysisResponse,
  prepareDocumentText,
  type FollowupTurn,
} from './src/lib/legal.ts';

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-helium';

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
      message: 'The analysis took too long to respond. Please try pasting a shorter key section.',
    };
  }

  return {
    status: 502,
    message: 'Could not analyze the document right now. Please try again in a moment.',
  };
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
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, maxChars: MAX_DOCUMENT_CHARS });
  });

  app.post('/api/analyze', async (req: Request, res: Response) => {
    const prepared = prepareDocumentText(req.body?.text);
    if (!prepared.ok) {
      res.status(400).json({ error: prepared.error });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable document analysis.',
      });
      return;
    }

    const documentCategory = detectDocumentCategory(prepared.text);
    const truncationNote = prepared.truncated
      ? `\n\n[Note: The uploaded document exceeded ${MAX_DOCUMENT_CHARS} characters. Only the first ${MAX_DOCUMENT_CHARS} characters are included below.]`
      : '';

    const prompt = `Analyze this Indian legal document (likely a ${documentCategory}) and return the structured JSON explanation.${truncationNote}\n\nDOCUMENT TEXT:\n"""\n${prepared.text}\n"""`;

    try {
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: prompt,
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
      const result = normalizeAnalysisResponse(parsed, {
        originalLength: prepared.originalLength,
        analyzedLength: prepared.analyzedLength,
        truncated: prepared.truncated,
        documentCategory,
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

    const prepared = prepareDocumentText(req.body?.text);
    if (!prepared.ok) {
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

    const summary =
      typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 1500) : '';
    const historyBlock = formatConversationHistory(req.body?.history);

    const promptParts = [
      'DOCUMENT EXCERPT:',
      `"""\n${prepared.text}\n"""`,
    ];
    if (summary) {
      promptParts.push('', 'PRIOR SUMMARY:', summary);
    }
    if (historyBlock) {
      promptParts.push('', 'PREVIOUS FOLLOW-UP CHAT:', historyBlock);
    }
    promptParts.push('', `USER QUESTION:\n${question}`);

    try {
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: promptParts.join('\n'),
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
