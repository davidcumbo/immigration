/**
 * Short audio → text for Level 2/3 classification.
 *
 * Uses Workers AI Whisper when the AI binding is present. Classification then
 * runs through classifyCheap(caption + transcript) — keywords on the transcript
 * are free (Level 2); only ambiguous leftover text needs the classify batch.
 */

import { classifyCheap, type ClassifyResult } from './classify3Levels';

export type WhisperAi = {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
};

export const WHISPER_MODEL = '@cf/openai/whisper';

export type WhisperResult = {
  transcript: string;
  model: string;
  ok: boolean;
};

/** Run Whisper on raw audio bytes. Fail-open: empty transcript when AI is down. */
export async function transcribeShortAudio(
  ai: WhisperAi | null | undefined,
  audio: ArrayBuffer | Uint8Array,
): Promise<WhisperResult> {
  if (!ai) return { transcript: '', model: WHISPER_MODEL, ok: false };
  try {
    const bytes = audio instanceof Uint8Array ? audio : new Uint8Array(audio);
    const answer = await ai.run(WHISPER_MODEL, { audio: [...bytes] });
    const text = extractTranscript(answer);
    return { transcript: text, model: WHISPER_MODEL, ok: text.length > 0 };
  } catch {
    return { transcript: '', model: WHISPER_MODEL, ok: false };
  }
}

function extractTranscript(answer: unknown): string {
  if (!answer || typeof answer !== 'object') return '';
  const record = answer as Record<string, unknown>;
  if (typeof record.text === 'string') return record.text.trim();
  if (typeof record.transcript === 'string') return record.transcript.trim();
  return '';
}

/** Classify a Short from caption + Whisper transcript without an AI classify call when keywords hit. */
export function classifyFromTranscript(
  caption: string | null | undefined,
  transcript: string,
  publisherTopics?: readonly string[] | null,
): ClassifyResult {
  return classifyCheap({ caption, transcript, publisherTopics });
}
