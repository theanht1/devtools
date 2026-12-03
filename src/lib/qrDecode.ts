import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

// Serve the .wasm from our own bundle; zxing-wasm defaults to a CDN otherwise.
prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
  },
});

const READER_OPTIONS: ReaderOptions = {
  formats: ['QRCode', 'MicroQRCode', 'rMQRCode'],
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  tryDenoise: true,
  maxNumberOfSymbols: 1,
};

export interface RgbaImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export async function decodeQr(image: RgbaImage): Promise<string | null> {
  const [hit] = await readBarcodes(image as ImageData, READER_OPTIONS);
  return hit?.text ?? null;
}

export function imageToRgba(img: HTMLImageElement): RgbaImage {
  const { naturalWidth: width, naturalHeight: height } = img;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available in this browser');
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, width, height);
}
