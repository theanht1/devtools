import { useEffect, useState } from 'react';
import { loadImage } from '../lib/imageTools';
import { decodeQr, imageToRgba } from '../lib/qrDecode';
import { Button, Textarea } from '../components/ui';

function asHttpUrl(text: string): string | null {
  try {
    const url = new URL(text.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export default function QrReader() {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setText(null);
    setCopied(false);
    let img: HTMLImageElement;
    try {
      img = await loadImage(file);
    } catch {
      setPreviewUrl(null);
      setError('Could not load image — this browser may not support the file format.');
      return;
    }
    setPreviewUrl(img.src);
    setError(null);
    setScanning(true);
    let result: string | null;
    try {
      result = await decodeQr(imageToRgba(img));
    } catch (e) {
      setError(`Could not scan image: ${(e as Error).message}`);
      return;
    } finally {
      setScanning(false);
    }
    if (result === null) {
      setError('No QR code found. Try a sharper, closer, or better-lit photo.');
    } else {
      setText(result);
      setError(null);
    }
  };

  const copy = async () => {
    if (text === null) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
  };

  const link = text !== null ? asHttpUrl(text) : null;

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-1.5"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onFile(e.dataTransfer.files[0]);
      }}
      onPaste={(e) => {
        const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'));
        if (file) {
          e.preventDefault();
          onFile(file);
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <input type="file" className="text-xs" accept="image/*" aria-label="QR code image"
          onChange={(e) => onFile(e.target.files?.[0])} />
      </div>
      {!previewUrl && (
        <div className="text-xs text-muted">Upload, drop, or paste a photo of a QR code.</div>
      )}
      {previewUrl && (
        <img src={previewUrl} alt="uploaded QR code" style={{ maxWidth: '100%', maxHeight: 140, objectFit: 'contain' }} />
      )}
      {scanning && <div className="text-xs text-muted">Scanning…</div>}
      {text !== null && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
            {link && (
              <a className="text-[13px] text-accent underline" href={link} target="_blank" rel="noopener noreferrer">
                Open link
              </a>
            )}
          </div>
          <Textarea className="min-h-16 grow basis-auto" readOnly aria-label="Decoded text" value={text} />
        </>
      )}
      {error && <div className="text-xs whitespace-pre-wrap text-danger">{error}</div>}
    </div>
  );
}
