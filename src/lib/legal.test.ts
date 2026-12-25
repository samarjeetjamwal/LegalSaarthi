import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_DOCUMENT_CHARS,
  DEFAULT_DISCLAIMER,
  prepareDocumentText,
  extractJsonFromText,
  normalizeSeverity,
  normalizeAnalysisResponse,
  detectDocumentCategory,
  getSuggestedQuestions,
  formatSummaryForCopy,
} from './legal';
import { SAMPLE_DOCUMENTS } from './samples';

test('prepareDocumentText rejects empty and overly short input', () => {
  const empty = prepareDocumentText('   \n\t  ');
  assert.equal(empty.ok, false);

  const nonString = prepareDocumentText(null);
  assert.equal(nonString.ok, false);

  const short = prepareDocumentText('Too short text');
  assert.equal(short.ok, false);
});

test('prepareDocumentText normalizes whitespace and truncates documents above 8000 chars', () => {
  const normal = prepareDocumentText('Line 1   \r\n\r\n\r\nLine 2 has enough content to be analyzed cleanly.');
  assert.equal(normal.ok, true);
  if (normal.ok) {
    assert.equal(normal.truncated, false);
    assert.equal(normal.text, 'Line 1\n\nLine 2 has enough content to be analyzed cleanly.');
  }

  const longInput = 'Clause text. '.repeat(900);
  assert.ok(longInput.length > MAX_DOCUMENT_CHARS);
  const truncated = prepareDocumentText(longInput);
  assert.equal(truncated.ok, true);
  if (truncated.ok) {
    assert.equal(truncated.truncated, true);
    assert.equal(truncated.analyzedLength, MAX_DOCUMENT_CHARS);
    assert.equal(truncated.text.length, MAX_DOCUMENT_CHARS);
    assert.ok(truncated.originalLength > MAX_DOCUMENT_CHARS);
  }
});

test('extractJsonFromText unwraps fenced JSON and extra prose', () => {
  const fenced = 'Here is the result:\n```json\n{"summary":"ok"}\n```';
  assert.equal(extractJsonFromText(fenced), '{"summary":"ok"}');

  const rawWithProse = 'Output => {"summary":"hello","risks":[]} done';
  assert.equal(extractJsonFromText(rawWithProse), '{"summary":"hello","risks":[]}');
});

test('normalizeSeverity maps freeform values strictly to high, medium, or low', () => {
  assert.equal(normalizeSeverity('HIGH'), 'high');
  assert.equal(normalizeSeverity('high risk'), 'high');
  assert.equal(normalizeSeverity('Low'), 'low');
  assert.equal(normalizeSeverity('minor issue'), 'low');
  assert.equal(normalizeSeverity('medium'), 'medium');
  assert.equal(normalizeSeverity('unexpected'), 'medium');
  assert.equal(normalizeSeverity(undefined), 'medium');
});

test('normalizeAnalysisResponse cleans fields, sorts risks by severity, and adds default disclaimer', () => {
  const result = normalizeAnalysisResponse({
    summary: '  This is a rental agreement with a 6-month lock-in.  ',
    key_clauses: [
      { clause: 'Lock-in of 6 months', meaning: 'Leaving early forfeits 2 months rent.' },
      { clause: '', meaning: '' },
    ],
    risks: [
      { risk: 'Auto-escalation clause', severity: 'LOW' },
      { risk: 'One-sided lock-in period', severity: 'HIGH' },
      { risk: 'Delayed deposit refund of 45 days', severity: 'medium' },
    ],
    action_items: ['  Negotiate mutual lock-in  ', ''],
  });

  assert.equal(result.summary, 'This is a rental agreement with a 6-month lock-in.');
  assert.equal(result.key_clauses.length, 1);
  assert.deepEqual(
    result.risks.map((r) => r.severity),
    ['high', 'medium', 'low']
  );
  assert.deepEqual(result.action_items, ['Negotiate mutual lock-in']);
  assert.equal(result.disclaimer, DEFAULT_DISCLAIMER);
});

test('detectDocumentCategory classifies all bundled sample documents correctly', () => {
  for (const sample of SAMPLE_DOCUMENTS) {
    const detected = detectDocumentCategory(sample.content);
    assert.equal(detected, sample.category, `Expected ${sample.id} to detect as ${sample.category}`);
    assert.ok(sample.content.length >= 200 && sample.content.length < MAX_DOCUMENT_CHARS);
    assert.ok(getSuggestedQuestions(detected).length >= 3);
  }
});

test('formatSummaryForCopy returns readable structured text export', () => {
  const formatted = formatSummaryForCopy({
    summary: 'Short summary.',
    key_clauses: [{ clause: 'Rs. 32,000 rent', meaning: 'Monthly rent amount.' }],
    risks: [{ risk: '6-month lock-in', severity: 'high' }],
    action_items: ['Check deposit refund date'],
    disclaimer: DEFAULT_DISCLAIMER,
  });

  assert.ok(formatted.includes('LegalSaathi'));
  assert.ok(formatted.includes('[HIGH RISK] 6-month lock-in'));
  assert.ok(formatted.includes(DEFAULT_DISCLAIMER));
});
