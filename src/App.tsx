import { useState } from 'react';
import { AnalyzingState } from './components/AnalyzingState';
import { DocumentInputView } from './components/DocumentInputView';
import { Header } from './components/Header';
import { ResultsView } from './components/ResultsView';
import { analyzeDocument, askFollowupQuestion } from './lib/api';
import type { UploadedFileSummary } from './lib/documents';
import {
  chunkAttachments,
  detectDocumentCategory,
  prepareDocumentText,
  type AnalysisResult,
  type FollowupTurn,
  type MediaAttachment,
} from './lib/legal';

type AppMode = 'input' | 'loading' | 'results';

export default function App() {
  const [mode, setMode] = useState<AppMode>('input');
  const [documentText, setDocumentText] = useState('');
  const [attachments, setAttachments] = useState<MediaAttachment[]>([]);
  const [fileSummaries, setFileSummaries] = useState<UploadedFileSummary[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [totalScannedPages, setTotalScannedPages] = useState(0);

  const [analyzedText, setAnalyzedText] = useState('');
  const [analyzedAttachments, setAnalyzedAttachments] = useState<MediaAttachment[]>([]);
  const [analysisStatus, setAnalysisStatus] = useState('');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [followupHistory, setFollowupHistory] = useState<FollowupTurn[]>([]);
  const [followupLoading, setFollowupLoading] = useState(false);
  const [followupError, setFollowupError] = useState<string | null>(null);

  const handleAddFiles = (payload: {
    extractedText: string;
    attachments: MediaAttachment[];
    summaries: UploadedFileSummary[];
    totalPages: number;
    totalScannedPages: number;
  }) => {
    if (payload.extractedText) {
      setDocumentText((prev) =>
        prev.trim() ? `${prev.trim()}\n\n${payload.extractedText}` : payload.extractedText
      );
    }
    if (payload.attachments.length > 0) {
      setAttachments((prev) => [...prev, ...payload.attachments]);
    }
    setFileSummaries((prev) => [...prev, ...payload.summaries]);
    setTotalPages((prev) => prev + payload.totalPages);
    setTotalScannedPages((prev) => prev + payload.totalScannedPages);
  };

  const handleClearUploads = () => {
    setAttachments([]);
    setFileSummaries([]);
    setTotalPages(0);
    setTotalScannedPages(0);
  };

  const handleAnalyze = async () => {
    const hasAttachments = attachments.length > 0;
    const hasText = documentText.trim().length > 0;

    if (!hasAttachments) {
      const prepared = prepareDocumentText(documentText);
      if (!prepared.ok) {
        setError(prepared.error);
        return;
      }
    } else if (!hasText && attachments.length === 0) {
      setError('Please paste your document text or upload a PDF or image before analyzing.');
      return;
    }

    setError(null);
    setFollowupHistory([]);
    setFollowupError(null);
    setAnalysisStatus(
      hasAttachments && totalPages > 0
        ? `Preparing all ${totalPages} ${totalPages === 1 ? 'page' : 'pages'} for analysis...`
        : 'Analyzing your document...'
    );
    setMode('loading');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const analysis = await analyzeDocument({
        text: documentText,
        attachments,
        pageCount: totalPages > 0 ? totalPages : undefined,
        scannedPages: totalScannedPages > 0 ? totalScannedPages : undefined,
        onProgress: (status) => setAnalysisStatus(status),
      });

      const finalText = analysis.extractedText || documentText;
      setAnalyzedText(finalText);
      // Keep small attachment bundle only if no extracted text was returned (single-batch scanned PDF/image)
      const singleBatchAttachments =
        !finalText.trim() && attachments.length > 0 && chunkAttachments(attachments).length === 1
          ? attachments
          : [];
      setAnalyzedAttachments(singleBatchAttachments);

      setResult(analysis);
      setMode('results');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not analyze your document right now. Please try again.';
      setError(message);
      setMode('input');
    }
  };

  const handleAskFollowup = async (question: string) => {
    if (!result) return;

    const nextUserTurn: FollowupTurn = { role: 'user', text: question };
    const previousHistory = followupHistory;
    setFollowupHistory((prev) => [...prev, nextUserTurn]);
    setFollowupLoading(true);
    setFollowupError(null);

    try {
      const response = await askFollowupQuestion({
        question,
        text: analyzedText,
        summary: result.summary,
        attachments: analyzedAttachments.length > 0 ? analyzedAttachments : undefined,
        history: previousHistory,
      });
      setFollowupHistory((prev) => [
        ...prev,
        { role: 'assistant', text: response.answer },
      ]);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not answer your question right now. Please try again.';
      setFollowupError(message);
      setFollowupHistory(previousHistory);
    } finally {
      setFollowupLoading(false);
    }
  };

  const handleReset = () => {
    setMode('input');
    setError(null);
    setFollowupError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToSection = (sectionId: string) => {
    if (mode !== 'input') {
      setMode('input');
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
  };

  const detectedCategory = detectDocumentCategory(documentText);

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F7F9] text-[#141923]">
      <Header
        mode={mode}
        onGoHome={handleReset}
        onJumpToSamples={() => scrollToSection('samples')}
        onJumpToHowItWorks={() => scrollToSection('how-it-works')}
      />

      <main className="flex-1">
        {mode === 'input' && (
          <DocumentInputView
            text={documentText}
            onTextChange={setDocumentText}
            attachments={attachments}
            fileSummaries={fileSummaries}
            totalPages={totalPages}
            totalScannedPages={totalScannedPages}
            onAddFiles={handleAddFiles}
            onClearUploads={handleClearUploads}
            onSubmit={handleAnalyze}
            error={error}
            onClearError={() => setError(null)}
          />
        )}

        {mode === 'loading' && (
          <AnalyzingState
            documentCategory={detectedCategory}
            statusMessage={analysisStatus}
          />
        )}

        {mode === 'results' && result && (
          <ResultsView
            result={result}
            onReset={handleReset}
            followupHistory={followupHistory}
            followupLoading={followupLoading}
            followupError={followupError}
            onAskFollowup={handleAskFollowup}
          />
        )}
      </main>

      <footer className="no-print border-t border-[#DCE0E7] bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-5 py-5 text-xs text-[#667085] sm:flex-row sm:px-8">
          <span>LegalSaathi — Plain-English Legal Document Explainer</span>
          <span>General information only, not legal advice.</span>
        </div>
      </footer>
    </div>
  );
}
