import type { AnalysisResult, FollowupResponse, FollowupTurn } from '../lib/legal';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export async function analyzeDocument(text: string): Promise<AnalysisResult> {
  const response = await fetch(apiUrl('/api/analyze'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      payload?.error || 'Could not analyze the document. Please try again in a moment.'
    );
  }

  return payload as AnalysisResult;
}

export async function askFollowupQuestion(params: {
  question: string;
  text: string;
  summary: string;
  history: FollowupTurn[];
}): Promise<FollowupResponse> {
  const response = await fetch(apiUrl('/api/followup'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      payload?.error || 'Could not answer your question right now. Please try again.'
    );
  }

  return payload as FollowupResponse;
}
