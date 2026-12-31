import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';

import type { AllowedEvidenceMimeType } from '@battery-teardown/shared';

import { env } from '../config/env.js';

export interface SavedEvidenceFile {
  storageKey: string;
  sizeBytes: number;
  sha256Hash: string;
  headerSample: Buffer;
}

export type VerifiedStreamResult =
  | { ok: true; stream: Readable; sizeBytes: number }
  | { ok: false; reason: 'MISSING' | 'HASH_MISMATCH' | 'INVALID_KEY' };

export interface EvidenceStorage {
  saveFromStream(
    stream: Readable,
    options: { extension: string; maxBytes: number; now?: Date },
  ): Promise<SavedEvidenceFile>;
  verifyAndOpenReadStream(
    storageKey: string,
    expectedSha256: string,
  ): Promise<VerifiedStreamResult>;
  deleteTemporaryObject(storageKey: string): Promise<void>;
}

export class FileTooLargeError extends Error {
  public readonly maxBytes: number;
  constructor(maxBytes: number) {
    super(`Uploaded file exceeds the maximum allowed size of ${maxBytes} bytes.`);
    this.name = 'FileTooLargeError';
    this.maxBytes = maxBytes;
  }
}

export class InvalidStorageKeyError extends Error {
  constructor(message = 'Invalid storage key.') {
    super(message);
    this.name = 'InvalidStorageKeyError';
  }
}

const STORAGE_KEY_PATTERN =
  /^\d{4}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{2,5}$/;

export const MIME_TO_SAFE_EXT: Record<AllowedEvidenceMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/csv': 'csv',
};

export function isValidStorageKey(key: string): boolean {
  if (
    !key ||
    key.includes('..') ||
    key.includes('\\') ||
    key.includes('\0') ||
    key.startsWith('/')
  ) {
    return false;
  }
  return STORAGE_KEY_PATTERN.test(key);
}

export function sanitizeOriginalFilename(raw: string, fallbackExt: string): string {
  const base = path.posix.basename(raw.replace(/\\/g, '/'));
  // Strip control characters, quotes, and path-like dots
  const cleaned = base
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f"';/\\]/g, '')
    .replace(/\.\.+/g, '.')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return `evidence.${fallbackExt}`;
  }

  return cleaned.slice(0, 200);
}

export function validateFileSignature(
  declaredMime: string,
  headerSample: Buffer,
  sizeBytes: number,
):
  | { ok: true; canonicalMime: AllowedEvidenceMimeType; extension: string }
  | { ok: false; reason: string } {
  const normalizedMime = declaredMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (sizeBytes <= 0 || headerSample.length === 0) {
    return { ok: false, reason: 'Uploaded file is empty.' };
  }

  if (!(normalizedMime in MIME_TO_SAFE_EXT)) {
    return {
      ok: false,
      reason: `Unsupported media type "${normalizedMime || 'unknown'}". Allowed types: PNG, JPEG, WEBP, PDF, plain text, and CSV.`,
    };
  }

  const canonicalMime = normalizedMime as AllowedEvidenceMimeType;

  if (canonicalMime === 'image/png') {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (headerSample.length < 8 || !headerSample.subarray(0, 8).equals(pngSig)) {
      return { ok: false, reason: 'File signature does not match PNG format.' };
    }
    return { ok: true, canonicalMime, extension: 'png' };
  }

  if (canonicalMime === 'image/jpeg') {
    if (
      headerSample.length < 3 ||
      headerSample[0] !== 0xff ||
      headerSample[1] !== 0xd8 ||
      headerSample[2] !== 0xff
    ) {
      return { ok: false, reason: 'File signature does not match JPEG format.' };
    }
    return { ok: true, canonicalMime, extension: 'jpg' };
  }

  if (canonicalMime === 'image/webp') {
    const riff = headerSample.subarray(0, 4).toString('ascii');
    const webp = headerSample.subarray(8, 12).toString('ascii');
    if (headerSample.length < 12 || riff !== 'RIFF' || webp !== 'WEBP') {
      return { ok: false, reason: 'File signature does not match WEBP format.' };
    }
    return { ok: true, canonicalMime, extension: 'webp' };
  }

  if (canonicalMime === 'application/pdf') {
    const pdfPrefix = headerSample.subarray(0, 5).toString('ascii');
    if (headerSample.length < 5 || pdfPrefix !== '%PDF-') {
      return { ok: false, reason: 'File signature does not match PDF format.' };
    }
    return { ok: true, canonicalMime, extension: 'pdf' };
  }

  // text/plain or text/csv: reject binary/executable signatures, null bytes, invalid UTF-8, or active HTML/SVG/script content
  if (headerSample.includes(0x00)) {
    return { ok: false, reason: 'Binary content detected in text upload.' };
  }

  // Reject common executable/archive magic headers
  const head2 = headerSample.subarray(0, 2).toString('ascii');
  const head4Hex = headerSample.subarray(0, 4).toString('hex');
  if (
    head2 === 'MZ' ||
    head4Hex === '7f454c46' || // ELF
    head4Hex === '504b0304' || // ZIP/DOCX/JAR
    head4Hex === 'cafebabe' ||
    head4Hex === 'cffaedfe' ||
    head4Hex === '25504446'
  ) {
    return { ok: false, reason: 'Executable or binary file signature rejected for text upload.' };
  }

  let decodedText: string;
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    decodedText = decoder.decode(headerSample);
  } catch {
    return { ok: false, reason: 'Text upload must be valid UTF-8.' };
  }

  const lower = decodedText.toLowerCase();
  if (
    lower.includes('<script') ||
    lower.includes('<html') ||
    lower.includes('<!doctype html') ||
    lower.includes('<svg') ||
    lower.includes('javascript:')
  ) {
    return {
      ok: false,
      reason: 'Active HTML, SVG, or script content is not permitted in text evidence.',
    };
  }

  return { ok: true, canonicalMime, extension: MIME_TO_SAFE_EXT[canonicalMime] };
}

export class LocalEvidenceStorage implements EvidenceStorage {
  public readonly rootDir: string;

  constructor(rootDir: string = env.evidenceStorageDir) {
    this.rootDir = path.resolve(rootDir);
  }

  public resolveSafePath(storageKey: string): string {
    if (!isValidStorageKey(storageKey)) {
      throw new InvalidStorageKeyError('Storage key failed format validation.');
    }
    const resolved = path.resolve(this.rootDir, storageKey);
    const expectedPrefix = this.rootDir.endsWith(path.sep)
      ? this.rootDir
      : `${this.rootDir}${path.sep}`;
    if (!resolved.startsWith(expectedPrefix)) {
      throw new InvalidStorageKeyError(
        'Storage key attempted path traversal outside storage root.',
      );
    }
    return resolved;
  }

  async saveFromStream(
    stream: Readable,
    options: { extension: string; maxBytes: number; now?: Date },
  ): Promise<SavedEvidenceFile> {
    const safeExt = options.extension.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!safeExt || safeExt.length < 2 || safeExt.length > 5) {
      throw new InvalidStorageKeyError('Invalid file extension.');
    }

    const now = options.now ?? new Date();
    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const storageKey = `${year}/${month}/${crypto.randomUUID()}.${safeExt}`;
    const finalPath = this.resolveSafePath(storageKey);

    const tempDir = path.join(this.rootDir, '.tmp');
    await fsp.mkdir(tempDir, { recursive: true });
    await fsp.mkdir(path.dirname(finalPath), { recursive: true });

    const tempPath = path.join(tempDir, `${crypto.randomUUID()}.upload`);
    const writeStream = fs.createWriteStream(tempPath, { flags: 'wx', mode: 0o600 });
    const hash = crypto.createHash('sha256');
    const sampleChunks: Buffer[] = [];
    let sampleLen = 0;
    const MAX_SAMPLE = 4096;
    let sizeBytes = 0;

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const fail = (err: Error) => {
          if (settled) return;
          settled = true;
          stream.unpipe();
          writeStream.destroy();
          reject(err);
        };

        writeStream.on('error', fail);
        stream.on('error', fail);

        stream.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          sizeBytes += buf.length;
          if (sizeBytes > options.maxBytes) {
            fail(new FileTooLargeError(options.maxBytes));
            return;
          }

          hash.update(buf);
          if (sampleLen < MAX_SAMPLE) {
            const slice = buf.subarray(0, MAX_SAMPLE - sampleLen);
            sampleChunks.push(slice);
            sampleLen += slice.length;
          }

          if (!writeStream.write(buf)) {
            stream.pause();
            writeStream.once('drain', () => {
              if (!settled) stream.resume();
            });
          }
        });

        stream.on('end', () => {
          if (settled) return;
          writeStream.end();
        });

        writeStream.on('finish', () => {
          if (settled) return;
          settled = true;
          resolve();
        });
      });

      await fsp.rename(tempPath, finalPath);

      return {
        storageKey,
        sizeBytes,
        sha256Hash: hash.digest('hex'),
        headerSample: Buffer.concat(sampleChunks),
      };
    } catch (error) {
      await fsp.unlink(tempPath).catch(() => undefined);
      throw error;
    }
  }

  async verifyAndOpenReadStream(
    storageKey: string,
    expectedSha256: string,
  ): Promise<VerifiedStreamResult> {
    let filePath: string;
    try {
      filePath = this.resolveSafePath(storageKey);
    } catch {
      return { ok: false, reason: 'INVALID_KEY' };
    }

    let stat: fs.Stats;
    try {
      stat = await fsp.stat(filePath);
      if (!stat.isFile()) {
        return { ok: false, reason: 'MISSING' };
      }
    } catch {
      return { ok: false, reason: 'MISSING' };
    }

    const actualHash = await new Promise<string>((resolve, reject) => {
      const h = crypto.createHash('sha256');
      const rs = fs.createReadStream(filePath);
      rs.on('data', (chunk) => h.update(chunk));
      rs.on('error', reject);
      rs.on('end', () => resolve(h.digest('hex')));
    });

    const expectedBuf = Buffer.from(expectedSha256, 'hex');
    const actualBuf = Buffer.from(actualHash, 'hex');
    if (
      expectedBuf.length !== actualBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      return { ok: false, reason: 'HASH_MISMATCH' };
    }

    return {
      ok: true,
      stream: fs.createReadStream(filePath),
      sizeBytes: stat.size,
    };
  }

  async deleteTemporaryObject(storageKey: string): Promise<void> {
    try {
      const filePath = this.resolveSafePath(storageKey);
      await fsp.unlink(filePath);
    } catch {
      // Ignore cleanup error if already removed
    }
  }
}

export const defaultEvidenceStorage = new LocalEvidenceStorage();
