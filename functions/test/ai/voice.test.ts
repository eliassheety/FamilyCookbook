import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_GEMINI_MODEL,
  extractGeminiTranscript,
  extractRecipe,
  normalizeAudioMediaType,
  transcribeAudioClips,
  VOICE_NO_KEY_MESSAGE,
} from '../../src/ai';
import { buildExtractUserText } from '../../src/ai/prompts';
import { deleteDraftAudio } from '../../src/drafts';
import { fakeClient, toolResponse } from './fakeClient';

const sampleToolOutput = {
  isRecipe: true,
  originalLanguage: 'ar',
  text: {
    original: {
      title: 'مجدرة',
      ingredients: [
        { amount: 2, unit: 'cup', name: 'عدس' },
        { amount: 1, unit: 'cup', name: 'رز' },
      ],
      steps: ['نسلق العدس', 'نزيد الرز والبصل المقلي'],
    },
    de: {
      title: 'Mjadra',
      ingredients: [
        { amount: 380, unit: 'g', name: 'Linsen', originalText: '2 Tassen' },
        { amount: 190, unit: 'g', name: 'Reis', originalText: '1 Tasse' },
      ],
      steps: ['Linsen kochen', 'Reis und Röstzwiebeln zugeben'],
    },
    en: {
      title: 'Mjadra',
      ingredients: [
        { amount: 380, unit: 'g', name: 'lentils', originalText: '2 cups' },
        { amount: 190, unit: 'g', name: 'rice', originalText: '1 cup' },
      ],
      steps: ['Boil the lentils', 'Add rice and fried onions'],
    },
  },
  servings: 4,
  prepMinutes: 15,
  cookMinutes: 35,
  totalMinutes: 50,
  labels: ['lebanese'],
  proposedLabels: [],
  source: { name: 'Mama' },
  flags: [],
  warnings: [],
};

describe('normalizeAudioMediaType', () => {
  it('handles browser MediaRecorder and WhatsApp MIME types', () => {
    expect(normalizeAudioMediaType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(normalizeAudioMediaType('audio/mp4; codecs=mp4a.40.2')).toBe('audio/mp4');
    expect(normalizeAudioMediaType('audio/x-m4a')).toBe('audio/mp4');
    expect(normalizeAudioMediaType('audio/opus')).toBe('audio/ogg');
    expect(normalizeAudioMediaType('audio/ogg')).toBe('audio/ogg');
    expect(normalizeAudioMediaType('audio/mpeg')).toBe('audio/mpeg');
    expect(normalizeAudioMediaType('application/octet-stream', 'uploads/u/d/0.opus')).toBe('audio/ogg');
    expect(normalizeAudioMediaType('', 'uploads/u/d/voice.m4a')).toBe('audio/mp4');
    expect(normalizeAudioMediaType('text/plain', 'note.txt')).toBeNull();
  });
});

describe('transcribeAudioClips', () => {
  it('throws clear setup error when GEMINI_API_KEY is missing or unset', async () => {
    const clip = { data: Buffer.from([1, 2, 3]), mediaType: 'audio/webm' };
    await expect(transcribeAudioClips([clip], { apiKey: '' })).rejects.toThrow(VOICE_NO_KEY_MESSAGE);
    await expect(transcribeAudioClips([clip], { apiKey: 'unset' })).rejects.toThrow(VOICE_NO_KEY_MESSAGE);
  });

  it('calls Gemini REST API with x-goog-api-key header and retries transient 429', async () => {
    let calls = 0;
    const seenUrls: string[] = [];
    const seenHeaders: Record<string, string>[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls++;
      seenUrls.push(String(url));
      seenHeaders.push((init?.headers as Record<string, string>) ?? {});
      if (calls === 1) {
        return new Response('rate limited', { status: 429 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'يعني حطّي كبايتين عدس… لا لا كباية ونص' }] } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const res = await transcribeAudioClips(
      [
        { data: Buffer.from('fake-opus-1'), mediaType: 'audio/webm;codecs=opus' },
        { data: Buffer.from('fake-opus-2'), mediaType: 'audio/ogg' },
      ],
      { apiKey: 'test-gemini-key', spokenLang: 'ar', fetchImpl, sleep: async () => undefined },
    );

    expect(calls).toBe(2);
    expect(seenUrls[0]).toContain(DEFAULT_GEMINI_MODEL);
    expect(seenUrls[0]).toContain('gemini-3.8-flash');
    expect(seenUrls[0]).not.toContain('test-gemini-key');
    expect(seenHeaders[0]['x-goog-api-key']).toBe('test-gemini-key');
    expect(res.transcript).toBe('يعني حطّي كبايتين عدس… لا لا كباية ونص');
    expect(res.warnings).toEqual([]);
  });

  it('surfaces a clear admin-facing error on HTTP 404 model-not-found without retrying', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls++;
      return new Response(JSON.stringify({ error: { message: 'Model not found' } }), { status: 404 });
    }) as unknown as typeof fetch;

    await expect(
      transcribeAudioClips([{ data: Buffer.from([1, 2]), mediaType: 'audio/webm' }], {
        apiKey: 'k',
        model: 'gemini-old-model',
        fetchImpl,
        sleep: async () => undefined,
      }),
    ).rejects.toThrow(/gemini-old-model.*HTTP 404.*GEMINI_MODEL/);
    expect(calls).toBe(1);
  });

  it('surfaces a clear billing error on HTTP 402 without retrying', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls++;
      return new Response(JSON.stringify({ error: { message: 'credits depleted' } }), { status: 402 });
    }) as unknown as typeof fetch;

    await expect(
      transcribeAudioClips([{ data: Buffer.from([1, 2]), mediaType: 'audio/webm' }], {
        apiKey: 'k',
        fetchImpl,
        sleep: async () => undefined,
      }),
    ).rejects.toThrow(/HTTP 402.*AI Studio/);
    expect(calls).toBe(1);
  });

  it('omits deprecated temperature on 3.8-flash and parses audioTranscription parts / skips thought parts', async () => {
    let capturedBody = '';
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'internal reasoning', thought: true },
                  { text: 'كبايتين عدس' },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const res = await transcribeAudioClips([{ data: Buffer.from([1, 2]), mediaType: 'audio/webm' }], {
      apiKey: 'k',
      model: 'gemini-3.8-flash',
      fetchImpl,
    });
    const parsed = JSON.parse(capturedBody) as { generationConfig?: Record<string, unknown> };
    expect(parsed.generationConfig).toEqual({ thinkingConfig: { thinkingLevel: 'low' } });
    expect(res.transcript).toBe('كبايتين عدس');
    expect(
      extractGeminiTranscript({
        candidates: [{ content: { parts: [{ audioTranscription: { transcript: 'حطي بصل' } }] } }],
      }),
    ).toBe('حطي بصل');
  });
});

describe('deleteDraftAudio', () => {
  it('deletes only valid owner-scoped audio paths and skips unsafe or foreign paths', async () => {
    const deleted: string[] = [];
    const removed = await deleteDraftAudio(
      'alice',
      ['uploads/alice/d1/audio-0.webm', 'uploads/bob/d1/audio-0.webm', 'uploads/alice/../bob/x.webm', 'recipes/r1/main.jpg', 42],
      async (p) => {
        deleted.push(p);
      },
    );
    expect(removed).toBe(1);
    expect(deleted).toEqual(['uploads/alice/d1/audio-0.webm']);
  });
});

describe('extractRecipe with voice audio & spoken dictation', () => {
  it('transcribes audioPaths, sends <spoken_transcript> to Claude, and preserves transcript on result', async () => {
    const client = fakeClient([toolResponse('save_recipe', sampleToolOutput)]);
    const loaded: string[] = [];
    const res = await extractRecipe(
      { audioPaths: ['uploads/u1/d1/0.webm'], spoken: true, spokenLang: 'ar', sourceName: 'Mama' },
      {
        client,
        labels: [{ id: 'lebanese', category: 'cuisine', names: { de: 'Libanesisch', en: 'Lebanese', ar: 'لبناني' } }],
        dialect: 'lebanese',
        loadImage: async () => {
          throw new Error('should not load images');
        },
        loadAudio: async (p) => {
          loaded.push(p);
          return { data: Buffer.from('audio-bytes'), mediaType: 'audio/webm' };
        },
        transcribeAudio: async () => ({ transcript: 'أمم لحظة سكّر الباب… حطّي كبايتين عدس وكباية رز' }),
      },
    );

    expect(loaded).toEqual(['uploads/u1/d1/0.webm']);
    expect(res.isRecipe).toBe(true);
    expect(res.source.type).toBe('manual');
    expect(res.source.name).toBe('Mama');
    expect(res.transcript).toBe('أمم لحظة سكّر الباب… حطّي كبايتين عدس وكباية رز');

    const sentContent = (client.calls[0].messages as { content: { text?: string }[] }[])[0].content;
    const textPart = sentContent.find((b) => typeof b.text === 'string')?.text ?? '';
    expect(textPart).toContain('<spoken_transcript lang="ar">');
    expect(textPart).toContain('distill out tangents/stammers');
  });

  it('supports live browser dictation (spoken text without audioPaths)', async () => {
    const client = fakeClient([toolResponse('save_recipe', sampleToolOutput)]);
    const res = await extractRecipe(
      { text: 'حطي عدس ورز وبصل', spoken: true, spokenLang: 'ar' },
      {
        client,
        labels: [],
        dialect: 'lebanese',
        loadImage: async () => {
          throw new Error('unused');
        },
      },
    );
    expect(res.isRecipe).toBe(true);
    expect(res.source.type).toBe('manual');
    expect(res.transcript).toBeUndefined();
    const prompt = buildExtractUserText({ sharedText: 'حطي عدس ورز', spoken: true, spokenLang: 'ar' });
    expect(prompt).toContain('<spoken_transcript lang="ar">');
  });

  it('returns isRecipe=false cleanly when recording contains no intelligible speech', async () => {
    const client = fakeClient([]);
    const res = await extractRecipe(
      { audioPaths: ['uploads/u1/d1/0.webm'], spoken: true },
      {
        client,
        labels: [],
        dialect: 'lebanese',
        loadImage: async () => {
          throw new Error('unused');
        },
        loadAudio: async () => ({ data: Buffer.from('silence'), mediaType: 'audio/webm' }),
        transcribeAudio: async () => ({ transcript: '   ' }),
      },
    );
    expect(res.isRecipe).toBe(false);
    expect(client.calls).toHaveLength(0);
    expect(res.warnings.join(' ')).toContain('No clear speech');
  });
});
