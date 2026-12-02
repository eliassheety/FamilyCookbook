// Pure helpers for voice recipe recording, audio file upload, and live speech dictation.
import type { Lang } from '@shared/types';

export const MAX_VOICE_CLIPS = 5;
export const MAX_VOICE_BYTES = 20 * 1024 * 1024;
/** 32 kbps Opus/AAC: clear kitchen speech at ~240 KB/min (a 10-minute ramble is ~2.4 MB). */
export const VOICE_BITRATE = 32_000;

const RECORDER_MIME_PREFS = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

export function hasMediaRecorder(): boolean {
  return typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

export function pickRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
  return RECORDER_MIME_PREFS.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

type SpeechCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function hasSpeechRecognition(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

/** BCP-47 speech recognition locale matching the family's dialects (Lebanese Arabic, Austrian German, English). */
export function speechLocaleFor(lang: Lang): string {
  if (lang === 'ar') return 'ar-LB';
  if (lang === 'de') return 'de-AT';
  return 'en-US';
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const AUDIO_EXT_MAP: Record<string, { contentType: string; ext: string }> = {
  webm: { contentType: 'audio/webm', ext: 'webm' },
  m4a: { contentType: 'audio/mp4', ext: 'm4a' },
  mp4: { contentType: 'audio/mp4', ext: 'm4a' },
  mp3: { contentType: 'audio/mpeg', ext: 'mp3' },
  ogg: { contentType: 'audio/ogg', ext: 'ogg' },
  oga: { contentType: 'audio/ogg', ext: 'ogg' },
  opus: { contentType: 'audio/ogg', ext: 'ogg' },
  wav: { contentType: 'audio/wav', ext: 'wav' },
  aac: { contentType: 'audio/aac', ext: 'aac' },
  flac: { contentType: 'audio/flac', ext: 'flac' },
  '3gp': { contentType: 'audio/3gpp', ext: '3gp' },
  '3gpp': { contentType: 'audio/3gpp', ext: '3gp' },
};

const AUDIO_MIME_MAP: Record<string, { contentType: string; ext: string }> = {
  'audio/webm': { contentType: 'audio/webm', ext: 'webm' },
  'audio/mp4': { contentType: 'audio/mp4', ext: 'm4a' },
  'audio/x-m4a': { contentType: 'audio/mp4', ext: 'm4a' },
  'audio/m4a': { contentType: 'audio/mp4', ext: 'm4a' },
  'audio/mpeg': { contentType: 'audio/mpeg', ext: 'mp3' },
  'audio/mp3': { contentType: 'audio/mpeg', ext: 'mp3' },
  'audio/ogg': { contentType: 'audio/ogg', ext: 'ogg' },
  'application/ogg': { contentType: 'audio/ogg', ext: 'ogg' },
  'audio/opus': { contentType: 'audio/ogg', ext: 'ogg' },
  'audio/wav': { contentType: 'audio/wav', ext: 'wav' },
  'audio/x-wav': { contentType: 'audio/wav', ext: 'wav' },
  'audio/aac': { contentType: 'audio/aac', ext: 'aac' },
  'audio/flac': { contentType: 'audio/flac', ext: 'flac' },
  'audio/3gpp': { contentType: 'audio/3gpp', ext: '3gp' },
};

/** Normalises a recorded blob or picked audio file (incl. WhatsApp voice notes) to a storage.rules-accepted MIME type. */
export function normalizeUploadAudioType(blob: Blob, fileName?: string): { contentType: string; ext: string } | null {
  const base = (blob.type || '').split(';')[0].trim().toLowerCase();
  if (AUDIO_MIME_MAP[base]) return AUDIO_MIME_MAP[base];
  const name = fileName ?? (blob as File).name ?? '';
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toLowerCase();
  if (ext && AUDIO_EXT_MAP[ext]) return AUDIO_EXT_MAP[ext];
  return null;
}
