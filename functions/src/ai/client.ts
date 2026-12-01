import Anthropic from '@anthropic-ai/sdk';
import type { AiClient, AiMessageResponse, AiOptions, UsageInfo } from './types';

export const DEFAULT_MODEL = 'claude-sonnet-5-5';
export const DEFAULT_MODEL_FAST = 'claude-haiku-5-5';

export function mainModel(o?: AiOptions): string {
  return o?.model || process.env.AI_MODEL || DEFAULT_MODEL;
}
export function fastModel(o?: AiOptions): string {
  return o?.modelFast || process.env.AI_MODEL_FAST || DEFAULT_MODEL_FAST;
}

/** Create a real SDK client. SDK-internal retries are disabled; callModel retries itself. */
export function createAnthropicClient(apiKey: string, opts: { timeoutMs?: number } = {}): AiClient {
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY missing');
  const sdk = new Anthropic({ apiKey, maxRetries: 0, timeout: opts.timeoutMs ?? 180_000 });
  return sdk as unknown as AiClient;
}

let cached: { key: string; client: AiClient } | undefined;
export function resolveClient(o?: AiOptions): AiClient {
  if (o?.client) return o.client;
  const key = o?.apiKey || process.env.ANTHROPIC_API_KEY || '';
  if (cached && cached.key === key) return cached.client;
  const client = createAnthropicClient(key);
  cached = { key, client };
  return client;
}

const sleepDefault = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function isRetryable(err: unknown): boolean {
  const e = err as { status?: number; name?: string; code?: string } | undefined;
  if (!e) return false;
  if (typeof e.status === 'number') return e.status === 429 || e.status === 529 || (e.status >= 500 && e.status <= 599);
  // Connection errors / timeouts from the SDK or fetch have no status.
  const n = `${e.name ?? ''} ${e.code ?? ''}`;
  return /APIConnection|Timeout|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed/i.test(n);
}

function retryAfterMs(err: unknown): number | undefined {
  const h = (err as { headers?: Headers | Record<string, string> } | undefined)?.headers;
  if (!h) return undefined;
  const v = typeof (h as Headers).get === 'function' ? (h as Headers).get('retry-after') : (h as Record<string, string>)['retry-after'];
  const s = v ? Number(v) : NaN;
  return Number.isFinite(s) && s >= 0 ? Math.min(s * 1000, 20_000) : undefined;
}

export const MAX_RETRIES = 2;

/** Models that rejected a forced tool_choice ("tool"/"any") — we then use "auto" + an explicit instruction. */
const noForcedToolChoice = new Set<string>();

function isForcedToolChoiceError(err: unknown): boolean {
  const e = err as { status?: number; message?: string; error?: unknown } | undefined;
  if (!e || e.status !== 400) return false;
  const msg = `${e.message ?? ''} ${JSON.stringify(e.error ?? '')}`;
  // Any 400 about tool_choice ("not supported", "not allowed", "cannot be used with thinking", …) → retry with "auto".
  return /tool_choice/i.test(msg);
}

/** Rewrites a forced tool_choice into "auto" and appends an instruction to call that tool. */
export function relaxToolChoice(params: Record<string, unknown>): Record<string, unknown> {
  const tc = params.tool_choice as { type?: string; name?: string } | undefined;
  if (!tc || (tc.type !== 'tool' && tc.type !== 'any')) return params;
  const tools = (params.tools as { name: string }[] | undefined) ?? [];
  const name = tc.type === 'tool' ? tc.name : tools[0]?.name;
  const nudge = `Answer ONLY by calling the tool "${name}" exactly once with the complete result. Do not reply with plain text.`;
  const messages = [...((params.messages as { role: string; content: unknown }[]) ?? [])];
  const last = messages[messages.length - 1];
  if (last && last.role === 'user') {
    const content = Array.isArray(last.content) ? [...last.content] : [{ type: 'text', text: String(last.content ?? '') }];
    content.push({ type: 'text', text: nudge });
    messages[messages.length - 1] = { ...last, content };
  }
  return { ...params, tool_choice: { type: 'auto' }, messages };
}

/** One Messages API call with max 2 retries (exponential backoff, honours retry-after) on 429/5xx/connection errors. */
export async function callModel(
  client: AiClient,
  params: Record<string, unknown>,
  o: AiOptions | undefined,
  op: UsageInfo['op'],
): Promise<AiMessageResponse> {
  const sleep = o?.sleep ?? sleepDefault;
  const model = String(params.model);
  if (noForcedToolChoice.has(model)) params = relaxToolChoice(params);
  let attempt = 0;
  for (;;) {
    attempt++;
    try {
      const res = await client.messages.create(params);
      o?.onUsage?.({ op, model, usage: res.usage, attempts: attempt });
      return res;
    } catch (err) {
      if (isForcedToolChoiceError(err) && !noForcedToolChoice.has(model)) {
        noForcedToolChoice.add(model);
        params = relaxToolChoice(params);
        continue;
      }
      if (attempt > MAX_RETRIES || !isRetryable(err)) throw err;
      const base = 1000 * 3 ** (attempt - 1); // 1s, 3s
      await sleep(retryAfterMs(err) ?? base + Math.floor(Math.random() * 300));
    }
  }
}

/** The model answered without the tool call we asked for (and without usable JSON in its text). */
export class MissingToolOutputError extends Error {
  constructor(tool: string, stopReason: string | null | undefined) {
    super(`The AI answered without the expected result (${tool}, stop_reason ${stopReason ?? '?'}) — please try again.`);
    this.name = 'MissingToolOutputError';
  }
}

/** Candidate JSON objects in model text: ```json fenced blocks first, then every balanced {...} (string-aware). */
export function jsonCandidates(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/```(?:json|JSON)?\s*\n?([\s\S]*?)```/g)) if (m[1].trim().startsWith('{')) out.push(m[1].trim());
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') continue;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        out.push(text.slice(i, j + 1));
        i = j; // continue after this top-level object
        break;
      }
    }
  }
  return out;
}

/** First JSON object in model text that parses (see jsonCandidates), else undefined. */
export function parseJsonFromText(text: string): Record<string, unknown> | undefined {
  for (const c of jsonCandidates(text)) {
    try {
      const v = JSON.parse(c);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* next candidate */
    }
  }
  return undefined;
}

/** Returns the input of the first tool_use block with the given name (or JSON from the text answer, or undefined). */
export function toolInput(res: AiMessageResponse, name: string): unknown {
  const block = res.content.find((b) => b.type === 'tool_use' && b.name === name);
  if (block) return block.input;
  const text = res.content.filter((b) => b.type === 'text').map((b) => String(b.text ?? '')).join('\n');
  return parseJsonFromText(text);
}

/** Like toolInput, but a missing result is an error (→ draft "failed" with "Try again"), never "no recipe". */
export function requireToolInput(res: AiMessageResponse, name: string): unknown {
  const v = toolInput(res, name);
  if (v === undefined) throw new MissingToolOutputError(name, res.stop_reason);
  return v;
}

/** System prompt as blocks; the long static part gets cache_control when enabled. */
export function systemBlocks(staticPrompt: string, dynamic: string | undefined, o?: AiOptions) {
  const cache = o?.promptCache !== false;
  const blocks: Record<string, unknown>[] = [
    { type: 'text', text: staticPrompt, ...(cache && !dynamic ? { cache_control: { type: 'ephemeral' } } : {}) },
  ];
  // Cache breakpoint after the (rarely changing) label list, so tools + static prompt + labels are one cached prefix.
  if (dynamic) blocks.push({ type: 'text', text: dynamic, ...(cache ? { cache_control: { type: 'ephemeral' } } : {}) });
  return blocks;
}
