import { fromBase32 } from './base32';

export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';

export interface TotpConfig {
  secret: string; // base32
  algorithm: TotpAlgorithm;
  digits: number;
  period: number; // seconds
  issuer?: string;
  account?: string;
}

const HASHES: Record<TotpAlgorithm, string> = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' };

// RFC 4226 HOTP; TOTP (RFC 6238) is HOTP with counter = floor(unixTime / period).
export async function hotp(key: Uint8Array, counter: number, algorithm: TotpAlgorithm, digits: number): Promise<string> {
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setBigUint64(0, BigInt(counter));
  const cryptoKey = await crypto.subtle.importKey(
    'raw', key as BufferSource, { name: 'HMAC', hash: HASHES[algorithm] }, false, ['sign']
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, msg));
  const offset = mac[mac.length - 1] & 0x0f;
  const binary = new DataView(mac.buffer).getUint32(offset) & 0x7fffffff;
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function totpCounter(unixMs: number, period: number): number {
  return Math.floor(unixMs / 1000 / period);
}

export function totp(config: TotpConfig, unixMs: number, step = 0): Promise<string> {
  const key = fromBase32(config.secret);
  if (key.length === 0) throw new Error('Secret is empty');
  return hotp(key, totpCounter(unixMs, config.period) + step, config.algorithm, config.digits);
}

function normalizeAlgorithm(value: string | null): TotpAlgorithm {
  const v = (value ?? 'SHA1').toUpperCase().replace('-', '');
  if (v === 'SHA1' || v === 'SHA256' || v === 'SHA512') return v;
  throw new Error(`Unsupported algorithm "${value}"`);
}

// Accepts an otpauth://totp/… URI (Key Uri Format) or a bare base32 secret.
export function parseTotpInput(input: string, defaults: Omit<TotpConfig, 'secret'>): TotpConfig {
  const trimmed = input.trim();
  if (!/^otpauth:\/\//i.test(trimmed)) {
    fromBase32(trimmed); // validate
    return { ...defaults, secret: trimmed };
  }
  const url = new URL(trimmed);
  if (url.host.toLowerCase() !== 'totp') {
    throw new Error(`Only TOTP is supported (this is an otpauth://${url.host} URI)`);
  }
  const secret = url.searchParams.get('secret');
  if (!secret) throw new Error('URI has no secret parameter');
  fromBase32(secret);
  const label = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const [labelIssuer, account] = label.includes(':') ? label.split(/:(.*)/s) : ['', label];
  const digits = Number(url.searchParams.get('digits') ?? 6);
  const period = Number(url.searchParams.get('period') ?? 30);
  if (!Number.isInteger(digits) || digits < 1 || digits > 10) throw new Error(`Invalid digits "${digits}"`);
  if (!Number.isInteger(period) || period < 1) throw new Error(`Invalid period "${period}"`);
  return {
    secret,
    algorithm: normalizeAlgorithm(url.searchParams.get('algorithm')),
    digits,
    period,
    issuer: url.searchParams.get('issuer') ?? labelIssuer,
    account: account.trim(),
  };
}
