import zlib from 'node:zlib';

// ============================================================================
// Built-in 5x7 pixel font for crisp, dependency-free synthetic DEMO diagrams
// ============================================================================

const FONT_5X7: Record<string, readonly string[]> = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
};

type Rgb = readonly [number, number, number];

interface RgbCanvas {
  width: number;
  height: number;
  data: Uint8Array;
}

function createCanvas(width: number, height: number, bg: Rgb): RgbCanvas {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 3] = bg[0];
    data[i * 3 + 1] = bg[1];
    data[i * 3 + 2] = bg[2];
  }
  return { width, height, data };
}

function fillRect(canvas: RgbCanvas, x: number, y: number, w: number, h: number, color: Rgb): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(canvas.width, Math.floor(x + w));
  const y1 = Math.min(canvas.height, Math.floor(y + h));
  for (let py = y0; py < y1; py += 1) {
    let offset = (py * canvas.width + x0) * 3;
    for (let px = x0; px < x1; px += 1) {
      canvas.data[offset] = color[0];
      canvas.data[offset + 1] = color[1];
      canvas.data[offset + 2] = color[2];
      offset += 3;
    }
  }
}

function strokeRect(
  canvas: RgbCanvas,
  x: number,
  y: number,
  w: number,
  h: number,
  thickness: number,
  color: Rgb,
): void {
  fillRect(canvas, x, y, w, thickness, color);
  fillRect(canvas, x, y + h - thickness, w, thickness, color);
  fillRect(canvas, x, y, thickness, h, color);
  fillRect(canvas, x + w - thickness, y, thickness, h, color);
}

function drawText(
  canvas: RgbCanvas,
  text: string,
  x: number,
  y: number,
  scale: number,
  color: Rgb,
): void {
  const upper = text.toUpperCase();
  let cursorX = x;
  for (const ch of upper) {
    const glyph = FONT_5X7[ch] ?? FONT_5X7[' ']!;
    for (let row = 0; row < glyph.length; row += 1) {
      const line = glyph[row]!;
      for (let col = 0; col < line.length; col += 1) {
        if (line[col] === '1') {
          fillRect(canvas, cursorX + col * scale, y + row * scale, scale, scale, color);
        }
      }
    }
    cursorX += 6 * scale;
  }
}

export type SyntheticDiagramVariant = 'PACK_SILHOUETTE' | 'INSPECTION_CARD' | 'WORKSTATION_REF';

export interface SyntheticImageSpec {
  variant: SyntheticDiagramVariant;
  evidenceCode: string;
  title: string;
  subtitle: string;
  tagLine: string;
  specLines: readonly string[];
  accentColor?: Rgb;
}

function renderDiagramCanvas(spec: SyntheticImageSpec): RgbCanvas {
  const width = 640;
  const height = 360;
  const bg: Rgb = [245, 247, 250];
  const dark: Rgb = [24, 34, 48];
  const muted: Rgb = [88, 102, 120];
  const amber: Rgb = [217, 119, 6];
  const accent: Rgb = spec.accentColor ?? [29, 78, 216];
  const white: Rgb = [255, 255, 255];
  const border: Rgb = [203, 213, 225];

  const c = createCanvas(width, height, bg);

  // Outer card frame + DEMO banner
  strokeRect(c, 0, 0, width, height, 3, dark);
  fillRect(c, 3, 3, width - 6, 42, dark);
  fillRect(c, 16, 12, 74, 24, amber);
  drawText(c, 'DEMO', 29, 17, 2, white);
  drawText(c, 'VOLTWORKS BATTERY OPERATIONS - SYNTHETIC', 104, 17, 2, white);

  // Title + Evidence Code
  drawText(c, spec.title.slice(0, 38), 20, 58, 2, dark);
  drawText(c, `${spec.evidenceCode} | ${spec.subtitle}`.slice(0, 58), 20, 80, 1, muted);

  // Left illustrative schematic box
  fillRect(c, 20, 100, 260, 204, white);
  strokeRect(c, 20, 100, 260, 204, 2, border);

  if (spec.variant === 'PACK_SILHOUETTE') {
    // Stylized generic battery pack silhouette (non-OEM illustrative diagram)
    fillRect(c, 60, 126, 40, 16, muted);
    fillRect(c, 200, 126, 40, 16, muted);
    fillRect(c, 42, 142, 216, 122, [230, 238, 248]);
    strokeRect(c, 42, 142, 216, 122, 3, dark);

    // Modular block grid (illustrative only)
    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        const bx = 56 + col * 48;
        const by = 158 + row * 46;
        fillRect(c, bx, by, 40, 36, accent);
        strokeRect(c, bx, by, 40, 36, 1, dark);
      }
    }
    fillRect(c, 56, 272, 188, 22, amber);
    drawText(c, spec.tagLine.slice(0, 26), 64, 279, 1, white);
  } else if (spec.variant === 'INSPECTION_CARD') {
    // Visual inspection placard with synthetic condition blocks & decorative barcode stripes
    fillRect(c, 34, 114, 232, 32, accent);
    drawText(c, 'VISUAL INSPECTION PLACARD', 46, 126, 1, white);

    const labels = ['ENCLOSURE', 'LABEL ID', 'CONNECTOR', 'DOSSIER'];
    for (let i = 0; i < labels.length; i += 1) {
      const by = 156 + i * 24;
      fillRect(c, 34, by, 14, 14, amber);
      drawText(c, `${labels[i]} : DEMO LOGGED`, 56, by + 3, 1, dark);
    }

    // Synthetic decorative barcode bars (illustrative graphic, not a real serial)
    for (let i = 0; i < 34; i += 1) {
      if (i % 2 === 0 || i % 5 === 0) {
        fillRect(c, 36 + i * 6, 258, i % 3 === 0 ? 4 : 2, 22, dark);
      }
    }
    drawText(c, spec.tagLine.slice(0, 30), 36, 286, 1, muted);
  } else {
    // Documentation workstation / desk reference schematic
    fillRect(c, 34, 114, 232, 30, dark);
    drawText(c, 'DOCUMENTATION STATION', 54, 125, 1, white);

    fillRect(c, 42, 160, 100, 62, [224, 236, 250]);
    strokeRect(c, 42, 160, 100, 62, 2, accent);
    drawText(c, 'TABLET', 70, 186, 1, dark);

    fillRect(c, 158, 160, 100, 62, [254, 243, 199]);
    strokeRect(c, 158, 160, 100, 62, 2, amber);
    drawText(c, 'PRINTER', 184, 186, 1, dark);

    fillRect(c, 42, 236, 216, 48, [241, 245, 249]);
    strokeRect(c, 42, 236, 216, 48, 2, muted);
    drawText(c, spec.tagLine.slice(0, 30), 52, 256, 1, dark);
  }

  // Right metadata card
  fillRect(c, 296, 100, 324, 204, white);
  strokeRect(c, 296, 100, 324, 204, 2, border);
  fillRect(c, 296, 100, 324, 28, [238, 242, 247]);
  drawText(c, 'SYNTHETIC DEMO METADATA', 308, 110, 1, dark);

  for (let i = 0; i < Math.min(spec.specLines.length, 6); i += 1) {
    drawText(c, spec.specLines[i]!.slice(0, 48), 308, 142 + i * 24, 1, dark);
  }

  // Bottom disclaimer bar
  fillRect(c, 3, height - 38, width - 6, 35, [254, 243, 199]);
  strokeRect(c, 3, height - 38, width - 6, 2, 1, amber);
  drawText(c, 'SYNTHETIC DEMO ARTIFACT - NOT REAL OEM OR FIELD EVIDENCE', 20, height - 24, 1, dark);

  return c;
}

// ============================================================================
// Pure-TS PNG Encoder (RFC 2083, valid CRC-32 + zlib IDAT + tEXt metadata)
// ============================================================================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, payload: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(payload.length, 0);
  const crcInput = Buffer.concat([typeBuf, payload]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, payload, crcBuf]);
}

export function generateSyntheticDemoPng(spec: SyntheticImageSpec): Buffer {
  const canvas = renderDiagramCanvas(spec);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(canvas.width, 0);
  ihdr.writeUInt32BE(canvas.height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = canvas.width * 3;
  const raw = Buffer.alloc((stride + 1) * canvas.height);
  for (let y = 0; y < canvas.height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter type 0
    raw.set(canvas.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });

  const textMeta = Buffer.from(
    `Comment\0SYNTHETIC DEMO IMAGE (${spec.evidenceCode}) - VoltWorks Battery Operations. Not a real OEM photograph.`,
    'latin1',
  );

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('tEXt', textMeta),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// Pure-TS Baseline JFIF JPEG Encoder (YCbCr 4:4:4, Annex K Huffman + COM tag)
// ============================================================================

const ZIGZAG = [
  0, 1, 5, 6, 14, 15, 27, 28, 2, 4, 7, 13, 16, 26, 29, 42, 3, 8, 12, 17, 25, 30, 41, 43, 9, 11, 18,
  24, 31, 40, 44, 53, 10, 19, 23, 32, 39, 45, 52, 54, 20, 22, 33, 38, 46, 51, 55, 60, 21, 34, 37,
  47, 50, 56, 59, 61, 35, 36, 48, 49, 57, 58, 62, 63,
];

const QUANT_Y = [
  8, 6, 5, 8, 12, 20, 26, 31, 6, 6, 7, 10, 13, 29, 30, 28, 7, 7, 8, 12, 20, 29, 35, 28, 7, 9, 11,
  15, 26, 44, 40, 31, 9, 11, 19, 28, 34, 55, 52, 39, 12, 18, 28, 32, 41, 52, 57, 46, 25, 32, 39, 44,
  52, 61, 60, 51, 36, 46, 48, 49, 56, 50, 52, 50,
];

const QUANT_C = [
  9, 9, 12, 24, 50, 50, 50, 50, 9, 11, 13, 33, 50, 50, 50, 50, 12, 13, 28, 50, 50, 50, 50, 50, 24,
  33, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50,
  50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50,
];

const STD_DC_LUM_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const STD_DC_LUM_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const STD_DC_CHR_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const STD_DC_CHR_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const STD_AC_LUM_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125];
const STD_AC_LUM_VALS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

const STD_AC_CHR_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119];
const STD_AC_CHR_VALS = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

function buildHuffmanTable(
  bits: readonly number[],
  vals: readonly number[],
): Map<number, [number, number]> {
  const table = new Map<number, [number, number]>();
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len += 1) {
    const count = bits[len - 1]!;
    for (let i = 0; i < count; i += 1) {
      table.set(vals[k]!, [code, len]);
      code += 1;
      k += 1;
    }
    code <<= 1;
  }
  return table;
}

const HUFF_DC_Y = buildHuffmanTable(STD_DC_LUM_BITS, STD_DC_LUM_VALS);
const HUFF_AC_Y = buildHuffmanTable(STD_AC_LUM_BITS, STD_AC_LUM_VALS);
const HUFF_DC_C = buildHuffmanTable(STD_DC_CHR_BITS, STD_DC_CHR_VALS);
const HUFF_AC_C = buildHuffmanTable(STD_AC_CHR_BITS, STD_AC_CHR_VALS);

const COS_TABLE = Array.from({ length: 8 }, (_, u) =>
  Array.from({ length: 8 }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / 16)),
);

function fdct8x8(block: Float64Array): Float64Array {
  const out = new Float64Array(64);
  for (let v = 0; v < 8; v += 1) {
    const cv = v === 0 ? Math.SQRT1_2 : 1;
    for (let u = 0; u < 8; u += 1) {
      const cu = u === 0 ? Math.SQRT1_2 : 1;
      let sum = 0;
      for (let y = 0; y < 8; y += 1) {
        const cosVy = COS_TABLE[v]![y]!;
        for (let x = 0; x < 8; x += 1) {
          sum += block[y * 8 + x]! * COS_TABLE[u]![x]! * cosVy;
        }
      }
      out[v * 8 + u] = 0.25 * cu * cv * sum;
    }
  }
  return out;
}

class JpegBitWriter {
  private readonly bytes: number[] = [];
  private bitBuf = 0;
  private bitCount = 0;

  writeBits(code: number, length: number): void {
    for (let i = length - 1; i >= 0; i -= 1) {
      this.bitBuf = (this.bitBuf << 1) | ((code >> i) & 1);
      this.bitCount += 1;
      if (this.bitCount === 8) {
        this.emitByte(this.bitBuf);
        this.bitBuf = 0;
        this.bitCount = 0;
      }
    }
  }

  private emitByte(b: number): void {
    this.bytes.push(b);
    if (b === 0xff) {
      this.bytes.push(0x00); // JPEG byte stuffing
    }
  }

  flush(): Buffer {
    if (this.bitCount > 0) {
      this.writeBits((1 << (8 - this.bitCount)) - 1, 8 - this.bitCount);
    }
    return Buffer.from(this.bytes);
  }
}

function bitLengthAndCode(val: number): [number, number] {
  if (val === 0) return [0, 0];
  const abs = Math.abs(val);
  let bits = 0;
  let tmp = abs;
  while (tmp > 0) {
    bits += 1;
    tmp >>= 1;
  }
  const code = val > 0 ? val : val + (1 << bits) - 1;
  return [bits, code];
}

function encodeBlock(
  writer: JpegBitWriter,
  block: Float64Array,
  quant: readonly number[],
  dcTable: Map<number, [number, number]>,
  acTable: Map<number, [number, number]>,
  prevDc: number,
): number {
  const dct = fdct8x8(block);
  const zz = new Int32Array(64);
  for (let i = 0; i < 64; i += 1) {
    const qVal = Math.round(dct[i]! / quant[i]!);
    zz[ZIGZAG[i]!] = qVal;
  }

  const dc = zz[0]!;
  const diff = dc - prevDc;
  const [dcBits, dcCode] = bitLengthAndCode(diff);
  const [hCode, hLen] = dcTable.get(dcBits)!;
  writer.writeBits(hCode, hLen);
  if (dcBits > 0) writer.writeBits(dcCode, dcBits);

  let lastNonZero = 63;
  while (lastNonZero > 0 && zz[lastNonZero] === 0) {
    lastNonZero -= 1;
  }

  let zeroRun = 0;
  for (let i = 1; i <= lastNonZero; i += 1) {
    const val = zz[i]!;
    if (val === 0) {
      zeroRun += 1;
      if (zeroRun === 16) {
        const [zrlCode, zrlLen] = acTable.get(0xf0)!;
        writer.writeBits(zrlCode, zrlLen);
        zeroRun = 0;
      }
    } else {
      const [acBits, acCode] = bitLengthAndCode(val);
      const symbol = (zeroRun << 4) | acBits;
      const [symCode, symLen] = acTable.get(symbol)!;
      writer.writeBits(symCode, symLen);
      writer.writeBits(acCode, acBits);
      zeroRun = 0;
    }
  }

  if (lastNonZero < 63) {
    const [eobCode, eobLen] = acTable.get(0x00)!;
    writer.writeBits(eobCode, eobLen);
  }

  return dc;
}

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(4);
  header[0] = 0xff;
  header[1] = marker;
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

export function generateSyntheticDemoJpeg(spec: SyntheticImageSpec): Buffer {
  const canvas = renderDiagramCanvas(spec);
  const { width, height, data } = canvas;

  const soi = Buffer.from([0xff, 0xd8]);
  const app0 = jpegSegment(
    0xe0,
    Buffer.from([
      0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    ]),
  );
  const com = jpegSegment(
    0xfe,
    Buffer.from(
      `SYNTHETIC DEMO JPEG (${spec.evidenceCode}) - VoltWorks Battery Operations. Not real field evidence.`,
      'latin1',
    ),
  );

  // DQT (quantization tables 0=Y, 1=C in zigzag order)
  const qyZz = Buffer.alloc(65);
  qyZz[0] = 0;
  const qcZz = Buffer.alloc(65);
  qcZz[0] = 1;
  for (let i = 0; i < 64; i += 1) {
    qyZz[1 + ZIGZAG[i]!] = QUANT_Y[i]!;
    qcZz[1 + ZIGZAG[i]!] = QUANT_C[i]!;
  }
  const dqt = Buffer.concat([jpegSegment(0xdb, qyZz), jpegSegment(0xdb, qcZz)]);

  // SOF0 (Baseline DCT, 8-bit, 3 components YCbCr 4:4:4)
  const sof0Payload = Buffer.alloc(15);
  sof0Payload[0] = 8;
  sof0Payload.writeUInt16BE(height, 1);
  sof0Payload.writeUInt16BE(width, 3);
  sof0Payload[5] = 3;
  sof0Payload.set([1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1], 6);
  const sof0 = jpegSegment(0xc0, sof0Payload);

  // DHT (4 Huffman tables)
  const dht = Buffer.concat([
    jpegSegment(0xc4, Buffer.from([0x00, ...STD_DC_LUM_BITS, ...STD_DC_LUM_VALS])),
    jpegSegment(0xc4, Buffer.from([0x10, ...STD_AC_LUM_BITS, ...STD_AC_LUM_VALS])),
    jpegSegment(0xc4, Buffer.from([0x01, ...STD_DC_CHR_BITS, ...STD_DC_CHR_VALS])),
    jpegSegment(0xc4, Buffer.from([0x11, ...STD_AC_CHR_BITS, ...STD_AC_CHR_VALS])),
  ]);

  // SOS header
  const sos = jpegSegment(0xda, Buffer.from([3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]));

  const writer = new JpegBitWriter();
  let prevY = 0;
  let prevCb = 0;
  let prevCr = 0;
  const blockY = new Float64Array(64);
  const blockCb = new Float64Array(64);
  const blockCr = new Float64Array(64);

  for (let by = 0; by < height; by += 8) {
    for (let bx = 0; bx < width; bx += 8) {
      for (let py = 0; py < 8; py += 1) {
        const sy = Math.min(height - 1, by + py);
        for (let px = 0; px < 8; px += 1) {
          const sx = Math.min(width - 1, bx + px);
          const idx = (sy * width + sx) * 3;
          const r = data[idx]!;
          const g = data[idx + 1]!;
          const b = data[idx + 2]!;
          const k = py * 8 + px;
          blockY[k] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          blockCb[k] = -0.168736 * r - 0.331264 * g + 0.5 * b;
          blockCr[k] = 0.5 * r - 0.418688 * g - 0.081312 * b;
        }
      }
      prevY = encodeBlock(writer, blockY, QUANT_Y, HUFF_DC_Y, HUFF_AC_Y, prevY);
      prevCb = encodeBlock(writer, blockCb, QUANT_C, HUFF_DC_C, HUFF_AC_C, prevCb);
      prevCr = encodeBlock(writer, blockCr, QUANT_C, HUFF_DC_C, HUFF_AC_C, prevCr);
    }
  }

  const scanData = writer.flush();
  const eoi = Buffer.from([0xff, 0xd9]);

  return Buffer.concat([soi, app0, com, dqt, sof0, dht, sos, scanData, eoi]);
}

// ============================================================================
// Pure-TS Standards-Compliant PDF 1.4 Generator (Valid xref + Helvetica text)
// ============================================================================

export interface SyntheticPdfSpec {
  evidenceCode: string;
  title: string;
  subtitle: string;
  metadataRows: readonly [string, string][];
  bodyLines: readonly string[];
}

function escapePdfText(text: string): string {
  return text
    .replace(/[^\x20-\x7e]/g, '-')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function generateSyntheticDemoPdf(spec: SyntheticPdfSpec): Buffer {
  const ops: string[] = [];

  // Top dark banner
  ops.push('0.09 0.13 0.19 rg 36 764 523 48 re f');
  ops.push('0.85 0.47 0.02 rg 46 778 58 20 re f');
  ops.push('1 1 1 rg BT /F2 11 Tf 56 784 Td (DEMO) Tj ET');
  ops.push(
    '1 1 1 rg BT /F2 12 Tf 114 784 Td (VOLTWORKS BATTERY OPERATIONS - SYNTHETIC DOCUMENT) Tj ET',
  );

  // Document Title & Code
  ops.push(`0.09 0.13 0.19 rg BT /F2 15 Tf 36 736 Td (${escapePdfText(spec.title)}) Tj ET`);
  ops.push(
    `0.35 0.40 0.47 rg BT /F1 10 Tf 36 718 Td (${escapePdfText(`${spec.evidenceCode} | ${spec.subtitle}`)}) Tj ET`,
  );

  // Warning Box
  ops.push('0.99 0.95 0.78 rg 36 676 523 30 re f');
  ops.push('0.85 0.47 0.02 RG 1 w 36 676 523 30 re S');
  ops.push(
    '0.09 0.13 0.19 rg BT /F2 9 Tf 46 688 Td (SYNTHETIC DEMO RECORD: Administrative demonstration artifact only. Not verified OEM or operational evidence.) Tj ET',
  );

  // Metadata section
  let y = 648;
  ops.push('0.09 0.13 0.19 rg BT /F2 11 Tf 36 654 Td (Document Metadata) Tj ET');
  ops.push('0.80 0.84 0.88 RG 0.8 w 36 648 m 559 648 l S');
  y = 630;
  for (const [label, value] of spec.metadataRows) {
    ops.push(`0.25 0.30 0.36 rg BT /F2 9 Tf 36 ${y} Td (${escapePdfText(`${label}:`)}) Tj ET`);
    ops.push(`0.09 0.13 0.19 rg BT /F1 9 Tf 190 ${y} Td (${escapePdfText(value)}) Tj ET`);
    y -= 16;
  }

  // Body lines
  y -= 14;
  ops.push(`0.09 0.13 0.19 rg BT /F2 11 Tf 36 ${y} Td (Administrative Record Details) Tj ET`);
  y -= 6;
  ops.push(`0.80 0.84 0.88 RG 0.8 w 36 ${y} m 559 ${y} l S`);
  y -= 18;

  for (const line of spec.bodyLines) {
    if (y < 72) break;
    ops.push(`0.12 0.16 0.22 rg BT /F1 9.5 Tf 36 ${y} Td (${escapePdfText(line)}) Tj ET`);
    y -= 15;
  }

  // Footer
  ops.push('0.80 0.84 0.88 RG 0.5 w 36 54 m 559 54 l S');
  ops.push(
    `0.40 0.45 0.52 rg BT /F1 8 Tf 36 40 Td (${escapePdfText(`VoltWorks Battery Operations (voltworks-demo) | Bengaluru, India | Synthetic DEMO Artifact ${spec.evidenceCode}`)}) Tj ET`,
  );

  const streamContent = `${ops.join('\n')}\n`;
  const streamByteLen = Buffer.byteLength(streamContent, 'latin1');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  const parts: string[] = [header];
  const offsets: number[] = [0];
  let byteOffset = Buffer.byteLength(header, 'latin1');

  for (const obj of objects) {
    offsets.push(byteOffset);
    parts.push(obj);
    byteOffset += Buffer.byteLength(obj, 'latin1');
  }

  const xrefOffset = byteOffset;
  parts.push(`xref\n0 ${objects.length + 1}\n`);
  parts.push('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i += 1) {
    parts.push(`${String(offsets[i]!).padStart(10, '0')} 00000 n \n`);
  }
  parts.push(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return Buffer.from(parts.join(''), 'latin1');
}

export function generateSyntheticDemoCsv(
  evidenceCode: string,
  title: string,
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): Buffer {
  const escapeCsv = (val: string) =>
    val.includes(',') || val.includes('"') || val.includes('\n')
      ? `"${val.replace(/"/g, '""')}"`
      : val;

  const lines: string[] = [
    `# SYNTHETIC DEMO CSV (${evidenceCode}) -- ${title}`,
    '# VoltWorks Battery Operations (voltworks-demo) -- Illustrative administrative dataset only; not real OEM or operational records.',
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => row.map(escapeCsv).join(',')),
  ];

  return Buffer.from(`${lines.join('\n')}\n`, 'utf8');
}

export function generateSyntheticDemoText(
  evidenceCode: string,
  title: string,
  lines: readonly string[],
): Buffer {
  const body = [
    '========================================================================',
    `SYNTHETIC DEMO RECORD -- ${evidenceCode}`,
    `Title: ${title}`,
    'Organization: VoltWorks Battery Operations (voltworks-demo, Bengaluru)',
    'Notice: Synthetic demonstration text file only. Not verified field evidence.',
    '========================================================================',
    '',
    ...lines,
    '',
  ].join('\n');

  return Buffer.from(body, 'utf8');
}
