import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  FileText,
  Image as ImageIcon,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { MAX_DOCUMENT_CHARS, type MediaAttachment } from '../lib/legal';
import {
  processUploadedFiles,
  type UploadedFileSummary,
} from '../lib/documents';
import { SAMPLE_DOCUMENTS, type SampleDocument } from '../lib/samples';

interface DocumentInputViewProps {
  text: string;
  onTextChange: (value: string) => void;
  attachments: MediaAttachment[];
  fileSummaries: UploadedFileSummary[];
  totalPages: number;
  totalScannedPages: number;
  onAddFiles: (payload: {
    extractedText: string;
    attachments: MediaAttachment[];
    summaries: UploadedFileSummary[];
    totalPages: number;
    totalScannedPages: number;
  }) => void;
  onClearUploads: () => void;
  onSubmit: () => void;
  error: string | null;
  onClearError: () => void;
}

export function DocumentInputView({
  text,
  onTextChange,
  attachments,
  fileSummaries,
  totalPages,
  totalScannedPages,
  onAddFiles,
  onClearUploads,
  onSubmit,
  error,
  onClearError,
}: DocumentInputViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);

  const trimmedLength = text.trim().length;
  const isOverLimit = trimmedLength > MAX_DOCUMENT_CHARS;
  const hasUploads = fileSummaries.length > 0 || attachments.length > 0;

  const handleSelectSample = (sample: SampleDocument) => {
    setSelectedSampleId(sample.id);
    setUploadError(null);
    onClearError();
    onClearUploads();
    onTextChange(sample.content);
    textareaRef.current?.focus();
  };

  const ingestFiles = async (fileList: File[]) => {
    if (fileList.length === 0) return;

    setUploadError(null);
    onClearError();
    setUploadLoading(true);
    setUploadStatus(`Reading ${fileList.length} ${fileList.length === 1 ? 'file' : 'files'}...`);

    try {
      const processed = await processUploadedFiles(fileList, (status) => {
        setUploadStatus(status);
      });
      setSelectedSampleId(null);
      onAddFiles(processed);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not read the uploaded file(s). Please try again.';
      setUploadError(message);
    } finally {
      setUploadLoading(false);
      setUploadStatus('');
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    await ingestFiles(files);
  };

  const handleDrop = async (event: React.DragEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (uploadLoading) return;
    const files = Array.from(event.dataTransfer.files || []);
    await ingestFiles(files);
  };

  const handleClear = () => {
    onTextChange('');
    onClearUploads();
    setSelectedSampleId(null);
    setUploadError(null);
    onClearError();
    textareaRef.current?.focus();
  };

  const handleTrimToLimit = () => {
    onTextChange(text.trim().slice(0, MAX_DOCUMENT_CHARS));
  };

  const combinedError = uploadError || error;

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
            Built for renters, small business owners, and salaried employees. Paste text or upload full PDFs (text or scanned) and photos—up to 50+ pages—for a plain Indian English breakdown.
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
                const isSelected = selectedSampleId === sample.id && !hasUploads;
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
            onDragOver={(e) => {
              e.preventDefault();
              if (!isDragging) setIsDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDragging(false);
              }
            }}
            onDrop={handleDrop}
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
            className={`rounded-xl border bg-white p-5 sm:p-6 transition-colors ${
              isDragging
                ? 'border-[#1E3A5F] bg-[#F4F7FB] ring-2 ring-[#1E3A5F]/15'
                : 'border-[#DCE0E7]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <label
                htmlFor="document-text-input"
                className="text-sm font-semibold text-[#141923]"
              >
                Paste text, or drop PDF / images
              </label>
              <div className="flex items-center gap-3 text-xs">
                {totalPages > 0 && (
                  <span className="font-mono tabular-nums text-[#1E3A5F] font-medium">
                    {totalPages} {totalPages === 1 ? 'page' : 'pages'}
                  </span>
                )}
                <span
                  className={`font-mono tabular-nums ${
                    isOverLimit ? 'font-medium text-[#92400E]' : 'text-[#667085]'
                  }`}
                >
                  {trimmedLength.toLocaleString('en-IN')} / {MAX_DOCUMENT_CHARS.toLocaleString('en-IN')} chars
                </span>
                {(text.length > 0 || hasUploads) && (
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

            {hasUploads && (
              <div className="mb-3 rounded-lg border border-[#DCE0E7] bg-[#F6F7F9] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#3B4657]">
                  <div className="flex items-center gap-2 font-medium text-[#141923]">
                    <FileText className="h-4 w-4 shrink-0 text-[#1E3A5F]" aria-hidden="true" />
                    <span>
                      {fileSummaries.length} {fileSummaries.length === 1 ? 'file' : 'files'} ready · {totalPages}{' '}
                      {totalPages === 1 ? 'page' : 'pages'}
                    </span>
                    {totalScannedPages > 0 && (
                      <span className="text-[#4B5565] font-normal">
                        ({totalScannedPages} scanned/image {totalScannedPages === 1 ? 'page' : 'pages'} queued for AI reading)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onClearUploads}
                    aria-label="Remove uploaded files"
                    className="text-[#667085] hover:text-[#141923] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {fileSummaries.length > 0 && (
                  <ul className="mt-2 max-h-24 overflow-y-auto divide-y divide-[#E5E9F0] text-xs text-[#4B5565]">
                    {fileSummaries.map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-2 py-1">
                        <span className="flex min-w-0 items-center gap-1.5 truncate">
                          {item.kind === 'pdf' ? (
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[#667085]" aria-hidden="true" />
                          ) : (
                            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#667085]" aria-hidden="true" />
                          )}
                          <span className="truncate text-[#1E2530]">{item.name}</span>
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-[#667085]">
                          {item.kind === 'pdf'
                            ? `${item.pageCount}p (${item.textPages} txt${item.scannedPages > 0 ? ` · ${item.scannedPages} scan` : ''})`
                            : 'image'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {uploadLoading && (
              <div
                role="status"
                aria-live="polite"
                className="mb-3 flex items-center gap-2.5 rounded-lg border border-[#CBD5E1] bg-[#EEF3F9] px-3.5 py-2.5 text-xs font-medium text-[#1E3A5F]"
              >
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                <span>{uploadStatus || 'Reading uploaded document...'}</span>
              </div>
            )}

            <textarea
              ref={textareaRef}
              id="document-text-input"
              value={text}
              onChange={(e) => {
                onTextChange(e.target.value);
                if (error) onClearError();
                if (uploadError) setUploadError(null);
              }}
              placeholder={
                totalScannedPages > 0 && trimmedLength === 0
                  ? 'Scanned PDF/image pages are attached and ready. Click "Analyze Document" to read and explain every page.'
                  : 'Paste your rental agreement, GST notice, offer letter, or loan contract here — or click "Upload PDF or Images" below...'
              }
              rows={hasUploads ? 11 : 14}
              className="w-full resize-y rounded-lg border border-[#DCE0E7] bg-[#FAFBFD] px-4 py-3.5 text-[14.5px] leading-relaxed text-[#141923] placeholder:text-[#8A94A6] focus:border-[#1E3A5F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
            />

            {isOverLimit && (
              <div
                role="status"
                className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]"
              >
                <span>
                  This document exceeds {MAX_DOCUMENT_CHARS.toLocaleString('en-IN')} characters. The first {MAX_DOCUMENT_CHARS.toLocaleString('en-IN')} characters will be analyzed.
                </span>
                <button
                  type="button"
                  onClick={handleTrimToLimit}
                  className="font-semibold underline underline-offset-2 hover:text-[#78350F] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Trim to limit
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
                  multiple
                  accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/gif,image/bmp,.jpg,.jpeg,.png,.webp"
                  onChange={handleFileChange}
                  className="sr-only"
                  aria-label="Upload PDF or image documents"
                />
                <button
                  type="button"
                  disabled={uploadLoading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#C5CCD6] bg-white px-4 py-2.5 text-sm font-medium text-[#141923] transition-colors hover:bg-[#F6F7F9] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F]"
                >
                  {uploadLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A5F]" aria-hidden="true" />
                      Reading files...
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 text-[#4B5565]" aria-hidden="true" />
                      {hasUploads ? 'Add PDF / Images' : 'Upload PDF or Images'}
                    </>
                  )}
                </button>
              </div>

              <button
                type="submit"
                disabled={uploadLoading}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#152B47] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] focus-visible:ring-offset-2"
              >
                Analyze Document
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>

          <p className="mt-3 text-center text-xs text-[#667085] sm:text-left">
            Supports text PDFs, scanned PDFs, and photos (JPG, PNG, WEBP) · Up to 100 pages · PDF max 50 MB.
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
              Upload any PDF or photos
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4B5565]">
              Upload digital PDFs, scanned stamp-paper deeds, or multiple phone photos (up to 50+ pages). Text pages are extracted directly and scanned pages are read with AI vision.
            </p>
          </div>
          <div>
            <div className="font-mono text-xs font-medium text-[#1E3A5F] tabular-nums">02</div>
            <h3 className="mt-2 text-base font-semibold text-[#141923]">
              India-specific risk check
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4B5565]">
              Reads every page from cover to annexures to flag lock-in periods, deposit deductions, notice buyouts, GST reply deadlines, and loan foreclosure charges.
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
