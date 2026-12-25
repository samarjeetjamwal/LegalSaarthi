export const MAX_DOCUMENT_CHARS = 8000;
export const MIN_DOCUMENT_CHARS = 30;
export const DEFAULT_DISCLAIMER =
  'This is not legal advice. Consult a lawyer for formal guidance.';

export type RiskSeverity = 'high' | 'medium' | 'low';

export interface KeyClause {
  clause: string;
  meaning: string;
}

export interface RiskItem {
  risk: string;
  severity: RiskSeverity;
}

export interface AnalysisMeta {
  originalLength: number;
  analyzedLength: number;
  truncated: boolean;
  documentCategory: string;
}

export interface AnalysisResult {
  summary: string;
  key_clauses: KeyClause[];
  risks: RiskItem[];
  action_items: string[];
  disclaimer: string;
  meta?: AnalysisMeta;
}

export interface FollowupTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface FollowupResponse {
  answer: string;
  disclaimer: string;
}

export const ANALYZE_SYSTEM_INSTRUCTION = `You are LegalSaathi, a calm and practical legal document explainer built specifically for everyday Indian users (renters, small business owners, freelancers, and salaried employees).

Your job is to read the legal document excerpt provided by the user and explain it clearly in simple, natural Indian English (use everyday terms like "notice period", "security deposit", "lock-in period", "leave and licence", "GST notice", "CTC", "foreclosure charges", "₹" / "Rs." where helpful).

Rules:
1. Write in simple, direct Indian English. Avoid heavy legalese ("hereinafter", "indemnify", "force majeure") — whenever a legal phrase appears in a snippet, explain what it actually means in day-to-day terms.
2. Flag risks specifically relevant to the Indian context, such as:
   - Rental / Leave & Licence agreements: lock-in period penalties, notice period mismatches, unilateral eviction or rent hike clauses, security deposit forfeiture or delayed refund, painting/repair deductions, society charges, stamp duty and registration gaps (especially beyond 11 months).
   - GST notices / tax letters: tight reply deadlines (e.g., 7/15/30 days), interest and penalty exposure under Section 73/74/50, mismatch between GSTR-1/2B/3B, ITC reversal, suspension of GSTIN, proper officer jurisdiction.
   - Offer letters / employment contracts: bond or training recovery clauses, long notice periods or buyout terms, variable pay/bonus discretion, non-compete/non-solicitation restrictions, IP assignment, probation termination terms, PF/gratuity deductions.
   - Loan agreements / NBFC contracts: floating vs fixed interest resets, penal interest/late fees, foreclosure/prepayment charges, bounce charges, collateral/guarantee liability, auto-debit (NACH/e-mandate) rights, arbitration seat clauses.
   - General agreements: one-sided termination, automatic renewal, unlimited liability, jurisdiction in a distant city.
3. Return ONLY valid JSON matching the required schema:
   - "summary": 3-4 clear sentences summarizing what this document is, the core money/time obligations, and the biggest catch to watch out for.
   - "key_clauses": 4 to 8 most important clauses. Copy a short verbatim snippet from the document in "clause" and give a crisp, jargon-free explanation in "meaning".
   - "risks": 2 to 6 concrete risks with "severity" set strictly to "high", "medium", or "low".
   - "action_items": 3 to 6 practical next steps the user should take before signing or replying.
   - "disclaimer": "${DEFAULT_DISCLAIMER}"
4. Never invent clauses or numbers that are not present in the text. If a critical term (like refund timeline or reply deadline) is missing from the excerpt, point out that its absence is itself a risk.`;

export const FOLLOWUP_SYSTEM_INSTRUCTION = `You are LegalSaathi, answering a follow-up question from an Indian user about a legal document they just uploaded or pasted.

Rules:
1. Reply in clear, friendly, simple Indian English without heavy legal jargon.
2. Anchor your answer strictly in the provided document text and summary. Quote or point to the relevant clause/number when present, and clearly state if the document does not mention that detail.
3. Mention practical Indian-context nuances where relevant (e.g., typical lock-in or deposit practices, GST portal response timelines, notice buyouts, RBI fair practices norms for loans) without giving definitive legal advice or predicting court outcomes.
4. Keep the answer concise: 2 to 5 crisp sentences, or short plain-text bullet points if listing steps. Write in plain text without markdown formatting (no **asterisks** or code fences).
5. Remind the user softly only when the question asks for formal dispute strategy to verify with a qualified lawyer or CA.`;

export const ANALYSIS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: '3-4 sentence plain Indian English summary of the document.',
    },
    key_clauses: {
      type: 'array',
      description: 'Important clauses extracted from the document with plain English meanings.',
      items: {
        type: 'object',
        properties: {
          clause: {
            type: 'string',
            description: 'Short original text snippet quoted from the document.',
          },
          meaning: {
            type: 'string',
            description: 'Plain Indian English explanation of what this clause means in practice.',
          },
        },
        required: ['clause', 'meaning'],
      },
    },
    risks: {
      type: 'array',
      description: 'Risks flagged specifically for the Indian context.',
      items: {
        type: 'object',
        properties: {
          risk: {
            type: 'string',
            description: 'Clear description of the risk and why it matters to the user.',
          },
          severity: {
            type: 'string',
            enum: ['high', 'medium', 'low'],
            description: 'Severity level: high, medium, or low.',
          },
        },
        required: ['risk', 'severity'],
      },
    },
    action_items: {
      type: 'array',
      description: 'Practical next steps the user should take.',
      items: {
        type: 'string',
      },
    },
    disclaimer: {
      type: 'string',
      description: 'Standard legal information disclaimer.',
    },
  },
  required: ['summary', 'key_clauses', 'risks', 'action_items', 'disclaimer'],
};

export type PreparedDocument =
  | {
      ok: true;
      text: string;
      originalLength: number;
      analyzedLength: number;
      truncated: boolean;
    }
  | {
      ok: false;
      error: string;
    };

export function prepareDocumentText(raw: unknown): PreparedDocument {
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
      error: `That snippet is too short (${normalized.length} characters). Please paste at least a paragraph or clause so LegalSaathi can explain it properly.`,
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

export function extractJsonFromText(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }

  return trimmed;
}

export function normalizeSeverity(value: unknown): RiskSeverity {
  if (typeof value !== 'string') {
    return 'medium';
  }
  const lower = value.trim().toLowerCase();
  if (lower.startsWith('high') || lower === 'critical' || lower === 'severe') {
    return 'high';
  }
  if (lower.startsWith('low') || lower.startsWith('minor') || lower === 'info') {
    return 'low';
  }
  return 'medium';
}

const SEVERITY_RANK: Record<RiskSeverity, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function sortRisksBySeverity(risks: RiskItem[]): RiskItem[] {
  return [...risks].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

export function normalizeAnalysisResponse(
  raw: unknown,
  meta?: AnalysisMeta
): AnalysisResult {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const summary =
    typeof record.summary === 'string' && record.summary.trim().length > 0
      ? record.summary.trim()
      : 'LegalSaathi reviewed your document, though a concise overview could not be generated. Please check the extracted clauses and risks below.';

  const rawClauses = Array.isArray(record.key_clauses) ? record.key_clauses : [];
  const key_clauses: KeyClause[] = rawClauses
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const clause = typeof obj.clause === 'string' ? obj.clause.trim() : '';
      const meaning = typeof obj.meaning === 'string' ? obj.meaning.trim() : '';
      if (!clause && !meaning) return null;
      return {
        clause: clause || 'Referenced clause',
        meaning: meaning || 'Please review this clause carefully in the original document.',
      };
    })
    .filter((item): item is KeyClause => item !== null);

  const rawRisks = Array.isArray(record.risks) ? record.risks : [];
  const risks: RiskItem[] = sortRisksBySeverity(
    rawRisks
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as Record<string, unknown>;
        const risk = typeof obj.risk === 'string' ? obj.risk.trim() : '';
        if (!risk) return null;
        return {
          risk,
          severity: normalizeSeverity(obj.severity),
        };
      })
      .filter((item): item is RiskItem => item !== null)
  );

  const rawActions = Array.isArray(record.action_items) ? record.action_items : [];
  const action_items: string[] = rawActions
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0);

  const disclaimer =
    typeof record.disclaimer === 'string' && record.disclaimer.trim().length > 0
      ? record.disclaimer.trim()
      : DEFAULT_DISCLAIMER;

  return {
    summary,
    key_clauses,
    risks,
    action_items,
    disclaimer,
    ...(meta ? { meta } : {}),
  };
}

export function detectDocumentCategory(text: string): string {
  const lower = text.toLowerCase();

  if (
    lower.includes('gstin') ||
    lower.includes('gstr-') ||
    lower.includes('cgst') ||
    lower.includes('sgst') ||
    lower.includes('show cause notice') ||
    lower.includes('form gst') ||
    lower.includes('input tax credit')
  ) {
    return 'GST Notice';
  }

  if (
    lower.includes('leave and licence') ||
    lower.includes('leave and license') ||
    lower.includes('tenancy') ||
    lower.includes('rental agreement') ||
    lower.includes('security deposit') ||
    (lower.includes('lessor') && lower.includes('lessee')) ||
    (lower.includes('landlord') && lower.includes('tenant'))
  ) {
    return 'Rental Agreement';
  }

  if (
    lower.includes('offer of employment') ||
    lower.includes('appointment letter') ||
    lower.includes('offer letter') ||
    lower.includes('probation period') ||
    lower.includes('non-compete') ||
    (lower.includes('ctc') && lower.includes('notice period'))
  ) {
    return 'Offer Letter';
  }

  if (
    lower.includes('loan agreement') ||
    lower.includes('borrower') ||
    lower.includes('foreclosure') ||
    lower.includes('prepayment') ||
    lower.includes('equated monthly') ||
    lower.includes('penal interest') ||
    lower.includes('emi')
  ) {
    return 'Loan Contract';
  }

  return 'Legal Document';
}

export function getSuggestedQuestions(category: string): string[] {
  switch (category) {
    case 'Rental Agreement':
      return [
        'Can my landlord deduct money from the security deposit?',
        'What happens if I move out before the lock-in period ends?',
        'How much notice do I need to give before vacating?',
      ];
    case 'GST Notice':
      return [
        'What is my deadline to reply to this notice?',
        'How much penalty or interest could apply?',
        'What documents should I keep ready for my CA?',
      ];
    case 'Offer Letter':
      return [
        'Can I switch jobs during probation without paying a penalty?',
        'Are there any bond or recovery clauses I should negotiate?',
        'Is the notice period buyout amount clearly defined?',
      ];
    case 'Loan Contract':
      return [
        'Will I be charged extra if I close the loan early?',
        'What happens if one EMI payment bounces?',
        'Can the lender increase my interest rate later?',
      ];
    default:
      return [
        'What is the biggest financial penalty in this document?',
        'How can I exit or cancel this agreement?',
        'Which clause should I ask to change before signing?',
      ];
  }
}

export function formatSummaryForCopy(result: AnalysisResult): string {
  const lines: string[] = [
    'LegalSaathi — Plain-English Document Explanation',
    '',
    'SUMMARY',
    result.summary,
    '',
    'KEY CLAUSES',
    ...result.key_clauses.map(
      (item, idx) => `${idx + 1}. "${item.clause}"\n   Meaning: ${item.meaning}`
    ),
    '',
    'RISKS FLAGGED',
    ...result.risks.map(
      (item, idx) => `${idx + 1}. [${item.severity.toUpperCase()} RISK] ${item.risk}`
    ),
    '',
    'ACTION ITEMS',
    ...result.action_items.map((item, idx) => `${idx + 1}. [ ] ${item}`),
    '',
    `Disclaimer: ${result.disclaimer}`,
  ];

  return lines.join('\n');
}
