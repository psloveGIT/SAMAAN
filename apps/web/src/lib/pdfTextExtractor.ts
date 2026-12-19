export interface PdfTextExtractionResult {
  extractedText: string;
  hasTextLayer: boolean;
  pagesScanned: number;
}

const MAX_PDF_SCAN_BYTES = 8 * 1024 * 1024;
const MAX_EXTRACTED_CHARS = 16_000;
const MAX_DECOMPRESSED_STREAM_BYTES = 512 * 1024;

const STREAM_KW = [0x73, 0x74, 0x72, 0x65, 0x61, 0x6d] as const; // "stream"
const ENDSTREAM_KW = [0x65, 0x6e, 0x64, 0x73, 0x74, 0x72, 0x65, 0x61, 0x6d] as const; // "endstream"

function bytesMatchAt(buf: Uint8Array, offset: number, pattern: readonly number[]): boolean {
  if (offset < 0 || offset + pattern.length > buf.length) return false;
  for (let i = 0; i < pattern.length; i += 1) {
    if (buf[offset + i] !== pattern[i]) return false;
  }
  return true;
}

function findPattern(buf: Uint8Array, pattern: readonly number[], from: number): number {
  const limit = buf.length - pattern.length;
  for (let i = Math.max(0, from); i <= limit; i += 1) {
    if (bytesMatchAt(buf, i, pattern)) return i;
  }
  return -1;
}

function decodeAsciiSlice(buf: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end; i += 1) {
    const b = buf[i] ?? 0;
    out += b <= 0x7f ? String.fromCharCode(b) : ' ';
  }
  return out;
}

function decodeStreamTextBytes(buf: Uint8Array): string {
  // Preserve single-byte values faithfully for PDF literal strings while decoding UTF-8 when valid
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    let out = '';
    for (let i = 0; i < buf.length; i += 1) {
      out += String.fromCharCode(buf[i] ?? 0);
    }
    return out;
  }
}

async function tryInflateStream(chunk: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  for (const format of ['deflate', 'deflate-raw'] as const) {
    try {
      const ds = new DecompressionStream(format);
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(chunk.byteLength);
      copy.set(chunk);
      void writer
        .write(copy)
        .then(() => writer.close())
        .catch(() => {});

      const reader = ds.readable.getReader();
      const parts: Uint8Array[] = [];
      let total = 0;
      while (total < MAX_DECOMPRESSED_STREAM_BYTES) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          parts.push(value);
          total += value.byteLength;
        }
      }
      if (total === 0) return null;
      const merged = new Uint8Array(total);
      let pos = 0;
      for (const part of parts) {
        merged.set(part, pos);
        pos += part.byteLength;
      }
      return merged;
    } catch {
      // Try next zlib framing mode
    }
  }
  return null;
}

function parsePdfLiteralString(src: string, startIdx: number): { value: string; nextIdx: number } {
  let depth = 1;
  let i = startIdx + 1;
  let out = '';
  while (i < src.length && depth > 0) {
    const ch = src[i] ?? '';
    if (ch === '\\') {
      const next = src[i + 1] ?? '';
      if (next === 'n' || next === 'r') {
        out += ' ';
        i += 2;
      } else if (next === 't') {
        out += ' ';
        i += 2;
      } else if (next === 'b' || next === 'f') {
        i += 2;
      } else if (next === '\r' && src[i + 2] === '\n') {
        i += 3;
      } else if (next === '\n' || next === '\r') {
        i += 2;
      } else if (next >= '0' && next <= '7') {
        let oct = next;
        let step = 2;
        for (let k = 2; k <= 3; k += 1) {
          const d = src[i + k] ?? '';
          if (d >= '0' && d <= '7') {
            oct += d;
            step += 1;
          } else {
            break;
          }
        }
        const code = Number.parseInt(oct, 8);
        if (code >= 0x20) out += String.fromCharCode(code);
        i += step;
      } else {
        out += next;
        i += 2;
      }
      continue;
    }
    if (ch === '(') {
      depth += 1;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ')') {
      depth -= 1;
      if (depth > 0) out += ch;
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return { value: out, nextIdx: i };
}

function decodePdfHexString(hexRaw: string): string {
  const clean = hexRaw.replace(/\s+/g, '');
  if (clean.length < 2) return '';
  const evenHex = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes = new Uint8Array(evenHex.length / 2);
  for (let i = 0; i < evenHex.length; i += 2) {
    const byte = Number.parseInt(evenHex.slice(i, i + 2), 16);
    if (Number.isNaN(byte)) return '';
    bytes[i / 2] = byte;
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      const code = ((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0);
      if (code >= 0x20) out += String.fromCharCode(code);
    }
    return out;
  }
  // Check UTF-16BE without BOM (common for Identity-H embedded ASCII runs: 00 41 00 42)
  if (bytes.length >= 4 && bytes.length % 2 === 0 && bytes[0] === 0x00 && bytes[1] >= 0x20) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 2) {
      const code = ((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0);
      if (code >= 0x20) out += String.fromCharCode(code);
    }
    return out;
  }
  let ascii = '';
  for (const b of bytes) {
    if (b >= 0x20 && b <= 0x7e) ascii += String.fromCharCode(b);
  }
  return ascii;
}

function extractTextFromContentStream(streamText: string): { text: string; hasTextOps: boolean } {
  const btBlocks = streamText.match(
    /(?<![A-Za-z0-9_])BT(?![A-Za-z0-9_])[\s\S]*?(?<![A-Za-z0-9_])ET(?![A-Za-z0-9_])/g,
  );
  if (!btBlocks || btBlocks.length === 0) {
    return { text: '', hasTextOps: false };
  }

  const lines: string[] = [];
  for (const block of btBlocks) {
    let i = 0;
    let inArray = false;
    let arrayBuf = '';
    const blockTokens: string[] = [];

    while (i < block.length) {
      const ch = block[i] ?? '';
      if (ch === '[') {
        inArray = true;
        arrayBuf = '';
        i += 1;
        continue;
      }
      if (ch === ']' && inArray) {
        inArray = false;
        if (arrayBuf.trim()) blockTokens.push(arrayBuf);
        arrayBuf = '';
        i += 1;
        continue;
      }
      if (ch === '(') {
        const parsed = parsePdfLiteralString(block, i);
        if (inArray) {
          arrayBuf += parsed.value;
        } else if (parsed.value.trim()) {
          blockTokens.push(parsed.value);
        }
        i = parsed.nextIdx;
        continue;
      }
      if (ch === '<' && block[i + 1] !== '<') {
        const closeIdx = block.indexOf('>', i + 1);
        if (closeIdx > i) {
          const decoded = decodePdfHexString(block.slice(i + 1, closeIdx));
          if (inArray) {
            arrayBuf += decoded;
          } else if (decoded.trim()) {
            blockTokens.push(decoded);
          }
          i = closeIdx + 1;
          continue;
        }
      }
      i += 1;
    }

    const joined = blockTokens.join(' ').replace(/\s+/g, ' ').trim();
    if (joined) lines.push(joined);
  }

  return { text: lines.join('\n'), hasTextOps: true };
}

export async function extractLocalPdfText(
  file: Blob,
  maxPages = 3,
): Promise<PdfTextExtractionResult> {
  if (file.size === 0 || maxPages <= 0) {
    return { extractedText: '', hasTextLayer: false, pagesScanned: 0 };
  }

  const bytes = new Uint8Array(await file.slice(0, MAX_PDF_SCAN_BYTES).arrayBuffer());
  const head = decodeAsciiSlice(bytes, 0, Math.min(bytes.length, 1024));
  if (!head.includes('%PDF')) {
    return { extractedText: '', hasTextLayer: false, pagesScanned: 0 };
  }

  const fullAsciiForPages = decodeAsciiSlice(bytes, 0, Math.min(bytes.length, 2 * 1024 * 1024));
  const pageMatchCount = (fullAsciiForPages.match(/\/Type\s*\/Page(?!s)\b/g) ?? []).length;

  const collectedParts: string[] = [];
  let totalChars = 0;
  let contentStreamsWithText = 0;
  let cursor = 0;

  while (
    cursor < bytes.length &&
    contentStreamsWithText < maxPages &&
    totalChars < MAX_EXTRACTED_CHARS
  ) {
    const streamKwIdx = findPattern(bytes, STREAM_KW, cursor);
    if (streamKwIdx < 0) break;

    // Avoid matching "endstream" as "stream"
    const isEndstream =
      streamKwIdx >= 3 &&
      bytes[streamKwIdx - 3] === 0x65 &&
      bytes[streamKwIdx - 2] === 0x6e &&
      bytes[streamKwIdx - 1] === 0x64;
    if (isEndstream) {
      cursor = streamKwIdx + STREAM_KW.length;
      continue;
    }

    const prevByte = streamKwIdx > 0 ? (bytes[streamKwIdx - 1] ?? 0) : 0x20;
    const validPre =
      prevByte === 0x3e ||
      prevByte === 0x20 ||
      prevByte === 0x0a ||
      prevByte === 0x0d ||
      prevByte === 0x09;
    let dataStart = streamKwIdx + STREAM_KW.length;
    if (bytes[dataStart] === 0x0d && bytes[dataStart + 1] === 0x0a) {
      dataStart += 2;
    } else if (bytes[dataStart] === 0x0a) {
      dataStart += 1;
    } else {
      cursor = streamKwIdx + STREAM_KW.length;
      continue;
    }

    if (!validPre) {
      cursor = dataStart;
      continue;
    }

    const endKwIdx = findPattern(bytes, ENDSTREAM_KW, dataStart);
    if (endKwIdx < 0) break;

    const dictSlice = decodeAsciiSlice(bytes, Math.max(0, streamKwIdx - 512), streamKwIdx);
    const isImageOrBinary =
      /\/Subtype\s*\/Image\b|\/(?:DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode)\b/.test(
        dictSlice,
      );

    if (!isImageOrBinary && endKwIdx > dataStart) {
      let dataEnd = endKwIdx;
      if (bytes[dataEnd - 1] === 0x0a) dataEnd -= 1;
      if (bytes[dataEnd - 1] === 0x0d) dataEnd -= 1;

      if (dataEnd > dataStart) {
        const rawSlice = bytes.subarray(dataStart, dataEnd);
        const isFlate = /\/FlateDecode\b/.test(dictSlice);
        const payload = isFlate ? await tryInflateStream(rawSlice) : rawSlice;
        if (payload && payload.byteLength > 0) {
          const decoded = decodeStreamTextBytes(payload);
          const { text, hasTextOps } = extractTextFromContentStream(decoded);
          if (hasTextOps) {
            contentStreamsWithText += 1;
            if (text) {
              const remaining = MAX_EXTRACTED_CHARS - totalChars;
              const clipped = text.slice(0, remaining);
              collectedParts.push(clipped);
              totalChars += clipped.length;
            }
          }
        }
      }
    }

    cursor = endKwIdx + ENDSTREAM_KW.length;
  }

  const extractedText = collectedParts
    .join('\n')
    .replace(/[^\S\r\n]{2,}/g, ' ')
    .trim()
    .slice(0, MAX_EXTRACTED_CHARS);
  const hasTextLayer = extractedText.replace(/\s+/g, '').length >= 4;
  const pagesScanned = Math.min(maxPages, Math.max(1, pageMatchCount, contentStreamsWithText));

  return {
    extractedText,
    hasTextLayer,
    pagesScanned,
  };
}
