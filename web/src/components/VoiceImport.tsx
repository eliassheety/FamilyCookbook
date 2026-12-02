import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Lang } from '@shared/types';
import { LANGS, LANG_NAMES } from '../i18n';
import { useWakeLock } from '../lib/wakeLock';
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_CLIPS,
  VOICE_BITRATE,
  formatDuration,
  getSpeechRecognitionCtor,
  hasMediaRecorder,
  hasSpeechRecognition,
  normalizeUploadAudioType,
  pickRecorderMime,
  speechLocaleFor,
  type SpeechRecognitionLike,
} from '../lib/voice';
import { Icon } from './Icon';

interface VoiceClip {
  id: string;
  blob: Blob;
  url: string;
  seconds?: number;
  label?: string;
}

export interface VoiceSubmitPayload {
  audioFiles?: Blob[];
  text?: string;
  spokenLang: Lang;
}

export default function VoiceImport({
  nameField,
  sourceField,
  justMeField,
  err,
  onSubmit,
}: {
  nameField: ReactNode;
  sourceField: ReactNode;
  justMeField: ReactNode;
  err: string | null;
  onSubmit: (payload: VoiceSubmitPayload) => Promise<boolean>;
}) {
  const { t, i18n } = useTranslation();
  const canRecord = hasMediaRecorder();
  const canDictate = hasSpeechRecognition();
  const [mode, setMode] = useState<'record' | 'dictate'>(() => (!canRecord && canDictate ? 'dictate' : 'record'));
  const [spokenLang, setSpokenLang] = useState<Lang>(() => (LANGS.includes(i18n.language as Lang) ? (i18n.language as Lang) : 'ar'));

  // ── Audio recorder state ──
  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [clips, setClips] = useState<VoiceClip[]>([]);
  const [localErr, setLocalErr] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const elapsedRef = useRef(0);
  const clipsRef = useRef<VoiceClip[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // ── Live speech dictation state (zero-key fallback) ──
  const [dictating, setDictating] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interim, setInterim] = useState('');
  const recogRef = useRef<SpeechRecognitionLike | null>(null);
  const wantDictateRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);

  // Automatically keep the phone screen awake while recording or dictating.
  const wake = useWakeLock();
  const active = recState !== 'idle' || dictating;
  useEffect(() => {
    void wake.setEnabled(active);
  }, [active, wake]);

  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);

  // Tick elapsed timer while actively recording (pauses cleanly when paused).
  useEffect(() => {
    if (recState !== 'recording') return;
    const id = window.setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
    }, 1000);
    return () => window.clearInterval(id);
  }, [recState]);

  // Cleanup mic stream, speech recognition, and object URLs on unmount.
  useEffect(() => {
    return () => {
      wantDictateRef.current = false;
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      try {
        recogRef.current?.abort();
      } catch {
        /* ignore */
      }
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
      } catch {
        /* ignore */
      }
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      for (const c of clipsRef.current) URL.revokeObjectURL(c.url);
    };
  }, []);

  function stopTracks() {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  }

  function clearAllClips() {
    for (const c of clipsRef.current) URL.revokeObjectURL(c.url);
    clipsRef.current = [];
    setClips([]);
  }

  function abortActiveRecorder(keepStream: boolean) {
    const old = recorderRef.current;
    recorderRef.current = null;
    chunksRef.current = [];
    if (old) {
      old.ondataavailable = null;
      old.onstop = null;
      old.onerror = null;
      if (old.state !== 'inactive') {
        try {
          old.stop();
        } catch {
          /* ignore */
        }
      }
    }
    if (!keepStream) stopTracks();
  }

  function flushChunks(finalMime: string) {
    if (!chunksRef.current.length) return;
    const blob = new Blob(chunksRef.current, { type: finalMime });
    chunksRef.current = [];
    if (blob.size > 0) {
      const url = URL.createObjectURL(blob);
      const secs = Math.max(1, elapsedRef.current);
      setClips((prev) => [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, blob, url, seconds: secs }]);
    }
  }

  async function startRecording(opts?: { reuseStream?: MediaStream; ignoreClipLimit?: boolean }) {
    if (!opts?.ignoreClipLimit && clips.length >= MAX_VOICE_CLIPS) {
      setLocalErr(t('voice.tooManyClips', { max: MAX_VOICE_CLIPS }));
      return;
    }
    setLocalErr(null);
    try {
      const stream = opts?.reuseStream ?? (await navigator.mediaDevices.getUserMedia({ audio: true }));
      streamRef.current = stream;
      const mimeType = pickRecorderMime();
      const recOpts: MediaRecorderOptions = { audioBitsPerSecond: VOICE_BITRATE };
      if (mimeType) recOpts.mimeType = mimeType;
      const rec = new MediaRecorder(stream, recOpts);
      chunksRef.current = [];
      elapsedRef.current = 0;
      setElapsed(0);

      rec.ondataavailable = (ev) => {
        if (recorderRef.current !== rec) return;
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        if (recorderRef.current !== rec) return;
        stopTracks();
        recorderRef.current = null;
        setRecState('idle');
        flushChunks(rec.mimeType || mimeType || 'audio/webm');
      };
      rec.onerror = () => {
        if (recorderRef.current !== rec) return;
        stopTracks();
        recorderRef.current = null;
        setRecState('idle');
        // Salvage anything already spoken before the OS/browser error occurred.
        flushChunks(rec.mimeType || mimeType || 'audio/webm');
        setLocalErr(t('voice.micError'));
      };

      recorderRef.current = rec;
      // Flush audio chunks every second so phone interruptions never lose what was already said.
      rec.start(1000);
      setRecState('recording');
    } catch {
      stopTracks();
      setRecState('idle');
      setLocalErr(t('voice.micDenied'));
    }
  }

  async function restartRecording() {
    clearAllClips();
    const s = streamRef.current;
    const tracks = s && typeof s.getTracks === 'function' ? s.getTracks() : [];
    const liveStream = s && tracks.length > 0 && tracks.every((tr) => tr.readyState !== 'ended') ? s : null;
    abortActiveRecorder(!!liveStream);
    elapsedRef.current = 0;
    setElapsed(0);
    await startRecording({ reuseStream: liveStream ?? undefined, ignoreClipLimit: true });
  }

  function pauseOrResume() {
    const rec = recorderRef.current;
    if (!rec) return;
    try {
      if (rec.state === 'recording') {
        rec.pause();
        setRecState('paused');
      } else if (rec.state === 'paused') {
        rec.resume();
        setRecState('recording');
      }
    } catch {
      // Some browsers lack native pause(): finish this part cleanly so she can tap "Add another part".
      rec.stop();
    }
  }

  function stopRecording() {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        stopTracks();
        setRecState('idle');
      }
    }
  }

  function removeClip(id: string) {
    setClips((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((c) => c.id !== id);
    });
  }

  function onPickAudioFiles(files: FileList | null) {
    if (!files?.length) return;
    setLocalErr(null);
    const added: VoiceClip[] = [];
    for (const file of Array.from(files)) {
      if (clips.length + added.length >= MAX_VOICE_CLIPS) {
        setLocalErr(t('voice.tooManyClips', { max: MAX_VOICE_CLIPS }));
        break;
      }
      if (file.size > MAX_VOICE_BYTES) {
        setLocalErr(t('voice.fileTooLarge'));
        continue;
      }
      if (!normalizeUploadAudioType(file, file.name)) {
        setLocalErr(t('voice.unsupportedAudio'));
        continue;
      }
      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        blob: file,
        url: URL.createObjectURL(file),
        label: file.name,
      });
    }
    if (added.length) setClips((prev) => [...prev, ...added]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  // ── Live browser speech recognition (auto-restarts across long pauses) ──
  function startDictation() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setLocalErr(t('voice.dictateUnsupported'));
      return;
    }
    setLocalErr(null);
    wantDictateRef.current = true;
    setDictating(true);
    launchRecognition(Ctor, spokenLang);
  }

  function launchRecognition(Ctor: new () => SpeechRecognitionLike, lang: Lang) {
    if (!wantDictateRef.current) return;
    const r = new Ctor();
    r.lang = speechLocaleFor(lang);
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (ev) => {
      let finals = '';
      let partial = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const piece = res[0]?.transcript ?? '';
        if (res.isFinal) finals += `${piece.trim()} `;
        else partial += piece;
      }
      if (finals.trim()) {
        setTranscript((prev) => (prev ? `${prev.trimEnd()} ${finals.trim()}` : finals.trim()));
      }
      setInterim(partial.trim());
    };
    r.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        wantDictateRef.current = false;
        setDictating(false);
        setInterim('');
        setLocalErr(t('voice.micDenied'));
      }
      // 'no-speech' / 'aborted' / 'network' during a kitchen pause → onend restarts cleanly.
    };
    r.onend = () => {
      setInterim('');
      if (wantDictateRef.current) {
        restartTimerRef.current = window.setTimeout(() => launchRecognition(Ctor, lang), 180);
      } else {
        setDictating(false);
      }
    };
    recogRef.current = r;
    try {
      r.start();
    } catch {
      wantDictateRef.current = false;
      setDictating(false);
    }
  }

  function stopDictation() {
    wantDictateRef.current = false;
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    try {
      recogRef.current?.stop();
    } catch {
      /* ignore */
    }
    setDictating(false);
    setInterim('');
  }

  function restartDictation() {
    stopDictation();
    setTranscript('');
    setInterim('');
    startDictation();
  }

  function switchMode(next: 'record' | 'dictate') {
    if (next === mode) return;
    stopRecording();
    stopDictation();
    setLocalErr(null);
    setMode(next);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalErr(null);
    if (mode === 'record') {
      if (recState !== 'idle') {
        setLocalErr(t('voice.finishFirst'));
        return;
      }
      if (!clips.length) {
        setLocalErr(t('voice.needRecording'));
        return;
      }
      await onSubmit({ audioFiles: clips.map((c) => c.blob), spokenLang });
      return;
    }

    stopDictation();
    const combined = [transcript.trim(), interim.trim()].filter(Boolean).join(' ').trim();
    if (!combined) {
      setLocalErr(t('voice.needTranscript'));
      return;
    }
    await onSubmit({ text: combined, spokenLang });
  }

  const shownErr = localErr || err;
  const canSubmit = mode === 'record' ? recState === 'idle' && clips.length > 0 : Boolean(transcript.trim() || interim.trim());

  return (
    <form className="panel stack voice-panel" onSubmit={(e) => void handleSubmit(e)}>
      <div className="voice-intro">
        <p className="voice-lead">{t('voice.lead')}</p>
        <p className="hint">{t('voice.reassure')}</p>
      </div>

      <div className="field">
        <span>{t('voice.langLabel')}</span>
        <div className="lang-switch big" role="radiogroup" aria-label={t('voice.langLabel')}>
          {LANGS.map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              lang={l}
              aria-checked={spokenLang === l}
              className={spokenLang === l ? 'is-active' : ''}
              onClick={() => {
                setSpokenLang(l);
                if (dictating) {
                  stopDictation();
                  const Ctor = getSpeechRecognitionCtor();
                  if (Ctor) {
                    wantDictateRef.current = true;
                    setDictating(true);
                    launchRecognition(Ctor, l);
                  }
                }
              }}
            >
              {LANG_NAMES[l]}
            </button>
          ))}
        </div>
      </div>

      {mode === 'record' ? (
        <div className="voice-stage stack">
          {recState === 'idle' ? (
            <div className="voice-idle stack">
              {canRecord && (
                <button
                  type="button"
                  className="btn btn-primary btn-lg voice-main-btn"
                  onClick={() => void startRecording()}
                  disabled={clips.length >= MAX_VOICE_CLIPS}
                >
                  <Icon name="mic" size={26} />
                  <span>{clips.length ? t('voice.recordMore') : t('voice.start')}</span>
                </button>
              )}

              {canRecord && clips.length > 0 && (
                <button type="button" className="btn btn-soft voice-restart-btn" onClick={() => void restartRecording()}>
                  <Icon name="refresh" />
                  <span>{t('voice.restart')}</span>
                </button>
              )}

              <div className="voice-upload-row">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.ogg,.opus,.m4a,.mp3,.wav,.aac,.3gp"
                  multiple
                  className="sr-only"
                  onChange={(e) => onPickAudioFiles(e.target.files)}
                />
                <button
                  type="button"
                  className={`btn ${canRecord ? 'btn-soft' : 'btn-primary btn-lg'} voice-file-btn`}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={clips.length >= MAX_VOICE_CLIPS}
                >
                  <Icon name="download" className="voice-upload-icon" /> {t('voice.pickFile')}
                </button>
              </div>
            </div>
          ) : (
            <div className={`voice-live ${recState === 'paused' ? 'is-paused' : 'is-recording'}`} role="status" aria-live="polite">
              <div className="voice-live-head">
                <span className="voice-dot" aria-hidden="true" />
                <strong>{recState === 'paused' ? t('voice.paused') : t('voice.listening')}</strong>
                <span className="voice-timer" dir="ltr">
                  {formatDuration(elapsed)}
                </span>
              </div>
              <p className="hint">
                {recState === 'paused' ? t('voice.pausedHint') : t('voice.listeningHint')}
                {wake.active ? ` · ${t('recipe.keepAwakeOn')}` : ''}
              </p>
              <div className="voice-controls">
                <button type="button" className="btn btn-soft btn-lg" onClick={pauseOrResume}>
                  <Icon name={recState === 'paused' ? 'play' : 'pause'} />
                  <span>{recState === 'paused' ? t('voice.resume') : t('voice.pause')}</span>
                </button>
                <button type="button" className="btn btn-primary btn-lg" onClick={stopRecording}>
                  <Icon name="stop" />
                  <span>{t('voice.stop')}</span>
                </button>
              </div>
              <button type="button" className="btn btn-link voice-restart-btn" onClick={() => void restartRecording()}>
                <Icon name="refresh" />
                <span>{t('voice.restart')}</span>
              </button>
            </div>
          )}

          {clips.length > 0 && (
            <ul className="voice-clips" aria-label={t('voice.clipsLabel')}>
              {clips.map((c, idx) => (
                <li key={c.id} className="voice-clip">
                  <div className="voice-clip-head">
                    <span className="voice-clip-title">
                      <strong dir="auto">{c.label ? c.label : t('voice.partN', { n: idx + 1 })}</strong>
                      {c.seconds != null && (
                        <span className="muted voice-clip-dur" dir="ltr">
                          {formatDuration(c.seconds)}
                        </span>
                      )}
                    </span>
                    <button type="button" className="icon-btn danger" aria-label={t('voice.removeClip')} onClick={() => removeClip(c.id)}>
                      <Icon name="trash" />
                    </button>
                  </div>
                  <audio controls preload="metadata" src={c.url} className="voice-audio" />
                </li>
              ))}
            </ul>
          )}

          <p className="voice-privacy-note">{t('voice.onlineNote')}</p>

          {canDictate && (
            <button type="button" className="btn btn-link align-start voice-mode-link" onClick={() => switchMode('dictate')}>
              {t('voice.switchToDictate')}
            </button>
          )}
        </div>
      ) : (
        <div className="voice-stage stack">
          {canDictate && (
            <div className="voice-controls">
              {!dictating ? (
                <button type="button" className="btn btn-primary btn-lg voice-main-btn" onClick={startDictation}>
                  <Icon name="mic" size={26} />
                  <span>{transcript.trim() ? t('voice.resume') : t('voice.dictateStart')}</span>
                </button>
              ) : (
                <button type="button" className="btn btn-soft btn-lg voice-main-btn is-listening" onClick={stopDictation}>
                  <Icon name="pause" />
                  <span>{t('voice.dictatePause')}</span>
                </button>
              )}
            </div>
          )}
          {canDictate && (dictating || transcript.trim() || interim.trim()) && (
            <button type="button" className="btn btn-link voice-restart-btn" onClick={restartDictation}>
              <Icon name="refresh" />
              <span>{t('voice.restart')}</span>
            </button>
          )}
          {dictating && (
            <p className="voice-live-pill" role="status" aria-live="polite">
              <span className="voice-dot" aria-hidden="true" />
              <span>
                {t('voice.listening')}
                {wake.active ? ` · ${t('recipe.keepAwakeOn')}` : ''}
              </span>
            </p>
          )}
          {interim && (
            <p className="voice-interim" dir="auto">
              {interim}
            </p>
          )}
          <label className="field">
            <span>{t('voice.transcriptLabel')}</span>
            <textarea
              rows={6}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder={t('voice.transcriptPlaceholder')}
              dir="auto"
            />
          </label>
          <p className="voice-privacy-note">{t('voice.dictateOnlineNote')}</p>
          <button type="button" className="btn btn-link align-start voice-mode-link" onClick={() => switchMode('record')}>
            {t('voice.switchToRecord')}
          </button>
        </div>
      )}

      {nameField}
      {sourceField}
      {justMeField}
      {shownErr && (
        <p className="form-error" role="alert">
          {shownErr}
        </p>
      )}
      <button type="submit" className="btn btn-primary btn-lg" disabled={!canSubmit}>
        <Icon name="check" /> {t('voice.submit')}
      </button>
    </form>
  );
}
