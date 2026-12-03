// Decoder for Google Authenticator's "Transfer accounts" export:
//   otpauth-migration://offline?data=<base64 MigrationPayload protobuf>

export type OtpType = 'totp' | 'hotp';
export type OtpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512' | 'MD5';

export interface OtpAccount {
  issuer: string;
  name: string;
  secret: string; // base32, no padding
  type: OtpType;
  algorithm: OtpAlgorithm;
  digits: 6 | 8;
  counter: number;
}

export interface MigrationBatch {
  accounts: OtpAccount[];
  batchSize: number;
  batchIndex: number;
  batchId: number;
}

const ALGORITHMS: Record<number, OtpAlgorithm> = { 0: 'SHA1', 1: 'SHA1', 2: 'SHA256', 3: 'SHA512', 4: 'MD5' };

class ProtoReader {
  private pos = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  get done() {
    return this.pos >= this.bytes.length;
  }

  varint(): number {
    let result = 0;
    let multiplier = 1;
    for (;;) {
      if (this.pos >= this.bytes.length) throw new Error('Truncated payload');
      const b = this.bytes[this.pos++];
      result += (b & 0x7f) * multiplier;
      if (b < 0x80) return result;
      multiplier *= 128;
      if (multiplier > 2 ** 63) throw new Error('Malformed varint');
    }
  }

  bytesField(): Uint8Array {
    const len = this.varint();
    if (this.pos + len > this.bytes.length) throw new Error('Truncated payload');
    const out = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }

  skip(wireType: number) {
    if (wireType === 0) this.varint();
    else if (wireType === 2) this.bytesField();
    else if (wireType === 1) this.pos += 8;
    else if (wireType === 5) this.pos += 4;
    else throw new Error(`Unsupported protobuf wire type ${wireType}`);
  }
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function toBase32(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

const utf8 = new TextDecoder();

function parseAccount(bytes: Uint8Array): OtpAccount {
  const r = new ProtoReader(bytes);
  const account: OtpAccount = { issuer: '', name: '', secret: '', type: 'totp', algorithm: 'SHA1', digits: 6, counter: 0 };
  while (!r.done) {
    const tag = r.varint();
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field === 1 && wire === 2) account.secret = toBase32(r.bytesField());
    else if (field === 2 && wire === 2) account.name = utf8.decode(r.bytesField());
    else if (field === 3 && wire === 2) account.issuer = utf8.decode(r.bytesField());
    else if (field === 4 && wire === 0) account.algorithm = ALGORITHMS[r.varint()] ?? 'SHA1';
    else if (field === 5 && wire === 0) account.digits = r.varint() === 2 ? 8 : 6;
    else if (field === 6 && wire === 0) account.type = r.varint() === 1 ? 'hotp' : 'totp';
    else if (field === 7 && wire === 0) account.counter = r.varint();
    else r.skip(wire);
  }
  return account;
}

function payloadBytes(uri: string): Uint8Array {
  const trimmed = uri.trim();
  if (!/^otpauth-migration:\/\//i.test(trimmed)) {
    throw new Error('Not a Google Authenticator export — expected otpauth-migration://offline?data=…');
  }
  // Read `data` from the raw query: URLSearchParams would turn base64 '+' into spaces.
  const raw = trimmed.split('?')[1]?.split('&').find((p) => p.startsWith('data='))?.slice(5);
  if (!raw) throw new Error('Export URI has no data parameter');
  let bin: string;
  try {
    const b64 = decodeURIComponent(raw).replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
    bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='));
  } catch {
    throw new Error('Export data is not valid base64');
  }
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function decodeMigrationUri(uri: string): MigrationBatch {
  const r = new ProtoReader(payloadBytes(uri));
  const batch: MigrationBatch = { accounts: [], batchSize: 1, batchIndex: 0, batchId: 0 };
  while (!r.done) {
    const tag = r.varint();
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field === 1 && wire === 2) batch.accounts.push(parseAccount(r.bytesField()));
    else if (field === 3 && wire === 0) batch.batchSize = r.varint();
    else if (field === 4 && wire === 0) batch.batchIndex = r.varint();
    else if (field === 5 && wire === 0) batch.batchId = r.varint();
    else r.skip(wire);
  }
  return batch;
}

// Standard otpauth:// URI (Key Uri Format) that other authenticator apps import.
export function toOtpauthUri(a: OtpAccount): string {
  const hasIssuerPrefix = a.issuer !== '' && a.name.startsWith(`${a.issuer}:`);
  const label = a.issuer && !hasIssuerPrefix ? `${a.issuer}:${a.name}` : a.name;
  const params = new URLSearchParams({ secret: a.secret });
  if (a.issuer) params.set('issuer', a.issuer);
  params.set('algorithm', a.algorithm);
  params.set('digits', String(a.digits));
  if (a.type === 'hotp') params.set('counter', String(a.counter));
  else params.set('period', '30');
  return `otpauth://${a.type}/${encodeURIComponent(label).replace(/%3A/g, ':')}?${params}`;
}
