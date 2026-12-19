import type {
  ImportSheetType,
  LegacyPdfDocType,
  LegacyPdfFileInput,
  LegacyPdfMatchCandidate,
  LegacyPdfMatchSource,
} from './importer.js';
import { normalizeCode } from './normalize.js';

export interface PdfTargetIndexEntry {
  docType: LegacyPdfDocType;
  docNo: string;
  docNoNorm: string;
  recordId: string;
  sheetType: ImportSheetType;
  label: string;
}

export interface PdfTargetIndex {
  byExactNorm: Map<string, PdfTargetIndexEntry[]>;
  longEntries: PdfTargetIndexEntry[];
}

export const DOC_TYPE_PRIORITY: readonly LegacyPdfDocType[] = [
  'mer',
  'rep',
  'bmr',
  'gcv',
  'opi_invite',
  'opi',
  'smr',
  'miv',
  'daor',
  'mnf',
  'an',
  'packing',
  'unknown',
];

const PRIORITY_RANK = new Map<LegacyPdfDocType, number>(DOC_TYPE_PRIORITY.map((t, i) => [t, i]));

function docTypeRank(t: LegacyPdfDocType): number {
  return PRIORITY_RANK.get(t) ?? DOC_TYPE_PRIORITY.length;
}

interface FormRule {
  codeLabel: string;
  docType: LegacyPdfDocType;
  pattern: RegExp;
}

const MAPNA_FORM_RULES: readonly FormRule[] = [
  {
    codeLabel: 'FQP02/12-04',
    docType: 'mer',
    pattern: /\bFQP[\s\-_/]*0?2[\s/\-_]+12[\s/\-_]+0?4\b/i,
  },
  {
    codeLabel: 'FQP02/06-03',
    docType: 'opi',
    pattern: /\bFQP[\s\-_/]*0?2[\s/\-_]+0?6[\s/\-_]+0?3\b/i,
  },
  {
    codeLabel: 'FQP02/02-03',
    docType: 'opi_invite',
    pattern: /\bFQP[\s\-_/]*0?2[\s/\-_]+0?2[\s/\-_]+0?3\b/i,
  },
  { codeLabel: '20-17-F', docType: 'rep', pattern: /\b20[\s\-_/]+17[\s\-_/]+F\b/i },
  {
    codeLabel: 'FQP02/01-01',
    docType: 'an',
    pattern: /\bFQP[\s\-_/]*0?2[\s/\-_]+0?1[\s/\-_]+0?[12]\b/i,
  },
  {
    codeLabel: 'FQP02/08',
    docType: 'gcv',
    pattern: /\bFQP[\s\-_/]*0?2[\s/\-_]+0?8(?:[\s/\-_]+\d+)?\b/i,
  },
  {
    codeLabel: 'FQP02/09',
    docType: 'miv',
    pattern: /\bFQP[\s\-_/]*0?2[\s/\-_]+0?(?:9|10)(?:[\s/\-_]+\d+)?\b/i,
  },
  {
    codeLabel: 'FQP02/11',
    docType: 'smr',
    pattern: /\bFQP[\s\-_/]*0?2[\s/\-_]+11(?:[\s/\-_]+\d+)?\b/i,
  },
];

const KEYWORD_DOC_HINT_RULES: ReadonlyArray<{ docType: LegacyPdfDocType; pattern: RegExp }> = [
  { docType: 'mer', pattern: /\bMER\b|گزارش\s*مغایرت|Material\s+Exception/i },
  { docType: 'rep', pattern: /\bREP\b|ت[اآ]مین\s*مجدد|جایگزین/i },
  { docType: 'bmr', pattern: /\bBMR\b|بالانس\s*متریال/i },
  { docType: 'gcv', pattern: /\bGCV\b/i },
  { docType: 'daor', pattern: /\bDAOR\b/i },
  { docType: 'mnf', pattern: /\bMNF\b|\bMANIFEST\b/i },
  { docType: 'opi_invite', pattern: /OPI[\s_-]*INV(?:IT(?:E|ATION))?|دعوتنامه\s*OPI/i },
  { docType: 'opi', pattern: /\bOPI\b/i },
  { docType: 'smr', pattern: /\bSMR\b/i },
  { docType: 'miv', pattern: /\bMIV\b/i },
  { docType: 'an', pattern: /ARRIVAL[\s_-]*NOTICE|صورتجلسه\s*ورود/i },
  { docType: 'packing', pattern: /PACKING[\s_-]*LIST|پکینگ\s*لیست/i },
];

export interface DetectedFormCodes {
  formCodes: string[];
  hintedTypes: LegacyPdfDocType[];
}

export function detectFormCodesInText(text: string): DetectedFormCodes {
  const formCodes: string[] = [];
  const hintedSet = new Set<LegacyPdfDocType>();
  if (!text) return { formCodes, hintedTypes: [] };

  for (const rule of MAPNA_FORM_RULES) {
    if (rule.pattern.test(text)) {
      formCodes.push(rule.codeLabel);
      hintedSet.add(rule.docType);
    }
  }
  for (const rule of KEYWORD_DOC_HINT_RULES) {
    if (rule.pattern.test(text)) {
      hintedSet.add(rule.docType);
    }
  }
  return { formCodes, hintedTypes: Array.from(hintedSet) };
}

const TOKEN_SCAN_RE = /[A-Za-z0-9\u06F0-\u06F9][A-Za-z0-9\u06F0-\u06F9\-/_.]{2,40}/g;
const PURE_YEAR_RE = /^(?:139\d|14[0-2]\d|20\d{2})$/;

export function extractDocumentTokens(text: string, requireDigits: boolean): string[] {
  if (!text) return [];
  const out: string[] = [];
  const seen = new Set<string>();

  const pushToken = (raw: string) => {
    const trimmed = raw.replace(/^[.\-_/]+|[.\-_/]+$/g, '');
    if (!trimmed) return;
    const norm = normalizeCode(trimmed);
    if (norm.length < (requireDigits ? 4 : 3)) return;
    if (requireDigits && (!/\d/.test(norm) || PURE_YEAR_RE.test(norm))) return;
    if (!seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  };

  for (const part of text.split(/[\s_,;()[\]]+/)) {
    pushToken(part);
  }
  for (const match of text.matchAll(TOKEN_SCAN_RE)) {
    pushToken(match[0]);
  }
  return out;
}

export function buildPdfTargetIndex(
  entries: readonly Omit<PdfTargetIndexEntry, 'docNoNorm'>[],
): PdfTargetIndex {
  const byExactNorm = new Map<string, PdfTargetIndexEntry[]>();
  const dedupKeys = new Set<string>();
  const longEntries: PdfTargetIndexEntry[] = [];

  for (const raw of entries) {
    const docNo = raw.docNo.trim();
    if (!docNo) continue;
    const docNoNorm = normalizeCode(docNo);
    if (docNoNorm.length < 3) continue;

    const dedup = `${raw.docType}|${docNoNorm}`;
    if (dedupKeys.has(dedup)) continue;
    dedupKeys.add(dedup);

    const entry: PdfTargetIndexEntry = {
      ...raw,
      docNo,
      docNoNorm,
    };

    const list = byExactNorm.get(docNoNorm) ?? [];
    list.push(entry);
    list.sort((a, b) => docTypeRank(a.docType) - docTypeRank(b.docType));
    byExactNorm.set(docNoNorm, list);

    if (docNoNorm.length >= 5) {
      longEntries.push(entry);
    }
  }

  longEntries.sort(
    (a, b) =>
      b.docNoNorm.length - a.docNoNorm.length || docTypeRank(a.docType) - docTypeRank(b.docType),
  );

  return { byExactNorm, longEntries };
}

function cleanPdfBasename(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').trim();
  const base = normalized.split('/').pop() ?? normalized;
  return base.trim();
}

function pickEntryFromBucket(
  hits: readonly PdfTargetIndexEntry[],
  hintedTypes: ReadonlySet<LegacyPdfDocType>,
): PdfTargetIndexEntry | undefined {
  if (hits.length === 0) return undefined;
  if (hits.length === 1) return hits[0];
  if (hintedTypes.size > 0) {
    const hintedHit = hits.find((h) => hintedTypes.has(h.docType));
    if (hintedHit) return hintedHit;
  }
  return hits[0];
}

interface InternalMatch {
  entry: PdfTargetIndexEntry;
  confidence: number;
  source: LegacyPdfMatchSource;
}

export function matchSinglePdfFile(
  file: LegacyPdfFileInput,
  index: PdfTargetIndex,
): LegacyPdfMatchCandidate[] {
  const cleanName = cleanPdfBasename(file.filename);
  const stem = cleanName.replace(/\.pdf$/i, '').trim();
  const stemNorm = normalizeCode(stem);
  const isImageScan = file.has_text_layer === false;

  const { formCodes, hintedTypes } = detectFormCodesInText(`${stem}\n${file.extracted_text ?? ''}`);
  const hintedSet = new Set<LegacyPdfDocType>(hintedTypes);

  const matchedByTarget = new Map<string, InternalMatch>();
  const recordMatch = (
    entry: PdfTargetIndexEntry,
    confidence: number,
    source: LegacyPdfMatchSource,
  ) => {
    const key = `${entry.docType}|${entry.docNoNorm}`;
    const prev = matchedByTarget.get(key);
    const shouldReplace =
      !prev ||
      confidence > prev.confidence ||
      (confidence === prev.confidence && source === 'filename' && prev.source !== 'filename');
    if (shouldReplace) {
      matchedByTarget.set(key, { entry, confidence, source });
    }
  };

  // Layer 1: Direct filename & extracted stem tokens against actual DB columns
  let filenameMatched = false;
  if (stemNorm.length >= 3) {
    const directHits = index.byExactNorm.get(stemNorm);
    const bestDirect = directHits ? pickEntryFromBucket(directHits, hintedSet) : undefined;
    if (bestDirect) {
      recordMatch(bestDirect, 100, 'filename');
      filenameMatched = true;
    }
  }

  for (const tok of extractDocumentTokens(stem, false)) {
    const hits = index.byExactNorm.get(tok);
    const chosen = hits ? pickEntryFromBucket(hits, hintedSet) : undefined;
    if (chosen) {
      recordMatch(chosen, 100, 'filename');
      filenameMatched = true;
    }
  }

  if (!filenameMatched && stemNorm.length >= 5) {
    for (const entry of index.longEntries) {
      if (stemNorm.includes(entry.docNoNorm) || entry.docNoNorm.includes(stemNorm)) {
        recordMatch(entry, 85, 'filename');
        break;
      }
    }
  }

  // Layer 2: Client-side extracted PDF text tokens + multi-document packet links
  if (file.extracted_text?.trim()) {
    for (const tok of extractDocumentTokens(file.extracted_text, true)) {
      const hits = index.byExactNorm.get(tok);
      const chosen = hits ? pickEntryFromBucket(hits, hintedSet) : undefined;
      if (chosen) {
        const conf = hintedSet.has(chosen.docType) ? 95 : 88;
        recordMatch(chosen, conf, 'pdf_text');
      }
    }
  }

  const ordered = Array.from(matchedByTarget.values())
    .sort(
      (a, b) =>
        b.confidence - a.confidence || docTypeRank(a.entry.docType) - docTypeRank(b.entry.docType),
    )
    .slice(0, 12);

  if (ordered.length === 0) {
    return [
      {
        filename: cleanName,
        file_size_bytes: file.file_size_bytes,
        matched_doc_type: hintedTypes[0] ?? 'unknown',
        matched_doc_no: null,
        matched_record_id: null,
        matched_sheet_type: null,
        matched_label: null,
        confidence: 0,
        status: 'unmatched',
        match_source: formCodes.length > 0 ? 'form_code' : 'none',
        is_image_scan: isImageScan,
        detected_form_codes: formCodes,
        packet_index: 1,
        packet_total: 1,
      },
    ];
  }

  const packetTotal = ordered.length;
  return ordered.map((m, idx) => ({
    filename: cleanName,
    file_size_bytes: file.file_size_bytes,
    matched_doc_type: m.entry.docType,
    matched_doc_no: m.entry.docNo,
    matched_record_id: m.entry.recordId,
    matched_sheet_type: m.entry.sheetType,
    matched_label: m.entry.label,
    confidence: m.confidence,
    status: 'matched',
    match_source: m.source,
    is_image_scan: isImageScan,
    detected_form_codes: formCodes,
    packet_index: idx + 1,
    packet_total: packetTotal,
  }));
}

export function matchPdfFiles(
  files: readonly LegacyPdfFileInput[],
  index: PdfTargetIndex,
): LegacyPdfMatchCandidate[] {
  return files.flatMap((file) => matchSinglePdfFile(file, index));
}
