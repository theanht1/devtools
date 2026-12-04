import { useEffect, useMemo, useState } from 'react';
import { parseTotpInput, totp, totpCounter, type TotpAlgorithm, type TotpConfig } from '../lib/totp';
import { Button, Input, Select } from '../components/ui';

// Split into two halves like authenticator apps: "123 456", "1234 5678".
const groupDigits = (code: string) => {
  const mid = Math.floor(code.length / 2);
  return `${code.slice(0, mid)} ${code.slice(mid)}`;
};

export default function TotpGenerator() {
  const [input, setInput] = useState('');
  const [algorithm, setAlgorithm] = useState<TotpAlgorithm>('SHA1');
  const [digits, setDigits] = useState(6);
  const [period, setPeriod] = useState(30);
  const [now, setNow] = useState(() => Date.now());
  const [codes, setCodes] = useState<{ current: string; next: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const parsed = useMemo((): { config: TotpConfig; fromUri: boolean } | { error: string } | null => {
    if (!input.trim()) return null;
    try {
      return {
        config: parseTotpInput(input, { algorithm, digits, period }),
        fromUri: /^\s*otpauth:/i.test(input),
      };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [input, algorithm, digits, period]);

  const config = parsed && 'config' in parsed ? parsed.config : null;
  const counter = config ? totpCounter(now, config.period) : null;

  useEffect(() => {
    if (!config || counter === null) {
      setCodes(null);
      return;
    }
    let cancelled = false;
    const windowStart = counter * config.period * 1000;
    Promise.all([totp(config, windowStart), totp(config, windowStart, 1)])
      .then(([current, next]) => {
        if (!cancelled) setCodes({ current, next });
      })
      .catch(() => {
        if (!cancelled) setCodes(null);
      });
    return () => {
      cancelled = true;
    };
  }, [config, counter]);

  useEffect(() => setCopied(false), [codes?.current]);

  const remaining = config ? config.period - ((now / 1000) % config.period) : 0;
  const fromUri = parsed !== null && 'config' in parsed && parsed.fromUri;

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5">
      <Input
        className="font-mono"
        placeholder="Base32 secret or otpauth://totp/… URI"
        aria-label="TOTP secret"
        autoComplete="off"
        spellCheck={false}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
        <Select aria-label="Algorithm" value={config?.algorithm ?? algorithm} disabled={fromUri}
          onChange={(e) => setAlgorithm(e.target.value as TotpAlgorithm)}>
          <option value="SHA1">SHA1</option>
          <option value="SHA256">SHA256</option>
          <option value="SHA512">SHA512</option>
        </Select>
        <Select aria-label="Digits" value={config?.digits ?? digits} disabled={fromUri}
          onChange={(e) => setDigits(Number(e.target.value))}>
          {(fromUri && config && ![6, 7, 8].includes(config.digits) ? [config.digits, 6, 7, 8] : [6, 7, 8]).map((d) => (
            <option key={d} value={d}>{d} digits</option>
          ))}
        </Select>
        <label className="flex items-center gap-1">
          Period
          <Input type="number" min={1} aria-label="Period" style={{ width: 64 }} disabled={fromUri}
            value={config?.period ?? period}
            onChange={(e) => setPeriod(Math.max(1, Math.floor(Number(e.target.value)) || 30))} />
          s
        </label>
      </div>
      {fromUri && config && (config.issuer || config.account) && (
        <div className="truncate text-[13px] font-medium">
          {config.issuer}{config.issuer && config.account ? ' · ' : ''}{config.account}
        </div>
      )}
      {parsed && 'error' in parsed && <div className="text-xs text-danger">{parsed.error}</div>}
      {!input.trim() && (
        <div className="text-xs text-muted">
          Paste a TOTP secret (e.g. from the Google Authenticator Export Decoder) to see its current code. Nothing leaves your browser.
        </div>
      )}
      {config && codes && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <span className="font-mono text-3xl tracking-wider" aria-label="Current code">{groupDigits(codes.current)}</span>
            <Button onClick={async () => {
              await navigator.clipboard.writeText(codes.current);
              setCopied(true);
            }}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
          <div className="h-1 overflow-hidden rounded bg-border">
            <div
              className={remaining <= 5 ? 'h-full bg-danger' : 'h-full bg-accent'}
              style={{ width: `${(remaining / config.period) * 100}%`, transition: 'width 0.5s linear' }}
            />
          </div>
          <div className="flex justify-between text-xs text-muted">
            <span>Expires in {Math.ceil(remaining)}s</span>
            <span>Next: <span className="font-mono" aria-label="Next code">{groupDigits(codes.next)}</span></span>
          </div>
        </div>
      )}
    </div>
  );
}
