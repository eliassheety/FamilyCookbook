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
  const [confirmRestart, setConfirmRestart] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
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
      const oldRecog = recogRef.current;
      recogRef.current = null;
      if (oldRecog) {
        oldRecog.onresult = null;
        oldRecog.onerror = null;
        oldRecog.onend = null;
        try {
          oldRecog.abort();
        } catch {
          /* ignore */
        }
      }
      const oldRec = recorderRef.current;
      recorderRef.current = null;
      if (oldRec) {
        oldRec.ondataavailable = null;
        oldRec.onstop = null;
        oldRec.onerror = null;
        try {
          if (oldRec.state !== 'inactive') oldRec.stop();
        } catch {
          /* ignore */
        }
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

  function detachRecorder(rec: MediaRecorder | null) {
    if (!rec) return;
    rec.ondataavailable = null;
    rec.onstop = null;
    rec.onerror = null;
    if (rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    }
  }

  function flushChunks(chunks: Blob[], finalMime: string) {
    if (!chunks.length) return;
    const blob = new Blob(chunks, { type: finalMime });
    if (blob.size > 0) {
      const url = URL.createObjectURL(blob);
      const secs = Math.max(1, elapsedRef.current);
      setClips((prev) => [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, blob, url, seconds: secs }]);
    }
  }

  async function startRecording(opts?: { reuseStream?: MediaStream; ignoreClipLimit?: boolean; onStarted?: () => void }): Promise<boolean> {
    if (!opts?.ignoreClipLimit && clips.length >= MAX_VOICE_CLIPS) {
      setLocalErr(t('voice.tooManyClips', { max: MAX_VOICE_CLIPS }));
      return false;
    }
    setLocalErr(null);
    let acquiredStream: MediaStream | null = null;
    try {
      const stream = opts?.reuseStream ?? (acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true }));
      const mimeType = pickRecorderMime();
      const recOpts: MediaRecorderOptions = { audioBitsPerSecond: VOICE_BITRATE };
      if (mimeType) recOpts.mimeType = mimeType;
      const rec = new MediaRecorder(stream, recOpts);
      const recChunks: Blob[] = [];

      rec.ondataavailable = (ev) => {
        if (recorderRef.current !== rec) return;
        if (ev.data && ev.data.size > 0) recChunks.push(ev.data);
      };
      rec.onstop = () => {
        if (recorderRef.current !== rec) return;
        stopTracks();
        recorderRef.current = null;
        setRecState('idle');
        flushChunks(recChunks, rec.mimeType || mimeType || 'audio/webm');
      };
      rec.onerror = () => {
        if (recorderRef.current !== rec) return;
        stopTracks();
        recorderRef.current = null;
        setRecState('idle');
        // Salvage anything already spoken before the OS/browser error occurred.
        flushChunks(recChunks, rec.mimeType || mimeType || 'audio/webm');
        setLocalErr(t('voice.micError'));
      };

      // Start the new recorder BEFORE discarding any previous recording or clips.
      // Flush audio chunks every second so phone interruptions never lose what was already said.
      rec.start(1000);

      const prevRec = recorderRef.current;
      const prevStream = streamRef.current;
      recorderRef.current = rec;
      streamRef.current = stream;
      detachRecorder(prevRec);
      if (prevStream && prevStream !== stream) prevStream.getTracks().forEach((tr) => tr.stop());

      opts?.onStarted?.();
      elapsedRef.current = 0;
      setElapsed(0);
      setConfirmRestart(false);
      setRecState('recording');
      return true;
    } catch {
      acquiredStream?.getTracks().forEach((tr) => tr.stop());
      setConfirmRestart(false);
      setLocalErr(t('voice.micDenied'));
      return false;
    }
  }

  async function runRestartRecording() {
    const s = streamRef.current;
    const tracks = s && typeof s.getTracks === 'function' ? s.getTracks() : [];
    const liveStream = s && tracks.length > 0 && tracks.every((tr) => tr.readyState !== 'ended') ? s : null;
    // Only clear existing clips once the new recording has actually started.
    await startRecording({
      reuseStream: liveStream ?? undefined,
      ignoreClipLimit: true,
      onStarted: clearAllClips,
    });
  }

  function requestRestartRecording() {
    if (clips.length > 0 || elapsedRef.current >= 10) {
      setConfirmRestart(true);
      return;
    }
    void runRestartRecording();
  }

  function pauseOrResume() {
    setConfirmRestart(false);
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
    setConfirmRestart(false);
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
    setConfirmRestart(false);
    setClips((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((c) => c.id !== id);
    });
  }

  function onPickAudioFiles(files: FileList | null) {
    if (!files?.length) return;
    setConfirmRestart(false);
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
  function abortActiveRecognition() {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const old = recogRef.current;
    recogRef.current = null;
    if (old) {
      old.onresult = null;
      old.onerror = null;
      old.onend = null;
      try {
        old.abort();
      } catch {
        /* ignore */
      }
    }
  }

  function startDictation() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setLocalErr(t('voice.dictateUnsupported'));
      return;
    }
    setConfirmRestart(false);
    setLocalErr(null);
    wantDictateRef.current = true;
    setDictating(true);
    launchRecognition(Ctor, spokenLang);
  }

  function launchRecognition(Ctor: new () => SpeechRecognitionLike, lang: Lang) {
    if (!wantDictateRef.current) return;
    // Neutralize any previous recognizer before starting a new one so stale onresult/onend never leak.
    abortActiveRecognition();
    const r = new Ctor();
    r.lang = speechLocaleFor(lang);
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (ev) => {
      if (recogRef.current !== r) return;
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
      if (recogRef.current !== r) return;
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        wantDictateRef.current = false;
        setDictating(false);
        setInterim('');
        setLocalErr(t('voice.micDenied'));
      }
      // 'no-speech' / 'aborted' / 'network' during a kitchen pause → onend restarts cleanly.
    };
    r.onend = () => {
      if (recogRef.current !== r) return;
      recogRef.current = null;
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
      if (recogRef.current === r) recogRef.current = null;
      wantDictateRef.current = false;
      setDictating(false);
    }
  }

  function stopDictation() {
    setConfirmRestart(false);
    wantDictateRef.current = false;
    abortActiveRecognition();
    setDictating(false);
    setInterim('');
  }

  function runRestartDictation() {
    setConfirmRestart(false);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setLocalErr(t('voice.dictateUnsupported'));
      return;
    }
    wantDictateRef.current = false;
    abortActiveRecognition();
    setTranscript('');
    setInterim('');
    setLocalErr(null);
    wantDictateRef.current = true;
    setDictating(true);
    launchRecognition(Ctor, spokenLang);
  }

  function requestRestartDictation() {
    const combined = [transcript.trim(), interim.trim()].filter(Boolean).join(' ').trim();
    if (combined.length >= 20) {
      setConfirmRestart(true);
      return;
    }
    runRestartDictation();
  }

  function switchMode(next: 'record' | 'dictate') {
    if (next === mode) return;
    stopRecording();
    stopDictation();
    setConfirmRestart(false);
    setLocalErr(null);
    setMode(next);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setConfirmRestart(false);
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

  const renderRestartConfirm = (onConfirm: () => void, messageKey: 'voice.restartConfirm' | 'voice.restartDictateConfirm') => (
    <div className="voice-confirm" role="alertdialog" aria-label={t(messageKey)}>
      <p>{t(messageKey)}</p>
      <div className="voice-confirm-actions">
        <button type="button" className="btn btn-soft danger" onClick={onConfirm}>
          <Icon name="refresh" />
          <span>{t('voice.restartYes')}</span>
        </button>
        <button type="button" className="btn btn-soft" onClick={() => setConfirmRestart(false)}>
          {t('voice.restartKeep')}
        </button>
      </div>
    </div>
  );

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
                confirmRestart ? (
                  renderRestartConfirm(() => void runRestartRecording(), 'voice.restartConfirm')
                ) : (
                  <button type="button" className="btn btn-soft voice-restart-btn" onClick={requestRestartRecording}>
                    <Icon name="refresh" />
                    <span>{t('voice.restart')}</span>
                  </button>
                )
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
              {confirmRestart ? (
                renderRestartConfirm(() => void runRestartRecording(), 'voice.restartConfirm')
              ) : (
                <button type="button" className="btn btn-link voice-restart-btn" onClick={requestRestartRecording}>
                  <Icon name="refresh" />
                  <span>{t('voice.restart')}</span>
                </button>
              )}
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
            confirmRestart ? (
              renderRestartConfirm(runRestartDictation, 'voice.restartDictateConfirm')
            ) : (
              <button type="button" className="btn btn-link voice-restart-btn" onClick={requestRestartDictation}>
                <Icon name="refresh" />
                <span>{t('voice.restart')}</span>
              </button>
            )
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
