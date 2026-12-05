import type { DetailedEntry, GeneralEntry } from './types.ts';
import { estimateBase64ByteSize, normalizeMimeType, stripBase64DataUrl } from './smartExtractor.ts';

export const VISUAL_SEARCH_MAX_BATCH = 5;
export const VISUAL_SEARCH_MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB per query image
export const VISUAL_SEARCH_MAX_TOTAL_BYTES = 12 * 1024 * 1024; // 12 MB combined batch cap
export const VISUAL_SEARCH_CLIENT_MAX_EDGE = 1024; // 1024px longest edge
export const VISUAL_SEARCH_CLIENT_JPEG_QUALITY = 0.75;
export const VISUAL_SEARCH_BATCH_DELAY_MS = 650; // inter-request spacing for concurrency=1
export const VISUAL_SEARCH_VERIFY_TOP_K = 3; // optional bounded visual verification cap
export const VISUAL_SEARCH_MAX_VERIFY_BYTES = 2 * 1024 * 1024; // 2 MB cap on candidate verification thumbnails

export const VISUAL_SEARCH_ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export interface VisualQueryImageInput {
  id?: string;
  fileName?: string;
  mimeType: string;
  base64Data: string;
}

export interface VisualExtractedFeatures {
  partNumbers: string[];
  serialNumbers: string[];
  printedText: string[];
  category: string;
  material: string;
  color: string;
  keywords: string[];
  summaryFa: string;
  summaryEn: string;
}

export interface VisualSearchCandidateRow {
  scope: 'general' | 'detailed';
  id: string;
  rowNo: string;
  packingNo: string;
  packageNo: string;
  itemNo: string;
  itemCode: string;
  title: string;
  subtitle: string;
  description: string;
  generalDescription: string;
  size: string;
  supplier: string;
  storageLocation: string;
  island: string;
  system: string;
  notes: string;
  hasImage: boolean;
  thumbnailUrl: string;
  fullImageRef: string;
}

export interface VisualSearchMatch {
  scope: 'general' | 'detailed';
  id: string;
  rowNo: string;
  packingNo: string;
  packageNo: string;
  itemNo?: string;
  itemCode?: string;
  title: string;
  subtitle: string;
  supplier: string;
  storageLocation?: string;
  hasImage: boolean;
  thumbnailUrl?: string;
  confidence: number;
  visuallyVerified?: boolean;
  matchedTerms: string[];
  reasonFa: string;
  reasonEn: string;
}

export interface VisualSearchItemResult {
  queryId: string;
  fileName: string;
  engine: 'zai' | 'local';
  features: VisualExtractedFeatures;
  matches: VisualSearchMatch[];
  visualVerificationUsed: boolean;
  warningFa?: string;
  warningEn?: string;
}

export interface VisualSearchResponse {
  mode: 'single' | 'batch';
  engine: 'zai' | 'local';
  totalImageRowsInProject: number;
  totalScannedRows: number;
  results: VisualSearchItemResult[];
  noticeFa?: string;
  noticeEn?: string;
}

export interface ValidatedVisualSearchPayload {
  ok: true;
  mode: 'single' | 'batch';
  images: Array<{
    id: string;
    fileName: string;
    mimeType: string;
    base64Data: string;
    byteSize: number;
  }>;
  manualKeywords: string;
  onlyWithImages: boolean;
  enableVisualVerify: boolean;
  maxResults: number;
  totalBytes: number;
}

export interface InvalidVisualSearchPayload {
  ok: false;
  status: number;
  code: string;
  errorFa: string;
  errorEn: string;
}

export type VisualSearchValidationResult =
  | ValidatedVisualSearchPayload
  | InvalidVisualSearchPayload;

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeSearchText(raw: string): string {
  let out = String(raw || '').toLowerCase();
  for (let i = 0; i < 10; i += 1) {
    out = out.replaceAll(PERSIAN_DIGITS[i], String(i)).replaceAll(ARABIC_DIGITS[i], String(i));
  }
  return out
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BILINGUAL_SYNONYM_GROUPS: readonly string[][] = [
  ['valve', 'شیر', 'شیرآلات', 'ولو', 'control valve', 'gate valve', 'ball valve', 'check valve'],
  ['pipe', 'piping', 'لوله', 'پایپ', 'tube', 'تیوب'],
  ['cable', 'wire', 'کابل', 'سیم', 'کابل برق', 'کابل ابزاردقیق'],
  ['pump', 'پمپ', 'تلمبه'],
  ['flange', 'فلنج', 'فلنچ'],
  ['gasket', 'واشر', 'گسکت', 'o-ring', 'اورینگ', 'seal', 'آب بند', 'آب‌بند'],
  ['bolt', 'nut', 'screw', 'stud', 'پیچ', 'مهره', 'استادبولت'],
  ['motor', 'الکتروموتور', 'موتور', 'actuator', 'اکچویتور'],
  ['bearing', 'بلبرینگ', 'رولبرینگ', 'یاتاقان'],
  ['filter', 'فیلتر', 'صافی', 'strainer', 'استرینر'],
  ['gauge', 'manometer', 'گیج', 'مانومتر', 'فشارسنج', 'thermometer', 'دماسنج'],
  ['transmitter', 'sensor', 'ترانسمیتر', 'سنسور', 'ابزار دقیق', 'ابزاردقیق', 'instrument'],
  ['breaker', 'contactor', 'relay', 'switch', 'بریکر', 'کنتاکتور', 'رله', 'کلید', 'برق', 'electrical'],
  ['transformer', 'ترانس', 'ترانسفورماتور'],
  ['elbow', 'tee', 'reducer', 'fitting', 'زانویی', 'زانو', 'سه‌راهی', 'تبدیل', 'اتصالات'],
  ['steel', 'carbon steel', 'stainless', 'فولاد', 'استیل', 'آهن', 'فلز', 'فلزی'],
  ['copper', 'مس', 'مسی', 'brass', 'برنج', 'برنجی'],
  ['rubber', 'لاستیک', 'لاستیکی', 'pvc', 'plastic', 'پلاستیک', 'پلیمری'],
  ['wooden', 'wood', 'crate', 'box', 'صندوق', 'صندوق چوبی', 'چوبی', 'پالت', 'pallet', 'کارتن', 'carton'],
  ['chemical', 'oil', 'grease', 'paint', 'resin', 'شیمیایی', 'روغن', 'گریس', 'رنگ', 'رزین', 'ماده شیمیایی'],
];

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
  'item',
  'part',
  'type',
  'size',
  'pcs',
  'unit',
  'set',
  'box',
  'image',
  'photo',
  'این',
  'های',
  'برای',
  'عدد',
  'دستگاه',
  'قلم',
  'تجهیز',
  'قطعه',
  'تصویر',
  'عکس',
]);

function expandBilingualTerms(rawTerms: string[]): string[] {
  const expanded = new Set<string>();
  for (const t of rawTerms) {
    const norm = normalizeSearchText(t);
    if (norm.length < 2 || STOP_WORDS.has(norm)) continue;
    expanded.add(norm);
    for (const group of BILINGUAL_SYNONYM_GROUPS) {
      const normalizedGroup = group.map(normalizeSearchText);
      if (normalizedGroup.some((g) => g === norm || (norm.length >= 4 && g.includes(norm)))) {
        for (const syn of normalizedGroup) {
          if (syn.length >= 2) expanded.add(syn);
        }
      }
    }
  }
  return Array.from(expanded);
}

function tokenizeTermString(raw: string): string[] {
  const norm = normalizeSearchText(raw);
  if (!norm) return [];
  const parts = norm.split(/[\s,;:|/\\()[\]{}]+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return Array.from(new Set(parts));
}

function cleanStringArray(val: unknown, maxItems = 20): string[] {
  if (!Array.isArray(val)) {
    if (typeof val === 'string' && val.trim()) {
      return val
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
        .slice(0, maxItems);
    }
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of val) {
    const s = String(item || '').trim();
    const key = normalizeSearchText(s);
    if (s.length >= 2 && !seen.has(key)) {
      seen.add(key);
      out.push(s.slice(0, 120));
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

/**
 * Strictly validates POST /api/ai/visual-search request body:
 * - Enforces MIME allowlist (image/jpeg, image/png, image/webp)
 * - Caps batch count at 5 images
 * - Caps per-image decoded size at 4 MB and combined payload at 12 MB
 * - Allows keyword-only local/offline fallback search when `images` is empty and `manualKeywords` is provided
 */
export function validateVisualSearchRequest(body: {
  images?: Array<{ id?: string; fileName?: string; mimeType?: string; base64Data?: string }>;
  manualKeywords?: unknown;
  onlyWithImages?: unknown;
  enableVisualVerify?: unknown;
  maxResults?: unknown;
}): VisualSearchValidationResult {
  const manualKeywords = typeof body?.manualKeywords === 'string' ? body.manualKeywords.trim().slice(0, 500) : '';
  const onlyWithImages = Boolean(body?.onlyWithImages);
  const enableVisualVerify = body?.enableVisualVerify !== false;
  const rawMax = Number(body?.maxResults);
  const maxResults = Number.isFinite(rawMax) ? Math.max(1, Math.min(30, Math.round(rawMax))) : 12;

  const rawImages = Array.isArray(body?.images) ? body.images : [];

  if (rawImages.length === 0 && !manualKeywords) {
    return {
      ok: false,
      status: 400,
      code: 'VISUAL_SEARCH_EMPTY',
      errorFa: 'حداقل یک تصویر تجهیز یا کلیدواژه برای جستجوی تصویری وارد کنید.',
      errorEn: 'Provide at least one equipment photo or keyword for visual search.',
    };
  }

  if (rawImages.length > VISUAL_SEARCH_MAX_BATCH) {
    return {
      ok: false,
      status: 413,
      code: 'VISUAL_BATCH_TOO_LARGE',
      errorFa: `حداکثر ${VISUAL_SEARCH_MAX_BATCH} تصویر در هر جستجوی دسته‌ای مجاز است.`,
      errorEn: `A maximum of ${VISUAL_SEARCH_MAX_BATCH} images per batch search is allowed.`,
    };
  }

  const normalizedImages: ValidatedVisualSearchPayload['images'] = [];
  let totalBytes = 0;

  for (let i = 0; i < rawImages.length; i += 1) {
    const item = rawImages[i];
    const cleanMime = normalizeMimeType(item?.mimeType);
    if (!cleanMime || !VISUAL_SEARCH_ALLOWED_MIMES.has(cleanMime)) {
      return {
        ok: false,
        status: 415,
        code: 'VISUAL_UNSUPPORTED_MIME',
        errorFa: `فرمت تصویر شماره ${i + 1} («${cleanMime || 'نامشخص'}») مجاز نیست. فرمت‌های مجاز: JPEG، PNG و WEBP.`,
        errorEn: `Unsupported image MIME type "${cleanMime || 'unknown'}" at index ${i + 1}. Allowed: image/jpeg, image/png, image/webp.`,
      };
    }

    const cleanB64 = stripBase64DataUrl(item?.base64Data || '');
    if (!cleanB64) {
      return {
        ok: false,
        status: 400,
        code: 'VISUAL_EMPTY_IMAGE',
        errorFa: `داده تصویر شماره ${i + 1} خالی است.`,
        errorEn: `Image payload at index ${i + 1} is empty.`,
      };
    }

    const byteSize = estimateBase64ByteSize(cleanB64);
    if (byteSize > VISUAL_SEARCH_MAX_IMAGE_BYTES) {
      const mb = Math.round(VISUAL_SEARCH_MAX_IMAGE_BYTES / (1024 * 1024));
      return {
        ok: false,
        status: 413,
        code: 'VISUAL_IMAGE_TOO_LARGE',
        errorFa: `حجم تصویر شماره ${i + 1} بیش از سقف مجاز (${mb} مگابایت) است.`,
        errorEn: `Image ${i + 1} exceeds the ${mb} MB per-image size limit.`,
      };
    }

    totalBytes += byteSize;
    if (totalBytes > VISUAL_SEARCH_MAX_TOTAL_BYTES) {
      const totalMb = Math.round(VISUAL_SEARCH_MAX_TOTAL_BYTES / (1024 * 1024));
      return {
        ok: false,
        status: 413,
        code: 'VISUAL_PAYLOAD_TOO_LARGE',
        errorFa: `مجموع حجم تصاویر ارسالی بیش از سقف مجاز (${totalMb} مگابایت) است.`,
        errorEn: `Combined image payload exceeds the ${totalMb} MB batch limit.`,
      };
    }

    normalizedImages.push({
      id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `img-${i + 1}`,
      fileName:
        typeof item?.fileName === 'string' && item.fileName.trim()
          ? item.fileName.trim().slice(0, 120)
          : `photo-${i + 1}.jpg`,
      mimeType: cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime,
      base64Data: cleanB64,
      byteSize,
    });
  }

  return {
    ok: true,
    mode: normalizedImages.length > 1 ? 'batch' : 'single',
    images: normalizedImages,
    manualKeywords,
    onlyWithImages,
    enableVisualVerify,
    maxResults,
    totalBytes,
  };
}

/**
 * Normalizes structured Vision JSON extracted by Z.AI glm-4.6v-flash into a clean VisualExtractedFeatures object.
 */
export function normalizeVisualFeatures(
  raw: Record<string, unknown> | null | undefined,
  extraManualKeywords = '',
): VisualExtractedFeatures {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const partNumbers = cleanStringArray(
    obj.partNumbers ?? obj.part_numbers ?? obj.tags ?? obj.tagNumbers ?? obj.partNo,
    15,
  );
  const serialNumbers = cleanStringArray(
    obj.serialNumbers ?? obj.serial_numbers ?? obj.serials,
    10,
  );
  const printedText = cleanStringArray(
    obj.printedText ?? obj.printed_text ?? obj.ocrText ?? obj.labels,
    20,
  );
  const category = String(obj.category ?? obj.equipmentCategory ?? '').trim().slice(0, 80);
  const material = String(obj.material ?? '').trim().slice(0, 80);
  const color = String(obj.color ?? '').trim().slice(0, 60);
  const rawKeywords = cleanStringArray(obj.keywords ?? obj.searchKeywords ?? obj.search_keywords, 24);

  const manualTokens = extraManualKeywords
    ? extraManualKeywords
        .split(/[,،;\n]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
    : [];

  const mergedKeywords = cleanStringArray([...rawKeywords, ...manualTokens], 30);
  const summaryFa = String(obj.summaryFa ?? obj.summary_fa ?? '').trim().slice(0, 280);
  const summaryEn = String(obj.summaryEn ?? obj.summary_en ?? '').trim().slice(0, 280);

  return {
    partNumbers,
    serialNumbers,
    printedText,
    category,
    material,
    color,
    keywords: mergedKeywords,
    summaryFa,
    summaryEn,
  };
}

/**
 * Builds normalized candidate search records from project-scoped General & Detailed rows.
 * Only inspects rows belonging to the active project passed in by the caller.
 */
export function buildVisualSearchCandidates(
  generalRows: GeneralEntry[],
  detailedRows: DetailedEntry[],
): { candidates: VisualSearchCandidateRow[]; totalImageRowsInProject: number } {
  const candidates: VisualSearchCandidateRow[] = [];
  let totalImageRowsInProject = 0;

  for (const g of generalRows) {
    const thumb = Array.isArray(g.itemImageThumbs) && g.itemImageThumbs[0] ? g.itemImageThumbs[0] : '';
    const fullImg = Array.isArray(g.itemImages) && g.itemImages[0] ? g.itemImages[0] : '';
    const hasImage = Boolean(g.hasImages || thumb || fullImg);
    if (hasImage) totalImageRowsInProject += 1;

    candidates.push({
      scope: 'general',
      id: g.id,
      rowNo: String(g.rowNo || ''),
      packingNo: String(g.packingListNo || ''),
      packageNo: String(g.packageNo || ''),
      itemNo: '',
      itemCode: String(g.purchasePackageNo || ''),
      title: String(g.itemDescription || g.packingListNo || 'پکینگ بدون شرح'),
      subtitle: [g.packingListNo ? `پکینگ ${g.packingListNo}` : '', g.packageNo ? `نگله ${g.packageNo}` : '', g.packageType || '']
        .filter(Boolean)
        .join(' · '),
      description: String(g.itemDescription || ''),
      generalDescription: String(g.packageType || ''),
      size: '',
      supplier: String(g.supplier || ''),
      storageLocation: String(g.dispatchLocation || ''),
      island: String(g.island || ''),
      system: String(g.system || ''),
      notes: [g.releaseNo, g.billOfLadingNo, g.requester].filter(Boolean).join(' '),
      hasImage,
      thumbnailUrl: thumb || fullImg,
      fullImageRef: fullImg || thumb,
    });
  }

  for (const d of detailedRows) {
    const thumb = String(d.itemImageThumb || '');
    const fullImg = String(d.itemImage || '');
    const hasImage = Boolean((d as DetailedEntry & { hasImage?: boolean }).hasImage || thumb || fullImg);
    if (hasImage) totalImageRowsInProject += 1;

    candidates.push({
      scope: 'detailed',
      id: d.id,
      rowNo: String(d.rowNo || ''),
      packingNo: String(d.shipmentNo || ''),
      packageNo: String(d.packageNo || ''),
      itemNo: String(d.itemNo || ''),
      itemCode: String(d.itemCode || ''),
      title: String(d.description || d.generalDescription || d.itemCode || 'قلم بدون شرح'),
      subtitle: [
        d.shipmentNo ? `پکینگ ${d.shipmentNo}` : '',
        d.packageNo ? `نگله ${d.packageNo}` : '',
        d.itemNo ? `آیتم ${d.itemNo}` : '',
        d.size ? `سایز ${d.size}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      description: String(d.description || ''),
      generalDescription: String(d.generalDescription || ''),
      size: String(d.size || ''),
      supplier: String(d.supplier || ''),
      storageLocation: String(d.storageLocation || ''),
      island: String(d.island || ''),
      system: String(d.system || ''),
      notes: [d.notes, d.mtoRef, d.chemicalType, d.itemCategory].filter(Boolean).join(' '),
      hasImage,
      thumbnailUrl: thumb || fullImg,
      fullImageRef: fullImg || thumb,
    });
  }

  return { candidates, totalImageRowsInProject };
}

function compactCode(raw: string): string {
  return normalizeSearchText(raw).replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
}

/**
 * Scores and ranks project-scoped candidates against extracted Vision features (or manual tags),
 * prioritizing rows with stored images and generating bilingual Persian/English match explanations.
 */
export function rankVisualSearchCandidates(
  features: VisualExtractedFeatures,
  candidates: VisualSearchCandidateRow[],
  options?: {
    onlyWithImages?: boolean;
    maxResults?: number;
    manualKeywords?: string;
  },
): VisualSearchMatch[] {
  const onlyWithImages = Boolean(options?.onlyWithImages);
  const maxResults = Math.max(1, Math.min(30, options?.maxResults ?? 12));

  const codeSignals = Array.from(
    new Set(
      [...features.partNumbers, ...features.serialNumbers]
        .map((s) => s.trim())
        .filter((s) => compactCode(s).length >= 3),
    ),
  );

  const printedTokens = Array.from(
    new Set(features.printedText.flatMap((t) => tokenizeTermString(t))),
  );

  const baseTerms = [
    features.category,
    features.material,
    features.color,
    ...features.keywords,
    ...(options?.manualKeywords ? tokenizeTermString(options.manualKeywords) : []),
  ].filter(Boolean);

  const semanticTerms = expandBilingualTerms([
    ...baseTerms,
    ...baseTerms.flatMap((t) => tokenizeTermString(t)),
  ]);

  const pool = onlyWithImages ? candidates.filter((c) => c.hasImage) : candidates;
  const hasAnySignal = codeSignals.length > 0 || printedTokens.length > 0 || semanticTerms.length > 0;

  if (!hasAnySignal) {
    // No extracted signals & no keywords -> return image-bearing rows cleanly as browsable fallback
    return pool
      .filter((c) => c.hasImage)
      .slice(0, maxResults)
      .map((c) => ({
        scope: c.scope,
        id: c.id,
        rowNo: c.rowNo,
        packingNo: c.packingNo,
        packageNo: c.packageNo,
        itemNo: c.itemNo || undefined,
        itemCode: c.itemCode || undefined,
        title: c.title,
        subtitle: c.subtitle,
        supplier: c.supplier,
        storageLocation: c.storageLocation || undefined,
        hasImage: c.hasImage,
        thumbnailUrl: c.thumbnailUrl || undefined,
        confidence: 20,
        matchedTerms: [],
        reasonFa: 'ردیف دارای تصویر ثبت‌شده در پروژه فعال (برای دقت بیشتر کلیدواژه یا کد قطعه اضافه کنید)',
        reasonEn: 'Row with stored image in active project (add keywords or tag numbers to refine ranking)',
      }));
  }

  interface ScoredCandidate {
    row: VisualSearchCandidateRow;
    rawScore: number;
    confidence: number;
    matchedCodes: string[];
    matchedPrinted: string[];
    matchedKeywords: string[];
  }

  const scored: ScoredCandidate[] = [];

  for (const row of pool) {
    const codeFieldsRaw = `${row.itemCode} ${row.packingNo} ${row.packageNo} ${row.itemNo}`;
    const codeFieldsCompact = compactCode(codeFieldsRaw);
    const fullTextNorm = normalizeSearchText(
      [
        row.itemCode,
        row.packingNo,
        row.packageNo,
        row.itemNo,
        row.description,
        row.generalDescription,
        row.size,
        row.supplier,
        row.storageLocation,
        row.island,
        row.system,
        row.notes,
      ].join(' '),
    );
    const fullTextCompact = compactCode(fullTextNorm);

    let rawScore = 0;
    const matchedCodes: string[] = [];
    const matchedPrinted: string[] = [];
    const matchedKeywords: string[] = [];

    // 1. Exact or substring part/tag/serial code matches (highest precision)
    for (const code of codeSignals) {
      const cCompact = compactCode(code);
      if (cCompact.length < 3) continue;
      if (codeFieldsCompact && (codeFieldsCompact === cCompact || codeFieldsCompact.includes(cCompact))) {
        rawScore += 48;
        matchedCodes.push(code);
      } else if (fullTextCompact.includes(cCompact)) {
        rawScore += 34;
        matchedCodes.push(code);
      }
    }

    // 2. Printed nameplate / label text matches
    for (const tok of printedTokens) {
      if (tok.length < 3) continue;
      if (fullTextNorm.includes(tok)) {
        rawScore += tok.length >= 5 ? 16 : 10;
        if (matchedPrinted.length < 6) matchedPrinted.push(tok);
      }
    }

    // 3. Semantic category / material / color / bilingual keyword matches
    for (const term of semanticTerms) {
      if (term.length < 2) continue;
      if (fullTextNorm.includes(term)) {
        rawScore += term.length >= 5 ? 12 : 8;
        if (matchedKeywords.length < 8) matchedKeywords.push(term);
      }
    }

    if (rawScore <= 0) continue;

    // 4. Prioritize rows that have stored images in the project database
    if (row.hasImage) {
      rawScore += 18;
    }

    // Normalize into clean 15..98 confidence range
    const confidence = Math.max(15, Math.min(98, Math.round(22 + rawScore * 0.72)));

    scored.push({
      row,
      rawScore,
      confidence,
      matchedCodes,
      matchedPrinted,
      matchedKeywords,
    });
  }

  scored.sort((a, b) => {
    if (b.rawScore !== a.rawScore) return b.rawScore - a.rawScore;
    if (a.row.hasImage !== b.row.hasImage) return a.row.hasImage ? -1 : 1;
    return a.row.id.localeCompare(b.row.id);
  });

  return scored.slice(0, maxResults).map((entry) => {
    const partsFa: string[] = [];
    const partsEn: string[] = [];

    if (entry.matchedCodes.length > 0) {
      partsFa.push(`تطابق کد/تگ: ${entry.matchedCodes.slice(0, 3).join('، ')}`);
      partsEn.push(`Part/Tag match: ${entry.matchedCodes.slice(0, 3).join(', ')}`);
    }
    if (entry.matchedPrinted.length > 0) {
      partsFa.push(`متن روی قطعه/برچسب: ${entry.matchedPrinted.slice(0, 3).join('، ')}`);
      partsEn.push(`Printed text: ${entry.matchedPrinted.slice(0, 3).join(', ')}`);
    }
    if (entry.matchedKeywords.length > 0) {
      partsFa.push(`کلیدواژه/دسته: ${entry.matchedKeywords.slice(0, 4).join('، ')}`);
      partsEn.push(`Keywords/Category: ${entry.matchedKeywords.slice(0, 4).join(', ')}`);
    }
    if (entry.row.hasImage) {
      partsFa.push('دارای تصویر ثبت‌شده در انبار');
      partsEn.push('Has stored warehouse photo');
    }

    const matchedTerms = Array.from(
      new Set([...entry.matchedCodes, ...entry.matchedPrinted, ...entry.matchedKeywords]),
    ).slice(0, 8);

    return {
      scope: entry.row.scope,
      id: entry.row.id,
      rowNo: entry.row.rowNo,
      packingNo: entry.row.packingNo,
      packageNo: entry.row.packageNo,
      itemNo: entry.row.itemNo || undefined,
      itemCode: entry.row.itemCode || undefined,
      title: entry.row.title,
      subtitle: entry.row.subtitle,
      supplier: entry.row.supplier,
      storageLocation: entry.row.storageLocation || undefined,
      hasImage: entry.row.hasImage,
      thumbnailUrl: entry.row.thumbnailUrl || undefined,
      confidence: entry.confidence,
      matchedTerms,
      reasonFa: partsFa.join(' · ') || 'تطابق مشخصات تجهیز در پروژه فعال',
      reasonEn: partsEn.join(' · ') || 'Equipment metadata match in active project',
    };
  });
}

/**
 * Local / Offline fallback: parses user-supplied keywords/tags (and optional filename tokens)
 * and ranks image-bearing rows immediately without calling any remote API.
 */
export function filterImageRowsLocally(params: {
  manualKeywords?: string;
  fileName?: string;
  candidates: VisualSearchCandidateRow[];
  onlyWithImages?: boolean;
  maxResults?: number;
}): { features: VisualExtractedFeatures; matches: VisualSearchMatch[] } {
  const kwText = String(params.manualKeywords || '').trim();
  // Also extract meaningful non-generic tokens from filename (e.g. "valve-DN200-PL401.jpg")
  const rawBaseName = String(params.fileName || '')
    .replace(/\.[^.]+$/, '')
    .replace(/^(img|image|photo|dsc|pxl|whatsapp|screenshot|scan)[-_ ]*\d*/i, '')
    .trim();

  const combinedText = [kwText, rawBaseName].filter(Boolean).join(' ');
  const tokens = tokenizeTermString(combinedText);
  const codeLike = tokens.filter((t) => /[a-z]/i.test(t) && /\d/.test(t) && t.length >= 3);

  const features: VisualExtractedFeatures = {
    partNumbers: codeLike.slice(0, 8),
    serialNumbers: [],
    printedText: [],
    category: '',
    material: '',
    color: '',
    keywords: tokens.slice(0, 16),
    summaryFa: kwText
      ? `جستجوی محلی بر اساس کلیدواژه/تگ: «${kwText}»`
      : 'نمایش ردیف‌های دارای تصویر ثبت‌شده در پروژه فعال (حالت آفلاین / محلی)',
    summaryEn: kwText
      ? `Local keyword/tag filter: "${kwText}"`
      : 'Showing image-bearing rows in active project (offline/local mode)',
  };

  const matches = rankVisualSearchCandidates(features, params.candidates, {
    onlyWithImages: params.onlyWithImages ?? true,
    maxResults: params.maxResults ?? 12,
    manualKeywords: kwText,
  });

  return { features, matches };
}

/**
 * Serial batch queue strictly enforcing concurrency = 1 with an inter-request delay
 * so Z.AI free-tier concurrency limits (code 1305) are never tripped during batch visual search.
 */
export async function runSerialBatchQueue<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  options?: {
    delayMs?: number;
    sleepImpl?: (ms: number) => Promise<void>;
    onItemComplete?: (index: number, total: number, result: R) => void;
  },
): Promise<R[]> {
  const delayMs = options?.delayMs ?? VISUAL_SEARCH_BATCH_DELAY_MS;
  const sleepImpl =
    options?.sleepImpl ||
    ((ms: number) =>
      ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

  const results: R[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const res = await worker(items[i], i);
    results.push(res);
    options?.onItemComplete?.(i, items.length, res);
    if (i < items.length - 1 && delayMs > 0) {
      await sleepImpl(delayMs);
    }
  }
  return results;
}
