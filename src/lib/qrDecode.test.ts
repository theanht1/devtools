import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import QRCode from 'qrcode';
import { prepareZXingModule } from 'zxing-wasm/reader';
import { decodeQr } from './qrDecode';

// The app serves the .wasm via a Vite URL; under Node, hand it the bytes directly.
const wasmPath = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm');
prepareZXingModule({
  overrides: {
    instantiateWasm: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance) => void) => {
      WebAssembly.instantiate(readFileSync(wasmPath), imports).then(({ instance }) => done(instance));
      return {};
    },
  },
});

// Render a real QR code into an RGBA buffer (with a quiet zone) so the decoder
// runs against genuine module data rather than a mock.
function renderQr(text: string, { scale = 4, margin = 4, invert = false } = {}) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = (modules.size + margin * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const mx = Math.floor(x / scale) - margin;
      const my = Math.floor(y / scale) - margin;
      const inside = mx >= 0 && my >= 0 && mx < modules.size && my < modules.size;
      const dark = inside && modules.get(my, mx) === 1;
      const v = dark !== invert ? 0 : 255;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width: size, height: size };
}

describe('decodeQr', () => {
  it('decodes the text of a QR code', async () => {
    const { data, width, height } = renderQr('https://example.com/path?q=1');
    expect(await decodeQr({ data, width, height })).toBe('https://example.com/path?q=1');
  });

  it('decodes multi-line unicode text', async () => {
    const text = 'Xin chào 👋\nline two';
    const { data, width, height } = renderQr(text);
    expect(await decodeQr({ data, width, height })).toBe(text);
  });

  it('decodes an inverted (light-on-dark) code', async () => {
    const { data, width, height } = renderQr('inverted', { invert: true });
    expect(await decodeQr({ data, width, height })).toBe('inverted');
  });

  it('returns null when there is no QR code', async () => {
    const data = new Uint8ClampedArray(100 * 100 * 4).fill(255);
    expect(await decodeQr({ data, width: 100, height: 100 })).toBeNull();
  });
});
