import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Info,
  Loader2,
  Printer,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  formatSummaryForCopy,
  getSuggestedQuestions,
  type AnalysisResult,
  type FollowupTurn,
  type RiskSeverity,
} from '../lib/legal';

interface ResultsViewProps {
  result: AnalysisResult;
  onReset: () => void;
  followupHistory: FollowupTurn[];
  followupLoading: boolean;
  followupError: string | null;
  onAskFollowup: (question: string) => void;
}

const SEVERITY_STYLES: Record<
  RiskSeverity,
  {
    label: string;
    badgeClass: string;
    Icon: typeof AlertTriangle;
  }
> = {
  high: {
    label: 'High risk',
    badgeClass: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
    Icon: AlertCircle,
  },
  medium: {
    label: 'Medium risk',
    badgeClass: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
    Icon: AlertTriangle,
  },
  low: {
    label: 'Low risk',
    badgeClass: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]',
    Icon: ShieldCheck,
  },
};

function renderFormattedText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#141923]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

export function ResultsView({
  result,
  onReset,
  followupHistory,
  followupLoading,
  followupError,
  onAskFollowup,
}: ResultsViewProps) {
  const [expandedClauses, setExpandedClauses] = useState<number[]>(
    result.key_clauses.length > 0 ? [0] : []
  );
  const [riskFilter, setRiskFilter] = useState<'all' | RiskSeverity>('all');
  const [checkedItems, setCheckedItems] = useState<number[]>([]);
  const [question, setQuestion] = useState('');
  const [copied, setCopied] = useState(false);

  const documentCategory = result.meta?.documentCategory || 'Legal Document';
  const suggestedQuestions = getSuggestedQuestions(documentCategory);

  const toggleClause = (idx: number) => {
    setExpandedClauses((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  const allExpanded =
    result.key_clauses.length > 0 && expandedClauses.length === result.key_clauses.length;

  const toggleAllClauses = () => {
    if (allExpanded) {
      setExpandedClauses([]);
    } else {
      setExpandedClauses(result.key_clauses.map((_, idx) => idx));
    }
  };

  const toggleChecklistItem = (idx: number) => {
    setCheckedItems((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  const filteredRisks =
    riskFilter === 'all'
      ? result.risks
      : result.risks.filter((item) => item.severity === riskFilter);

  const riskCounts = {
    all: result.risks.length,
    high: result.risks.filter((r) => r.severity === 'high').length,
    medium: result.risks.filter((r) => r.severity === 'medium').length,
    low: result.risks.filter((r) => r.severity === 'low').length,
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatSummaryForCopy(result));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Silently ignore clipboard denial
    }
  };

  const handleFollowupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || followupLoading) return;
    onAskFollowup(trimmed);
    setQuestion('');
  };

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-12 animate-gentle-fade">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-6">
        <button
          type="button"
          onClick={onReset}
          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[#4B5565] hover:text-[#141923] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] rounded"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Analyze another document
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#DCE0E7] bg-white px-3.5 py-2 text-xs font-medium text-[#141923] hover:bg-[#F6F7F9] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F]"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#166534]" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#4B5565]" aria-hidden="true" />
                Copy summary
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#DCE0E7] bg-white px-3.5 py-2 text-xs font-medium text-[#141923] hover:bg-[#F6F7F9] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F]"
          >
            <Printer className="h-3.5 w-3.5 text-[#4B5565]" aria-hidden="true" />
            Print
          </button>
        </div>
      </div>

      {result.meta?.truncated && (
        <div
          role="status"
          className="mb-6 flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs sm:text-sm text-[#92400E]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            This document exceeded {result.meta.analyzedLength.toLocaleString('en-IN')} characters ({result.meta.originalLength.toLocaleString('en-IN')} chars total). The first {result.meta.analyzedLength.toLocaleString('en-IN')} characters were analyzed. To review later sections separately, paste or upload just those pages.
          </span>
        </div>
      )}

      {/* 1. Summary Card */}
      <section
        aria-labelledby="summary-heading"
        className="rounded-xl border border-[#DCE0E7] bg-white p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085]">
          <span className="font-medium text-[#1E3A5F]">{documentCategory}</span>
          {result.meta?.pageCount ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {result.meta.pageCount} {result.meta.pageCount === 1 ? 'page' : 'pages'}
              </span>
            </>
          ) : null}
          {result.meta?.scannedPages ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {result.meta.scannedPages} scanned/image {result.meta.scannedPages === 1 ? 'page' : 'pages'} read
              </span>
            </>
          ) : null}
          {result.meta?.analyzedLength ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {result.meta.analyzedLength.toLocaleString('en-IN')} characters analyzed
              </span>
            </>
          ) : null}
        </div>

        <h1
          id="summary-heading"
          className="font-display mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-[#141923]"
        >
          Plain-English Summary
        </h1>

        <p className="mt-4 max-w-prose text-[16px] leading-[1.7] text-[#283140]">
          {result.summary}
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#EEF1F5] pt-4 text-xs text-[#4B5565] tabular-nums">
          <span>
            <strong className="font-semibold text-[#141923]">{result.key_clauses.length}</strong>{' '}
            key {result.key_clauses.length === 1 ? 'clause' : 'clauses'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-semibold text-[#141923]">{result.risks.length}</strong>{' '}
            {result.risks.length === 1 ? 'risk' : 'risks'} flagged
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-semibold text-[#141923]">{result.action_items.length}</strong>{' '}
            action {result.action_items.length === 1 ? 'item' : 'items'}
          </span>
        </div>
      </section>

      {/* 2. Key Clauses (Expandable) */}
      <section aria-labelledby="clauses-heading" className="mt-10">
        <div className="flex flex-wrap items-baseline justify-between gap-3 pb-4">
          <div>
            <h2
              id="clauses-heading"
              className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#141923]"
            >
              Key Clauses
            </h2>
            <p className="mt-1 text-sm text-[#4B5565]">
              Click any clause to compare the original wording with what it means in practice.
            </p>
          </div>
          {result.key_clauses.length > 1 && (
            <button
              type="button"
              onClick={toggleAllClauses}
              className="no-print text-xs font-medium text-[#1E3A5F] hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] rounded"
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          )}
        </div>

        {result.key_clauses.length === 0 ? (
          <p className="rounded-xl border border-[#DCE0E7] bg-white px-6 py-5 text-sm text-[#4B5565]">
            No specific clauses were extracted from this snippet.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#DCE0E7] bg-white divide-y divide-[#EEF1F5]">
            {result.key_clauses.map((item, idx) => {
              const isOpen = expandedClauses.includes(idx);
              const panelId = `clause-panel-${idx}`;
              return (
                <div key={idx}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleClause(idx)}
                    className="flex w-full items-start justify-between gap-4 px-5 py-4 sm:px-6 text-left transition-colors hover:bg-[#FAFBFD] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1E3A5F]"
                  >
                    <div className="flex min-w-0 items-start gap-3.5">
                      <span className="mt-0.5 font-mono text-xs font-medium text-[#667085] tabular-nums shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-[15px] font-medium leading-snug text-[#141923]">
                        {item.meaning}
                      </span>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="mt-0.5 h-4 w-4 shrink-0 text-[#4B5565]" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[#667085]" aria-hidden="true" />
                    )}
                  </button>

                  {isOpen && (
                    <div
                      id={panelId}
                      className="border-t border-[#EEF1F5] bg-[#F8FAFC] px-5 py-4 sm:px-6 sm:pl-[3.6rem]"
                    >
                      <p className="text-xs font-semibold text-[#4B5565]">
                        Original text snippet
                      </p>
                      <blockquote className="mt-1.5 font-mono text-[13px] leading-relaxed text-[#3B4657]">
                        “{item.clause}”
                      </blockquote>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Risks (Color-coded severity badges) */}
      <section aria-labelledby="risks-heading" className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4">
          <div>
            <h2
              id="risks-heading"
              className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#141923]"
            >
              Risks to Watch Out For
            </h2>
            <p className="mt-1 text-sm text-[#4B5565]">
              Clauses or gaps that commonly affect Indian renters, businesses, or employees.
            </p>
          </div>

          {result.risks.length > 0 && (
            <div
              role="group"
              aria-label="Filter risks by severity"
              className="no-print flex items-center gap-1 rounded-lg bg-[#E9EDF2] p-1"
            >
              {(['all', 'high', 'medium', 'low'] as const).map((level) => {
                const count = riskCounts[level];
                if (level !== 'all' && count === 0) return null;
                const active = riskFilter === level;
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRiskFilter(level)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] ${
                      active
                        ? 'bg-white text-[#141923] shadow-xs'
                        : 'text-[#4B5565] hover:text-[#141923]'
                    }`}
                  >
                    {level.charAt(0).toUpperCase() + level.slice(1)}{' '}
                    <span className="tabular-nums text-[#667085]">({count})</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {filteredRisks.length === 0 ? (
          <p className="rounded-xl border border-[#DCE0E7] bg-white px-6 py-5 text-sm text-[#4B5565]">
            No {riskFilter === 'all' ? '' : `${riskFilter} `}risks flagged in this document.
          </p>
        ) : (
          <div className="space-y-3">
            {filteredRisks.map((item, idx) => {
              const config = SEVERITY_STYLES[item.severity];
              const SeverityIcon = config.Icon;
              return (
                <div
                  key={`${item.severity}-${idx}`}
                  className="flex flex-col gap-3 rounded-xl border border-[#DCE0E7] bg-white p-5 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
                >
                  <p className="text-[15px] leading-relaxed text-[#1E2530]">
                    {item.risk}
                  </p>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${config.badgeClass}`}
                  >
                    <SeverityIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {config.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Action Items Checklist */}
      <section aria-labelledby="actions-heading" className="mt-10">
        <div className="flex flex-wrap items-baseline justify-between gap-3 pb-4">
          <div>
            <h2
              id="actions-heading"
              className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#141923]"
            >
              Action Items
            </h2>
            <p className="mt-1 text-sm text-[#4B5565]">
              Tick off each step as you review or negotiate before signing or replying.
            </p>
          </div>
          {result.action_items.length > 0 && (
            <span className="text-xs font-medium text-[#4B5565] tabular-nums">
              {checkedItems.length} of {result.action_items.length} completed
            </span>
          )}
        </div>

        <div className="rounded-xl border border-[#DCE0E7] bg-white divide-y divide-[#EEF1F5]">
          {result.action_items.map((item, idx) => {
            const checked = checkedItems.includes(idx);
            const checkboxId = `action-item-${idx}`;
            return (
              <label
                key={idx}
                htmlFor={checkboxId}
                className="flex cursor-pointer items-start gap-3.5 px-5 py-4 sm:px-6 transition-colors hover:bg-[#FAFBFD]"
              >
                <input
                  id={checkboxId}
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleChecklistItem(idx)}
                  className="mt-1 h-4 w-4 shrink-0 rounded border-[#9CA3AF] accent-[#1E3A5F] cursor-pointer"
                />
                <span
                  className={`text-[15px] leading-relaxed transition-colors ${
                    checked ? 'text-[#667085] line-through' : 'text-[#141923]'
                  }`}
                >
                  {item}
                </span>
              </label>
            );
          })}
        </div>
      </section>

      {/* 5. Ask a Follow-Up Question */}
      <section
        aria-labelledby="followup-heading"
        className="no-print mt-10 rounded-xl border border-[#DCE0E7] bg-white p-6 sm:p-7"
      >
        <h2
          id="followup-heading"
          className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#141923]"
        >
          Ask a follow-up question
        </h2>
        <p className="mt-1 text-sm text-[#4B5565]">
          Confused about a penalty, date, or clause? Ask about this document in plain English.
        </p>

        {followupHistory.length === 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {suggestedQuestions.map((promptText) => (
              <button
                key={promptText}
                type="button"
                disabled={followupLoading}
                onClick={() => onAskFollowup(promptText)}
                className="rounded-lg border border-[#DCE0E7] bg-[#F6F7F9] px-3 py-2 text-left text-xs font-medium text-[#283140] transition-colors hover:border-[#C5CCD6] hover:bg-[#EEF1F5] disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F]"
              >
                {promptText}
              </button>
            ))}
          </div>
        )}

        {followupHistory.length > 0 && (
          <div className="mt-5 space-y-4 border-t border-[#EEF1F5] pt-5" aria-live="polite">
            {followupHistory.map((turn, idx) => (
              <div
                key={`${turn.role}-${idx}`}
                className={
                  turn.role === 'user'
                    ? 'flex justify-end'
                    : 'flex justify-start'
                }
              >
                <div
                  className={
                    turn.role === 'user'
                      ? 'max-w-[88%] rounded-xl bg-[#1E3A5F] px-4 py-3 text-sm leading-relaxed text-white'
                      : 'max-w-[94%] rounded-xl border border-[#DCE0E7] bg-[#F6F7F9] px-4 py-3 text-sm leading-relaxed text-[#1E2530] whitespace-pre-line'
                  }
                >
                  {turn.role === 'assistant' && (
                    <div className="mb-1 text-[11px] font-semibold text-[#1E3A5F]">
                      LegalSaathi
                    </div>
                  )}
                  {turn.role === 'assistant' ? renderFormattedText(turn.text) : turn.text}
                </div>
              </div>
            ))}
            {followupLoading && (
              <div className="flex items-center gap-2 text-sm text-[#4B5565]">
                <Loader2 className="h-4 w-4 animate-spin text-[#1E3A5F]" aria-hidden="true" />
                Checking your document...
              </div>
            )}
          </div>
        )}

        {followupError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-sm text-[#991B1B]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{followupError}</span>
          </div>
        )}

        <form onSubmit={handleFollowupSubmit} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          <label htmlFor="followup-input" className="sr-only">
            Ask a follow-up question
          </label>
          <input
            id="followup-input"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a follow-up question about this document..."
            disabled={followupLoading}
            className="min-h-[44px] flex-1 rounded-lg border border-[#DCE0E7] bg-[#FAFBFD] px-4 py-2.5 text-sm text-[#141923] placeholder:text-[#8A94A6] focus:border-[#1E3A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={followupLoading || question.trim().length < 3}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#152B47] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] focus-visible:ring-offset-2"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            Ask
          </button>
        </form>
      </section>

      {/* Closing Disclaimer */}
      <p className="mt-8 border-t border-[#DCE0E7] pt-5 text-center text-xs text-[#667085]">
        {result.disclaimer}
      </p>
    </div>
  );
}
