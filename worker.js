/**
 * LegalSaathi — Cloudflare Worker API Proxy (worker.js)
 *
 * Stores GEMINI_API_KEY exclusively in Cloudflare Worker environment secrets,
 * never in frontend code. Includes automatic multi-model failover so hitting
 * one model's free-tier quota never breaks analysis.
 *
 * Endpoints:
 *   POST /api/extract   { attachments: [{ mimeType, data, name?, pageNumber? }] }
 *   POST /api/analyze   { text?: string, attachments?: [...], pageCount?: number, scannedPages?: number }
 *   POST /api/followup  { question: string, text?: string, summary?: string, attachments?: [...], history?: [...] }
 *   GET  /api/health
 */

const MAX_DOCUMENT_CHARS = 200000;
const MIN_DOCUMENT_CHARS = 30;
const DEFAULT_DISCLAIMER =
  'This is not legal advice. Consult a lawyer for formal guidance.';
const DEFAULT_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-4-hydrogen'];

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
]);

const ANALYZE_SYSTEM_PROMPT = `You are LegalSaathi, a calm and practical legal document explainer built specifically for everyday Indian users (renters, small business owners, freelancers, and salaried employees).

Your job is to read the ENTIRE legal document provided (including all pages, scanned images, tables, annexures, stamps, schedules, and later clauses—not just page 1) and explain it clearly in simple, natural Indian English (use everyday terms like "notice period", "security deposit", "lock-in period", "leave and licence", "GST notice", "CTC", "foreclosure charges", "Rs." / "₹" where helpful).

Rules:
1. Write in simple, direct Indian English. Avoid heavy legal jargon — whenever a legal term appears in a snippet, explain what it actually means in day-to-day terms.
2. Flag risks specifically relevant to the Indian context:
   - Rental / Leave & Licence agreements: lock-in period penalties, notice period mismatches, unilateral eviction or rent hike clauses, security deposit forfeiture or delayed refund, painting/repair deductions, society charges, stamp duty and registration gaps.
   - GST notices / tax letters: tight reply deadlines (e.g., 7/15/30 days), interest and penalty exposure under Section 73/74/50, GSTR-1/2B/3B mismatches, ITC reversal, suspension of GSTIN.
   - Offer letters / employment contracts: bond or training recovery clauses, long notice periods or buyout terms, variable pay discretion, non-compete restrictions, IP assignment, probation termination terms.
   - Loan contracts: floating vs fixed interest resets, penal interest, foreclosure/prepayment charges, bounce charges, cross-default, NACH auto-debit clauses.
3. For longer multi-page documents, cover critical clauses from across the whole document (beginning, middle, schedules/annexures, and end).
4. Return ONLY valid JSON matching:
   {
     "summary": "3-5 sentence plain English summary",
     "key_clauses": [{"clause": "original text snippet (with page ref if available)", "meaning": "plain English explanation"}],
     "risks": [{"risk": "description", "severity": "high|medium|low"}],
     "action_items": ["what the user should do next"],
     "disclaimer": "${DEFAULT_DISCLAIMER}"
   }
5. Never invent clauses or numbers not present in the text.`;

const EXTRACT_SYSTEM_PROMPT = `You are a high-accuracy legal document reader and OCR transcriber for Indian legal documents (agreements, stamp paper deeds, GST notices, offer letters, loan contracts, annexures, receipts, and handwritten annotations).

Transcribe ALL readable text from every attached page/image cleanly in exact page order.
1. Preserve headings, clause numbers, dates, Rupee amounts (Rs. / ₹), percentages, names, GSTINs, deadlines, and table values accurately.
2. Separate each page clearly with "--- Page X ---".
3. Write "[illegible]" for blurry parts rather than guessing numbers.
4. Output only the transcribed text.`;

const FOLLOWUP_SYSTEM_PROMPT = `You are LegalSaathi, answering a follow-up question from an Indian user about a legal document they just uploaded or pasted.

Rules:
1. Reply in clear, friendly, simple Indian English without heavy legal jargon.
2. Anchor your answer strictly in the provided document text and summary. Mention if a detail is missing from the document.
3. Mention practical Indian-context nuances where helpful without giving definitive legal advice.
4. Keep the answer concise (2 to 5 sentences or short plain-text bullets). Write in plain text without markdown formatting (no **asterisks** or code fences).`;

function buildCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '*';
  const allowedOrigin = env.ALLOWED_ORIGIN || origin;
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(body, status, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
    },
  });
}

function sanitizeAttachments(raw) {
  if (!Array.isArray(raw)) return [];
  const valid = [];
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const rawMime = typeof item.mimeType === 'string' ? item.mimeType.trim().toLowerCase() : '';
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const data = typeof item.data === 'string' ? item.data.trim() : '';
    if (!ALLOWED_MIME_TYPES.has(mimeType) || data.length < 16) continue;
    valid.push({
      name: typeof item.name === 'string' ? item.name.trim().slice(0, 120) : 'document-page',
      mimeType,
      data,
      pageNumber:
        typeof item.pageNumber === 'number' && Number.isFinite(item.pageNumber)
          ? Math.max(1, Math.floor(item.pageNumber))
          : undefined,
    });
  }
  return valid;
}

function buildParts(attachments, textPrompt) {
  const parts = [];
  for (const att of attachments) {
    if (att.pageNumber) {
      parts.push({ text: `[Page ${att.pageNumber}${att.name ? ` — ${att.name}` : ''}]` });
    }
    parts.push({
      inline_data: {
        mime_type: att.mimeType,
        data: att.data,
      },
    });
  }
  parts.push({ text: textPrompt });
  return parts;
}

function detectCategory(text) {
  const lower = String(text || '').toLowerCase();
  if (
    lower.includes('gstin') ||
    lower.includes('gstr-') ||
    lower.includes('cgst') ||
    lower.includes('show cause notice')
  ) {
    return 'GST Notice';
  }
  if (
    lower.includes('leave and licence') ||
    lower.includes('leave and license') ||
    lower.includes('rental agreement') ||
    lower.includes('security deposit')
  ) {
    return 'Rental Agreement';
  }
  if (
    lower.includes('offer of employment') ||
    lower.includes('appointment letter') ||
    lower.includes('probation period') ||
    (lower.includes('ctc') && lower.includes('notice period'))
  ) {
    return 'Offer Letter';
  }
  if (
    lower.includes('loan agreement') ||
    lower.includes('foreclosure') ||
    lower.includes('penal interest') ||
    lower.includes('emi')
  ) {
    return 'Loan Contract';
  }
  return 'Legal Document';
}

function extractJson(raw) {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end > start) return trimmed.slice(start, end + 1);
  return trimmed;
}

function normalizeSeverity(val) {
  const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
  if (s.startsWith('high') || s === 'critical' || s === 'severe') return 'high';
  if (s.startsWith('low') || s.startsWith('minor') || s === 'info') return 'low';
  return 'medium';
}

function normalizeAnalysis(raw, meta) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const rank = { high: 0, medium: 1, low: 2 };
  const risks = Array.isArray(obj.risks)
    ? obj.risks
        .filter((r) => r && typeof r.risk === 'string' && r.risk.trim())
        .map((r) => ({ risk: r.risk.trim(), severity: normalizeSeverity(r.severity) }))
        .sort((a, b) => rank[a.severity] - rank[b.severity])
    : [];

  return {
    summary:
      typeof obj.summary === 'string' && obj.summary.trim()
        ? obj.summary.trim()
        : 'LegalSaathi reviewed your document. Check the key clauses and risks below.',
    key_clauses: Array.isArray(obj.key_clauses)
      ? obj.key_clauses
          .filter((c) => c && (c.clause || c.meaning))
          .map((c) => ({
            clause: String(c.clause || 'Referenced clause').trim(),
            meaning: String(c.meaning || '').trim(),
          }))
      : [],
    risks,
    action_items: Array.isArray(obj.action_items)
      ? obj.action_items.map((a) => String(a || '').trim()).filter(Boolean)
      : [],
    disclaimer:
      typeof obj.disclaimer === 'string' && obj.disclaimer.trim()
        ? obj.disclaimer.trim()
        : DEFAULT_DISCLAIMER,
    meta,
  };
}

async function callGeminiWithFailover({ env, systemInstruction, parts, expectJson }) {
  const primary = env.GEMINI_MODEL && String(env.GEMINI_MODEL).trim();
  const candidates = Array.from(new Set([primary, ...DEFAULT_MODELS].filter(Boolean)));
  let lastError = null;
  let lastStatus = 502;

  for (const model of candidates) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const payload = {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts }],
      ...(expectJson ? { generationConfig: { responseMimeType: 'application/json' } } : {}),
    };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text();
        lastStatus = res.status;
        lastError = new Error(`Gemini API ${res.status} (${model}): ${errText.slice(0, 200)}`);
        lastError.httpStatus = res.status;
        if (res.status === 401 || res.status === 403) {
          throw lastError;
        }
        continue;
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || '')
        .join('')
        .trim();

      if (text) {
        return text;
      }
      lastError = new Error(`Empty response from ${model}.`);
    } catch (err) {
      lastError = err;
      if (err?.httpStatus === 401 || err?.httpStatus === 403) throw err;
    }
  }

  const wrapped = lastError || new Error('All Gemini models failed.');
  wrapped.httpStatus = lastStatus;
  throw wrapped;
}

export default {
  async fetch(request, env) {
    const corsHeaders = buildCorsHeaders(request, env);
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse(
        {
          ok: true,
          maxChars: MAX_DOCUMENT_CHARS,
          maxPages: 100,
          fallbackModels: DEFAULT_MODELS,
        },
        200,
        corsHeaders
      );
    }

    if (url.pathname === '/api/extract' && request.method === 'POST') {
      if (!env.GEMINI_API_KEY) {
        return jsonResponse(
          { error: 'GEMINI_API_KEY is missing in Worker secrets.' },
          503,
          corsHeaders
        );
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const attachments = sanitizeAttachments(body?.attachments);
      if (attachments.length === 0) {
        return jsonResponse(
          { error: 'No readable PDF or image pages were provided.' },
          400,
          corsHeaders
        );
      }

      try {
        const text = await callGeminiWithFailover({
          env,
          systemInstruction: EXTRACT_SYSTEM_PROMPT,
          parts: buildParts(
            attachments,
            'Transcribe all visible text from the attached page(s) in exact order, keeping every number, date, Rupee amount, table row, clause heading, and fine print intact.'
          ),
          expectJson: false,
        });
        return jsonResponse({ text }, 200, corsHeaders);
      } catch (err) {
        const status = err?.httpStatus === 429 ? 429 : err?.httpStatus === 413 ? 413 : 502;
        return jsonResponse(
          {
            error:
              status === 429
                ? 'All available AI models have temporarily reached their rate limit. Please wait a minute and try again.'
                : `Could not read text from the attached pages (${err?.httpStatus || 'upstream error'}). Please try again.`,
          },
          status,
          corsHeaders
        );
      }
    }

    if (url.pathname === '/api/analyze' && request.method === 'POST') {
      if (!env.GEMINI_API_KEY) {
        return jsonResponse(
          { error: 'GEMINI_API_KEY is missing in Worker secrets.' },
          503,
          corsHeaders
        );
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const rawText = typeof body?.text === 'string' ? body.text : '';
      const attachments = sanitizeAttachments(body?.attachments);
      const pageCount =
        typeof body?.pageCount === 'number' && Number.isFinite(body.pageCount)
          ? Math.max(1, Math.floor(body.pageCount))
          : undefined;
      const scannedPages =
        typeof body?.scannedPages === 'number' && Number.isFinite(body.scannedPages)
          ? Math.max(0, Math.floor(body.scannedPages))
          : undefined;

      if (!rawText.trim() && attachments.length === 0) {
        return jsonResponse(
          { error: 'Please paste your document text or upload a PDF or image before analyzing.' },
          400,
          corsHeaders
        );
      }

      let textToAnalyze = '';
      let originalLength = 0;
      let analyzedLength = 0;
      let truncated = false;

      if (rawText.trim()) {
        const normalized = rawText.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
        if (attachments.length === 0 && normalized.length < MIN_DOCUMENT_CHARS) {
          return jsonResponse(
            { error: `That snippet is too short (${normalized.length} characters). Please paste at least a paragraph.` },
            400,
            corsHeaders
          );
        }
        originalLength = normalized.length;
        truncated = normalized.length > MAX_DOCUMENT_CHARS;
        textToAnalyze = truncated ? normalized.slice(0, MAX_DOCUMENT_CHARS) : normalized;
        analyzedLength = textToAnalyze.length;
      }

      const documentCategory = detectCategory(textToAnalyze);
      const pageNote = pageCount ? ` (${pageCount} pages)` : '';
      const truncationNote = truncated
        ? `\n\n[Note: Only the first ${MAX_DOCUMENT_CHARS.toLocaleString('en-IN')} characters of the document were included.]`
        : '';

      const promptText = textToAnalyze
        ? `Analyze this entire Indian legal document${pageNote} and return the structured JSON explanation.${truncationNote}\n\nDOCUMENT TEXT:\n"""\n${textToAnalyze}\n"""`
        : `Analyze this entire Indian legal document${pageNote} from the attached PDF/image page(s) and return the structured JSON explanation.`;

      try {
        const rawOut = await callGeminiWithFailover({
          env,
          systemInstruction: ANALYZE_SYSTEM_PROMPT,
          parts: attachments.length > 0 ? buildParts(attachments, promptText) : [{ text: promptText }],
          expectJson: true,
        });
        let parsed;
        try {
          parsed = JSON.parse(extractJson(rawOut));
        } catch {
          const repaired = await callGeminiWithFailover({
            env,
            systemInstruction: 'Output strictly valid JSON only. No markdown or commentary.',
            parts: [
              {
                text: `Convert the following legal analysis into strictly valid JSON with keys "summary", "key_clauses" (array of {clause, meaning}), "risks" (array of {risk, severity}), "action_items" (string array), and "disclaimer". Output JSON only.\n\n${rawOut}`,
              },
            ],
            expectJson: true,
          });
          parsed = JSON.parse(extractJson(repaired));
        }
        const finalCategory =
          documentCategory !== 'Legal Document'
            ? documentCategory
            : detectCategory(
                `${parsed?.summary || ''} ${(parsed?.key_clauses || []).map((c) => c?.clause || '').join(' ')}`
              );

        const normalized = normalizeAnalysis(parsed, {
          originalLength,
          analyzedLength,
          truncated,
          documentCategory: finalCategory,
          ...(pageCount ? { pageCount } : {}),
          ...(typeof scannedPages === 'number' && scannedPages > 0 ? { scannedPages } : {}),
        });
        return jsonResponse(normalized, 200, corsHeaders);
      } catch (err) {
        const status = err?.httpStatus === 429 ? 429 : 502;
        return jsonResponse(
          {
            error:
              status === 429
                ? 'All available AI models have temporarily reached their rate limit. Please wait a minute and try again.'
                : 'Could not analyze the document right now. Please try again.',
          },
          status,
          corsHeaders
        );
      }
    }

    if (url.pathname === '/api/followup' && request.method === 'POST') {
      if (!env.GEMINI_API_KEY) {
        return jsonResponse(
          { error: 'GEMINI_API_KEY is missing in Worker secrets.' },
          503,
          corsHeaders
        );
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const question = typeof body?.question === 'string' ? body.question.trim() : '';
      if (question.length < 3 || question.length > 1000) {
        return jsonResponse(
          { error: 'Please enter a clear question (3 to 1,000 characters).' },
          400,
          corsHeaders
        );
      }

      const rawText = typeof body?.text === 'string' ? body.text.trim().slice(0, MAX_DOCUMENT_CHARS) : '';
      const summary = typeof body?.summary === 'string' ? body.summary.trim().slice(0, 3000) : '';
      const attachments = sanitizeAttachments(body?.attachments);

      if (!rawText && !summary && attachments.length === 0) {
        return jsonResponse(
          { error: 'Document context is missing. Please analyze a document first.' },
          400,
          corsHeaders
        );
      }

      const history = Array.isArray(body?.history)
        ? body.history
            .slice(-6)
            .filter((m) => m && typeof m.text === 'string' && (m.role === 'user' || m.role === 'assistant'))
            .map((m) => `${m.role === 'user' ? 'User' : 'LegalSaathi'}: ${m.text.trim()}`)
            .join('\n')
        : '';

      const prompt = [
        rawText ? `DOCUMENT TEXT:\n"""\n${rawText}\n"""` : '',
        summary ? `\nPRIOR SUMMARY:\n${summary}` : '',
        history ? `\nPREVIOUS FOLLOW-UP CHAT:\n${history}` : '',
        `\nUSER QUESTION:\n${question}`,
      ]
        .filter(Boolean)
        .join('\n');

      try {
        const answer = await callGeminiWithFailover({
          env,
          systemInstruction: FOLLOWUP_SYSTEM_PROMPT,
          parts: attachments.length > 0 ? buildParts(attachments, prompt) : [{ text: prompt }],
          expectJson: false,
        });
        return jsonResponse({ answer, disclaimer: DEFAULT_DISCLAIMER }, 200, corsHeaders);
      } catch (err) {
        const status = err?.httpStatus === 429 ? 429 : 502;
        return jsonResponse(
          {
            error:
              status === 429
                ? 'All available AI models have temporarily reached their rate limit. Please wait a minute and try again.'
                : 'Could not answer your question right now. Please try again.',
          },
          status,
          corsHeaders
        );
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
  },
};
