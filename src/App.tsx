import { useState } from 'react';
import { AnalyzingState } from './components/AnalyzingState';
import { DocumentInputView } from './components/DocumentInputView';
import { Header } from './components/Header';
import { ResultsView } from './components/ResultsView';
import { analyzeDocument, askFollowupQuestion } from './lib/api';
import {
  detectDocumentCategory,
  prepareDocumentText,
  type AnalysisResult,
  type FollowupTurn,
} from './lib/legal';

type AppMode = 'input' | 'loading' | 'results';

export default function App() {
  const [mode, setMode] = useState<AppMode>('input');
  const [documentText, setDocumentText] = useState('');
  const [analyzedText, setAnalyzedText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedPageCount, setUploadedPageCount] = useState<number | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [followupHistory, setFollowupHistory] = useState<FollowupTurn[]>([]);
  const [followupLoading, setFollowupLoading] = useState(false);
  const [followupError, setFollowupError] = useState<string | null>(null);

  const handleAnalyze = async () => {
    const prepared = prepareDocumentText(documentText);
    if (!prepared.ok) {
      setError(prepared.error);
      return;
    }

    setError(null);
    setFollowupHistory([]);
    setFollowupError(null);
    setAnalyzedText(prepared.text);
    setMode('loading');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const analysis = await analyzeDocument(documentText);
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
    if (!result || !analyzedText) return;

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
      // Roll back the pending user question so the user can retry cleanly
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
            onSubmit={handleAnalyze}
            error={error}
            onClearError={() => setError(null)}
            uploadedFileName={uploadedFileName}
            onUploadedFileChange={(name, pages) => {
              setUploadedFileName(name);
              setUploadedPageCount(pages ?? null);
            }}
            uploadedPageCount={uploadedPageCount}
          />
        )}

        {mode === 'loading' && (
          <AnalyzingState documentCategory={detectedCategory} />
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
