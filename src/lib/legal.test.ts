import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_DOCUMENT_CHARS,
  MAX_PDF_PAGES,
  DEFAULT_DISCLAIMER,
  prepareDocumentText,
  extractJsonFromText,
  normalizeSeverity,
  normalizeAnalysisResponse,
  detectDocumentCategory,
  getSuggestedQuestions,
  formatSummaryForCopy,
  isSupportedDocumentFile,
  chunkAttachments,
  combinePageTexts,
  estimateBase64Bytes,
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

test('prepareDocumentText keeps full 50-page documents without truncating at 8000 chars', () => {
  // Simulate a realistic 50-page Indian legal contract (~100,000 chars)
  const fiftyPageDoc = 'Clause 1: Security deposit, lock-in period, and notice obligations.\n'.repeat(1500);
  assert.ok(fiftyPageDoc.length > 90000);
  assert.ok(fiftyPageDoc.length < MAX_DOCUMENT_CHARS);
  assert.ok(MAX_PDF_PAGES >= 50);

  const prepared = prepareDocumentText(fiftyPageDoc);
  assert.equal(prepared.ok, true);
  if (prepared.ok) {
    assert.equal(prepared.truncated, false);
    assert.equal(prepared.analyzedLength, prepared.originalLength);
  }
});

test('prepareDocumentText truncates documents exceeding MAX_DOCUMENT_CHARS', () => {
  const giantInput = 'A'.repeat(MAX_DOCUMENT_CHARS + 5000);
  const truncated = prepareDocumentText(giantInput);
  assert.equal(truncated.ok, true);
  if (truncated.ok) {
    assert.equal(truncated.truncated, true);
    assert.equal(truncated.analyzedLength, MAX_DOCUMENT_CHARS);
    assert.equal(truncated.originalLength, MAX_DOCUMENT_CHARS + 5000);
  }
});

test('isSupportedDocumentFile accepts PDFs and common image formats', () => {
  assert.equal(isSupportedDocumentFile({ name: 'lease.pdf', type: 'application/pdf' }), 'pdf');
  assert.equal(isSupportedDocumentFile({ name: 'LEASE.PDF', type: '' }), 'pdf');
  assert.equal(isSupportedDocumentFile({ name: 'scan1.jpg', type: 'image/jpeg' }), 'image');
  assert.equal(isSupportedDocumentFile({ name: 'page2.png', type: 'image/png' }), 'image');
  assert.equal(isSupportedDocumentFile({ name: 'photo.webp', type: 'image/webp' }), 'image');
  assert.equal(isSupportedDocumentFile({ name: 'notes.docx', type: 'application/msword' }), null);
});

test('chunkAttachments splits multi-page scans by count and byte budget', () => {
  const items = Array.from({ length: 14 }, (_, idx) => ({
    name: `page-${idx + 1}.jpg`,
    mimeType: 'image/jpeg',
    data: 'A'.repeat(1000),
    pageNumber: idx + 1,
  }));

  const batches = chunkAttachments(items, 6, 100000);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].length, 6);
  assert.equal(batches[1].length, 6);
  assert.equal(batches[2].length, 2);

  // Byte budget check (~750 bytes per 1000 base64 chars)
  assert.equal(estimateBase64Bytes('AAAA'), 3);
  assert.equal(estimateBase64Bytes('AAA='), 2);
  const tightBatches = chunkAttachments(items.slice(0, 4), 10, 1600);
  assert.equal(tightBatches.length, 2);
});

test('combinePageTexts orders and labels pages cleanly', () => {
  const combined = combinePageTexts([
    { pageNumber: 3, text: 'Third page clause.' },
    { pageNumber: 1, text: 'First page title.' },
    { pageNumber: 2, text: '   ' },
  ]);
  assert.equal(combined, '--- Page 1 ---\nFirst page title.\n\n--- Page 3 ---\nThird page clause.');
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
