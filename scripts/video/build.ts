// One-command entrypoint: npm run video -- --lang en|ar [--mock-tts] [--skip-build] [--force-tts]
// Produces:
//   scripts/video/.work/out/family-cookbook-75s-<lang>.mp4  (gitignored; upload to release guide-v1)
//   scripts/video/subtitles-<lang>.srt                      (committed)
//   scripts/video/.work/frames/<lang>/sample-*.png          (3 sample frames for review)
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeVideo } from './compose.ts';
import { recordLanguage, startEmulatorEnv } from './record.ts';
import type { VideoLang } from './script.ts';
import { generateVoiceTracks } from './tts.ts';

const DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = join(DIR, '.work');

function parseArgs(argv: string[]) {
  let langArg = 'both';
  let mockTts = false;
  let skipBuild = false;
  let forceTts = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--lang' && argv[i + 1]) langArg = argv[++i];
    else if (a.startsWith('--lang=')) langArg = a.slice(7);
    else if (a === '--mock-tts') mockTts = true;
    else if (a === '--skip-build') skipBuild = true;
    else if (a === '--force-tts') forceTts = true;
  }
  const langs: VideoLang[] = langArg === 'en' ? ['en'] : langArg === 'ar' ? ['ar'] : ['en', 'ar'];
  return { langs, mockTts, skipBuild, forceTts };
}

async function main() {
  const { langs, mockTts, skipBuild, forceTts } = parseArgs(process.argv.slice(2));
  mkdirSync(WORK_DIR, { recursive: true });

  // 1. Voice first: generate/measure TTS durations before recording so every shot fits the narration.
  const voiceByLang = new Map<VideoLang, Awaited<ReturnType<typeof generateVoiceTracks>>>();
  for (const lang of langs) {
    voiceByLang.set(lang, await generateVoiceTracks(lang, WORK_DIR, { mock: mockTts, force: forceTts }));
  }
  // Defense-in-depth: drop TTS API key before launching emulators, Vite, static server, or Chromium.
  delete process.env.GEMINI_API_KEY;

  // 2. Start local Firebase emulators + production emulator build once for all requested languages.
  const env = await startEmulatorEnv(skipBuild);
  const onSignal = () => {
    env.cleanup();
    process.exit(130);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  try {
    for (const lang of langs) {
      const voiceMeta = voiceByLang.get(lang)!;
      const manifest = await recordLanguage(lang, voiceMeta, WORK_DIR);
      const result = await composeVideo(lang, voiceMeta, manifest, WORK_DIR);
      console.log(`\nDone (${lang}):`);
      console.log(`  MP4:    ${result.mp4Path} (${result.durationSec.toFixed(1)}s, ${result.sizeMB.toFixed(2)} MB)`);
      console.log(`  SRT:    ${result.srtPath}`);
      console.log(`  Frames: ${result.sampleFrames.join(', ')}`);
    }
  } finally {
    env.cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
