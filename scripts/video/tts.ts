// Step 1 ("Voice first"): generate one WAV per scene using Gemini 3.8 Flash TTS
// (or realistic-pacing calibration audio with --mock-tts when GEMINI_API_KEY is absent locally),
// then measure exact durations via ffprobe so Playwright fits every shot to the spoken audio.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCENES, TTS_MODEL, TTS_VOICES, type VideoLang } from './script.ts';

export interface VoiceTrackMeta {
  lang: VideoLang;
  model: string;
  voiceName: string;
  mock: boolean;
  scenes: Record<
    string,
    {
      wav: string;
      audioSec: number;
      leadSec: number;
      tailSec: number;
      sceneSec: number;
    }
  >;
}

/** Wrap raw 16-bit mono PCM bytes in a standard 44-byte RIFF WAV header. */
function pcmToWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function probeDurationSec(file: string): number {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file],
    { encoding: 'utf8' },
  ).trim();
  const sec = Number.parseFloat(out);
  if (!Number.isFinite(sec) || sec <= 0) throw new Error(`Invalid ffprobe duration for ${file}: ${out}`);
  return sec;
}

async function synthesizeGeminiTts(text: string, lang: VideoLang, apiKey: string): Promise<Buffer> {
  const cfg = TTS_VOICES[lang];
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(TTS_MODEL)}:generateContent`;
  // Gemini 3.8 TTS treats parts[].text as a strictly verbatim transcript; delivery/accent instructions
  // MUST go in parts[].speechMetadata.style + speechConfig.languageCode so they are never read aloud.
  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text,
            speechMetadata: {
              style: cfg.style,
            },
          },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        ...(cfg.languageCode ? { languageCode: cfg.languageCode } : {}),
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: cfg.voiceName,
          },
        },
      },
    },
  };

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errText = await res.text();
        if (res.status !== 429 && res.status < 500) throw new Error(`Gemini TTS HTTP ${res.status}: ${errText}`);
        lastErr = new Error(`Gemini TTS HTTP ${res.status}: ${errText}`);
      } else {
        const json = (await res.json()) as {
          candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[];
        };
        const inline = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
        if (!inline?.data) throw new Error(`Gemini TTS returned no inline audio: ${JSON.stringify(json).slice(0, 400)}`);
        const raw = Buffer.from(inline.data, 'base64');
        const mime = (inline.mimeType ?? '').toLowerCase();
        // WAV responses already start with "RIFF"; raw L16 PCM needs a 44-byte WAV header.
        if (mime.includes('wav') || raw.subarray(0, 4).toString('ascii') === 'RIFF') return raw;
        const rateMatch = mime.match(/rate=(\d+)/);
        const rate = rateMatch ? Number.parseInt(rateMatch[1], 10) : 24000;
        return pcmToWav(raw, rate, 1, 16);
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Gemini TTS HTTP 4') && !e.message.startsWith('Gemini TTS HTTP 429')) throw e;
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** Trim leading/trailing near-silence gently so scene pacing feels crisp without cutting speech. */
function normalizeWav(inWav: string, outWav: string) {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-i',
      inWav,
      '-af',
      'silenceremove=start_periods=1:start_silence=0.08:start_threshold=-48dB,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-48dB,areverse,loudnorm=I=-16:TP=-1.5:LRA=11',
      '-ar',
      '48000',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      outWav,
    ],
    { stdio: 'inherit' },
  );
}

/** Generates quiet calibration WAV matching natural speaking duration when running without GEMINI_API_KEY. */
function generateMockWav(outWav: string, text: string, lang: VideoLang, targetSec: number) {
  const cps = lang === 'ar' ? 11.2 : 14.0;
  const est = Math.max(2.2, Math.min(targetSec - 0.8, text.length / cps));
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono`, '-t', est.toFixed(2), '-c:a', 'pcm_s16le', outWav],
    { stdio: 'inherit' },
  );
}

export async function generateVoiceTracks(
  lang: VideoLang,
  workDir: string,
  opts: { mock?: boolean; force?: boolean } = {},
): Promise<VoiceTrackMeta> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  const mock = !!opts.mock;
  if (!mock && !apiKey) {
    throw new Error(
      `GEMINI_API_KEY is required to synthesize ${TTS_MODEL} narration. Pass --mock-tts explicitly for silent local visual previews.`,
    );
  }
  if (mock) {
    console.log(`[video:tts] --mock-tts enabled — generating silent calibration tracks for local visual preview.`);
  }

  const audioDir = join(workDir, 'audio', lang);
  mkdirSync(audioDir, { recursive: true });

  const meta: VoiceTrackMeta = {
    lang,
    model: mock ? 'mock-calibration' : TTS_MODEL,
    voiceName: TTS_VOICES[lang].voiceName,
    mock,
    scenes: {},
  };

  for (const scene of SCENES) {
    const rawWav = join(audioDir, `${scene.id}.raw.wav`);
    const wav = join(audioDir, `${scene.id}.wav`);
    const text = scene.vo[lang];

    if (opts.force || !existsSync(wav)) {
      if (mock) {
        generateMockWav(wav, text, lang, scene.targetSec);
      } else {
        const maxExpectedSec = Math.max(scene.targetSec * 1.5, text.length / 5.5);
        const wordCount = text.trim().split(/\s+/).length;
        const minExpectedSec = wordCount >= 15 ? wordCount / (lang === 'en' ? 3.15 : 2.7) : 0;
        for (let take = 1; take <= 3; take++) {
          console.log(`[video:tts] ${lang}/${scene.id} → ${TTS_MODEL} (${TTS_VOICES[lang].voiceName}, take ${take})`);
          const bytes = await synthesizeGeminiTts(text, lang, apiKey);
          writeFileSync(rawWav, bytes);
          normalizeWav(rawWav, wav);
          const dur = probeDurationSec(wav);
          const tooLong = dur > maxExpectedSec;
          const tooFast = minExpectedSec > 0 && dur < minExpectedSec;
          if (!tooLong && !tooFast) break;
          const reason = tooLong
            ? `unusually long (${dur.toFixed(1)}s > ${maxExpectedSec.toFixed(1)}s)`
            : `rushed (${dur.toFixed(1)}s < ${minExpectedSec.toFixed(1)}s)`;
          if (take < 3) {
            console.warn(`[video:tts] ${lang}/${scene.id} take ${take} ${reason} — retrying`);
          } else {
            console.warn(`[video:tts] ${lang}/${scene.id} take 3 accepted despite ${reason}`);
          }
        }
      }
    }

    const audioSec = probeDurationSec(wav);
    // Fit the shot to the spoken audio — NEVER speed up the voice!
    const sceneSec = Math.max(scene.minSec, scene.leadSec + audioSec + scene.tailSec);
    meta.scenes[scene.id] = {
      wav,
      audioSec: Number(audioSec.toFixed(3)),
      leadSec: scene.leadSec,
      tailSec: scene.tailSec,
      sceneSec: Number(sceneSec.toFixed(3)),
    };
  }

  const totalSec = Object.values(meta.scenes).reduce((sum, s) => sum + s.sceneSec, 0);
  console.log(`[video:tts] ${lang}: total planned duration ${totalSec.toFixed(1)}s (${mock ? 'mock' : TTS_MODEL})`);
  writeFileSync(join(audioDir, 'durations.json'), JSON.stringify(meta, null, 2));
  return meta;
}
