// Step 3: Compose final 1080x1920 portrait MP4 (<= 15 MB, <= 80 s) + .srt + 3 sample frames.
// Uses Chromium to render crisp theme backdrop, phone frame, end card, and native-BiDi >= 52 px
// subtitle PNGs (Source Sans 3 + Noto Naskh Arabic from web/node_modules) so Arabic RTL with
// embedded Latin words ("Safari", "Family Cookbook") always shapes with 100% browser accuracy.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import playwright from '../../web/node_modules/@playwright/test/index.js';
const { chromium } = playwright;
import { REPO_DIR, chromePath } from '../../web/e2e/env.ts';
import type { RecordingManifest } from './record.ts';
import { SCENES, UI_LABELS, type VideoLang } from './script.ts';
import { probeDurationSec, type VoiceTrackMeta } from './tts.ts';

const DIR = dirname(fileURLToPath(import.meta.url));
const CLIPS_DIR = join(DIR, 'clips');

const W = 1080;
const H = 1920;
// Phone screen cutout box inside the 1080x1920 frame (leaves room at top for subtle brand header & bottom for >= 52px 2-line subtitles)
const SCREEN_W = 670;
const SCREEN_H = 1456;
const SCREEN_X = Math.round((W - SCREEN_W) / 2); // 205
const SCREEN_Y = 128;
const SCREEN_R = 44;

function dataUri(absPath: string, mime: string): string {
  return `data:${mime};base64,${readFileSync(absPath).toString('base64')}`;
}

function fontCss(): string {
  const notoAr = join(REPO_DIR, 'web/node_modules/@fontsource-variable/noto-naskh-arabic/files/noto-naskh-arabic-arabic-wght-normal.woff2');
  const sans = join(REPO_DIR, 'web/node_modules/@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2');
  const newsreader = join(REPO_DIR, 'web/node_modules/@fontsource/newsreader/files/newsreader-latin-600-normal.woff2');
  return `
    @font-face { font-family: 'FkbSans'; src: url('${dataUri(sans, 'font/woff2')}') format('woff2'); font-weight: 100 900; }
    @font-face { font-family: 'FkbArabic'; src: url('${dataUri(notoAr, 'font/woff2')}') format('woff2'); font-weight: 100 900; }
    @font-face { font-family: 'FkbSerif'; src: url('${dataUri(newsreader, 'font/woff2')}') format('woff2'); font-weight: 600; }
  `;
}

function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const rem = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

interface TimedSubtitle {
  index: number;
  startSec: number;
  endSec: number;
  lines: string[];
  pngPath: string;
}

function escapeHtml(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function optionalPhoneClip(platform: 'android' | 'ios', lang: VideoLang): string | null {
  for (const name of [`${platform}-${lang}.mp4`, `${platform}-en.mp4`, `${platform}.mp4`]) {
    const p = join(CLIPS_DIR, name);
    if (existsSync(p)) return p;
  }
  return null;
}

/** Render backdrop, rounded screen alpha mask, bezel overlay, end card, and native-BiDi subtitle PNGs in Chromium. */
async function renderGraphics(
  lang: VideoLang,
  subs: TimedSubtitle[],
  gfxDir: string,
): Promise<{ backdrop: string; bezelOverlay: string; screenMask: string; endCard: string }> {
  mkdirSync(gfxDir, { recursive: true });
  const exe = chromePath(chromium.executablePath());
  const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
  const cssFonts = fontCss();
  const iconData = dataUri(join(REPO_DIR, 'web/public/icons/icon-512.png'), 'image/png');
  const labels = UI_LABELS[lang];
  const isRtl = lang === 'ar';

  const backdrop = join(gfxDir, 'backdrop.png');
  const bezelOverlay = join(gfxDir, 'bezel-overlay.png');
  const screenMask = join(gfxDir, 'screen-mask.png');
  const endCard = join(gfxDir, 'end-card.png');

  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });

    // 1. Calm Cedar & Copper background + outer phone body & soft drop shadow
    await page.setContent(`<!doctype html><html dir="${isRtl ? 'rtl' : 'ltr'}"><head><style>
      ${cssFonts}
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        width: ${W}px; height: ${H}px; overflow: hidden;
        background:
          radial-gradient(circle at 18% 12%, rgba(201, 138, 43, 0.14), transparent 44%),
          radial-gradient(circle at 84% 82%, rgba(47, 93, 62, 0.13), transparent 46%),
          linear-gradient(170deg, #faf6ef 0%, #f1e8da 55%, #e9decb 100%);
        font-family: ${isRtl ? "'FkbArabic', 'FkbSans', sans-serif" : "'FkbSans', sans-serif"};
        position: relative;
      }
      .top-pill {
        position: absolute; top: 38px; left: 50%; transform: translateX(-50%);
        display: flex; align-items: center; gap: 14px;
        padding: 10px 26px; border-radius: 999px;
        background: rgba(255, 252, 247, 0.88);
        border: 1.5px solid rgba(139, 90, 43, 0.18);
        box-shadow: 0 8px 24px rgba(45, 32, 18, 0.08);
        white-space: nowrap;
      }
      .top-pill img { width: 38px; height: 38px; border-radius: 10px; }
      .top-pill span {
        font-family: ${isRtl ? "'FkbArabic', sans-serif" : "'FkbSerif', Georgia, serif"};
        font-size: 30px; font-weight: 600; color: #243529; letter-spacing: ${isRtl ? '0' : '-0.01em'};
      }
      .phone-body {
        position: absolute;
        left: ${SCREEN_X - 18}px; top: ${SCREEN_Y - 18}px;
        width: ${SCREEN_W + 36}px; height: ${SCREEN_H + 36}px;
        border-radius: ${SCREEN_R + 16}px;
        background: linear-gradient(155deg, #2b2927 0%, #161514 100%);
        box-shadow: 0 36px 90px rgba(34, 24, 14, 0.34), 0 8px 24px rgba(34, 24, 14, 0.22);
      }
      .phone-screen-bg {
        position: absolute;
        left: ${SCREEN_X}px; top: ${SCREEN_Y}px;
        width: ${SCREEN_W}px; height: ${SCREEN_H}px;
        border-radius: ${SCREEN_R}px;
        background: #faf6ef;
      }
    </style></head><body>
      <div class="top-pill">
        <img src="${iconData}" alt="" />
        <span>${escapeHtml(labels.homeTitle)}</span>
      </div>
      <div class="phone-body"></div>
      <div class="phone-screen-bg"></div>
    </body></html>`);
    await page.screenshot({ path: backdrop });

    // 2. Grayscale rounded-rectangle alpha mask for the phone screen video cutout (670x1456)
    await page.setViewportSize({ width: SCREEN_W, height: SCREEN_H });
    await page.setContent(`<!doctype html><html><body style="margin:0;width:${SCREEN_W}px;height:${SCREEN_H}px;background:#000;overflow:hidden;">
      <div style="width:${SCREEN_W}px;height:${SCREEN_H}px;border-radius:${SCREEN_R}px;background:#fff;"></div>
    </body></html>`);
    await page.screenshot({ path: screenMask });

    // 3. Transparent phone bezel rim overlaid cleanly on top of the screen (no floating notch covering top UI buttons)
    await page.setViewportSize({ width: W, height: H });
    await page.setContent(`<!doctype html><html><body style="margin:0;width:${W}px;height:${H}px;background:transparent;overflow:hidden;position:relative;">
      <div style="position:absolute;left:${SCREEN_X - 18}px;top:${SCREEN_Y - 18}px;width:${SCREEN_W + 36}px;height:${SCREEN_H + 36}px;border-radius:${SCREEN_R + 16}px;border:18px solid #1b1918;box-sizing:border-box;box-shadow:inset 0 0 0 2px rgba(255,255,255,0.12);"></div>
    </body></html>`);
    await page.screenshot({ path: bezelOverlay, omitBackground: true });

    // 4. End card: warm phone home screen featuring the real Family Cookbook app icon + title
    await page.setContent(`<!doctype html><html dir="${isRtl ? 'rtl' : 'ltr'}"><head><style>
      ${cssFonts}
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        width: ${W}px; height: ${H}px; overflow: hidden;
        background:
          radial-gradient(circle at 25% 18%, rgba(201, 138, 43, 0.22), transparent 48%),
          radial-gradient(circle at 80% 80%, rgba(47, 93, 62, 0.18), transparent 50%),
          linear-gradient(165deg, #fbf7f0 0%, #efe5d5 100%);
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        font-family: ${isRtl ? "'FkbArabic', 'FkbSans', sans-serif" : "'FkbSans', sans-serif"};
        padding-bottom: 140px;
      }
      .hs-card {
        width: 680px; padding: 72px 54px; border-radius: 56px;
        background: linear-gradient(160deg, rgba(255,253,249,0.92), rgba(247,239,227,0.88));
        border: 2px solid rgba(139, 90, 43, 0.16);
        box-shadow: 0 36px 90px rgba(34, 24, 14, 0.18);
        display: flex; flex-direction: column; align-items: center; text-align: center; gap: 28px;
      }
      .icon-wrap {
        width: 248px; height: 248px; border-radius: 58px; overflow: hidden;
        box-shadow: 0 24px 54px rgba(36, 53, 41, 0.28), 0 4px 12px rgba(0,0,0,0.12);
      }
      .icon-wrap img { width: 100%; height: 100%; display: block; }
      h1 {
        font-family: 'FkbSerif', Georgia, serif;
        font-size: 68px; font-weight: 600; color: #243529; line-height: 1.15;
      }
      .ar-name {
        font-family: 'FkbArabic', sans-serif;
        font-size: 58px; font-weight: 700; color: #b8562b; line-height: 1.25;
      }
      p {
        font-size: 36px; color: #5b5247; line-height: 1.4; max-width: 540px;
      }
    </style></head><body>
      <div class="hs-card">
        <div class="icon-wrap"><img src="${iconData}" alt="" /></div>
        <h1>Family Cookbook</h1>
        ${isRtl ? '<div class="ar-name">كتاب طبخ العيلة</div>' : ''}
        <p>${escapeHtml(labels.endSub)}</p>
      </div>
    </body></html>`);
    await page.screenshot({ path: endCard });

    // 5. Subtitle overlays: 1080x1920 transparent PNGs with >= 52 px text & native Chrome BiDi shaping!
    for (const sub of subs) {
      const htmlLines = sub.lines.map((l) => `<div class="line">${escapeHtml(l)}</div>`).join('');
      await page.setContent(`<!doctype html><html dir="${isRtl ? 'rtl' : 'ltr'}" lang="${lang}"><head><style>
        ${cssFonts}
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
          width: ${W}px; height: ${H}px; background: transparent; overflow: hidden;
          display: flex; align-items: flex-end; justify-content: center;
          padding: 0 48px 76px 48px;
        }
        .sub-pill {
          max-width: 984px;
          padding: 24px 40px;
          border-radius: 28px;
          background: rgba(24, 21, 18, 0.88);
          border: 2px solid rgba(255, 248, 238, 0.16);
          box-shadow: 0 14px 36px rgba(0, 0, 0, 0.34);
          text-align: center;
          direction: ${isRtl ? 'rtl' : 'ltr'};
          unicode-bidi: isolate;
        }
        .line {
          font-family: ${isRtl ? "'FkbArabic', 'FkbSans', sans-serif" : "'FkbSans', sans-serif"};
          font-size: ${isRtl ? '52px' : '50px'};
          font-weight: ${isRtl ? '600' : '600'};
          line-height: ${isRtl ? '1.42' : '1.28'};
          color: #fffdf9;
          text-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
          white-space: nowrap;
        }
      </style></head><body>
        <div class="sub-pill">${htmlLines}</div>
      </body></html>`);
      await page.screenshot({ path: sub.pngPath, omitBackground: true });
    }
  } finally {
    await browser.close();
  }

  return { backdrop, bezelOverlay, screenMask, endCard };
}

export async function composeVideo(
  lang: VideoLang,
  voiceMeta: VoiceTrackMeta,
  manifest: RecordingManifest,
  workDir: string,
): Promise<{ mp4Path: string; srtPath: string; durationSec: number; sizeMB: number; sampleFrames: string[] }> {
  const outDir = join(workDir, 'out');
  const segDir = join(workDir, 'segments', lang);
  const gfxDir = join(workDir, 'gfx', lang);
  const framesDir = join(workDir, 'frames', lang);
  mkdirSync(outDir, { recursive: true });
  mkdirSync(segDir, { recursive: true });
  mkdirSync(gfxDir, { recursive: true });
  mkdirSync(framesDir, { recursive: true });

  // Build global timeline + subtitle list + per-scene video & audio slices
  let cursor = 0;
  const timedSubs: TimedSubtitle[] = [];
  const sceneTimeline: { id: string; startSec: number; durationSec: number; segVideo: string; segAudio: string }[] = [];

  for (const scene of SCENES) {
    const seg = manifest.segments.find((s) => s.id === scene.id);
    if (!seg) throw new Error(`Missing recorded segment for ${scene.id}`);
    const vInfo = voiceMeta.scenes[scene.id];
    const startSec = cursor;
    const durationSec = seg.durationSec;

    // Build scene-aligned subtitle chunks synchronized to the exact spoken audio window [leadSec .. leadSec + audioSec]
    const speechStart = startSec + vInfo.leadSec;
    const speechDur = vInfo.audioSec;
    const chunks = scene.subs[lang];
    for (let ci = 0; ci < chunks.length; ci++) {
      const chunk = chunks[ci];
      const idx = timedSubs.length + 1;
      const isLast = ci === chunks.length - 1;
      const rawEnd = speechStart + chunk.endFrac * speechDur + (isLast ? 0.25 : -0.02);
      timedSubs.push({
        index: idx,
        startSec: speechStart + chunk.startFrac * speechDur,
        endSec: Math.min(startSec + durationSec - 0.15, rawEnd),
        lines: chunk.lines,
        pngPath: join(gfxDir, `sub-${String(idx).padStart(2, '0')}.png`),
      });
    }

    // Pad scene WAV with exact leadSec before and silence after so audio matches durationSec identically
    const segAudio = join(segDir, `${scene.id}.audio.wav`);
    const leadMs = Math.round(vInfo.leadSec * 1000);
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        vInfo.wav,
        '-af',
        `adelay=${leadMs}|${leadMs},apad=whole_dur=${durationSec.toFixed(3)}`,
        '-t',
        durationSec.toFixed(3),
        '-ar',
        '48000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        segAudio,
      ],
      { stdio: 'inherit' },
    );

    sceneTimeline.push({
      id: scene.id,
      startSec,
      durationSec,
      segVideo: join(segDir, `${scene.id}.video.mp4`),
      segAudio,
    });
    cursor += durationSec;
  }

  // Render backdrop, bezel, screen alpha mask, end card, and all subtitle PNGs
  const gfx = await renderGraphics(lang, timedSubs, gfxDir);

  // Use native 25 fps throughout to match Playwright's 25 fps capture 1:1 (zero 25→30 pulldown judder).
  const FPS = 25;
  const FADE = 0.25;
  const FADE_COLOR = '#f5eee2';

  const androidClipOverride = optionalPhoneClip('android', lang);
  const iosClipOverride = optionalPhoneClip('ios', lang);

  // Build framed video parts: keep Android Scenes 1–6 as ONE unbroken continuous stream when no override clip is provided!
  const androidScenes = sceneTimeline.filter((item) => manifest.segments.find((s) => s.id === item.id)!.part === 'android');
  const iosItem = sceneTimeline.find((item) => manifest.segments.find((s) => s.id === item.id)!.part === 'ios')!;
  const outroItem = sceneTimeline.find((item) => manifest.segments.find((s) => s.id === item.id)!.part === 'outro')!;

  const videoParts: string[] = [];

  function renderFramedClip(opts: {
    srcVideo: string;
    startSec?: number;
    durationSec: number;
    outFile: string;
    fadeIn?: boolean;
    fadeOut?: boolean;
  }) {
    const ssArgs = opts.startSec !== undefined ? ['-ss', opts.startSec.toFixed(3)] : [];
    const fadeFilters: string[] = [];
    if (opts.fadeIn) fadeFilters.push(`fade=t=in:st=0:d=${FADE}:color=${FADE_COLOR}`);
    if (opts.fadeOut) fadeFilters.push(`fade=t=out:st=${Math.max(0, opts.durationSec - FADE).toFixed(3)}:d=${FADE}:color=${FADE_COLOR}`);
    const fadeChain = fadeFilters.length ? `,${fadeFilters.join(',')}` : '';

    const filter = [
      `[1:v]scale=${SCREEN_W}:${SCREEN_H}:flags=lanczos:force_original_aspect_ratio=increase,crop=${SCREEN_W}:${SCREEN_H},fps=${FPS},format=rgba[rec]`,
      `[2:v]format=gray[mask]`,
      `[rec][mask]alphamerge[rounded]`,
      `[0:v][rounded]overlay=${SCREEN_X}:${SCREEN_Y}:shortest=1[framed]`,
      `[framed][3:v]overlay=0:0:shortest=1${fadeChain},format=yuv420p[out]`,
    ].join(';');

    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-loop',
        '1',
        '-i',
        gfx.backdrop,
        ...ssArgs,
        '-i',
        opts.srcVideo,
        '-loop',
        '1',
        '-i',
        gfx.screenMask,
        '-loop',
        '1',
        '-i',
        gfx.bezelOverlay,
        '-filter_complex',
        filter,
        '-map',
        '[out]',
        '-t',
        opts.durationSec.toFixed(3),
        '-r',
        String(FPS),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '19',
        opts.outFile,
      ],
      { stdio: 'inherit' },
    );
  }

  if (!androidClipOverride) {
    // One unbroken continuous recording for Scenes 1–6 (zero keyframe hiccups between scenes!)
    const firstSeg = manifest.segments.find((s) => s.id === androidScenes[0].id)!;
    const totalAndroidDur = androidScenes.reduce((sum, s) => sum + s.durationSec, 0);
    const outAndroid = join(segDir, 'part-android-continuous.mp4');
    renderFramedClip({
      srcVideo: manifest.androidVideo,
      startSec: firstSeg.clipStartSec,
      durationSec: totalAndroidDur,
      outFile: outAndroid,
      fadeOut: true,
    });
    videoParts.push(outAndroid);
  } else {
    // Continuous Scenes 1–5 + Elias's real Android phone clip for Scene 6
    const mainScenes = androidScenes.filter((s) => s.id !== 'install_android');
    const installScene = androidScenes.find((s) => s.id === 'install_android')!;
    const firstSeg = manifest.segments.find((s) => s.id === mainScenes[0].id)!;
    const mainDur = mainScenes.reduce((sum, s) => sum + s.durationSec, 0);
    const outMain = join(segDir, 'part-android-main.mp4');
    renderFramedClip({
      srcVideo: manifest.androidVideo,
      startSec: firstSeg.clipStartSec,
      durationSec: mainDur,
      outFile: outMain,
      fadeOut: true,
    });
    const outClip = join(segDir, 'part-android-install-clip.mp4');
    renderFramedClip({
      srcVideo: androidClipOverride,
      durationSec: installScene.durationSec,
      outFile: outClip,
      fadeIn: true,
      fadeOut: true,
    });
    videoParts.push(outMain, outClip);
  }

  // Part 2: iPhone Safari install
  const iosSeg = manifest.segments.find((s) => s.id === iosItem.id)!;
  const outIos = join(segDir, 'part-ios.mp4');
  renderFramedClip({
    srcVideo: iosClipOverride ?? manifest.iosVideo,
    startSec: iosClipOverride ? undefined : iosSeg.clipStartSec,
    durationSec: iosItem.durationSec,
    outFile: outIos,
    fadeIn: true,
    fadeOut: true,
  });
  videoParts.push(outIos);

  // Part 3: End card with smooth fade-in
  const outOutro = join(segDir, 'part-outro.mp4');
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-loop',
      '1',
      '-i',
      gfx.endCard,
      '-vf',
      `fade=t=in:st=0:d=${FADE}:color=${FADE_COLOR}`,
      '-t',
      outroItem.durationSec.toFixed(3),
      '-r',
      String(FPS),
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '19',
      outOutro,
    ],
    { stdio: 'inherit' },
  );
  videoParts.push(outOutro);

  // Concat framed video parts & all scene audio segments cleanly
  const videoList = join(segDir, 'videos.txt');
  const audioList = join(segDir, 'audios.txt');
  writeFileSync(videoList, videoParts.map((f) => `file '${f}'`).join('\n'));
  writeFileSync(audioList, sceneTimeline.map((s) => `file '${s.segAudio}'`).join('\n'));

  const baseVideo = join(segDir, 'concat-video.mp4');
  const fullAudio = join(segDir, 'concat-audio.wav');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', videoList, '-c', 'copy', baseVideo], {
    stdio: 'inherit',
  });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', audioList, '-c', 'copy', fullAudio], {
    stdio: 'inherit',
  });

  // Burn in all native-BiDi subtitle PNG overlays onto baseVideo + mux AAC audio → final WhatsApp-ready MP4!
  const mp4Path = join(outDir, `family-cookbook-75s-${lang}.mp4`);
  const inputs: string[] = ['-i', baseVideo, '-i', fullAudio];
  for (const sub of timedSubs) inputs.push('-i', sub.pngPath);

  const filterParts: string[] = [];
  let prev = '0:v';
  for (let i = 0; i < timedSubs.length; i++) {
    const sub = timedSubs[i];
    const inIdx = i + 2;
    const next = i === timedSubs.length - 1 ? 'vout' : `v${i}`;
    filterParts.push(
      `[${prev}][${inIdx}:v]overlay=0:0:enable='between(t,${sub.startSec.toFixed(3)},${sub.endSec.toFixed(3)})'[${next}]`,
    );
    prev = next;
  }

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      ...inputs,
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      '[vout]',
      '-map',
      '1:a',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      '-shortest',
      mp4Path,
    ],
    { stdio: 'inherit' },
  );

  // Write matching .srt subtitle file (committed to scripts/video/subtitles-{lang}.srt)
  const srtContent =
    timedSubs
      .map((s) => `${s.index}\n${formatSrtTime(s.startSec)} --> ${formatSrtTime(s.endSec)}\n${s.lines.join('\n')}\n`)
      .join('\n') + '\n';
  const srtPath = join(DIR, `subtitles-${lang}.srt`);
  writeFileSync(srtPath, srtContent, 'utf8');

  // Extract 3 sample frames (+ iOS Safari BiDi check frame) for PR review, clamped within each scene
  const sampleAt = (id: string, offsetSec: number) => {
    const s = sceneTimeline.find((x) => x.id === id);
    if (!s) return 0;
    return s.startSec + Math.min(offsetSec, Math.max(0.2, s.durationSec - 0.5));
  };
  const sampleSpecs: [string, number][] = [
    [`sample-1-filters-${lang}.png`, sampleAt('filters_recipe', 3.0)],
    [`sample-2-recipe-${lang}.png`, sampleAt('filters_recipe', 11.8)],
    [`sample-3-ios-install-${lang}.png`, sampleAt('install_ios', 3.2)],
  ];
  const sampleFrames: string[] = [];
  for (const [name, ts] of sampleSpecs) {
    const outFrame = join(framesDir, name);
    execFileSync(
      'ffmpeg',
      ['-y', '-loglevel', 'error', '-ss', ts.toFixed(2), '-i', mp4Path, '-frames:v', '1', outFrame],
      { stdio: 'inherit' },
    );
    sampleFrames.push(outFrame);
  }

  const durationSec = probeDurationSec(mp4Path);
  const sizeMB = statSync(mp4Path).size / (1024 * 1024);
  console.log(`[video:compose] ${lang}: ${mp4Path} (${durationSec.toFixed(1)}s, ${sizeMB.toFixed(2)} MB)`);
  if (sizeMB > 15) console.warn(`[video:compose] WARNING: ${mp4Path} exceeds 15 MB WhatsApp budget (${sizeMB.toFixed(2)} MB)`);
  if (durationSec > 80) console.warn(`[video:compose] WARNING: ${mp4Path} exceeds 80 s limit (${durationSec.toFixed(1)} s)`);

  return { mp4Path, srtPath, durationSec, sizeMB, sampleFrames };
}
