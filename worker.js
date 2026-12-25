/**
 * LegalSaathi — Cloudflare Worker API Proxy (worker.js)
 *
 * Stores GEMINI_API_KEY exclusively in Cloudflare Worker environment secrets
 * (`npx wrangler secret put GEMINI_API_KEY`), never in frontend code.
 *
 * Endpoints:
 *   POST /api/analyze   { text: string }
 *   POST /api/followup  { question: string, text: string, summary?: string, history?: Array<{ role, text }> }
 *   GET  /api/health
 */

const MAX_DOCUMENT_CHARS = 8000;
const MIN_DOCUMENT_CHARS = 30;
const DEFAULT_DISCLAIMER =
  'This is not legal advice. Consult a lawyer for formal guidance.';
const DEFAULT_MODEL = 'gemini-helium';

const ANALYZE_SYSTEM_PROMPT = `You are LegalSaathi, a calm and practical legal document explainer built specifically for everyday Indian users (renters, small business owners, freelancers, and salaried employees).

Your job is to read the legal document excerpt provided by the user and explain it clearly in simple, natural Indian English (use everyday terms like "notice period", "security deposit", "lock-in period", "leave and licence", "GST notice", "CTC", "foreclosure charges", "Rs." / "₹" where helpful).

Rules:
1. Write in simple, direct Indian English. Avoid heavy legal jargon — whenever a legal term appears in a snippet, explain what it actually means in day-to-day terms.
2. Flag risks specifically relevant to the Indian context:
   - Rental / Leave & Licence agreements: lock-in period penalties, notice period mismatches, unilateral eviction or rent hike clauses, security deposit forfeiture or delayed refund, painting/repair deductions, society charges, stamp duty and registration gaps.
   - GST notices / tax letters: tight reply deadlines (e.g., 7/15/30 days), interest and penalty exposure under Section 73/74/50, GSTR-1/2B/3B mismatches, ITC reversal, suspension of GSTIN.
   - Offer letters / employment contracts: bond or training recovery clauses, long notice periods or buyout terms, variable pay discretion, non-compete restrictions, IP assignment, probation termination terms.
   - Loan contracts: floating vs fixed interest resets, penal interest, foreclosure/prepayment charges, bounce charges, cross-default, NACH auto-debit clauses.
3. Return ONLY valid JSON matching:
   {
     "summary": "3-4 sentence plain English summary",
     "key_clauses": [{"clause": "original text snippet", "meaning": "plain English explanation"}],
     "risks": [{"risk": "description", "severity": "high|medium|low"}],
     "action_items": ["what the user should do next"],
     "disclaimer": "${DEFAULT_DISCLAIMER}"
   }
4. Never invent clauses or numbers not present in the text.`;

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

function prepareText(raw) {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: 'Please paste your document text or upload a readable PDF before analyzing.',
    };
  }
  const normalized = raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!normalized) {
    return {
      ok: false,
      error: 'Please paste your document text or upload a PDF before analyzing.',
    };
  }
  if (normalized.length < MIN_DOCUMENT_CHARS) {
    return {
      ok: false,
      error: `That snippet is too short (${normalized.length} characters). Please paste at least a paragraph or clause.`,
    };
  }
  const truncated = normalized.length > MAX_DOCUMENT_CHARS;
  const text = truncated ? normalized.slice(0, MAX_DOCUMENT_CHARS) : normalized;
  return {
    ok: true,
    text,
    originalLength: normalized.length,
    analyzedLength: text.length,
    truncated,
  };
}

function detectCategory(text) {
  const lower = text.toLowerCase();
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

async function callGemini({ apiKey, model, systemInstruction, userText, expectJson }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const payload = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: userText }] }],
    ...(expectJson
      ? {
          generationConfig: {
            responseMimeType: 'application/json',
          },
        }
      : {}),
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('Empty response from Gemini API.');
  }
  return text;
}

export default {
  async fetch(request, env) {
    const corsHeaders = buildCorsHeaders(request, env);
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, maxChars: MAX_DOCUMENT_CHARS }, 200, corsHeaders);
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

      const prepared = prepareText(body?.text);
      if (!prepared.ok) {
        return jsonResponse({ error: prepared.error }, 400, corsHeaders);
      }

      const documentCategory = detectCategory(prepared.text);
      const truncationNote = prepared.truncated
        ? `\n\n[Note: Only the first ${MAX_DOCUMENT_CHARS} characters of the document were included.]`
        : '';

      try {
        const rawText = await callGemini({
          apiKey: env.GEMINI_API_KEY,
          model: env.GEMINI_MODEL || DEFAULT_MODEL,
          systemInstruction: ANALYZE_SYSTEM_PROMPT,
          userText: `Analyze this Indian legal document (likely a ${documentCategory}) and return the structured JSON explanation.${truncationNote}\n\nDOCUMENT TEXT:\n"""\n${prepared.text}\n"""`,
          expectJson: true,
        });
        const parsed = JSON.parse(extractJson(rawText));
        const normalized = normalizeAnalysis(parsed, {
          originalLength: prepared.originalLength,
          analyzedLength: prepared.analyzedLength,
          truncated: prepared.truncated,
          documentCategory,
        });
        return jsonResponse(normalized, 200, corsHeaders);
      } catch (err) {
        return jsonResponse(
          { error: 'Could not analyze the document right now. Please try again.' },
          502,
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

      const prepared = prepareText(body?.text);
      if (!prepared.ok) {
        return jsonResponse(
          { error: 'Document context is missing. Please analyze a document first.' },
          400,
          corsHeaders
        );
      }

      const summary = typeof body?.summary === 'string' ? body.summary.trim().slice(0, 1500) : '';
      const history = Array.isArray(body?.history)
        ? body.history
            .slice(-6)
            .filter((m) => m && typeof m.text === 'string' && (m.role === 'user' || m.role === 'assistant'))
            .map((m) => `${m.role === 'user' ? 'User' : 'LegalSaathi'}: ${m.text.trim()}`)
            .join('\n')
        : '';

      const prompt = [
        'DOCUMENT EXCERPT:',
        `"""\n${prepared.text}\n"""`,
        summary ? `\nPRIOR SUMMARY:\n${summary}` : '',
        history ? `\nPREVIOUS FOLLOW-UP CHAT:\n${history}` : '',
        `\nUSER QUESTION:\n${question}`,
      ]
        .filter(Boolean)
        .join('\n');

      try {
        const answer = await callGemini({
          apiKey: env.GEMINI_API_KEY,
          model: env.GEMINI_MODEL || DEFAULT_MODEL,
          systemInstruction: FOLLOWUP_SYSTEM_PROMPT,
          userText: prompt,
          expectJson: false,
        });
        return jsonResponse({ answer, disclaimer: DEFAULT_DISCLAIMER }, 200, corsHeaders);
      } catch {
        return jsonResponse(
          { error: 'Could not answer your question right now. Please try again.' },
          502,
          corsHeaders
        );
      }
    }

    // In Cloudflare Pages / Workers with static assets, fall back to index.html if configured
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
  },
};
