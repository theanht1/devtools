import { decodeMigrationUri, toBase32, toOtpauthUri } from './otpMigration';

// Minimal protobuf encoder for building MigrationPayload fixtures.
function varint(n: number): number[] {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n % 128) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
}
const enc = new TextEncoder();
const lenField = (field: number, bytes: Uint8Array | number[]) => [...varint(field * 8 + 2), ...varint(bytes.length), ...bytes];
const intField = (field: number, n: number) => [...varint(field * 8), ...varint(n)];

// "Hello!" + 0xDEADBEEF is the classic RFC-style vector for base32 JBSWY3DPEHPK3PXP.
const SECRET = [...enc.encode('Hello!'), 0xde, 0xad, 0xbe, 0xef];

function account(o: { name: string; issuer?: string; algorithm?: number; digits?: number; type?: number; counter?: number }) {
  return [
    ...lenField(1, SECRET),
    ...lenField(2, enc.encode(o.name)),
    ...(o.issuer ? lenField(3, enc.encode(o.issuer)) : []),
    ...intField(4, o.algorithm ?? 1),
    ...intField(5, o.digits ?? 1),
    ...intField(6, o.type ?? 2),
    ...(o.counter !== undefined ? intField(7, o.counter) : []),
  ];
}

function migrationUri(accounts: number[][], batch = { size: 1, index: 0, id: 42 }, { urlEncode = true } = {}) {
  const payload = [
    ...accounts.flatMap((a) => lenField(1, a)),
    ...intField(2, 1),
    ...intField(3, batch.size),
    ...intField(4, batch.index),
    ...intField(5, batch.id),
  ];
  const b64 = btoa(String.fromCharCode(...payload));
  return `otpauth-migration://offline?data=${urlEncode ? encodeURIComponent(b64) : b64}`;
}

describe('toBase32', () => {
  it('encodes without padding', () => {
    expect(toBase32(new Uint8Array(SECRET))).toBe('JBSWY3DPEHPK3PXP');
    expect(toBase32(enc.encode('f'))).toBe('MY');
  });
});

describe('decodeMigrationUri', () => {
  it('decodes TOTP and HOTP accounts with their parameters', () => {
    const batch = decodeMigrationUri(migrationUri([
      account({ name: 'alice@example.com', issuer: 'GitHub' }),
      account({ name: 'bob', issuer: 'Bank', algorithm: 3, digits: 2, type: 1, counter: 300 }),
    ], { size: 2, index: 1, id: 7 }));

    expect(batch).toMatchObject({ batchSize: 2, batchIndex: 1, batchId: 7 });
    expect(batch.accounts).toEqual([
      { issuer: 'GitHub', name: 'alice@example.com', secret: 'JBSWY3DPEHPK3PXP', type: 'totp', algorithm: 'SHA1', digits: 6, counter: 0 },
      { issuer: 'Bank', name: 'bob', secret: 'JBSWY3DPEHPK3PXP', type: 'hotp', algorithm: 'SHA512', digits: 8, counter: 300 },
    ]);
  });

  it('accepts unescaped base64 (with + and /) and surrounding whitespace', () => {
    // Long unicode name forces '+' and '/' into the base64 output.
    const uri = migrationUri([account({ name: 'ÿÿÿ~~~???>>>' })], undefined, { urlEncode: false });
    expect(uri).toMatch(/[+/]/);
    expect(decodeMigrationUri(`  ${uri}\n`).accounts[0].name).toBe('ÿÿÿ~~~???>>>');
  });

  it('rejects non-export input', () => {
    expect(() => decodeMigrationUri('otpauth://totp/x?secret=ABC')).toThrow(/otpauth-migration/);
    expect(() => decodeMigrationUri('otpauth-migration://offline')).toThrow(/no data/);
    expect(() => decodeMigrationUri('otpauth-migration://offline?data=CgUK')).toThrow(/Truncated/);
    expect(() => decodeMigrationUri('otpauth-migration://offline?data=%%%')).toThrow(/not valid base64/);
  });
});

describe('toOtpauthUri', () => {
  const base = { secret: 'JBSWY3DPEHPK3PXP', type: 'totp', algorithm: 'SHA1', digits: 6, counter: 0 } as const;

  it('builds a TOTP key URI with an issuer-prefixed label', () => {
    expect(toOtpauthUri({ ...base, issuer: 'GitHub', name: 'alice@example.com' })).toBe(
      'otpauth://totp/GitHub:alice%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA1&digits=6&period=30'
    );
  });

  it('does not double the issuer prefix and includes the HOTP counter', () => {
    expect(toOtpauthUri({ ...base, type: 'hotp', counter: 5, issuer: 'Acme Co', name: 'Acme Co:bob' })).toBe(
      'otpauth://hotp/Acme%20Co:bob?secret=JBSWY3DPEHPK3PXP&issuer=Acme+Co&algorithm=SHA1&digits=6&counter=5'
    );
  });
});
