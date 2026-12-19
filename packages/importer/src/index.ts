export const IMPORT_STAGES = [
  'upload',
  'parse',
  'staging',
  'cleaning',
  'validation',
  'review',
  'commit',
] as const;

export type ImportStage = (typeof IMPORT_STAGES)[number];

export type {
  DetailExportRow,
  ExportLegacyWorkbookOptions,
  FreightLiquidityExportRow,
  GeneralExportRow,
  InTransitExportRow,
  LegacyWorkbookExportData,
} from './exporter.js';
export { exportLegacyWorkbook } from './exporter.js';

export type {
  LegacyBucketBalance,
  LegacyLedgerDelta,
  LegacyLotQuantities,
} from './ledger.js';
export { computeLegacyLotLedgerDeltas, computeLegacyLotTargetBuckets } from './ledger.js';

export type {
  AliasLookup,
  NormalizedValue,
  ParseLegacyDateResult,
  ParseLegacyDecimalResult,
  ParseMultiJalaliDatesResult,
  ReplacementSignalMatch,
  SplitMultilineMivResult,
  StorageClassResult,
} from './normalizers.js';
export {
  applyEntityAlias,
  applyTypoCleanup,
  computeLegacyRowHash,
  decimalToExcelNumber,
  detectReplacementSignal,
  extractCellText,
  formatCompactQty,
  isEmptyPlaceholder,
  isFreeTextShipmentRef,
  isOutOfSeriesLiquidityNo,
  isoToLegacyJalali,
  isQuestionPlaceholder,
  looksLikeDate,
  looksLikeIranPlate,
  looksLikeNonReleaseText,
  looksLikeWaybill,
  normalizeAliasKey,
  normalizeBooleanFlag,
  normalizeHeaderKey,
  normalizeIranPlateLoose,
  normalizeStatus,
  normalizeStorageClass,
  normalizeTrackingCode,
  normalizeUnitCode,
  normalizeUom,
  parseLegacyDate,
  parseLegacyDecimal,
  parseMultiJalaliDates,
  splitMultilineMivEntries,
  sumLegacyQtyValue,
} from './normalizers.js';

export type {
  AliasRecordInput,
  ParsedIssueDraft,
  ParsedStagingRowDraft,
  ParsedWorkbookResult,
  ParseProfileConfig,
  ParseWorkbookOptions,
} from './parser.js';
export { buildAliasLookup, parseLegacyWorkbook } from './parser.js';

export type {
  DetectedFormCodes,
  PdfTargetIndex,
  PdfTargetIndexEntry,
} from './pdfMatcher.js';
export {
  buildPdfTargetIndex,
  DOC_TYPE_PRIORITY,
  detectFormCodesInText,
  extractDocumentTokens,
  matchPdfFiles,
  matchSinglePdfFile,
} from './pdfMatcher.js';

export type { ColumnSpec, ColumnValueKind, SheetDefinition } from './schema.js';
export {
  colToLetter,
  DETAIL_COLUMNS,
  FREIGHT_LIQUIDITY_COLUMNS,
  GENERAL_COLUMNS,
  IN_TRANSIT_COLUMNS,
  SHEET_DEFINITIONS,
} from './schema.js';
