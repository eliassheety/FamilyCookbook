import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWakeLock } from '../lib/wakeLock';
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_CLIPS,
  VOICE_BITRATE,
  formatDuration,
  hasMediaRecorder,
  normalizeUploadAudioType,
  pickRecorderMime,
} from '../lib/voice';
import { Icon } from './Icon';
import { StorageAudio } from './StorageAudio';

export interface PendingAudioClip {
  id: string;
  blob: Blob;
  url: string;
  seconds?: number;
  label?: string;
}

/** Checkbox + playback preview on DraftPage so the author chooses whether to keep voice audio on the recipe. */
export function DraftKeepAudio({
  audioPaths,
  keep,
  onChange,
}: {
  audioPaths: string[];
  keep: boolean;
  onChange: (keep: boolean) => void;
}) {
  const { t } = useTranslation();
  if (!audioPaths.length) return null;

  return (
    <fieldset className="group recipe-audio-group">
      <legend>{t('recipe.originalAudio')}</legend>
      <label className={`choice-row${keep ? ' is-on' : ''}`}>
        <input type="checkbox" checked={keep} onChange={(e) => onChange(e.target.checked)} />
        <Icon name="mic" />
        <span>
          {t('voice.keepAudioToggle')}
          <small>{t('voice.keepAudioHint')}</small>
        </span>
      </label>
      <ul className="voice-clips">
        {audioPaths.map((p, i) => (
          <li key={p} className="voice-clip">
            {audioPaths.length > 1 && (
              <div className="voice-clip-head">
                <span className="voice-clip-title">
                  <strong>{t('voice.partN', { n: i + 1 })}</strong>
                </span>
              </div>
            )}
            <StorageAudio path={p} label={t('voice.partN', { n: i + 1 })} />
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/** Manage saved & newly recorded/picked voice clips on an existing recipe (Edit page). */
export function RecipeAudioEditor({
  existingPaths,
  pendingClips,
  onRemoveExisting,
  onAddPending,
  onRemovePending,
  onRecordingStateChange,
}: {
  existingPaths: string[];
  pendingClips: PendingAudioClip[];
  onRemoveExisting: (path: string) => void;
  onAddPending: (clip: PendingAudioClip) => void;
  onRemovePending: (id: string) => void;
  onRecordingStateChange?: (recording: boolean) => void;
}) {
  const { t } = useTranslation();
  const canRecord = hasMediaRecorder();
  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const elapsedRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const totalCount = existingPaths.length + pendingClips.length;

  const wake = useWakeLock();
  useEffect(() => {
    const active = recState !== 'idle';
    void wake.setEnabled(active);
    onRecordingStateChange?.(active);
  }, [recState, wake, onRecordingStateChange]);

  useEffect(() => {
    if (recState !== 'recording') return;
    const id = window.setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
    }, 1000);
    return () => window.clearInterval(id);
  }, [recState]);

  useEffect(() => {
    return () => {
      const rec = recorderRef.current;
      recorderRef.current = null;
      if (rec) {
        rec.ondataavailable = null;
        rec.onstop = null;
        rec.onerror = null;
        try {
          if (rec.state !== 'inactive') rec.stop();
        } catch {
          /* ignore */
        }
      }
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    };
  }, []);

  function stopTracks() {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  }

  function flushChunks(chunks: Blob[], finalMime: string) {
    if (!chunks.length) return;
    const blob = new Blob(chunks, { type: finalMime });
    if (blob.size <= 0) return;
    if (blob.size > MAX_VOICE_BYTES) {
      setErr(t('voice.fileTooLarge'));
      return;
    }
    const url = URL.createObjectURL(blob);
    onAddPending({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      blob,
      url,
      seconds: Math.max(1, elapsedRef.current),
    });
  }

  async function startRecording() {
    if (totalCount >= MAX_VOICE_CLIPS) {
      setErr(t('voice.tooManyClips', { max: MAX_VOICE_CLIPS }));
      return;
    }
    setErr(null);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickRecorderMime();
      const opts: MediaRecorderOptions = { audioBitsPerSecond: VOICE_BITRATE };
      if (mimeType) opts.mimeType = mimeType;
      const rec = new MediaRecorder(stream, opts);
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (recorderRef.current !== rec) return;
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        if (recorderRef.current !== rec) return;
        stopTracks();
        recorderRef.current = null;
        setRecState('idle');
        flushChunks(chunks, rec.mimeType || mimeType || 'audio/webm');
      };
      rec.onerror = () => {
        if (recorderRef.current !== rec) return;
        stopTracks();
        recorderRef.current = null;
        setRecState('idle');
        flushChunks(chunks, rec.mimeType || mimeType || 'audio/webm');
        setErr(t('voice.micError'));
      };
      rec.start(1000);
      recorderRef.current = rec;
      streamRef.current = stream;
      elapsedRef.current = 0;
      setElapsed(0);
      setRecState('recording');
    } catch {
      stream?.getTracks().forEach((tr) => tr.stop());
      setErr(t('voice.micDenied'));
    }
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

  function onPickFiles(files: FileList | null) {
    if (!files?.length) return;
    setErr(null);
    let count = totalCount;
    for (const file of [...files]) {
      if (count >= MAX_VOICE_CLIPS) {
        setErr(t('voice.tooManyClips', { max: MAX_VOICE_CLIPS }));
        break;
      }
      if (file.size > MAX_VOICE_BYTES) {
        setErr(t('voice.fileTooLarge'));
        continue;
      }
      if (!normalizeUploadAudioType(file)) {
        setErr(t('voice.unsupportedAudio'));
        continue;
      }
      count++;
      onAddPending({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        blob: file,
        url: URL.createObjectURL(file),
        label: file.name,
      });
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  return (
    <fieldset className="group recipe-audio-group">
      <legend>{t('recipe.originalAudio')}</legend>
      <p className="hint">{t('voice.recipeAudioHint')}</p>

      {(existingPaths.length > 0 || pendingClips.length > 0) && (
        <ul className="voice-clips">
          {existingPaths.map((p, i) => (
            <li key={p} className="voice-clip">
              <div className="voice-clip-head">
                <span className="voice-clip-title">
                  <strong>{t('voice.partN', { n: i + 1 })}</strong>
                </span>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label={t('voice.removeClip')}
                  onClick={() => onRemoveExisting(p)}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
              <StorageAudio path={p} label={t('voice.partN', { n: i + 1 })} />
            </li>
          ))}
          {pendingClips.map((c, i) => (
            <li key={c.id} className="voice-clip">
              <div className="voice-clip-head">
                <span className="voice-clip-title">
                  <strong>{c.label || t('voice.partN', { n: existingPaths.length + i + 1 })}</strong>
                  {c.seconds != null && <span className="voice-clip-dur">{formatDuration(c.seconds)}</span>}
                </span>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label={t('voice.removeClip')}
                  onClick={() => onRemovePending(c.id)}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
              <audio className="voice-audio" controls preload="metadata" src={c.url} />
            </li>
          ))}
        </ul>
      )}

      {recState !== 'idle' ? (
        <div className={`voice-live${recState === 'paused' ? ' is-paused' : ''}`} role="status" aria-live="polite">
          <div className="voice-live-head">
            <span className="voice-dot" aria-hidden="true" />
            <strong>{recState === 'paused' ? t('voice.paused') : t('voice.listening')}</strong>
            <span className="voice-timer">{formatDuration(elapsed)}</span>
          </div>
          <div className="voice-controls">
            <button type="button" className="btn btn-soft" onClick={pauseOrResume}>
              <Icon name={recState === 'paused' ? 'play' : 'pause'} />
              {recState === 'paused' ? t('voice.resume') : t('voice.pause')}
            </button>
            <button type="button" className="btn btn-primary" onClick={stopRecording}>
              <Icon name="stop" /> {t('voice.stop')}
            </button>
          </div>
        </div>
      ) : (
        totalCount < MAX_VOICE_CLIPS && (
          <div className="btn-row">
            {canRecord && (
              <button type="button" className="btn btn-soft" onClick={() => void startRecording()}>
                <Icon name="mic" /> {totalCount > 0 ? t('voice.recordMore') : t('voice.addRecording')}
              </button>
            )}
            <label className="btn btn-soft voice-file-btn">
              <Icon name="download" className="voice-upload-icon" /> {t('voice.pickFile')}
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.m4a,.mp3,.ogg,.opus,.wav,.webm,.aac,.flac,.3gp"
                multiple
                hidden
                onChange={(e) => onPickFiles(e.target.files)}
              />
            </label>
          </div>
        )
      )}

      {err && <p className="form-error small">{err}</p>}
    </fieldset>
  );
}
