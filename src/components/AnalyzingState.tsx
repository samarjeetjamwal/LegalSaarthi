import { Loader2 } from 'lucide-react';

interface AnalyzingStateProps {
  documentCategory: string;
  statusMessage?: string;
}

export function AnalyzingState({ documentCategory, statusMessage }: AnalyzingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto max-w-4xl px-5 py-12 sm:px-8 sm:py-16"
    >
      <div className="flex items-center gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#DCE0E7] bg-white">
          <Loader2 className="h-5 w-5 animate-spin text-[#1E3A5F]" aria-hidden="true" />
        </div>
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#141923]">
            Analyzing your document...
          </h1>
          <p className="mt-0.5 text-sm text-[#4B5565]">
            {statusMessage ||
              `Reviewing your ${documentCategory.toLowerCase()} for key clauses, lock-in terms, deposits, penalties, and deadlines.`}
          </p>
        </div>
      </div>

      <div className="mt-8 space-y-6" aria-hidden="true">
        <div className="rounded-xl border border-[#DCE0E7] bg-white p-6">
          <div className="h-4 w-28 rounded bg-[#EEF1F5] animate-pulse" />
          <div className="mt-4 space-y-2.5">
            <div className="h-4 w-full rounded bg-[#EEF1F5] animate-pulse" />
            <div className="h-4 w-11/12 rounded bg-[#EEF1F5] animate-pulse" />
            <div className="h-4 w-4/5 rounded bg-[#EEF1F5] animate-pulse" />
          </div>
        </div>

        <div className="rounded-xl border border-[#DCE0E7] bg-white p-6">
          <div className="h-4 w-32 rounded bg-[#EEF1F5] animate-pulse" />
          <div className="mt-4 divide-y divide-[#EEF1F5]">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center justify-between py-4 first:pt-0 last:pb-0">
                <div className="h-4 w-3/4 rounded bg-[#EEF1F5] animate-pulse" />
                <div className="h-4 w-4 rounded bg-[#EEF1F5] animate-pulse" />
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#DCE0E7] bg-white p-6">
          <div className="h-4 w-24 rounded bg-[#EEF1F5] animate-pulse" />
          <div className="mt-4 space-y-3">
            <div className="h-14 w-full rounded-lg bg-[#F6F7F9] animate-pulse" />
            <div className="h-14 w-full rounded-lg bg-[#F6F7F9] animate-pulse" />
          </div>
        </div>
      </div>
    </div>
  );
}
