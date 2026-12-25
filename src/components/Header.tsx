import { Info } from 'lucide-react';

interface HeaderProps {
  mode: 'input' | 'loading' | 'results';
  onGoHome: () => void;
  onJumpToSamples: () => void;
  onJumpToHowItWorks: () => void;
}

export function Header({
  mode,
  onGoHome,
  onJumpToSamples,
  onJumpToHowItWorks,
}: HeaderProps) {
  return (
    <div className="no-print">
      <header className="border-b border-[#DCE0E7] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-5 sm:px-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onGoHome();
            }}
            className="font-display text-xl font-semibold tracking-tight text-[#141923] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] focus-visible:ring-offset-2 rounded"
          >
            LegalSaathi
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4B5565]"
          >
            <button
              type="button"
              onClick={onGoHome}
              className="hover:text-[#141923] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] rounded"
            >
              Explainer
            </button>
            <button
              type="button"
              onClick={onJumpToSamples}
              className="hover:text-[#141923] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] rounded"
            >
              Sample Docs
            </button>
            <button
              type="button"
              onClick={onJumpToHowItWorks}
              className="hover:text-[#141923] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] rounded"
            >
              How It Works
            </button>
          </nav>

          <button
            type="button"
            onClick={onGoHome}
            className="rounded-lg bg-[#1E3A5F] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#152B47] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] focus-visible:ring-offset-2"
          >
            {mode === 'results' ? 'New Document' : 'Start Reading'}
          </button>
        </div>
      </header>

      <div
        role="note"
        aria-label="Legal disclaimer"
        className="border-b border-[#DCE0E7] bg-[#EEF1F5]"
      >
        <div className="mx-auto flex max-w-6xl items-center justify-center gap-2 px-5 py-2 text-center text-xs sm:text-[13px] text-[#3B4657] sm:px-8">
          <Info className="h-3.5 w-3.5 shrink-0 text-[#1E3A5F]" aria-hidden="true" />
          <span>This tool provides general information, not legal advice.</span>
        </div>
      </div>
    </div>
  );
}
