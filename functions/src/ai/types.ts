// Internal types of the AI module. Public contract types live in shared/types.ts.
import type { Label, Lang } from '@shared/types';

/** Minimal structural view of a Messages API response (what we read from it). */
export interface AiContentBlock {
  type: string;
  [k: string]: unknown;
}
export interface AiUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}
export interface AiMessageResponse {
  content: AiContentBlock[];
  stop_reason?: string | null;
  usage?: AiUsage;
  model?: string;
}

/**
 * Minimal client interface — the real `Anthropic` SDK instance satisfies it
 * (see createAnthropicClient), tests pass a fake.
 */
export interface AiClient {
  messages: {
    create(params: Record<string, unknown>): Promise<AiMessageResponse>;
  };
}

export interface UsageInfo {
  op: 'extract' | 'translateRecipe' | 'translateComment' | 'assignLabels' | 'estimateNutrition';
  model: string;
  usage?: AiUsage;
  attempts: number;
}

/** Options shared by all AI functions. Everything is optional; env vars are the fallback. */
export interface AiOptions {
  /** Injected client (tests / reuse). If absent, one is created from apiKey or process.env.ANTHROPIC_API_KEY. */
  client?: AiClient;
  apiKey?: string;
  /** Main model; default process.env.AI_MODEL || 'claude-sonnet-5-5'. */
  model?: string;
  /** Fast/cheap model; default process.env.AI_MODEL_FAST || 'claude-haiku-5-5'. */
  modelFast?: string;
  /** Mark the long static system prompt with cache_control (default true). */
  promptCache?: boolean;
  /** Called after every model call — use for cost logging. */
  onUsage?: (u: UsageInfo) => void;
  /** Injectable sleep for retry backoff (tests). */
  sleep?: (ms: number) => Promise<void>;
}

export type LabelWithId = Label & { id: string };
/** Labels passed in may be full Firestore docs or the seed shape (no status = active). */
export type LabelLike = Pick<Label, 'category' | 'names'> & { id: string; status?: Label['status'] };

export interface AudioClip {
  data: Buffer;
  mediaType: string;
  path?: string;
}

export interface ExtractContext extends AiOptions {
  labels: LabelLike[];
  dialect: 'lebanese';
  loadImage: (path: string) => Promise<{ data: Buffer; mediaType: string }>;
  /** Loads an uploaded PDF document from Storage (draft owner's uploads folder only). */
  loadPdf?: (path: string) => Promise<{ data: Buffer; mediaType: string }>;
  /** Loads an uploaded audio clip from Storage (draft owner's uploads folder only). */
  loadAudio?: (path: string) => Promise<{ data: Buffer; mediaType: string }>;
  /** Transcribes audio clips into text (defaults to Gemini Flash in production; injectable in tests). */
  transcribeAudio?: (clips: AudioClip[], opts?: { spokenLang?: Lang }) => Promise<{ transcript: string; warnings?: string[] }>;
  fetchUrl?: (url: string) => Promise<{ html: string; finalUrl: string }>;
  /**
   * Normalises a loaded photo before it is sent (any format incl. HEIC → JPEG within `maxB64` bytes of base64).
   * Production passes lib/aiImage.normalizeImage; without it photos are sent as loaded (tests).
   */
  prepareImage?: (data: Buffer, maxB64: number) => Promise<{ data: Buffer; mediaType: string }>;
}
