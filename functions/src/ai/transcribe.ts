// Audio transcription via Gemini Flash REST API (no extra SDK dependency).
// Tailored for Lebanese Arabic, Austrian German, English, mixed-language kitchen speech,
// long pauses, distractions, stammers, and self-corrections.
import type { Lang } from '@shared/types';
import type { AudioClip } from './types';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const MAX_AUDIO_CLIPS = 5;
export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
/** Stay comfortably under Gemini's 20 MB inline request ceiling when batching multiple clips. */
const MAX_BATCH_RAW_BYTES = 13 * 1024 * 1024;

export const VOICE_NO_KEY_MESSAGE =
  'Voice recording transcription is not configured yet — an admin needs to add GEMINI_API_KEY (see docs/SETUP.md). You can still use live text dictation or type the recipe.';

const SUPPORTED_AUDIO = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/aac',
  'audio/flac',
  'audio/3gpp',
]);

const EXT_TO_MIME: Record<string, string> = {
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  flac: 'audio/flac',
  '3gp': 'audio/3gpp',
  '3gpp': 'audio/3gpp',
};

/** Normalise browser/Storage audio MIME types (strip codec params, map WhatsApp/iOS aliases) to Gemini-accepted types. */
export function normalizeAudioMediaType(declared?: string, path?: string): string | null {
  const base = (declared ?? '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/opus') return 'audio/ogg';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-wav') return 'audio/wav';
  if (SUPPORTED_AUDIO.has(base)) return base;
  if (path) {
    const ext = /\.([a-z0-9]{2,5})$/i.exec(path)?.[1]?.toLowerCase();
    if (ext && EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  }
  return null;
}

const LANG_HINTS: Record<Lang, string> = {
  ar: 'Lebanese Arabic (possibly mixed with German, English or French words)',
  de: 'German / Austrian German (possibly mixed with Lebanese Arabic or English words)',
  en: 'English (possibly mixed with Lebanese Arabic or German words)',
};

export function buildTranscriptionPrompt(spokenLang?: Lang, clipCount = 1): string {
  const langLine = spokenLang
    ? `Expected main language: ${LANG_HINTS[spokenLang]}.`
    : 'Expected languages: Lebanese Arabic, German (Austrian), English, or a mix of them.';
  return [
    'Transcribe this voice recording of a family member explaining a recipe aloud for a private family cookbook.',
    langLine,
    clipCount > 1 ? `There are ${clipCount} audio parts recorded in order (the speaker paused and continued). Transcribe them continuously in order.` : '',
    'Rules:',
    '- Transcribe accurately in the speaker’s own language(s). Keep Arabic in natural Arabic script using the speaker’s Lebanese everyday words (e.g. بندورة، بطاطا، بقدونس، كزبرة، كاسة، ملعقة، نص، ربع) — do NOT rewrite into formal Arabic and do NOT translate.',
    '- The speaker may pause for a long time, stammer, repeat words, get distracted, or correct amounts mid-sentence ("no wait, 3 spoons not 2"). Keep meaningful self-corrections clear in the transcript so the recipe extractor sees the final intended value.',
    '- Ignore long silences, coughs, clattering pots, and background noise. Never invent words that were not spoken.',
    '- Output ONLY the plain transcript text (no commentary, no timestamps, no markdown headings). If there is no intelligible speech, output an empty string.',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface TranscribeOptions {
  apiKey?: string;
  model?: string;
  spokenLang?: Lang;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
  audioTranscription?: { transcript?: string; text?: string };
}

interface GeminiResponse {
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
  error?: { message?: string; code?: number };
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function isDedicatedTranscribeModel(model: string): boolean {
  return /transcribe/i.test(model);
}

/** Extracts visible transcript text from Gemini generateContent parts (handles both Flash text and Transcribe audioTranscription parts). */
export function extractGeminiTranscript(json: GeminiResponse): string {
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((p) => !p.thought)
    .map((p) => p.audioTranscription?.transcript ?? p.audioTranscription?.text ?? p.text ?? '')
    .join('')
    .trim();
}

async function callGeminiOnce(
  clips: { data: Buffer; mediaType: string }[],
  prompt: string,
  opts: { apiKey: string; model: string; fetchImpl: typeof fetch; sleep: (ms: number) => Promise<void> },
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(opts.model)}:generateContent`;
  const dedicated = isDedicatedTranscribeModel(opts.model);
  const payload: Record<string, unknown> = {
    contents: [
      {
        role: 'user',
        parts: [
          ...clips.map((c) => ({ inline_data: { mime_type: c.mediaType, data: c.data.toString('base64') } })),
          ...(dedicated ? [] : [{ text: prompt }]),
        ],
      },
    ],
  };
  // Gemini 3.8 Flash uses thinkingLevel ('low' keeps transcription fast and cheap; deprecated temperature is omitted).
  if (!dedicated) {
    payload.generationConfig = { thinkingConfig: { thinkingLevel: 'low' } };
  }
  const body = JSON.stringify(payload);

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await opts.fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': opts.apiKey,
        },
        body,
      });
      if (res.status === 429 || res.status >= 500) {
        const txt = await res.text().catch(() => '');
        lastErr = new Error(`Gemini HTTP ${res.status}${txt ? `: ${txt.slice(0, 200)}` : ''}`);
        if (attempt < 2) {
          await opts.sleep(700 * 2 ** attempt);
          continue;
        }
        throw lastErr;
      }
      const json = (await res.json().catch(() => ({}))) as GeminiResponse;
      if (res.status === 404) {
        throw new Error(
          `Voice transcription model "${opts.model}" is no longer available (HTTP 404) — an admin needs to update GEMINI_MODEL in deploy settings.`,
        );
      }
      if (res.status === 402) {
        throw new Error(
          'Voice transcription credits are depleted (HTTP 402) — an admin needs to top up Gemini API billing in Google AI Studio.',
        );
      }
      if (!res.ok) {
        throw new Error(`Gemini transcription failed (${res.status}): ${json.error?.message || res.statusText}`);
      }
      return extractGeminiTranscript(json);
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : '';
      if (attempt < 2 && !/HTTP 404|HTTP 402|Gemini transcription failed \(4\d\d\)/.test(msg)) {
        await opts.sleep(700 * 2 ** attempt);
        continue;
      }
      throw e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** Transcribes 1..N audio clips in order using Gemini Flash. */
export async function transcribeAudioClips(
  clips: AudioClip[],
  opts: TranscribeOptions = {},
): Promise<{ transcript: string; warnings: string[] }> {
  const apiKey = (opts.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'unset') {
    throw new Error(VOICE_NO_KEY_MESSAGE);
  }
  const model = (opts.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const warnings: string[] = [];

  const valid: { data: Buffer; mediaType: string }[] = [];
  for (const [i, clip] of clips.slice(0, MAX_AUDIO_CLIPS).entries()) {
    const mime = normalizeAudioMediaType(clip.mediaType, clip.path);
    if (!mime) {
      warnings.push(`Audio clip ${i + 1} has an unsupported format and was skipped.`);
      continue;
    }
    if (!clip.data.length) {
      warnings.push(`Audio clip ${i + 1} was empty and was skipped.`);
      continue;
    }
    if (clip.data.length > MAX_AUDIO_BYTES) {
      warnings.push(`Audio clip ${i + 1} is too large (over 20 MB) and was skipped.`);
      continue;
    }
    valid.push({ data: clip.data, mediaType: mime });
  }

  if (!valid.length) {
    throw new Error('None of the audio clips could be read. Please try recording again or use live dictation.');
  }

  // Batch clips into one call when total raw size fits comfortably; otherwise transcribe clip-by-clip.
  const totalBytes = valid.reduce((sum, c) => sum + c.data.length, 0);
  if (totalBytes <= MAX_BATCH_RAW_BYTES) {
    const text = await callGeminiOnce(valid, buildTranscriptionPrompt(opts.spokenLang, valid.length), {
      apiKey,
      model,
      fetchImpl,
      sleep,
    });
    return { transcript: text, warnings };
  }

  const pieces: string[] = [];
  for (const clip of valid) {
    const text = await callGeminiOnce([clip], buildTranscriptionPrompt(opts.spokenLang, 1), {
      apiKey,
      model,
      fetchImpl,
      sleep,
    });
    if (text) pieces.push(text);
  }
  return { transcript: pieces.join('\n\n'), warnings };
}
