import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  FileText,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { MAX_DOCUMENT_CHARS } from '../lib/legal';
import { extractTextFromPdf } from '../lib/pdf';
import { SAMPLE_DOCUMENTS, type SampleDocument } from '../lib/samples';

interface DocumentInputViewProps {
  text: string;
  onTextChange: (value: string) => void;
  onSubmit: () => void;
  error: string | null;
  onClearError: () => void;
  uploadedFileName: string | null;
  onUploadedFileChange: (name: string | null, pages?: number | null) => void;
  uploadedPageCount: number | null;
}

export function DocumentInputView({
  text,
  onTextChange,
  onSubmit,
  error,
  onClearError,
  uploadedFileName,
  onUploadedFileChange,
  uploadedPageCount,
}: DocumentInputViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);

  const trimmedLength = text.trim().length;
  const isOverLimit = trimmedLength > MAX_DOCUMENT_CHARS;

  const handleSelectSample = (sample: SampleDocument) => {
    setSelectedSampleId(sample.id);
    setPdfError(null);
    onClearError();
    onUploadedFileChange(null, null);
    onTextChange(sample.content);
    textareaRef.current?.focus();
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setPdfError(null);
    onClearError();
    setPdfLoading(true);

    try {
      const extracted = await extractTextFromPdf(file);
      setSelectedSampleId(null);
      onTextChange(extracted.text);
      onUploadedFileChange(file.name, extracted.pageCount);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not read that PDF file. Please paste the document text instead.';
      setPdfError(message);
    } finally {
      setPdfLoading(false);
    }
  };

  const handleClear = () => {
    onTextChange('');
    onUploadedFileChange(null, null);
    setSelectedSampleId(null);
    setPdfError(null);
    onClearError();
    textareaRef.current?.focus();
  };

  const handleTrimToLimit = () => {
    onTextChange(text.trim().slice(0, MAX_DOCUMENT_CHARS));
  };

  const combinedError = pdfError || error;

  return (
    <div id="top" className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-11 lg:py-12">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start lg:gap-12">
        <div className="lg:col-span-5">
          <p className="text-xs font-medium tracking-wide text-[#1E3A5F]">
            Plain-language guide for India
          </p>
          <h1 className="font-display mt-2.5 text-[clamp(2rem,3.4vw,2.9rem)] font-semibold leading-[1.12] tracking-tight text-[#141923] [text-wrap:balance]">
            Understand any Indian legal document before you sign.
          </h1>
          <p className="mt-3.5 max-w-md text-[15px] leading-relaxed text-[#4B5565]">
            Built for renters, small business owners, and salaried employees. Paste text or upload a PDF to get a plain Indian English summary, clause meanings, key risks, and practical next steps.
          </p>

          <p className="mt-3.5 text-xs text-[#667085]">
            Rental agreements · GST notices · Offer letters · Loan contracts
          </p>

          <div id="samples" className="mt-7 border-t border-[#DCE0E7] pt-5">
            <h2 className="text-xs font-semibold tracking-wide text-[#4B5565]">
              Try a sample document
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {SAMPLE_DOCUMENTS.map((sample) => {
                const isSelected = selectedSampleId === sample.id && !uploadedFileName;
                return (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => handleSelectSample(sample)}
                    className={`group flex w-full items-start justify-between gap-2 rounded-lg border px-3.5 py-3 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] ${
                      isSelected
                        ? 'border-[#1E3A5F] bg-[#EEF3F9]'
                        : 'border-[#DCE0E7] bg-white hover:border-[#C5CCD6] hover:bg-[#FAFBFD]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#141923] whitespace-nowrap truncate">
                        {sample.label}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-xs leading-snug text-[#667085]">
                        {sample.shortDesc}
                      </div>
                    </div>
                    <ArrowRight
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 transition-transform ${
                        isSelected
                          ? 'text-[#1E3A5F] translate-x-0.5'
                          : 'text-[#8C96A6] group-hover:text-[#1E3A5F] group-hover:translate-x-0.5'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
            className="rounded-xl border border-[#DCE0E7] bg-white p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <label
                htmlFor="document-text-input"
                className="text-sm font-semibold text-[#141923]"
              >
                Paste your document text
              </label>
              <div className="flex items-center gap-3 text-xs">
                <span
                  className={`font-mono tabular-nums ${
                    isOverLimit ? 'font-medium text-[#92400E]' : 'text-[#667085]'
                  }`}
                >
                  {trimmedLength.toLocaleString('en-IN')} / {MAX_DOCUMENT_CHARS.toLocaleString('en-IN')} chars
                </span>
                {text.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClear}
                    className="inline-flex items-center gap-1 font-medium text-[#4B5565] hover:text-[#141923] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] rounded"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear
                  </button>
                )}
              </div>
            </div>

            {uploadedFileName && (
              <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-[#DCE0E7] bg-[#F6F7F9] px-3.5 py-2 text-xs text-[#3B4657]">
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0 text-[#1E3A5F]" aria-hidden="true" />
                  <span className="truncate font-medium text-[#141923]">{uploadedFileName}</span>
                  {uploadedPageCount ? (
                    <span className="shrink-0 text-[#667085]">
                      · {uploadedPageCount} {uploadedPageCount === 1 ? 'page' : 'pages'} extracted
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label={`Remove ${uploadedFileName}`}
                  className="shrink-0 text-[#667085] hover:text-[#141923] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <textarea
              ref={textareaRef}
              id="document-text-input"
              value={text}
              onChange={(e) => {
                onTextChange(e.target.value);
                if (error) onClearError();
                if (pdfError) setPdfError(null);
              }}
              placeholder="Paste your rental agreement, GST notice, offer letter, or loan contract here..."
              rows={15}
              className="w-full resize-y rounded-lg border border-[#DCE0E7] bg-[#FAFBFD] px-4 py-3.5 text-[14.5px] leading-relaxed text-[#141923] placeholder:text-[#8A94A6] focus:border-[#1E3A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
            />

            {isOverLimit && (
              <div
                role="status"
                className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]"
              >
                <span>
                  Your document is over 8,000 characters. Only the first 8,000 characters will be analyzed — for best results, paste the key clauses.
                </span>
                <button
                  type="button"
                  onClick={handleTrimToLimit}
                  className="font-semibold underline underline-offset-2 hover:text-[#78350F] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Trim to 8,000 chars
                </button>
              </div>
            )}

            {combinedError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-sm text-[#991B1B]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{combinedError}</span>
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={handleFileChange}
                  className="sr-only"
                  aria-label="Upload PDF document"
                />
                <button
                  type="button"
                  disabled={pdfLoading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#C5CCD6] bg-white px-4 py-2.5 text-sm font-medium text-[#141923] transition-colors hover:bg-[#F6F7F9] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F]"
                >
                  {pdfLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A5F]" aria-hidden="true" />
                      Reading PDF...
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 text-[#4B5565]" aria-hidden="true" />
                      Or upload PDF
                    </>
                  )}
                </button>
              </div>

              <button
                type="submit"
                disabled={pdfLoading}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#152B47] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] focus-visible:ring-offset-2"
              >
                Analyze Document
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>

          <p className="mt-3 text-center text-xs text-[#667085] sm:text-left">
            PDF text stays in your browser until you analyze · Up to 12 MB · First 8,000 characters are read per check.
          </p>
        </div>
      </div>

      <section
        id="how-it-works"
        aria-labelledby="how-it-works-heading"
        className="mt-16 border-t border-[#DCE0E7] pt-10"
      >
        <h2
          id="how-it-works-heading"
          className="font-display text-2xl font-semibold tracking-tight text-[#141923]"
        >
          How LegalSaathi works
        </h2>
        <div className="mt-6 grid grid-cols-1 gap-8 md:grid-cols-3">
          <div>
            <div className="font-mono text-xs font-medium text-[#1E3A5F] tabular-nums">01</div>
            <h3 className="mt-2 text-base font-semibold text-[#141923]">
              Paste or upload a PDF
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4B5565]">
              Drop in a PDF rental agreement, GST show-cause notice, offer letter, or loan contract. PDF text is extracted right inside your browser before sending.
            </p>
          </div>
          <div>
            <div className="font-mono text-xs font-medium text-[#1E3A5F] tabular-nums">02</div>
            <h3 className="mt-2 text-base font-semibold text-[#141923]">
              India-specific risk check
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4B5565]">
              Flags practical traps like one-sided lock-in periods, steep security deposit deductions, notice buyouts, GST reply deadlines, and loan foreclosure fees.
            </p>
          </div>
          <div>
            <div className="font-mono text-xs font-medium text-[#1E3A5F] tabular-nums">03</div>
            <h3 className="mt-2 text-base font-semibold text-[#141923]">
              Plain-English action plan
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4B5565]">
              Get a clear summary, expandable clause meanings, severity-ranked risks, a checklist of next steps, and ask follow-up questions in everyday English.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
