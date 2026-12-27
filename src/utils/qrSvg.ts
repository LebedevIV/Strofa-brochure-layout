import qrcode from 'qrcode-generator';

export interface QrMatrix {
  moduleCount: number;
  pathData: string;
}

/**
 * Generates a crisp single-path SVG vector QR matrix entirely locally in the browser
 * (zero network requests, safe for secret invite links and offline standalone HTML).
 */
export function buildLocalQrMatrix(
  payload: string,
  errorCorrection: 'L' | 'M' | 'Q' | 'H' = 'M'
): QrMatrix {
  const qr = qrcode(0, errorCorrection);
  qr.addData(payload, 'Byte');
  qr.make();

  const moduleCount = qr.getModuleCount();
  const segments: string[] = [];

  for (let row = 0; row < moduleCount; row += 1) {
    let runStart = -1;
    for (let col = 0; col <= moduleCount; col += 1) {
      const dark = col < moduleCount && qr.isDark(row, col);
      if (dark && runStart < 0) {
        runStart = col;
      } else if (!dark && runStart >= 0) {
        const width = col - runStart;
        segments.push(`M${runStart},${row}h${width}v1h-${width}z`);
        runStart = -1;
      }
    }
  }

  return {
    moduleCount,
    pathData: segments.join(''),
  };
}
