import { describe, expect, it } from 'vitest';
import { callModel, relaxToolChoice } from '../../src/ai/client';

describe('forced tool_choice fallback', () => {
  it('retries with auto + instruction when the model rejects forced tool_choice', async () => {
    const seen: Record<string, unknown>[] = [];
    const client = {
      messages: {
        create: async (p: Record<string, unknown>) => {
          seen.push(p);
          if ((p.tool_choice as { type: string }).type === 'tool') {
            throw Object.assign(new Error('400 tool_choice: type "tool" and "any" are not supported for this model.'), { status: 400 });
          }
          return { content: [{ type: 'tool_use', name: 'save', input: { ok: true } }], stop_reason: 'tool_use', usage: {} };
        },
      },
    };
    const params = {
      model: 'test-model-x',
      tools: [{ name: 'save' }],
      tool_choice: { type: 'tool', name: 'save' },
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    };
    const res = await callModel(client as never, params, { sleep: async () => {} }, 'extract');
    expect(res.content[0]).toMatchObject({ name: 'save' });
    expect(seen).toHaveLength(2);
    expect(seen[1].tool_choice).toEqual({ type: 'auto' });
    const last = (seen[1].messages as { content: { text: string }[] }[])[0].content.at(-1)!;
    expect(last.text).toContain('"save"');
    // Second call with same model goes straight to auto.
    await callModel(client as never, params, { sleep: async () => {} }, 'extract');
    expect(seen).toHaveLength(3);
    expect(seen[2].tool_choice).toEqual({ type: 'auto' });
  });

  it('leaves auto tool_choice untouched', () => {
    const p = { tool_choice: { type: 'auto' }, messages: [] };
    expect(relaxToolChoice(p)).toBe(p);
  });
});
