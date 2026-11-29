import type { AiClient, AiMessageResponse } from '../../src/ai/types';

export interface FakeClient extends AiClient {
  calls: Record<string, unknown>[];
}

/** Fake Anthropic client: returns queued responses (or throws queued errors) in order. */
export function fakeClient(responses: Array<AiMessageResponse | Error | ((p: Record<string, unknown>) => AiMessageResponse)>): FakeClient {
  const calls: Record<string, unknown>[] = [];
  let i = 0;
  return {
    calls,
    messages: {
      async create(params) {
        calls.push(params);
        const r = responses[Math.min(i++, responses.length - 1)];
        if (r instanceof Error) throw r;
        return typeof r === 'function' ? r(params) : r;
      },
    },
  };
}

export function toolResponse(name: string, input: unknown, stop_reason = 'tool_use'): AiMessageResponse {
  return { content: [{ type: 'tool_use', id: 'tu_1', name, input }], stop_reason, usage: { input_tokens: 10, output_tokens: 10 } };
}

export function apiError(status: number): Error {
  return Object.assign(new Error(`status ${status}`), { status });
}
