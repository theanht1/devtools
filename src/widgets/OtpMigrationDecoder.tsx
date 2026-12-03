import { useMemo, useState } from 'react';
import { loadImage } from '../lib/imageTools';
import { decodeQr, imageToRgba } from '../lib/qrDecode';
import { decodeMigrationUri, toOtpauthUri, type MigrationBatch } from '../lib/otpMigration';
import { Button, Textarea } from '../components/ui';

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      className="px-1.5 py-0 text-xs"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  );
}

function decodeAll(input: string): { batches: MigrationBatch[]; errors: string[] } {
  const batches: MigrationBatch[] = [];
  const errors: string[] = [];
  input.split(/\s+/).filter(Boolean).forEach((line, i) => {
    try {
      batches.push(decodeMigrationUri(line));
    } catch (e) {
      errors.push(`Code ${i + 1}: ${(e as Error).message}`);
    }
  });
  return { batches, errors };
}

export default function OtpMigrationDecoder() {
  const [input, setInput] = useState('');
  const [reveal, setReveal] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const { batches, errors } = useMemo(() => decodeAll(input), [input]);
  const accounts = batches.flatMap((b) => b.accounts);
  const expected = batches.find((b) => b.batchSize > 1)?.batchSize ?? 1;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setScanError(null);
    setScanning(true);
    try {
      const img = await loadImage(file);
      const text = await decodeQr(imageToRgba(img)).finally(() => URL.revokeObjectURL(img.src));
      if (text === null) setScanError('No QR code found in that image.');
      else setInput((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
    } catch {
      setScanError('Could not load image — this browser may not support the file format.');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-1.5"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onFile(e.dataTransfer.files[0]);
      }}
    >
      <Textarea
        className="min-h-14 shrink-0"
        rows={3}
        placeholder="otpauth-migration://offline?data=… (one per line for multiple export QR codes)"
        aria-label="Export URI"
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
        <input type="file" className="max-w-52 text-xs" accept="image/*" aria-label="Export QR image"
          onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        {scanning && <span className="text-xs text-muted">Scanning…</span>}
        <label className="flex items-center gap-1">
          <input type="checkbox" className="accent-accent" checked={reveal} onChange={(e) => setReveal(e.target.checked)} />
          Show secrets
        </label>
        {accounts.length > 0 && (
          <CopyButton label="Copy all URIs" value={accounts.map(toOtpauthUri).join('\n')} />
        )}
      </div>
      {scanError && <div className="text-xs text-danger">{scanError}</div>}
      {errors.map((e) => <div key={e} className="text-xs text-danger">{e}</div>)}
      {batches.length > 0 && batches.length < expected && (
        <div className="text-xs text-muted">
          This export was split into {expected} QR codes — add the other {expected - batches.length} to get every account.
        </div>
      )}
      {!input.trim() && (
        <div className="text-xs text-muted">
          Paste the text of a Google Authenticator "Transfer accounts" QR code, or upload a photo of it. Everything is decoded locally.
        </div>
      )}
      <div className="flex min-h-0 grow flex-col gap-1.5 overflow-auto">
        {accounts.map((a, i) => {
          const uri = toOtpauthUri(a);
          return (
            <div key={`${i}-${a.secret}`} className="rounded-md border border-border p-1.5 text-xs">
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate text-[13px] font-medium">
                  {a.issuer && <span>{a.issuer} · </span>}{a.name || <span className="text-muted">(no name)</span>}
                </span>
                <span className="shrink-0 text-muted">
                  {a.type.toUpperCase()} · {a.algorithm} · {a.digits} digits · {a.type === 'hotp' ? `counter ${a.counter}` : '30s'}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <code className="grow truncate font-mono" aria-label="Secret">
                  {reveal ? a.secret : '•'.repeat(Math.min(a.secret.length, 24))}
                </code>
                <CopyButton label="Secret" value={a.secret} />
                <CopyButton label="URI" value={uri} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
