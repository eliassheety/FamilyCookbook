import { useEffect, useState } from 'react';
import { forgetImageUrl, useImageUrl } from './StorageImage';

/** Resolves a Firebase Storage audio path and renders a native mobile-friendly audio player. */
export function StorageAudio({ path, label }: { path: string; label?: string }) {
  const [retry, setRetry] = useState(0);
  useEffect(() => setRetry(0), [path]);
  const url = useImageUrl(path, retry, true);

  if (!url) return <div className="voice-audio-loading" aria-busy="true" />;
  return (
    <audio
      className="voice-audio"
      controls
      preload="metadata"
      src={url}
      aria-label={label}
      onError={() => {
        if (retry === 0 && !/^(https?:|blob:|data:)/.test(path)) {
          forgetImageUrl(path);
          setRetry(1);
        }
      }}
    />
  );
}
