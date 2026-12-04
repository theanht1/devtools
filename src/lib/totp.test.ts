import { fromBase32, toBase32 } from './base32';
import { parseTotpInput, totp } from './totp';

const enc = new TextEncoder();
const DEFAULTS = { algorithm: 'SHA1', digits: 6, period: 30 } as const;

describe('base32', () => {
  it('encodes without padding and round-trips', () => {
    expect(toBase32(enc.encode('f'))).toBe('MY');
    expect(toBase32(new Uint8Array([...enc.encode('Hello!'), 0xde, 0xad, 0xbe, 0xef]))).toBe('JBSWY3DPEHPK3PXP');
    expect(fromBase32('JBSWY3DPEHPK3PXP')).toEqual(new Uint8Array([...enc.encode('Hello!'), 0xde, 0xad, 0xbe, 0xef]));
  });

  it('decodes leniently and rejects invalid characters', () => {
    expect(fromBase32('jbsw y3dp-ehpk 3pxp==')).toEqual(fromBase32('JBSWY3DPEHPK3PXP'));
    expect(() => fromBase32('ABC1')).toThrow(/Invalid base32 character "1"/);
  });
});

describe('totp', () => {
  // RFC 6238 Appendix B test vectors (8 digits, 30s period).
  const seeds = {
    SHA1: '12345678901234567890',
    SHA256: '12345678901234567890123456789012',
    SHA512: '1234567890123456789012345678901234567890123456789012345678901234',
  } as const;
  const vectors: [number, string, string, string][] = [
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1234567890, '89005924', '91819424', '93441116'],
    [20000000000, '65353130', '77737706', '47863826'],
  ];

  for (const [time, sha1, sha256, sha512] of vectors) {
    it(`matches RFC 6238 at T=${time}`, async () => {
      const at = time * 1000;
      const config = (algorithm: keyof typeof seeds) =>
        ({ secret: toBase32(enc.encode(seeds[algorithm])), algorithm, digits: 8, period: 30 });
      expect(await totp(config('SHA1'), at)).toBe(sha1);
      expect(await totp(config('SHA256'), at)).toBe(sha256);
      expect(await totp(config('SHA512'), at)).toBe(sha512);
    });
  }

  it('produces the 6-digit code and the next window code', async () => {
    const config = { secret: toBase32(enc.encode(seeds.SHA1)), ...DEFAULTS };
    expect(await totp(config, 59_000)).toBe('287082');
    expect(await totp(config, 59_000, 1)).toBe(await totp(config, 89_000));
  });
});

describe('parseTotpInput', () => {
  it('accepts a bare secret with the given defaults', () => {
    expect(parseTotpInput(' JBSWY3DPEHPK3PXP ', DEFAULTS)).toEqual({ ...DEFAULTS, secret: 'JBSWY3DPEHPK3PXP' });
  });

  it('parses an otpauth URI with parameters and label', () => {
    expect(parseTotpInput(
      'otpauth://totp/ACME%20Co:john%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=ACME+Co&algorithm=SHA256&digits=8&period=60',
      DEFAULTS
    )).toEqual({
      secret: 'JBSWY3DPEHPK3PXP', algorithm: 'SHA256', digits: 8, period: 60, issuer: 'ACME Co', account: 'john@example.com',
    });
  });

  it('defaults URI parameters and takes the issuer from the label', () => {
    expect(parseTotpInput('otpauth://totp/GitHub:alice?secret=JBSWY3DPEHPK3PXP', DEFAULTS)).toMatchObject({
      algorithm: 'SHA1', digits: 6, period: 30, issuer: 'GitHub', account: 'alice',
    });
  });

  it('rejects HOTP URIs, missing secrets, and bad secrets', () => {
    expect(() => parseTotpInput('otpauth://hotp/x?secret=JBSWY3DP&counter=1', DEFAULTS)).toThrow(/Only TOTP/);
    expect(() => parseTotpInput('otpauth://totp/x?issuer=y', DEFAULTS)).toThrow(/no secret/);
    expect(() => parseTotpInput('not a secret!', DEFAULTS)).toThrow(/Invalid base32/);
  });
});
