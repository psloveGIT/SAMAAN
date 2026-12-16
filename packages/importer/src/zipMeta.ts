import { closeSync, createReadStream, fstatSync, openSync, readSync } from 'node:fs';
import type { Readable } from 'node:stream';
import { createInflateRaw, inflateRawSync } from 'node:zlib';

export interface XlsxSheetMeta {
  id: number;
  name: string;
  rId: string;
  state: string;
  sheetNo: number | null;
  zipPath: string | null;
}

export interface ZipEntrySpan {
  name: string;
  method: number;
  dataOffset: number;
  compSize: number;
  uncompSize: number;
}

export interface XlsxWorkbookMeta {
  sheets: XlsxSheetMeta[];
  rels: Array<{ Id: string; Target: string }>;
  nameBySheetNo: Map<number, string>;
  entriesByLowerName: Map<string, ZipEntrySpan>;
}

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LFH_SIGNATURE = 0x04034b50;
const MAX_EOCD_SCAN = 65_557;
const MAX_META_ENTRY_BYTES = 2 * 1024 * 1024;

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)));
}

function getXmlAttr(tag: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = re.exec(tag);
  const val = m?.[1] ?? m?.[2];
  return val !== undefined ? decodeXmlEntities(val) : null;
}

function parseMetaFromXml(
  workbookXml: string | null,
  relsXml: string | null,
  entriesByLowerName: Map<string, ZipEntrySpan>,
): XlsxWorkbookMeta {
  const rels: Array<{ Id: string; Target: string }> = [];
  const targetById = new Map<string, string>();
  if (relsXml) {
    const relMatches = relsXml.match(/<Relationship\b[^>]*\/?>/gi) ?? [];
    for (const tag of relMatches) {
      const id = getXmlAttr(tag, 'Id');
      const target = getXmlAttr(tag, 'Target');
      if (id && target) {
        const cleanTarget = target.replace(/^\/?(?:xl\/)?/i, '');
        rels.push({ Id: id, Target: cleanTarget });
        targetById.set(id, cleanTarget);
      }
    }
  }

  const sheets: XlsxSheetMeta[] = [];
  const nameBySheetNo = new Map<number, string>();
  if (workbookXml) {
    const sheetMatches = workbookXml.match(/<sheet\b[^>]*\/?>/gi) ?? [];
    let fallbackId = 1;
    for (const tag of sheetMatches) {
      const name = getXmlAttr(tag, 'name');
      const rId = getXmlAttr(tag, 'r:id') ?? getXmlAttr(tag, 'id') ?? '';
      const sheetIdStr = getXmlAttr(tag, 'sheetId');
      const state = getXmlAttr(tag, 'state') ?? 'visible';
      if (!name) continue;
      const id = sheetIdStr ? Number.parseInt(sheetIdStr, 10) || fallbackId : fallbackId;
      fallbackId += 1;

      let sheetNo: number | null = null;
      let zipPath: string | null = null;
      const target = targetById.get(rId);
      if (target) {
        const candidate = `xl/${target.replace(/^\/+/, '')}`.toLowerCase();
        const span =
          entriesByLowerName.get(candidate) ?? entriesByLowerName.get(target.toLowerCase());
        if (span) zipPath = span.name.toLowerCase();
        const m = /worksheets\/sheet(\d+)\.xml$/i.exec(target);
        if (m?.[1]) sheetNo = Number.parseInt(m[1], 10);
      }
      if (!zipPath) {
        const fallbackPath = `xl/worksheets/sheet${fallbackId - 1}.xml`;
        if (entriesByLowerName.has(fallbackPath)) {
          zipPath = fallbackPath;
          sheetNo = sheetNo ?? fallbackId - 1;
        }
      }
      if (sheetNo !== null) {
        nameBySheetNo.set(sheetNo, name);
      }
      sheets.push({ id, name, rId, state, sheetNo, zipPath });
    }
  }

  return { sheets, rels, nameBySheetNo, entriesByLowerName };
}

function findEocdOffset(tail: Buffer): number {
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (tail.readUInt32LE(i) === EOCD_SIGNATURE) {
      return i;
    }
  }
  return -1;
}

function scanCentralDirectory(
  readSlice: (offset: number, length: number) => Buffer,
  totalSize: number,
): Map<string, ZipEntrySpan> {
  const out = new Map<string, ZipEntrySpan>();
  if (totalSize < 22) return out;

  const tailLen = Math.min(totalSize, MAX_EOCD_SCAN);
  const tail = readSlice(totalSize - tailLen, tailLen);
  const eocdPos = findEocdOffset(tail);
  if (eocdPos === -1) return out;

  const cdSize = tail.readUInt32LE(eocdPos + 12);
  const cdOffset = tail.readUInt32LE(eocdPos + 16);
  if (cdSize === 0xffffffff || cdOffset === 0xffffffff) return out;
  if (cdOffset + cdSize > totalSize) return out;

  const cd = readSlice(cdOffset, cdSize);
  let cursor = 0;
  while (cursor + 46 <= cd.length) {
    if (cd.readUInt32LE(cursor) !== CD_SIGNATURE) break;
    const method = cd.readUInt16LE(cursor + 10);
    const compSize = cd.readUInt32LE(cursor + 20);
    const uncompSize = cd.readUInt32LE(cursor + 24);
    const nameLen = cd.readUInt16LE(cursor + 28);
    const extraLen = cd.readUInt16LE(cursor + 30);
    const commentLen = cd.readUInt16LE(cursor + 32);
    const lfhOffset = cd.readUInt32LE(cursor + 42);

    const name = cd.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    const normName = name.replace(/^\//, '');
    if (normName.endsWith('/')) continue;
    if (compSize === 0xffffffff || lfhOffset === 0xffffffff) continue;
    if (lfhOffset + 30 > totalSize) continue;

    const lfh = readSlice(lfhOffset, 30);
    if (lfh.readUInt32LE(0) !== LFH_SIGNATURE) continue;
    const lfhNameLen = lfh.readUInt16LE(26);
    const lfhExtraLen = lfh.readUInt16LE(28);
    const dataOffset = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    if (dataOffset + compSize > totalSize) continue;

    out.set(normName.toLowerCase(), {
      name: normName,
      method,
      dataOffset,
      compSize,
      uncompSize,
    });
  }

  return out;
}

function readSmallXmlEntry(
  readSlice: (offset: number, length: number) => Buffer,
  span: ZipEntrySpan | undefined,
): string | null {
  if (!span) return null;
  if (span.compSize > MAX_META_ENTRY_BYTES || span.uncompSize > MAX_META_ENTRY_BYTES) return null;
  if (span.compSize === 0) return '';
  const compressed = readSlice(span.dataOffset, span.compSize);
  try {
    const raw =
      span.method === 0 ? compressed : span.method === 8 ? inflateRawSync(compressed) : null;
    return raw ? raw.toString('utf8') : null;
  } catch {
    return null;
  }
}

/**
 * Opens an O(1)-RAM pull-based readable stream for a single `.xlsx` ZIP entry directly from disk
 * using `fs.createReadStream` + `node:zlib` `createInflateRaw` (supports STORE=0 and DEFLATE=8).
 * Avoids `unzipper`'s lazy async-generator dropped-chunk race on Node v26.
 */
export function openXlsxEntryStream(filePath: string, span: ZipEntrySpan): Readable | null {
  if (span.method !== 0 && span.method !== 8) return null;
  const end = span.compSize > 0 ? span.dataOffset + span.compSize - 1 : span.dataOffset;
  const rawStream = createReadStream(filePath, {
    start: span.dataOffset,
    end,
    highWaterMark: 64 * 1024,
  });
  if (span.compSize === 0) {
    rawStream.destroy();
    return null;
  }
  if (span.method === 0) {
    return rawStream;
  }
  const inflater = createInflateRaw({ chunkSize: 64 * 1024 });
  rawStream.on('error', (err) => inflater.destroy(err));
  return rawStream.pipe(inflater);
}

/**
 * Indexes the ZIP Central Directory and reads ONLY `xl/workbook.xml` and
 * `xl/_rels/workbook.xml.rels` in O(1) memory (< 200 KB) without decompressing any worksheet XML.
 */
export function readXlsxWorkbookMeta(input: Buffer | string): XlsxWorkbookMeta | null {
  try {
    if (Buffer.isBuffer(input)) {
      const readSlice = (offset: number, length: number) => input.subarray(offset, offset + length);
      const entries = scanCentralDirectory(readSlice, input.length);
      if (entries.size === 0) return null;
      return parseMetaFromXml(
        readSmallXmlEntry(readSlice, entries.get('xl/workbook.xml')),
        readSmallXmlEntry(readSlice, entries.get('xl/_rels/workbook.xml.rels')),
        entries,
      );
    }

    const fd = openSync(input, 'r');
    try {
      const totalSize = fstatSync(fd).size;
      const readSlice = (offset: number, length: number) => {
        const buf = Buffer.allocUnsafe(length);
        const bytesRead = readSync(fd, buf, 0, length, offset);
        return bytesRead === length ? buf : buf.subarray(0, bytesRead);
      };
      const entries = scanCentralDirectory(readSlice, totalSize);
      if (entries.size === 0) return null;
      return parseMetaFromXml(
        readSmallXmlEntry(readSlice, entries.get('xl/workbook.xml')),
        readSmallXmlEntry(readSlice, entries.get('xl/_rels/workbook.xml.rels')),
        entries,
      );
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}
