import type { IncomingMessage } from 'node:http';
import { PassThrough } from 'node:stream';

import {
  FileTooLargeError,
  type EvidenceStorage,
  type SavedEvidenceFile,
} from './evidenceStorage.js';

export interface ParsedMultipartUpload {
  fields: Record<string, string>;
  file: {
    fieldName: string;
    originalFilename: string;
    declaredMimeType: string;
    saved: SavedEvidenceFile;
  } | null;
}

export class MultipartParseError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'MultipartParseError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function extractBoundary(contentType: string | undefined): string {
  if (!contentType || !contentType.toLowerCase().startsWith('multipart/form-data')) {
    throw new MultipartParseError(
      400,
      'INVALID_CONTENT_TYPE',
      'Upload request must use Content-Type: multipart/form-data.',
    );
  }

  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary || boundary.length > 100) {
    throw new MultipartParseError(
      400,
      'INVALID_MULTIPART_BOUNDARY',
      'Missing or invalid multipart boundary.',
    );
  }
  return boundary;
}

function parsePartHeaders(rawHeaders: string): {
  name: string;
  filename?: string;
  contentType: string;
} {
  const lines = rawHeaders.split('\r\n');
  let disposition = '';
  let contentType = 'application/octet-stream';

  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key === 'content-disposition') disposition = val;
    if (key === 'content-type') contentType = val;
  }

  const nameMatch = /name="([^"]+)"/i.exec(disposition);
  const filenameMatch = /filename="([^"]*)"/i.exec(disposition);
  if (!nameMatch?.[1]) {
    throw new MultipartParseError(400, 'INVALID_MULTIPART_PART', 'Multipart part missing name.');
  }

  return {
    name: nameMatch[1],
    ...(filenameMatch ? { filename: filenameMatch[1] } : {}),
    contentType,
  };
}

/**
 * Streaming RFC 7578 multipart/form-data parser.
 * Streams the binary file part directly into EvidenceStorage without buffering the entire file in memory.
 */
export async function parseMultipartEvidenceUpload(
  req: IncomingMessage,
  storage: EvidenceStorage,
  options: { maxFileBytes: number; now?: Date },
): Promise<ParsedMultipartUpload> {
  const boundary = extractBoundary(req.headers['content-type']);
  const firstDelimiter = Buffer.from(`--${boundary}`);
  const nextDelimiter = Buffer.from(`\r\n--${boundary}`);
  const headerSep = Buffer.from('\r\n\r\n');

  const fields: Record<string, string> = {};
  let uploadedFile: ParsedMultipartUpload['file'] = null;
  let savedFileKeys: string[] = [];

  type ParserState = 'PREAMBLE' | 'HEADERS' | 'FIELD_BODY' | 'FILE_BODY' | 'DONE';
  let state: ParserState = 'PREAMBLE';
  let buffer: Buffer = Buffer.alloc(0);

  let currentFieldName = '';
  let currentFieldChunks: Buffer[] = [];
  let currentFieldBytes = 0;

  let currentFileStream: PassThrough | null = null;
  let currentFileSavePromise: Promise<SavedEvidenceFile> | null = null;
  let currentFileSaveError: Error | null = null;
  let currentFileMeta: {
    fieldName: string;
    originalFilename: string;
    declaredMimeType: string;
  } | null = null;

  const MAX_HEADER_BYTES = 16 * 1024;
  const MAX_FIELD_BYTES = 64 * 1024;
  const MAX_FIELDS = 25;

  const finalizeCurrentFile = async () => {
    if (!currentFileStream || !currentFileSavePromise || !currentFileMeta) return;
    currentFileStream.end();
    const saved = await currentFileSavePromise;
    savedFileKeys.push(saved.storageKey);
    uploadedFile = {
      ...currentFileMeta,
      saved,
    };
    currentFileStream = null;
    currentFileSavePromise = null;
    currentFileMeta = null;
  };

  try {
    for await (const rawChunk of req) {
      if (currentFileSaveError) {
        throw currentFileSaveError;
      }
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
      buffer = buffer.length > 0 ? Buffer.concat([buffer, chunk]) : chunk;

      let progress = true;
      while (progress && state !== 'DONE') {
        progress = false;

        if (state === 'PREAMBLE') {
          const idx = buffer.indexOf(firstDelimiter);
          if (idx !== -1) {
            const after = idx + firstDelimiter.length;
            if (buffer.length < after + 2) {
              break;
            }
            if (buffer[after] === 0x2d && buffer[after + 1] === 0x2d) {
              state = 'DONE';
              buffer = Buffer.alloc(0);
              break;
            }
            if (buffer[after] === 0x0d && buffer[after + 1] === 0x0a) {
              buffer = buffer.subarray(after + 2);
              state = 'HEADERS';
              progress = true;
            } else {
              throw new MultipartParseError(
                400,
                'INVALID_MULTIPART',
                'Malformed multipart preamble.',
              );
            }
          } else if (buffer.length > firstDelimiter.length + 1024) {
            buffer = buffer.subarray(buffer.length - firstDelimiter.length);
          }
        } else if (state === 'HEADERS') {
          const sepIdx = buffer.indexOf(headerSep);
          if (sepIdx === -1) {
            if (buffer.length > MAX_HEADER_BYTES) {
              throw new MultipartParseError(
                400,
                'HEADERS_TOO_LARGE',
                'Multipart part headers too large.',
              );
            }
            break;
          }

          const rawHeaders = buffer.subarray(0, sepIdx).toString('utf8');
          buffer = buffer.subarray(sepIdx + headerSep.length);
          const meta = parsePartHeaders(rawHeaders);

          if (meta.filename !== undefined) {
            if (uploadedFile || currentFileStream) {
              throw new MultipartParseError(
                400,
                'MULTIPLE_FILES_NOT_SUPPORTED',
                'Only a single evidence file may be uploaded per request.',
              );
            }
            currentFileMeta = {
              fieldName: meta.name,
              originalFilename: meta.filename,
              declaredMimeType: meta.contentType,
            };
            currentFileStream = new PassThrough();
            // Store under temporary neutral extension until signature check passes
            currentFileSaveError = null;
            currentFileSavePromise = storage.saveFromStream(currentFileStream, {
              extension: 'bin',
              maxBytes: options.maxFileBytes,
              now: options.now,
            });
            // Capture immediate mid-stream errors (such as FileTooLargeError) to abort early
            currentFileSavePromise.catch((err) => {
              currentFileSaveError = err instanceof Error ? err : new Error(String(err));
            });
            state = 'FILE_BODY';
            progress = true;
          } else {
            if (Object.keys(fields).length >= MAX_FIELDS) {
              throw new MultipartParseError(400, 'TOO_MANY_FIELDS', 'Too many form fields.');
            }
            currentFieldName = meta.name;
            currentFieldChunks = [];
            currentFieldBytes = 0;
            state = 'FIELD_BODY';
            progress = true;
          }
        } else if (state === 'FIELD_BODY') {
          const delimIdx = buffer.indexOf(nextDelimiter);
          if (delimIdx !== -1) {
            const after = delimIdx + nextDelimiter.length;
            if (buffer.length < after + 2) {
              break;
            }
            const piece = buffer.subarray(0, delimIdx);
            currentFieldBytes += piece.length;
            if (currentFieldBytes > MAX_FIELD_BYTES) {
              throw new MultipartParseError(
                400,
                'FIELD_TOO_LARGE',
                `Form field "${currentFieldName}" is too large.`,
              );
            }
            currentFieldChunks.push(piece);
            fields[currentFieldName] = Buffer.concat(currentFieldChunks).toString('utf8');
            currentFieldChunks = [];

            if (buffer[after] === 0x2d && buffer[after + 1] === 0x2d) {
              state = 'DONE';
              buffer = Buffer.alloc(0);
            } else if (buffer[after] === 0x0d && buffer[after + 1] === 0x0a) {
              buffer = buffer.subarray(after + 2);
              state = 'HEADERS';
              progress = true;
            } else {
              throw new MultipartParseError(
                400,
                'INVALID_MULTIPART',
                'Malformed multipart boundary.',
              );
            }
          } else {
            const safeLen = buffer.length - (nextDelimiter.length + 2);
            if (safeLen > 0) {
              const piece = buffer.subarray(0, safeLen);
              currentFieldBytes += piece.length;
              if (currentFieldBytes > MAX_FIELD_BYTES) {
                throw new MultipartParseError(
                  400,
                  'FIELD_TOO_LARGE',
                  `Form field "${currentFieldName}" is too large.`,
                );
              }
              currentFieldChunks.push(piece);
              buffer = buffer.subarray(safeLen);
            }
          }
        } else if (state === 'FILE_BODY') {
          const delimIdx = buffer.indexOf(nextDelimiter);
          if (delimIdx !== -1) {
            const after = delimIdx + nextDelimiter.length;
            if (buffer.length < after + 2) {
              break;
            }
            if (delimIdx > 0 && currentFileStream) {
              currentFileStream.write(buffer.subarray(0, delimIdx));
            }
            await finalizeCurrentFile();

            if (buffer[after] === 0x2d && buffer[after + 1] === 0x2d) {
              state = 'DONE';
              buffer = Buffer.alloc(0);
            } else if (buffer[after] === 0x0d && buffer[after + 1] === 0x0a) {
              buffer = buffer.subarray(after + 2);
              state = 'HEADERS';
              progress = true;
            } else {
              throw new MultipartParseError(
                400,
                'INVALID_MULTIPART',
                'Malformed multipart boundary.',
              );
            }
          } else {
            const safeLen = buffer.length - (nextDelimiter.length + 2);
            if (safeLen > 0 && currentFileStream) {
              currentFileStream.write(buffer.subarray(0, safeLen));
              buffer = buffer.subarray(safeLen);
            }
          }
        }
      }
    }

    if (state !== 'DONE') {
      throw new MultipartParseError(
        400,
        'INCOMPLETE_MULTIPART',
        'Incomplete multipart upload body.',
      );
    }

    return { fields, file: uploadedFile };
  } catch (error) {
    if (currentFileStream) {
      currentFileStream.destroy(error instanceof Error ? error : new Error('Upload aborted'));
      currentFileStream = null;
    }
    for (const key of savedFileKeys) {
      await storage.deleteTemporaryObject(key);
    }
    savedFileKeys = [];

    if (error instanceof FileTooLargeError) {
      throw new MultipartParseError(413, 'FILE_TOO_LARGE', error.message);
    }
    throw error;
  }
}
