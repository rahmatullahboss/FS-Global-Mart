/**
 * Pure TypeScript ISO/IEC 15417 Code 128 encoder.
 * Supports Code 128-B (printable ASCII 32..126, Start Code B = 104)
 * and Code 128-C (even-length decimal digit pairs 00..99, Start Code C = 105)
 * with modulo-103 checksum and Stop Pattern (106).
 */

export const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
  '211214', '211232', '2331112',
];

export const START_CODE_B = 104;
export const START_CODE_C = 105;
export const STOP_CODE = 106;

function codesToBinaryPattern(codes: number[]): string {
  let out = '';
  for (const code of codes) {
    const widths = CODE128_PATTERNS[code];
    if (!widths) {
      throw new Error(`Invalid Code128 symbol code: ${code}`);
    }
    for (let j = 0; j < widths.length; j++) {
      const bit = j % 2 === 0 ? '1' : '0';
      out += bit.repeat(Number(widths[j]));
    }
  }
  return out;
}

/**
 * Encodes printable ASCII (32..126) using Code 128-B into a binary module string ('1' = bar, '0' = space).
 */
export function encodeCode128BPattern(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error('Barcode value cannot be empty.');
  }
  for (let i = 0; i < trimmed.length; i++) {
    const cc = trimmed.charCodeAt(i);
    if (cc < 32 || cc > 126) {
      throw new Error(`Unsupported character "${trimmed[i]}" for Code 128-B.`);
    }
  }
  const codes: number[] = [START_CODE_B];
  let checksum = START_CODE_B;
  for (let i = 0; i < trimmed.length; i++) {
    const val = trimmed.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(STOP_CODE);
  return codesToBinaryPattern(codes);
}

/**
 * Encodes an even-length string of decimal digits ('0'-'9') using Code 128-C (2 digits per symbol).
 */
export function encodeCode128CPattern(digits: string): string {
  const trimmed = digits.trim();
  if (!/^(?:[0-9]{2})+$/.test(trimmed)) {
    throw new Error('Code 128-C requires a non-empty even-length string of digits (0-9).');
  }
  const codes: number[] = [START_CODE_C];
  let checksum = START_CODE_C;
  for (let i = 0, pos = 1; i < trimmed.length; i += 2, pos += 1) {
    const val = Number(trimmed.slice(i, i + 2));
    codes.push(val);
    checksum += val * pos;
  }
  codes.push(checksum % 103);
  codes.push(STOP_CODE);
  return codesToBinaryPattern(codes);
}

/**
 * Automatically selects Code 128-C for even-length numeric strings (2x denser)
 * and falls back to Code 128-B for alphanumeric or odd-length codes.
 */
export function encodeProductBarcodePattern(scanCode: string): string {
  const trimmed = scanCode.trim();
  if (/^(?:[0-9]{2})+$/.test(trimmed)) {
    return encodeCode128CPattern(trimmed);
  }
  return encodeCode128BPattern(trimmed);
}

/**
 * Converts a binary pattern ('1'/'0') into bar runs with quiet zones for SVG/PDF rendering.
 */
export function patternToBarRuns(
  pattern: string,
  quietModules = 10
): { bars: Array<{ x: number; w: number }>; totalModules: number } {
  const bars: Array<{ x: number; w: number }> = [];
  let i = 0;
  while (i < pattern.length) {
    if (pattern[i] === '1') {
      const start = i;
      while (i < pattern.length && pattern[i] === '1') i++;
      bars.push({ x: quietModules + start, w: i - start });
    } else {
      i++;
    }
  }
  return {
    bars,
    totalModules: pattern.length + quietModules * 2,
  };
}
