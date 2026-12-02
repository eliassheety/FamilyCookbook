#!/usr/bin/env node
// Standalone live smoke test & model comparison for Gemini audio transcription.
// Usage:
//   GEMINI_API_KEY=... node functions/scripts/smoke-voice.mjs --ar /tmp/ar.mp3 --de /tmp/de.mp3 [--models gemini-3.8-flash,gemini-3.5-transcribe]
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';

const args = process.argv.slice(2);
const flag = (k) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};

const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
if (!apiKey || apiKey === 'unset') {
  console.error('Missing GEMINI_API_KEY in environment.');
  process.exit(1);
}

const samples = [
  flag('--ar') && { label: 'Lebanese Arabic', lang: 'ar', path: flag('--ar') },
  flag('--de') && { label: 'Austrian German', lang: 'de', path: flag('--de') },
].filter(Boolean);

if (!samples.length) {
  console.error('Provide at least one sample via --ar <file> and/or --de <file>.');
  process.exit(1);
}

const models = (flag('--models') ?? 'gemini-3.8-flash,gemini-3.5-transcribe')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const EXT_MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
};

function buildPrompt(lang) {
  const hint =
    lang === 'ar'
      ? 'Expected main language: Lebanese Arabic (possibly mixed with German, English or French words).'
      : 'Expected main language: German / Austrian German (possibly mixed with Lebanese Arabic or English words).';
  return [
    'Transcribe this voice recording of a family member explaining a recipe aloud for a private family cookbook.',
    hint,
    'Rules:',
    '- Transcribe accurately in the speaker’s own language(s). Keep Arabic in natural Arabic script using the speaker’s Lebanese everyday words (e.g. بندورة، بطاطا، بقدونس، كزبرة، كاسة، ملعقة، نص، ربع) — do NOT rewrite into formal Arabic and do NOT translate.',
    '- Keep meaningful self-corrections clear in the transcript.',
    '- Output ONLY the plain transcript text.',
  ].join('\n');
}

async function runOne(model, sample) {
  const data = readFileSync(sample.path);
  const mimeType = EXT_MIME[extname(sample.path).toLowerCase()] ?? 'audio/mpeg';
  const dedicated = /transcribe/i.test(model);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          { inline_data: { mime_type: mimeType, data: data.toString('base64') } },
          ...(dedicated ? [] : [{ text: buildPrompt(sample.lang) }]),
        ],
      },
    ],
    ...(dedicated ? {} : { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } }),
  };

  const t0 = Date.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(payload),
  });
  const ms = Date.now() - t0;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, status: res.status, ms, error: json.error?.message || res.statusText };
  }
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((p) => !p.thought)
    .map((p) => p.audioTranscription?.transcript ?? p.audioTranscription?.text ?? p.text ?? '')
    .join('')
    .trim();
  return { ok: true, status: res.status, ms, text, finishReason: json.candidates?.[0]?.finishReason };
}

let primaryOk = true;
for (const sample of samples) {
  console.log(`\n=== ${sample.label} (${sample.path}) ===`);
  for (const model of models) {
    const r = await runOne(model, sample);
    if (r.ok) {
      console.log(`[${model}] HTTP ${r.status} (${r.ms} ms, finish=${r.finishReason}):\n  ${r.text || '<EMPTY>'}`);
      if (model === 'gemini-3.8-flash' && !r.text) primaryOk = false;
    } else {
      console.log(`[${model}] FAILED HTTP ${r.status} (${r.ms} ms): ${r.error}`);
      if (model === 'gemini-3.8-flash') primaryOk = false;
    }
  }
}

if (!primaryOk) process.exit(1);
