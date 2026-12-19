import {
  buildPdfTargetIndex,
  type CreateImportMappingProfileInput,
  type EntityAlias,
  formatJalali,
  IMPORT_SHEET_TYPES,
  type ImportBatch,
  type ImportBulkResolveInput,
  type ImportCommitResult,
  type ImportIssue,
  type ImportIssueSeverity,
  type ImportMappingProfile,
  type ImportResolutionInput,
  type ImportSheetCommitCounts,
  type ImportSheetSummary,
  type ImportSheetType,
  type ImportStageSummary,
  type ImportStagingRow,
  LEGACY_SHEET_NAMES,
  type LegacyPdfAttachment,
  type LegacyPdfDocType,
  type LegacyPdfFileInput,
  type LegacyPdfMatchCandidate,
  matchesSearch,
  matchPdfFiles as matchPdfFilesWithIndex,
  normalizeCode,
  type PdfTargetIndexEntry,
  type Permission,
  tehranToday,
  uuidv7,
} from '@samaan/shared';
import {
  ApiClientError,
  type BulkResolveImportIssuesResponseDto,
  type ClearImportProjectDataResponseDto,
  type ExportLegacyWorkbookResultDto,
  type ImportIssueCodeSummaryDto,
  type ImportProfilesResponseDto,
  type ImportRecordsResponseDto,
  type ImportRowsResponseDto,
  type ImportStageResponseDto,
  type LegacyDetailRecordDto,
  type LegacyGeneralRecordDto,
  type LegacyInTransitRecordDto,
  type LegacyLiquidityRecordDto,
  type LegacyMivChildDto,
  type ResolveImportIssueResponseDto,
} from './apiTypes';
import { buildMiniXlsxBlob, type MiniXlsxSheet } from './miniXlsx';

const STORAGE_KEY = 'samaan.demo.imports.v1';
const IN_TRANSIT_STATUS_FA: Readonly<Record<string, string>> = {
  IN_TRANSIT: 'در راه',
  ARRIVED: 'رسیده',
  PLANNED: 'برنامه‌ریزی‌شده',
  CANCELLED: 'لغوشده',
};
const FINANCIAL_KEY_RE = /مبلغ|کرایه|freight|cost|price|amount|نقدینگی|ریال|\birr\b/i;

export interface DemoImportContext {
  userId: string;
  projectId: string;
  projectCode: string;
  permissions: readonly Permission[];
  canViewFinancials: boolean;
}

interface StoredRecord<T> {
  row_hash: string;
  data: T;
}

interface ProjectImportStore {
  profiles: ImportMappingProfile[];
  aliases: EntityAlias[];
  batches: ImportBatch[];
  rows: Record<string, ImportStagingRow[]>;
  in_transit: Array<StoredRecord<LegacyInTransitRecordDto>>;
  general: Array<StoredRecord<LegacyGeneralRecordDto>>;
  detail: Array<StoredRecord<LegacyDetailRecordDto>>;
  freight_liquidity: Array<StoredRecord<LegacyLiquidityRecordDto>>;
  pdf_links: LegacyPdfAttachment[];
}

interface DemoImportsRoot {
  projects: Record<string, ProjectImportStore>;
}

let memoryStore: DemoImportsRoot = { projects: {} };

function loadRoot(): DemoImportsRoot {
  if (typeof window === 'undefined') return memoryStore;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { projects: {} };
    const parsed = JSON.parse(raw) as DemoImportsRoot;
    if (parsed && typeof parsed === 'object' && parsed.projects) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return { projects: {} };
}

function saveRoot(root: DemoImportsRoot): void {
  memoryStore = root;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(root));
  } catch {
    // ignore quota errors
  }
}

const LEGACY_DEMO_TEXT_REPLACEMENTS: Readonly<Record<string, string>> = {
  'North Demo Freight': 'حمل‌ونقل نمونه شمال',
  'East Demo Freight': 'حمل‌ونقل نمونه شرق',
  'Industrial Park A': 'شهرک صنعتی نمونه',
  'Plant Factory B': 'کارخانه نمونه دو',
  '14B228-IR62': '۱۴ ب ۲۲۸ - ایران ۶۲',
  '12E345-IR62': '۱۲ ع ۳۴۵ - ایران ۶۲',
  'Demo hand-carry arrival': 'ورود آزمایشی حمل دستی',
  'Demo standard arrival': 'ورود آزمایشی استاندارد',
  'Synthetic settlement #1': 'تسویه کامل نمونه اول',
  'Synthetic settlement #2': 'تسویه کامل نمونه دوم',
};

function mapDemoTextValue(value: string | null | undefined): string | null | undefined {
  if (!value) return value;
  return LEGACY_DEMO_TEXT_REPLACEMENTS[value] ?? value;
}

function migrateLegacyDemoFixtures(store: ProjectImportStore): boolean {
  let changed = false;
  for (const item of store.in_transit) {
    const r = item.data;
    const nextOrigin = mapDemoTextValue(r.dispatch_origin) ?? null;
    const nextCarrier = mapDemoTextValue(r.carrier_name) ?? null;
    const nextPlate = mapDemoTextValue(r.vehicle_plate) ?? null;
    const nextWaybill = mapDemoTextValue(r.waybill_no) ?? null;
    if (
      nextOrigin !== r.dispatch_origin ||
      nextCarrier !== r.carrier_name ||
      nextPlate !== r.vehicle_plate ||
      nextWaybill !== r.waybill_no
    ) {
      r.dispatch_origin = nextOrigin;
      r.carrier_name = nextCarrier;
      r.vehicle_plate = nextPlate;
      r.waybill_no = nextWaybill;
      changed = true;
    }
  }
  for (const item of store.general) {
    const r = item.data;
    const nextRemarks = mapDemoTextValue(r.remarks) ?? null;
    if (nextRemarks !== r.remarks) {
      r.remarks = nextRemarks;
      changed = true;
    }
  }
  for (const item of store.freight_liquidity) {
    const r = item.data;
    const nextRemarks = mapDemoTextValue(r.remarks) ?? null;
    if (nextRemarks !== r.remarks) {
      r.remarks = nextRemarks;
      changed = true;
    }
  }
  return changed;
}

function ensureProjectStore(root: DemoImportsRoot, projectId: string): ProjectImportStore {
  const existing = root.projects[projectId];
  if (existing) {
    let migrated = false;
    // Parity with live API: default unit aliases 1 -> GAS1 / 2 -> GAS2
    if (
      existing.aliases.length === 1 &&
      existing.aliases[0]?.source_value === '2' &&
      existing.aliases[0]?.canonical_value === 'GAS2'
    ) {
      existing.aliases.unshift({
        id: uuidv7(),
        project_id: projectId,
        alias_type: 'unit',
        source_value: '1',
        source_value_norm: '1',
        canonical_value: 'GAS1',
        created_by: null,
        created_at: new Date().toISOString(),
      });
      migrated = true;
    }
    if (migrateLegacyDemoFixtures(existing)) {
      migrated = true;
    }
    if (migrated) {
      saveRoot(root);
    }
    return existing;
  }
  const now = new Date().toISOString();
  const created: ProjectImportStore = {
    profiles: [
      {
        id: uuidv7(),
        project_id: projectId,
        name: 'MAPNA MD1 Standard (20/32/52/8)',
        description: 'Default Neka combined-cycle 4-sheet mapping profile',
        sheet_aliases: {},
        column_mappings: {},
        header_row_hints: {},
        options: { date_pivot: 50, max_rows_per_sheet: 100_000 },
        is_default: true,
        created_by: null,
        created_at: now,
        updated_at: now,
      },
    ],
    aliases: [
      {
        id: uuidv7(),
        project_id: projectId,
        alias_type: 'unit',
        source_value: '1',
        source_value_norm: '1',
        canonical_value: 'GAS1',
        created_by: null,
        created_at: now,
      },
      {
        id: uuidv7(),
        project_id: projectId,
        alias_type: 'unit',
        source_value: '2',
        source_value_norm: '2',
        canonical_value: 'GAS2',
        created_by: null,
        created_at: now,
      },
    ],
    batches: [],
    rows: {},
    in_transit: [],
    general: [],
    detail: [],
    freight_liquidity: [],
    pdf_links: [],
  };
  root.projects[projectId] = created;
  return created;
}

function requirePerm(ctx: DemoImportContext, perm: Permission): void {
  if (!ctx.permissions.includes(perm)) {
    throw new ApiClientError(403, 'FORBIDDEN', 'شما مجوز انجام این عملیات را ندارید.');
  }
}

function redactCustomFields(
  custom: Record<string, unknown> | undefined,
  allowFinancials: boolean,
): Record<string, unknown> {
  if (!custom) return {};
  if (allowFinancials) return { ...custom };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(custom)) {
    out[k] = FINANCIAL_KEY_RE.test(k) ? null : v;
  }
  return out;
}

function redactPayload(
  sheetType: ImportSheetType,
  payload: Record<string, unknown>,
  allowFinancials: boolean,
): Record<string, unknown> {
  if (allowFinancials) return { ...payload };
  const out = redactCustomFields(payload, false);
  if (sheetType === 'in_transit' && 'freight_amount_irr' in out) {
    out.freight_amount_irr = null;
  }
  if (sheetType === 'freight_liquidity') {
    if ('freight_amount_irr' in out) out.freight_amount_irr = null;
    if ('unloading_amount_irr' in out) out.unloading_amount_irr = null;
    if ('total_amount_irr' in out) out.total_amount_irr = null;
    if ('remarks' in out) out.remarks = null;
  }
  return out;
}

function makeHexHash(seed: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const part = (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  return part.repeat(4).slice(0, 64);
}

function computeLedgerBuckets(n: Record<string, unknown>): Record<string, string> {
  const num = (k: string) => {
    const v = Number.parseFloat(String(n[k] ?? '0'));
    return Number.isFinite(v) ? v : 0;
  };
  const fmt = (v: number) => v.toFixed(3);
  const received = num('qty_received') || num('qty_packing_list');
  const damaged = num('qty_damaged');
  const gcv = num('qty_gcv');
  const miv = num('qty_miv');
  const smr = num('qty_smr');
  const opiClosed = String(n.opi_status ?? '').toUpperCase() === 'CLOSED';
  const installed = Math.max(0, miv - smr);
  const out: Record<string, string> = {};
  if (opiClosed) {
    if (damaged > 0) out.org_quarantine = fmt(damaged);
    if (installed > 0) out.site_installed_good = fmt(installed);
    const contractor = gcv > 0 ? Math.max(0, gcv - installed) : 0;
    if (contractor > 0) out.contractor_good = fmt(contractor);
    const orgGood = Math.max(0, received - damaged - Math.max(gcv, installed));
    if (orgGood > 0) out.org_good = fmt(orgGood);
  } else {
    const unopened = Math.max(0, received - damaged - installed);
    if (unopened > 0) out.org_unopened = fmt(unopened);
    if (damaged > 0) out.org_quarantine = fmt(damaged);
    if (installed > 0) out.site_installed_good = fmt(installed);
  }
  out.total = fmt(received);
  return out;
}

function buildSyntheticBatchRows(
  projectId: string,
  batchId: string,
  selectedSheets: ReadonlySet<ImportSheetType>,
): ImportStagingRow[] {
  const now = new Date().toISOString();
  const rows: ImportStagingRow[] = [];

  const mkIssue = (
    stagingRowId: string,
    sheetType: ImportSheetType,
    sourceRowNo: number,
    fields: Pick<
      ImportIssue,
      | 'column_key'
      | 'column_letter'
      | 'rule_code'
      | 'severity'
      | 'message_fa'
      | 'message_en'
      | 'raw_value'
      | 'suggested_value'
    >,
  ): ImportIssue => ({
    id: uuidv7(),
    project_id: projectId,
    batch_id: batchId,
    staging_row_id: stagingRowId,
    sheet_type: sheetType,
    source_row_no: sourceRowNo,
    resolution: 'open',
    override_field: null,
    override_value: null,
    resolution_note: null,
    resolved_by: null,
    resolved_at: null,
    created_at: now,
    ...fields,
  });

  if (selectedSheets.has('in_transit')) {
    const r1Id = uuidv7();
    rows.push({
      id: r1Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'in_transit',
      sheet_name: LEGACY_SHEET_NAMES.in_transit,
      source_row_no: 2,
      row_hash: makeHexHash('syn|in_transit|RN-SYN-1001|SYN-PL-024'),
      status: 'valid',
      raw_json: {
        release_no: 'RN-SYN-1001',
        release_date: '03.10.12',
        packing_list_no: 'SYN- PL - 024',
        freight_amount_irr: 45_000_000,
      },
      normalized_json: {
        release_no: 'RN-SYN-1001',
        release_date: '2025-01-01',
        release_date_jalali: '1403/10/12',
        supplier_name: 'Synthetic Vendor Alpha',
        dispatch_origin: 'شهرک صنعتی نمونه',
        packing_list_no: 'SYN-PL-024',
        package_no: 'PKG-01',
        description: 'Auxiliary Lube Pump',
        system_name: 'Lube Oil',
        subsystem_name: 'Supply',
        unit_code: 'GAS1',
        carrier_name: 'حمل‌ونقل نمونه شمال',
        waybill_no: 'WB-9000101',
        vehicle_plate: '۱۴ ب ۲۲۸ - ایران ۶۲',
        freight_amount_irr: '45000000',
        status: 'IN_TRANSIT',
      },
      custom_fields: {},
      error_count: 0,
      warning_count: 0,
      info_count: 2,
      issues: [
        mkIssue(r1Id, 'in_transit', 2, {
          column_key: 'release_date',
          column_letter: 'E',
          rule_code: 'TWO_DIGIT_JALALI',
          severity: 'info_normalized',
          message_fa: 'تاریخ دوقسمتی «03.10.12» به «1403/10/12» (میلادی 2025-01-01) تبدیل شد.',
          message_en: 'Two-digit Jalali date "03.10.12" normalized to "1403/10/12" (2025-01-01).',
          raw_value: '03.10.12',
          suggested_value: '1403/10/12',
        }),
        mkIssue(r1Id, 'in_transit', 2, {
          column_key: 'packing_list_no',
          column_letter: 'K',
          rule_code: 'TRACKING_CODE_NORMALIZED',
          severity: 'info_normalized',
          message_fa: 'کد پیگیری «SYN- PL - 024» به «SYN-PL-024» یکسان‌سازی شد.',
          message_en: 'Tracking code "SYN- PL - 024" normalized to "SYN-PL-024".',
          raw_value: 'SYN- PL - 024',
          suggested_value: 'SYN-PL-024',
        }),
      ],
      created_at: now,
      updated_at: now,
    });

    const r2Id = uuidv7();
    rows.push({
      id: r2Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'in_transit',
      sheet_name: LEGACY_SHEET_NAMES.in_transit,
      source_row_no: 3,
      row_hash: makeHexHash('syn|in_transit|RN-SYN-1002|SYN-PL-025'),
      status: 'warning',
      raw_json: {
        release_no: 'RN-SYN-1002',
        waybill_no: '۱۲ ع ۳۴۵ - ایران ۶۲',
        vehicle_plate: 'WB-9000202',
        freight_amount_irr: 88_000_000,
      },
      normalized_json: {
        release_no: 'RN-SYN-1002',
        release_date: '2025-01-04',
        release_date_jalali: '1403/10/15',
        supplier_name: 'Synthetic Vendor Beta',
        dispatch_origin: 'کارخانه نمونه دو',
        packing_list_no: 'SYN-PL-025',
        package_no: 'PKG-02',
        description: 'Control Valve Assembly',
        system_name: 'Lube Oil',
        subsystem_name: 'Cooling',
        unit_code: 'GAS2',
        carrier_name: 'حمل‌ونقل نمونه شرق',
        waybill_no: '۱۲ ع ۳۴۵ - ایران ۶۲',
        vehicle_plate: 'WB-9000202',
        freight_amount_irr: '88000000',
        status: 'IN_TRANSIT',
      },
      custom_fields: {},
      error_count: 0,
      warning_count: 1,
      info_count: 0,
      issues: [
        mkIssue(r2Id, 'in_transit', 3, {
          column_key: 'waybill_no',
          column_letter: 'S',
          rule_code: 'SWAPPED_PLATE_WAYBILL',
          severity: 'warning',
          message_fa:
            'به نظر می‌رسد شماره پلاک («۱۲ ع ۳۴۵ - ایران ۶۲») و شماره بارنامه («WB-9000202») جابه‌جا ثبت شده‌اند.',
          message_en:
            'Possible swapped vehicle plate ("12 ع 345 - ایران 62") and waybill ("WB-9000202").',
          raw_value: '۱۲ ع ۳۴۵ - ایران ۶۲ | WB-9000202',
          suggested_value: JSON.stringify({
            waybill_no: 'WB-9000202',
            vehicle_plate: '۱۲ ع ۳۴۵ - ایران ۶۲',
          }),
        }),
      ],
      created_at: now,
      updated_at: now,
    });
  }

  if (selectedSheets.has('general')) {
    const g1Id = uuidv7();
    rows.push({
      id: g1Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'general',
      sheet_name: LEGACY_SHEET_NAMES.general,
      source_row_no: 2,
      row_hash: makeHexHash('syn|general|HC-SYN-001|SYN-PL-024'),
      status: 'valid',
      raw_json: {
        arrival_date: '02.12.20',
        arrival_notice_no: 'HC-SYN-001',
        'مبلغ کرایه حمل': 45_000_000,
      },
      normalized_json: {
        arrival_date: '2024-03-10',
        arrival_date_jalali: '1402/12/20',
        release_no: '3270/2325',
        arrival_notice_no: 'HC-SYN-001',
        is_hand_carry: true,
        supplier_name: 'Synthetic Vendor Alpha',
        packing_list_no: 'SYN-PL-024',
        shipment_gross_weight_kg: '1250.500',
        shipment_net_weight_kg: '1100.000',
        scale_weight_kg: '1260.000',
        length_mm: '1800.0',
        width_mm: '1200.0',
        height_mm: '900.0',
        strategy_doc_no: 'SYN-STR-01',
        invoice_no: 'INV-SYN-001',
        remarks: 'ورود آزمایشی حمل دستی',
      },
      custom_fields: { 'مبلغ کرایه حمل': '45000000' },
      error_count: 0,
      warning_count: 0,
      info_count: 1,
      issues: [
        mkIssue(g1Id, 'general', 2, {
          column_key: 'is_hand_carry',
          column_letter: 'AE',
          rule_code: 'HAND_CARRY_DETECTED',
          severity: 'info_normalized',
          message_fa: 'بر اساس پیشوند «HC-SYN-001»، پرچم حمل دستی فعال شد.',
          message_en: 'Hand-carry flag enabled automatically from prefix "HC-SYN-001".',
          raw_value: 'HC-SYN-001',
          suggested_value: 'true',
        }),
      ],
      created_at: now,
      updated_at: now,
    });

    const g2Id = uuidv7();
    rows.push({
      id: g2Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'general',
      sheet_name: LEGACY_SHEET_NAMES.general,
      source_row_no: 3,
      row_hash: makeHexHash('syn|general|MAP-NK-003|SYN-PL-025'),
      status: 'valid',
      raw_json: {
        arrival_date: '03.01.18',
        arrival_notice_no: 'MAP-NK-003',
        'مبلغ کرایه حمل': 88_000_000,
      },
      normalized_json: {
        arrival_date: '2024-04-06',
        arrival_date_jalali: '1403/01/18',
        release_no: '3270/2390',
        arrival_notice_no: 'MAP-NK-003',
        is_hand_carry: false,
        supplier_name: 'Synthetic Vendor Beta',
        packing_list_no: 'SYN-PL-025',
        shipment_gross_weight_kg: '2400.000',
        shipment_net_weight_kg: '2150.000',
        scale_weight_kg: '2410.000',
        length_mm: '2200.0',
        width_mm: '1600.0',
        height_mm: '1100.0',
        strategy_doc_no: 'SYN-STR-02',
        invoice_no: 'INV-SYN-002',
        remarks: 'ورود آزمایشی استاندارد',
      },
      custom_fields: { 'مبلغ کرایه حمل': '88000000' },
      error_count: 0,
      warning_count: 0,
      info_count: 0,
      issues: [],
      created_at: now,
      updated_at: now,
    });
  }

  if (selectedSheets.has('detail')) {
    const d1Id = uuidv7();
    rows.push({
      id: d1Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'detail',
      sheet_name: LEGACY_SHEET_NAMES.detail,
      source_row_no: 3,
      row_hash: makeHexHash('syn|detail|SYN-PL-025|PKG-02|001|10SYN10AA001'),
      status: 'warning',
      raw_json: {
        arrival_date: '02.06.08\n02.06.09',
        unit_code: '2',
        uom: 'PCs',
        opi_status: 'Close',
        mer_status: '03.05.12',
        miv_no_raw: 'NK-NNC-0001-1\nNK-NNC-0002-1\nNK-NNC-0003-1\nNK-NNC-0004-1',
      },
      normalized_json: {
        arrival_date: '2023-08-30',
        arrival_date_jalali: '1402/06/08',
        unit_code: 'GAS2',
        system_name: 'Lube Oil',
        subsystem_name: 'Cooling',
        location_code: 'W1-B4',
        storage_class: 'C',
        supplier_name: 'Synthetic Vendor Beta',
        packing_list_no: 'SYN-PL-025',
        package_no: 'PKG-02',
        item_no: '001',
        tag_kks: '10SYN10AA001',
        description_en: 'Globe Valve DN50',
        uom: 'PCS',
        qty_packing_list: '10.000',
        qty_received: '10.000',
        qty_damaged: '1.000',
        qty_gcv: '8.000',
        qty_miv: '6.000',
        qty_smr: '1.000',
        opi_status: 'CLOSED',
        opi_no: 'PS-NK-024',
        opi_date: '2024-03-15',
        mer_status: '03.05.12',
        gcv_no: 'GCV-SYN-001',
        miv_no_raw: 'NK-NNC-0001-1\nNK-NNC-0002-1\nNK-NNC-0003-1\nNK-NNC-0004-1',
        miv_date_raw: '03.01.10\n03.01.15\n03.02.01\n03.02.12',
        smr_no_raw: 'NNE-SMR-0005',
        _legacy_mivs: [
          {
            entry_type: 'issue',
            seq_no: 1,
            doc_no: 'NK-NNC-0001-1',
            doc_no_norm: 'NKNNC00011',
            doc_date: '2024-03-29',
            doc_date_raw: '03.01.10',
            qty: null,
            is_legacy_aggregated: true,
            pairing_warning: false,
          },
          {
            entry_type: 'issue',
            seq_no: 2,
            doc_no: 'NK-NNC-0002-1',
            doc_no_norm: 'NKNNC00021',
            doc_date: '2024-04-03',
            doc_date_raw: '03.01.15',
            qty: null,
            is_legacy_aggregated: true,
            pairing_warning: false,
          },
          {
            entry_type: 'issue',
            seq_no: 3,
            doc_no: 'NK-NNC-0003-1',
            doc_no_norm: 'NKNNC00031',
            doc_date: '2024-04-20',
            doc_date_raw: '03.02.01',
            qty: null,
            is_legacy_aggregated: true,
            pairing_warning: false,
          },
          {
            entry_type: 'issue',
            seq_no: 4,
            doc_no: 'NK-NNC-0004-1',
            doc_no_norm: 'NKNNC00041',
            doc_date: '2024-05-01',
            doc_date_raw: '03.02.12',
            qty: null,
            is_legacy_aggregated: true,
            pairing_warning: false,
          },
          {
            entry_type: 'return',
            seq_no: 1,
            doc_no: 'NNE-SMR-0005',
            doc_no_norm: 'NNESMR0005',
            doc_date: null,
            doc_date_raw: null,
            qty: null,
            is_legacy_aggregated: false,
            pairing_warning: false,
          },
        ],
      },
      custom_fields: {
        zone_note: 'ZONE-A-SYN',
        _multi_dates: {
          arrival_date: [
            { iso: '2023-08-30', jalali: '1402/06/08' },
            { iso: '2023-08-31', jalali: '1402/06/09' },
          ],
        },
      },
      error_count: 0,
      warning_count: 1,
      info_count: 4,
      issues: [
        mkIssue(d1Id, 'detail', 3, {
          column_key: 'mer_status',
          column_letter: 'AB',
          rule_code: 'DATE_IN_STATUS_COLUMN',
          severity: 'warning',
          message_fa: 'به جای وضعیت، مقدار شبه‌تاریخ «03.05.12» در ستون «وضعیت MER» وارد شده است.',
          message_en: 'Date-like value "03.05.12" found inside status column "mer_status".',
          raw_value: '03.05.12',
          suggested_value: 'OPEN',
        }),
        mkIssue(d1Id, 'detail', 3, {
          column_key: 'arrival_date',
          column_letter: 'B',
          rule_code: 'MULTI_DATE_PRESERVED',
          severity: 'info_normalized',
          message_fa:
            '۲ تاریخ معتبر در ستون «تاریخ ورود» شناسایی و همه آن‌ها حفظ شدند: ۱۴۰۲/۰۶/۰۸، ۱۴۰۲/۰۶/۰۹ (میلادی: \u20662023-08-30, 2023-08-31\u2069).',
          message_en:
            'Preserved 2 valid dates in "arrival_date": 1402/06/08, 1402/06/09 (2023-08-30, 2023-08-31).',
          raw_value: '02.06.08\n02.06.09',
          suggested_value: '1402/06/08\n1402/06/09',
        }),
        mkIssue(d1Id, 'detail', 3, {
          column_key: 'uom',
          column_letter: 'T',
          rule_code: 'UOM_NORMALIZED',
          severity: 'info_normalized',
          message_fa: 'واحد شمارش «PCs» به «PCS» یکسان‌سازی شد.',
          message_en: 'UOM "PCs" normalized to "PCS".',
          raw_value: 'PCs',
          suggested_value: 'PCS',
        }),
        mkIssue(d1Id, 'detail', 3, {
          column_key: 'unit_code',
          column_letter: 'X',
          rule_code: 'UNIT_ALIAS_APPLIED',
          severity: 'info_normalized',
          message_fa: 'کد واحد «2» به «GAS2» نگاشت شد.',
          message_en: 'Unit "2" mapped to "GAS2".',
          raw_value: '2',
          suggested_value: 'GAS2',
        }),
        mkIssue(d1Id, 'detail', 3, {
          column_key: 'miv_no_raw',
          column_letter: 'AJ',
          rule_code: 'MULTILINE_MIV_SPLIT',
          severity: 'info_normalized',
          message_fa: 'سلول چندخطی MIV به ۴ رکورد مستقل (تجمیع‌شده از فایل قدیمی) تفکیک شد.',
          message_en: 'Multi-line MIV cell split into 4 aggregated legacy entries.',
          raw_value: 'NK-NNC-0001-1..0004-1',
          suggested_value: null,
        }),
      ],
      created_at: now,
      updated_at: now,
    });

    const d2Id = uuidv7();
    rows.push({
      id: d2Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'detail',
      sheet_name: LEGACY_SHEET_NAMES.detail,
      source_row_no: 4,
      row_hash: makeHexHash('syn|detail|SYN-PL-024|PKG-01|001|10SYN10AA002'),
      status: 'valid',
      raw_json: { uom: 'PC', opi_status: 'Open' },
      normalized_json: {
        unit_code: 'GAS1',
        system_name: 'Lube Oil',
        location_code: 'S/SS-01',
        storage_class: 'B',
        supplier_name: 'Synthetic Vendor Alpha',
        packing_list_no: 'SYN-PL-024',
        package_no: 'PKG-01',
        item_no: '001',
        tag_kks: '10SYN10AA002',
        description_en: 'Check Valve DN80',
        uom: 'PCS',
        qty_packing_list: '12.000',
        qty_received: '12.000',
        qty_damaged: '0.000',
        opi_status: 'OPEN',
        _legacy_mivs: [],
      },
      custom_fields: { zone_note: 'ZONE-B-SYN' },
      error_count: 0,
      warning_count: 0,
      info_count: 0,
      issues: [],
      created_at: now,
      updated_at: now,
    });

    const d3Id = uuidv7();
    rows.push({
      id: d3Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'detail',
      sheet_name: LEGACY_SHEET_NAMES.detail,
      source_row_no: 5,
      row_hash: makeHexHash('syn|detail|SYN-PL-030|PKG-03|001|10SYN30CP003'),
      status: 'valid',
      raw_json: { uom: 'Pcs', opi_status: 'Closed' },
      normalized_json: {
        unit_code: 'STEAM1',
        system_name: 'Instrumentation',
        location_code: 'W1-A2',
        storage_class: 'D',
        supplier_name: 'Synthetic Vendor Gamma',
        packing_list_no: 'SYN-PL-030',
        package_no: 'PKG-03',
        item_no: '001',
        tag_kks: '10SYN30CP003',
        description_en: 'Pressure Transmitter',
        uom: 'PCS',
        qty_packing_list: '8.000',
        qty_received: '8.000',
        qty_damaged: '0.000',
        opi_status: 'CLOSED',
        opi_no: 'PS-NK-030',
        opi_date: '2024-05-30',
        mer_status: 'NA',
        _legacy_mivs: [],
      },
      custom_fields: { zone_note: 'ZONE-C-SYN' },
      error_count: 0,
      warning_count: 0,
      info_count: 0,
      issues: [],
      created_at: now,
      updated_at: now,
    });

    const d4Id = uuidv7();
    rows.push({
      id: d4Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'detail',
      sheet_name: LEGACY_SHEET_NAMES.detail,
      source_row_no: 6,
      row_hash: makeHexHash('syn|detail|SYN-PL-030|PKG-03|001|10SYN30CP003|replacement'),
      status: 'valid',
      raw_json: {
        arrival_date: '03.05.05',
        uom: 'Pcs',
        description_en: 'Pressure Transmitter - Replacement for shortage',
      },
      normalized_json: {
        arrival_date: '2024-07-26',
        arrival_date_jalali: '1403/05/05',
        unit_code: 'STEAM1',
        system_name: 'Instrumentation',
        location_code: 'W1-A2',
        storage_class: 'D',
        supplier_name: 'Synthetic Vendor Gamma',
        packing_list_no: 'SYN-PL-030',
        package_no: 'PKG-03',
        item_no: '001',
        tag_kks: '10SYN30CP003',
        description_en: 'Pressure Transmitter - Replacement for shortage',
        description_fa: 'ترانسمیتر فشار - جایگزین کسری',
        uom: 'PCS',
        qty_packing_list: '2.000',
        qty_received: '2.000',
        qty_damaged: '0.000',
        opi_status: 'CLOSED',
        _legacy_mivs: [],
      },
      custom_fields: {
        zone_note: 'ZONE-C-SYN',
        'شماره REP': 'REP-SYN-01',
        'توضیحات REP': 'جایگزین کسری',
      },
      error_count: 0,
      warning_count: 0,
      info_count: 1,
      issues: [
        mkIssue(d4Id, 'detail', 6, {
          column_key: 'description_en',
          column_letter: 'I',
          rule_code: 'REPLACEMENT_ROW_DETECTED',
          severity: 'info_normalized',
          message_fa:
            'تأمین جایگزین / ارسال مجدد تشخیص داده شد (مرتبط با ردیف ۵، نشانه: «جایگزین»).',
          message_en: 'Replacement / re-supply row detected matching row 5 (marker "Replacement").',
          raw_value: 'SYN-PL-030|PKG-03|001|10SYN30CP003',
          suggested_value: null,
        }),
      ],
      created_at: now,
      updated_at: now,
    });
  }

  if (selectedSheets.has('freight_liquidity')) {
    const l1Id = uuidv7();
    rows.push({
      id: l1Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'freight_liquidity',
      sheet_name: LEGACY_SHEET_NAMES.freight_liquidity,
      source_row_no: 2,
      row_hash: makeHexHash('syn|freight_liquidity|LIQ-SYN-001'),
      status: 'valid',
      raw_json: {
        request_no: 'LIQ-SYN-001',
        freight_amount_irr: 45_000_000,
        total_amount_irr: 50_000_000,
      },
      normalized_json: {
        request_no: 'LIQ-SYN-001',
        request_date: '2025-01-09',
        shipment_no: 'WB-9000101',
        freight_amount_irr: '45000000',
        unloading_amount_irr: '5000000',
        total_amount_irr: '50000000',
        settlement_date: '2025-01-17',
        remarks: 'تسویه کامل نمونه اول',
      },
      custom_fields: {},
      error_count: 0,
      warning_count: 0,
      info_count: 0,
      issues: [],
      created_at: now,
      updated_at: now,
    });

    const l2Id = uuidv7();
    rows.push({
      id: l2Id,
      project_id: projectId,
      batch_id: batchId,
      sheet_type: 'freight_liquidity',
      sheet_name: LEGACY_SHEET_NAMES.freight_liquidity,
      source_row_no: 3,
      row_hash: makeHexHash('syn|freight_liquidity|LIQ-SYN-002'),
      status: 'valid',
      raw_json: {
        request_no: 'LIQ-SYN-002',
        freight_amount_irr: 88_000_000,
        total_amount_irr: 100_000_000,
      },
      normalized_json: {
        request_no: 'LIQ-SYN-002',
        request_date: '2025-01-21',
        shipment_no: 'WB-9000101\nWB-9000202',
        freight_amount_irr: '88000000',
        unloading_amount_irr: '12000000',
        total_amount_irr: '100000000',
        settlement_date: '2025-01-29',
        remarks: 'تسویه کامل نمونه دوم',
      },
      custom_fields: {},
      error_count: 0,
      warning_count: 0,
      info_count: 0,
      issues: [],
      created_at: now,
      updated_at: now,
    });
  }

  return rows;
}

function buildSummary(
  rows: readonly ImportStagingRow[],
  selectedSheets: ReadonlySet<ImportSheetType>,
): ImportStageSummary {
  const sheets: ImportSheetSummary[] = [];
  for (const st of IMPORT_SHEET_TYPES) {
    if (!selectedSheets.has(st)) continue;
    const sRows = rows.filter((r) => r.sheet_type === st);
    let valid = 0;
    let warning = 0;
    let error = 0;
    let skipped = 0;
    let errCnt = 0;
    let warnCnt = 0;
    let infoCnt = 0;
    for (const r of sRows) {
      if (r.status === 'skipped') skipped += 1;
      else if (r.status === 'error') error += 1;
      else if (r.status === 'warning') warning += 1;
      else valid += 1;
      errCnt += r.error_count;
      warnCnt += r.warning_count;
      infoCnt += r.info_count;
    }
    sheets.push({
      sheet_type: st,
      sheet_name: LEGACY_SHEET_NAMES[st],
      header_rows: st === 'freight_liquidity' ? 1 : 2,
      total_rows: sRows.length,
      valid_rows: valid,
      warning_rows: warning,
      error_rows: error,
      skipped_rows: skipped,
      error_count: errCnt,
      warning_count: warnCnt,
      info_count: infoCnt,
      unmapped_columns: [],
      mapped_columns: {},
    });
  }
  return {
    total_rows: rows.length,
    error_count: sheets.reduce((a, b) => a + b.error_count, 0),
    warning_count: sheets.reduce((a, b) => a + b.warning_count, 0),
    info_count: sheets.reduce((a, b) => a + b.info_count, 0),
    sheets,
    ignored_sheets: [],
    missing_sheets: IMPORT_SHEET_TYPES.filter((s) => !selectedSheets.has(s)),
  };
}

function emptyCounts(): Record<ImportSheetType, ImportSheetCommitCounts> {
  return {
    in_transit: { inserted: 0, updated: 0, unchanged: 0, skipped: 0 },
    general: { inserted: 0, updated: 0, unchanged: 0, skipped: 0 },
    detail: { inserted: 0, updated: 0, unchanged: 0, skipped: 0 },
    freight_liquidity: { inserted: 0, updated: 0, unchanged: 0, skipped: 0 },
  };
}

function stageInternal(
  ctx: DemoImportContext,
  filename: string,
  sizeBytes: number,
  selectedSheets: Set<ImportSheetType>,
  profileId?: string,
): ImportStageResponseDto {
  const root = loadRoot();
  const store = ensureProjectStore(root, ctx.projectId);
  const batchId = uuidv7();
  const now = new Date().toISOString();
  const rows = buildSyntheticBatchRows(ctx.projectId, batchId, selectedSheets);
  const summary = buildSummary(rows, selectedSheets);
  const batch: ImportBatch = {
    id: batchId,
    project_id: ctx.projectId,
    profile_id: profileId ?? store.profiles.find((p) => p.is_default)?.id ?? null,
    filename,
    file_sha256: makeHexHash(`${filename}|${sizeBytes}|${now}`),
    file_size_bytes: sizeBytes,
    status: summary.error_count === 0 && summary.warning_count === 0 ? 'reviewed' : 'staged',
    total_rows: summary.total_rows,
    error_count: summary.error_count,
    warning_count: summary.warning_count,
    info_count: summary.info_count,
    summary,
    commit_result: null,
    created_by: ctx.userId,
    committed_by: null,
    committed_at: null,
    created_at: now,
    updated_at: now,
  };
  store.batches.unshift(batch);
  store.rows[batchId] = rows;
  saveRoot(root);
  return { batch, summary };
}

export const demoImports = {
  listProfiles(ctx: DemoImportContext): ImportProfilesResponseDto {
    requirePerm(ctx, 'legacy_import.stage');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    saveRoot(root);
    return { profiles: [...store.profiles], aliases: [...store.aliases] };
  },

  saveProfile(
    ctx: DemoImportContext,
    input: CreateImportMappingProfileInput,
  ): { profile: ImportMappingProfile; aliases_upserted: number } {
    requirePerm(ctx, 'legacy_import.stage');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const now = new Date().toISOString();
    if (input.is_default) {
      for (const p of store.profiles) p.is_default = false;
    }
    let profile = store.profiles.find(
      (p) => p.name.toLowerCase() === input.name.trim().toLowerCase(),
    );
    if (profile) {
      profile.description = input.description ?? null;
      profile.is_default = Boolean(input.is_default);
      profile.updated_at = now;
    } else {
      profile = {
        id: uuidv7(),
        project_id: ctx.projectId,
        name: input.name.trim(),
        description: input.description ?? null,
        sheet_aliases: input.sheet_aliases ?? {},
        column_mappings: input.column_mappings ?? {},
        header_row_hints: input.header_row_hints ?? {},
        options: input.options ?? { date_pivot: 50, max_rows_per_sheet: 100_000 },
        is_default: Boolean(input.is_default),
        created_by: ctx.userId,
        created_at: now,
        updated_at: now,
      };
      store.profiles.push(profile);
    }

    let aliasesUpserted = 0;
    for (const a of input.aliases ?? []) {
      const norm = normalizeCode(a.source_value);
      if (!norm) continue;
      const existing = store.aliases.find(
        (item) => item.alias_type === a.alias_type && item.source_value_norm === norm,
      );
      if (existing) {
        existing.source_value = a.source_value.trim();
        existing.canonical_value = a.canonical_value.trim();
      } else {
        store.aliases.push({
          id: uuidv7(),
          project_id: ctx.projectId,
          alias_type: a.alias_type,
          source_value: a.source_value.trim(),
          source_value_norm: norm,
          canonical_value: a.canonical_value.trim(),
          created_by: ctx.userId,
          created_at: now,
        });
      }
      aliasesUpserted += 1;
    }
    saveRoot(root);
    return { profile, aliases_upserted: aliasesUpserted };
  },

  stageFiles(
    ctx: DemoImportContext,
    files: readonly File[],
    _profileId?: string,
  ): ImportStageResponseDto {
    requirePerm(ctx, 'legacy_import.stage');
    if (files.length === 0) {
      throw new ApiClientError(400, 'FILE_REQUIRED', 'حداقل یک فایل اکسل انتخاب کنید.');
    }
    throw new ApiClientError(
      400,
      'DEMO_MODE_REAL_FILE_UNSUPPORTED',
      'پردازش فایل اکسل واقعی در حالت نمایشی استاتیک فعال نیست. لطفاً سرور زنده (pnpm dev:all) را اجرا کنید یا از دکمه بارگذاری فایل مصنوعی ۴ شیتی استفاده نمایید.',
    );
  },

  stageSynthetic(ctx: DemoImportContext, profileId?: string): ImportStageResponseDto {
    requirePerm(ctx, 'legacy_import.stage');
    return stageInternal(
      ctx,
      'samaan-synthetic-4sheet-demo.xlsx',
      18_432,
      new Set(IMPORT_SHEET_TYPES),
      profileId,
    );
  },

  listBatches(ctx: DemoImportContext): { batches: ImportBatch[] } {
    requirePerm(ctx, 'legacy_import.stage');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    return { batches: [...store.batches] };
  },

  getBatch(ctx: DemoImportContext, batchId: string): { batch: ImportBatch } {
    requirePerm(ctx, 'legacy_import.stage');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const batch = store.batches.find((b) => b.id === batchId);
    if (!batch) throw new ApiClientError(404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');
    return { batch };
  },

  getBatchRows(
    ctx: DemoImportContext,
    batchId: string,
    opts?: {
      sheet?: string;
      severity?: string;
      issueCode?: string;
      search?: string;
      page?: number;
      page_size?: number;
    },
  ): ImportRowsResponseDto {
    requirePerm(ctx, 'legacy_import.stage');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const all = store.rows[batchId];
    if (!all) throw new ApiClientError(404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');

    const sheetFiltered =
      opts?.sheet && opts.sheet !== 'all' ? all.filter((r) => r.sheet_type === opts.sheet) : all;

    const codeStats = new Map<string, ImportIssueCodeSummaryDto>();
    let matchingOpenWarnings = 0;
    let matchingOpenErrors = 0;
    const trimmedIssueCode = opts?.issueCode?.trim() || '';

    for (const r of sheetFiltered) {
      for (const iss of r.issues ?? []) {
        const key = `${iss.rule_code}|${iss.severity}`;
        const existing = codeStats.get(key) ?? {
          rule_code: iss.rule_code,
          severity: iss.severity as ImportIssueSeverity,
          open_count: 0,
          total_count: 0,
        };
        existing.total_count += 1;
        if (iss.resolution === 'open') existing.open_count += 1;
        codeStats.set(key, existing);

        if (iss.resolution !== 'open') continue;
        if (opts?.severity && opts.severity !== 'all' && iss.severity !== opts.severity) continue;
        if (trimmedIssueCode && iss.rule_code !== trimmedIssueCode) continue;
        if (iss.severity === 'warning') matchingOpenWarnings += 1;
        else if (iss.severity === 'error') matchingOpenErrors += 1;
      }
    }

    const issueCodes = Array.from(codeStats.values()).sort(
      (a, b) =>
        b.open_count - a.open_count ||
        b.total_count - a.total_count ||
        a.rule_code.localeCompare(b.rule_code),
    );

    const searchNeedle = opts?.search?.trim() || '';
    const filtered = sheetFiltered.filter((r) => {
      if (opts?.severity === 'error' && r.error_count === 0) return false;
      if (opts?.severity === 'warning' && r.warning_count === 0) return false;
      if (opts?.severity === 'info_normalized' && r.info_count === 0) return false;
      if (trimmedIssueCode && !(r.issues ?? []).some((i) => i.rule_code === trimmedIssueCode)) {
        return false;
      }
      if (searchNeedle) {
        const n = r.normalized_json;
        const allowRemarks = ctx.canViewFinancials || r.sheet_type !== 'freight_liquidity';
        const haystack = [
          String(r.source_row_no),
          n.packing_list_no,
          n.package_no,
          n.item_no,
          n.tag_kks,
          n.release_no,
          n.arrival_notice_no,
          n.waybill_no,
          n.description,
          n.description_en,
          n.description_fa,
          n.supplier_name,
          n.request_no,
          n.shipment_no,
          n.opi_no,
          n.miv_no_raw,
          n.smr_no_raw,
          r.custom_fields?.['شماره REP'],
          allowRemarks ? n.remarks : null,
        ]
          .filter(Boolean)
          .map(String)
          .join(' ');
        if (!matchesSearch(haystack, searchNeedle)) return false;
      }
      return true;
    });

    const page = Math.max(1, opts?.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, opts?.page_size ?? 50));
    const slice = filtered.slice((page - 1) * pageSize, page * pageSize).map((r) => ({
      ...r,
      raw_json: redactPayload(r.sheet_type, r.raw_json, ctx.canViewFinancials),
      normalized_json: redactPayload(r.sheet_type, r.normalized_json, ctx.canViewFinancials),
      custom_fields: redactCustomFields(r.custom_fields, ctx.canViewFinancials),
    }));
    return {
      page,
      page_size: pageSize,
      total: filtered.length,
      financials_redacted: !ctx.canViewFinancials,
      issue_codes: issueCodes,
      matching_open_warnings: matchingOpenWarnings,
      matching_open_errors: matchingOpenErrors,
      rows: slice,
    };
  },

  resolveIssue(
    ctx: DemoImportContext,
    batchId: string,
    issueId: string,
    input: ImportResolutionInput,
  ): ResolveImportIssueResponseDto {
    requirePerm(ctx, 'legacy_import.stage');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const batch = store.batches.find((b) => b.id === batchId);
    if (!batch) throw new ApiClientError(404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');
    if (batch.status === 'committed') {
      throw new ApiClientError(409, 'BATCH_ALREADY_COMMITTED', 'این دسته قبلاً ثبت نهایی شده است.');
    }
    const rows = store.rows[batchId] ?? [];
    let targetRow: ImportStagingRow | undefined;
    let targetIssue: ImportIssue | undefined;
    for (const r of rows) {
      const found = r.issues?.find((i) => i.id === issueId);
      if (found) {
        targetRow = r;
        targetIssue = found;
        break;
      }
    }
    if (!targetRow || !targetIssue) {
      throw new ApiClientError(404, 'ISSUE_NOT_FOUND', 'مورد خطا/هشدار یافت نشد.');
    }

    const now = new Date().toISOString();
    if (input.action === 'accept') {
      targetIssue.resolution = 'accepted';
      if (targetIssue.rule_code === 'DATE_IN_STATUS_COLUMN' && targetIssue.suggested_value) {
        if (targetIssue.column_key) {
          targetRow.normalized_json[targetIssue.column_key] = targetIssue.suggested_value;
        }
      }
      if (targetIssue.rule_code === 'SWAPPED_PLATE_WAYBILL' && targetIssue.suggested_value) {
        try {
          const pair = JSON.parse(targetIssue.suggested_value) as {
            waybill_no?: string | null;
            vehicle_plate?: string | null;
          };
          targetRow.normalized_json.waybill_no = pair.waybill_no ?? null;
          targetRow.normalized_json.vehicle_plate = pair.vehicle_plate ?? null;
        } catch {
          // ignore
        }
      }
    } else if (input.action === 'skip') {
      targetIssue.resolution = 'skipped';
    } else if (input.action === 'reopen') {
      targetIssue.resolution = 'open';
      targetIssue.override_field = null;
      targetIssue.override_value = null;
    } else if (input.action === 'override') {
      const field = input.override_field ?? targetIssue.column_key;
      if (field) {
        targetRow.normalized_json[field] = input.override_value ?? null;
      }
      targetIssue.resolution = 'overridden';
      targetIssue.override_field = field ?? null;
      targetIssue.override_value = input.override_value ?? null;
    }
    targetIssue.resolution_note = input.note ?? null;
    targetIssue.resolved_by = targetIssue.resolution === 'open' ? null : ctx.userId;
    targetIssue.resolved_at = targetIssue.resolution === 'open' ? null : now;

    const rowIssues = targetRow.issues ?? [];
    const openErr = rowIssues.filter(
      (i) => i.resolution === 'open' && i.severity === 'error',
    ).length;
    const openWarn = rowIssues.filter(
      (i) => i.resolution === 'open' && i.severity === 'warning',
    ).length;
    const openInfo = rowIssues.filter(
      (i) => i.resolution === 'open' && i.severity === 'info_normalized',
    ).length;
    const hasSkip = rowIssues.some((i) => i.resolution === 'skipped');
    targetRow.error_count = openErr;
    targetRow.warning_count = openWarn;
    targetRow.info_count = openInfo;
    targetRow.status = hasSkip
      ? 'skipped'
      : openErr > 0
        ? 'error'
        : openWarn > 0
          ? 'warning'
          : 'valid';
    targetRow.updated_at = now;

    batch.error_count = rows
      .filter((r) => r.status !== 'skipped')
      .reduce((a, r) => a + r.error_count, 0);
    batch.warning_count = rows
      .filter((r) => r.status !== 'skipped')
      .reduce((a, r) => a + r.warning_count, 0);
    batch.info_count = rows
      .filter((r) => r.status !== 'skipped')
      .reduce((a, r) => a + r.info_count, 0);
    batch.status = batch.error_count === 0 && batch.warning_count === 0 ? 'reviewed' : 'staged';
    batch.updated_at = now;
    saveRoot(root);
    return { issue: targetIssue, row_status: targetRow.status, batch };
  },

  bulkResolveIssues(
    ctx: DemoImportContext,
    batchId: string,
    input: ImportBulkResolveInput,
  ): BulkResolveImportIssuesResponseDto {
    requirePerm(ctx, 'legacy_import.stage');
    if (input.action === 'accept' && input.severity === 'error') {
      throw new ApiClientError(
        400,
        'CANNOT_BULK_ACCEPT_ERRORS',
        'خطاهای مسدودکننده را نمی‌توان گروهی تأیید کرد؛ آن‌ها را اصلاح کنید یا ردیف‌ها را رد نمایید.',
      );
    }
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const batch = store.batches.find((b) => b.id === batchId);
    if (!batch) throw new ApiClientError(404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');
    if (batch.status === 'committed') {
      throw new ApiClientError(409, 'BATCH_ALREADY_COMMITTED', 'این دسته قبلاً ثبت نهایی شده است.');
    }

    const rows = store.rows[batchId] ?? [];
    const now = new Date().toISOString();
    let resolvedCount = 0;
    let affectedRows = 0;

    for (const r of rows) {
      if (input.sheet && r.sheet_type !== input.sheet) continue;
      let rowMutated = false;
      for (const iss of r.issues ?? []) {
        if (iss.resolution !== 'open') continue;
        if (input.issueCode && iss.rule_code !== input.issueCode) continue;
        if (input.action === 'accept') {
          if (iss.severity !== (input.severity ?? 'warning')) continue;
          iss.resolution = 'accepted';
          if (iss.rule_code === 'DATE_IN_STATUS_COLUMN' && iss.suggested_value && iss.column_key) {
            r.normalized_json[iss.column_key] = iss.suggested_value;
          } else if (iss.rule_code === 'SWAPPED_PLATE_WAYBILL' && iss.suggested_value) {
            try {
              const pair = JSON.parse(iss.suggested_value) as {
                waybill_no?: string | null;
                vehicle_plate?: string | null;
              };
              r.normalized_json.waybill_no = pair.waybill_no ?? null;
              r.normalized_json.vehicle_plate = pair.vehicle_plate ?? null;
            } catch {
              // ignore
            }
          }
        } else {
          if (input.severity && iss.severity !== input.severity) continue;
          if (!input.severity && iss.severity === 'info_normalized') continue;
          iss.resolution = 'skipped';
        }
        iss.resolution_note = input.note ?? null;
        iss.resolved_by = ctx.userId;
        iss.resolved_at = now;
        resolvedCount += 1;
        rowMutated = true;
      }

      if (rowMutated) {
        affectedRows += 1;
        const rowIssues = r.issues ?? [];
        const openErr = rowIssues.filter(
          (i) => i.resolution === 'open' && i.severity === 'error',
        ).length;
        const openWarn = rowIssues.filter(
          (i) => i.resolution === 'open' && i.severity === 'warning',
        ).length;
        const openInfo = rowIssues.filter(
          (i) => i.resolution === 'open' && i.severity === 'info_normalized',
        ).length;
        const hasSkip = rowIssues.some((i) => i.resolution === 'skipped');
        r.error_count = openErr;
        r.warning_count = openWarn;
        r.info_count = openInfo;
        r.status = hasSkip ? 'skipped' : openErr > 0 ? 'error' : openWarn > 0 ? 'warning' : 'valid';
        r.updated_at = now;
      }
    }

    batch.error_count = rows
      .filter((r) => r.status !== 'skipped')
      .reduce((a, r) => a + r.error_count, 0);
    batch.warning_count = rows
      .filter((r) => r.status !== 'skipped')
      .reduce((a, r) => a + r.warning_count, 0);
    batch.info_count = rows
      .filter((r) => r.status !== 'skipped')
      .reduce((a, r) => a + r.info_count, 0);
    batch.status = batch.error_count === 0 && batch.warning_count === 0 ? 'reviewed' : 'staged';
    batch.updated_at = now;
    saveRoot(root);
    return { resolved_count: resolvedCount, affected_rows: affectedRows, batch };
  },

  commitBatch(ctx: DemoImportContext, batchId: string): ImportCommitResult {
    requirePerm(ctx, 'legacy_import.commit');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const batch = store.batches.find((b) => b.id === batchId);
    if (!batch) throw new ApiClientError(404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');
    if (batch.status === 'committed' && batch.commit_result) {
      return { ...batch.commit_result, already_committed: true };
    }
    const rows = store.rows[batchId] ?? [];
    const blocking = rows
      .filter((r) => r.status !== 'skipped')
      .reduce((a, r) => a + r.error_count, 0);
    if (blocking > 0) {
      throw new ApiClientError(
        409,
        'UNRESOLVED_IMPORT_ERRORS',
        `${blocking} خطای باز حل‌نشده در این دسته وجود دارد.`,
      );
    }

    const now = new Date().toISOString();
    const counts = emptyCounts();
    let stockMovesCreated = 0;
    let legacyMivsCreated = 0;
    let skippedRows = 0;

    const str = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));

    for (const row of rows) {
      const st = row.sheet_type;
      if (row.status === 'skipped') {
        counts[st].skipped += 1;
        skippedRows += 1;
        continue;
      }
      const n = row.normalized_json;
      const cf = row.custom_fields ?? {};

      if (st === 'in_transit') {
        const next: LegacyInTransitRecordDto = {
          id: uuidv7(),
          project_id: ctx.projectId,
          source_row_no: row.source_row_no,
          release_no: str(n.release_no),
          release_date: str(n.release_date),
          supplier_name: str(n.supplier_name),
          dispatch_origin: str(n.dispatch_origin),
          packing_list_no: str(n.packing_list_no),
          package_no: str(n.package_no),
          description: str(n.description),
          system_name: str(n.system_name),
          subsystem_name: str(n.subsystem_name),
          unit_code: str(n.unit_code),
          carrier_name: str(n.carrier_name),
          waybill_no: str(n.waybill_no),
          vehicle_plate: str(n.vehicle_plate),
          freight_amount_irr: str(n.freight_amount_irr),
          status: str(n.status) ?? 'IN_TRANSIT',
          custom_fields: cf,
          created_at: now,
        };
        const existing = store.in_transit.find((e) => e.row_hash === row.row_hash);
        if (!existing) {
          store.in_transit.push({ row_hash: row.row_hash, data: next });
          counts.in_transit.inserted += 1;
        } else {
          const { id: _a, created_at: _b, ...prevCmp } = existing.data;
          const { id: _c, created_at: _d, ...nextCmp } = next;
          if (JSON.stringify(prevCmp) === JSON.stringify(nextCmp)) {
            counts.in_transit.unchanged += 1;
          } else {
            existing.data = { ...next, id: existing.data.id, created_at: existing.data.created_at };
            counts.in_transit.updated += 1;
          }
        }
      } else if (st === 'general') {
        const next: LegacyGeneralRecordDto = {
          id: uuidv7(),
          project_id: ctx.projectId,
          source_row_no: row.source_row_no,
          arrival_date: str(n.arrival_date),
          release_no: str(n.release_no),
          arrival_notice_no: str(n.arrival_notice_no),
          is_hand_carry: Boolean(n.is_hand_carry),
          supplier_name: str(n.supplier_name),
          packing_list_no: str(n.packing_list_no),
          package_count: typeof n.package_count === 'number' ? n.package_count : null,
          packaging_type: str(n.packaging_type),
          shipment_gross_weight_kg: str(n.shipment_gross_weight_kg),
          shipment_net_weight_kg: str(n.shipment_net_weight_kg),
          scale_weight_kg: str(n.scale_weight_kg),
          length_mm: str(n.length_mm),
          width_mm: str(n.width_mm),
          height_mm: str(n.height_mm),
          strategy_doc_no: str(n.strategy_doc_no),
          invoice_no: str(n.invoice_no),
          remarks: str(n.remarks),
          custom_fields: cf,
          created_at: now,
        };
        const existing = store.general.find((e) => e.row_hash === row.row_hash);
        if (!existing) {
          store.general.push({ row_hash: row.row_hash, data: next });
          counts.general.inserted += 1;
        } else {
          const { id: _a, created_at: _b, ...prevCmp } = existing.data;
          const { id: _c, created_at: _d, ...nextCmp } = next;
          if (JSON.stringify(prevCmp) === JSON.stringify(nextCmp)) {
            counts.general.unchanged += 1;
          } else {
            existing.data = { ...next, id: existing.data.id, created_at: existing.data.created_at };
            counts.general.updated += 1;
          }
        }
      } else if (st === 'freight_liquidity') {
        const next: LegacyLiquidityRecordDto = {
          id: uuidv7(),
          project_id: ctx.projectId,
          source_row_no: row.source_row_no,
          request_no: str(n.request_no),
          request_date: str(n.request_date),
          shipment_no: str(n.shipment_no),
          payee_name: str(n.payee_name),
          freight_amount_irr: str(n.freight_amount_irr),
          unloading_amount_irr: str(n.unloading_amount_irr),
          total_amount_irr: str(n.total_amount_irr),
          settlement_date: str(n.settlement_date),
          remarks: str(n.remarks),
          custom_fields: cf,
          created_at: now,
        };
        const existing = store.freight_liquidity.find((e) => e.row_hash === row.row_hash);
        if (!existing) {
          store.freight_liquidity.push({ row_hash: row.row_hash, data: next });
          counts.freight_liquidity.inserted += 1;
        } else {
          const { id: _a, created_at: _b, ...prevCmp } = existing.data;
          const { id: _c, created_at: _d, ...nextCmp } = next;
          if (JSON.stringify(prevCmp) === JSON.stringify(nextCmp)) {
            counts.freight_liquidity.unchanged += 1;
          } else {
            existing.data = { ...next, id: existing.data.id, created_at: existing.data.created_at };
            counts.freight_liquidity.updated += 1;
          }
        }
      } else if (st === 'detail') {
        const balances = computeLedgerBuckets(n);
        const rawMivs = Array.isArray(n._legacy_mivs)
          ? (n._legacy_mivs as Array<Omit<LegacyMivChildDto, 'id'>>)
          : [];
        const existing = store.detail.find((e) => e.row_hash === row.row_hash);
        const mivs: LegacyMivChildDto[] = rawMivs.map((m, idx) => ({
          id: existing?.data.legacy_mivs[idx]?.id ?? uuidv7(),
          entry_type: m.entry_type,
          seq_no: m.seq_no,
          doc_no: m.doc_no,
          doc_date: m.doc_date,
          doc_date_raw: m.doc_date_raw,
          qty: m.qty,
          is_legacy_aggregated: m.is_legacy_aggregated,
          pairing_warning: m.pairing_warning,
        }));
        const sc = str(n.storage_class);
        const validSc =
          sc && ['A', 'B', 'C', 'D'].includes(sc) ? (sc as 'A' | 'B' | 'C' | 'D') : null;
        const next: LegacyDetailRecordDto = {
          id: existing?.data.id ?? uuidv7(),
          project_id: ctx.projectId,
          source_row_no: row.source_row_no,
          unit_code: str(n.unit_code),
          system_name: str(n.system_name),
          subsystem_name: str(n.subsystem_name),
          location_code: str(n.location_code),
          storage_class: validSc,
          supplier_name: str(n.supplier_name),
          dispatch_origin: str(n.dispatch_origin),
          contract_no: str(n.contract_no),
          release_no: str(n.release_no),
          arrival_notice_no: str(n.arrival_notice_no),
          arrival_date: str(n.arrival_date),
          packing_list_no: str(n.packing_list_no),
          package_no: str(n.package_no),
          item_no: str(n.item_no),
          tag_kks: str(n.tag_kks),
          material_code: str(n.material_code),
          drawing_no: str(n.drawing_no),
          description_en: str(n.description_en),
          description_fa: str(n.description_fa),
          technical_info: str(n.technical_info),
          uom: str(n.uom),
          qty_packing_list: str(n.qty_packing_list),
          qty_received: str(n.qty_received),
          qty_damaged: str(n.qty_damaged),
          qty_gcv: str(n.qty_gcv),
          qty_miv: str(n.qty_miv),
          qty_smr: str(n.qty_smr),
          qty_balance: str(n.qty_balance),
          opi_status: str(n.opi_status),
          opi_no: str(n.opi_no),
          opi_date: str(n.opi_date),
          mer_status: str(n.mer_status),
          mer_no: str(n.mer_no),
          contractor_name: str(n.contractor_name),
          gcv_no: str(n.gcv_no),
          gcv_date: str(n.gcv_date),
          miv_no_raw: str(n.miv_no_raw),
          miv_date_raw: str(n.miv_date_raw),
          smr_no_raw: str(n.smr_no_raw),
          bmr_no: str(n.bmr_no),
          balance_status: str(n.balance_status),
          remarks: str(n.remarks),
          custom_fields: cf,
          legacy_mivs: mivs,
          ledger_balances: balances,
          created_at: existing?.data.created_at ?? now,
        };
        if (!existing) {
          store.detail.push({ row_hash: row.row_hash, data: next });
          counts.detail.inserted += 1;
          stockMovesCreated += Object.keys(balances).filter((k) => k !== 'total').length;
          legacyMivsCreated += mivs.length;
        } else {
          const { created_at: _a, ...prevCmp } = existing.data;
          const { created_at: _b, ...nextCmp } = next;
          if (JSON.stringify(prevCmp) === JSON.stringify(nextCmp)) {
            counts.detail.unchanged += 1;
          } else {
            if (JSON.stringify(existing.data.ledger_balances) !== JSON.stringify(balances)) {
              stockMovesCreated += 1;
            }
            existing.data = next;
            counts.detail.updated += 1;
          }
        }
      }
      row.status = 'committed';
      row.updated_at = now;
    }

    const result: ImportCommitResult = {
      batch_id: batchId,
      status: 'committed',
      already_committed: false,
      counts_by_sheet: counts,
      stock_moves_created: stockMovesCreated,
      legacy_mivs_created: legacyMivsCreated,
      skipped_rows: skippedRows,
      reconciliation_warnings: [],
      committed_at: now,
    };
    batch.status = 'committed';
    batch.commit_result = result;
    batch.committed_by = ctx.userId;
    batch.committed_at = now;
    batch.updated_at = now;
    saveRoot(root);
    return result;
  },

  listRecords<S extends ImportSheetType>(
    ctx: DemoImportContext,
    sheet: S,
    opts?: { search?: string; page?: number; page_size?: number },
  ): ImportRecordsResponseDto<S> {
    requirePerm(ctx, 'operational.view');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const q = (opts?.search ?? '').trim().toLowerCase();
    const page = Math.max(1, opts?.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, opts?.page_size ?? 50));

    const matchSearch = (vals: Array<string | null | undefined>) =>
      !q || vals.filter(Boolean).some((v) => String(v).toLowerCase().includes(q));

    if (sheet === 'in_transit') {
      const list = store.in_transit
        .map((e) => e.data)
        .filter((r) =>
          matchSearch([
            r.release_no,
            r.packing_list_no,
            r.supplier_name,
            r.waybill_no,
            r.description,
          ]),
        );
      return {
        sheet,
        page,
        page_size: pageSize,
        total: list.length,
        financials_redacted: !ctx.canViewFinancials,
        records: list.slice((page - 1) * pageSize, page * pageSize).map((r) => ({
          ...r,
          freight_amount_irr: ctx.canViewFinancials ? r.freight_amount_irr : null,
          custom_fields: redactCustomFields(r.custom_fields, ctx.canViewFinancials),
        })) as Array<ImportRecordsResponseDto<S>['records'][number]>,
      };
    }

    if (sheet === 'general') {
      const list = store.general
        .map((e) => e.data)
        .filter((r) =>
          matchSearch([r.arrival_notice_no, r.release_no, r.packing_list_no, r.supplier_name]),
        );
      return {
        sheet,
        page,
        page_size: pageSize,
        total: list.length,
        financials_redacted: !ctx.canViewFinancials,
        records: list.slice((page - 1) * pageSize, page * pageSize).map((r) => ({
          ...r,
          custom_fields: redactCustomFields(r.custom_fields, ctx.canViewFinancials),
        })) as Array<ImportRecordsResponseDto<S>['records'][number]>,
      };
    }

    if (sheet === 'freight_liquidity') {
      const list = store.freight_liquidity
        .map((e) => e.data)
        .filter((r) => matchSearch([r.request_no, r.shipment_no, r.payee_name]));
      return {
        sheet,
        page,
        page_size: pageSize,
        total: list.length,
        financials_redacted: !ctx.canViewFinancials,
        records: list.slice((page - 1) * pageSize, page * pageSize).map((r) => ({
          ...r,
          freight_amount_irr: ctx.canViewFinancials ? r.freight_amount_irr : null,
          unloading_amount_irr: ctx.canViewFinancials ? r.unloading_amount_irr : null,
          total_amount_irr: ctx.canViewFinancials ? r.total_amount_irr : null,
          remarks: ctx.canViewFinancials ? r.remarks : null,
          custom_fields: redactCustomFields(r.custom_fields, ctx.canViewFinancials),
        })) as Array<ImportRecordsResponseDto<S>['records'][number]>,
      };
    }

    const list = store.detail
      .map((e) => e.data)
      .filter((r) =>
        matchSearch([
          r.packing_list_no,
          r.package_no,
          r.tag_kks,
          r.description_en,
          r.opi_no,
          r.supplier_name,
        ]),
      );
    return {
      sheet,
      page,
      page_size: pageSize,
      total: list.length,
      financials_redacted: !ctx.canViewFinancials,
      records: list.slice((page - 1) * pageSize, page * pageSize).map((r) => ({
        ...r,
        custom_fields: redactCustomFields(r.custom_fields, ctx.canViewFinancials),
      })) as Array<ImportRecordsResponseDto<S>['records'][number]>,
    };
  },

  exportWorkbook(
    ctx: DemoImportContext,
    opts?: { includeFinancials?: boolean },
  ): ExportLegacyWorkbookResultDto {
    requirePerm(ctx, 'export.excel_and_forms');
    const includeFinancials = ctx.canViewFinancials && opts?.includeFinancials !== false;
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const toNum = (v: string | null | undefined) => {
      if (!v) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const toJalali = (iso: string | null | undefined) => {
      if (!iso) return null;
      try {
        return formatJalali(iso, { digits: 'latin' });
      } catch {
        return iso;
      }
    };
    const toJalaliOrMulti = (
      iso: string | null | undefined,
      customFields: Record<string, unknown> | undefined,
      fieldKey: string,
    ) => {
      const multiMap = customFields?._multi_dates as
        | Record<string, Array<{ iso?: string; jalali?: string }>>
        | undefined;
      const list = multiMap?.[fieldKey];
      if (Array.isArray(list) && list.length >= 2) {
        const joined = list
          .map((d) => d.jalali || toJalali(d.iso) || '')
          .filter(Boolean)
          .join('\n');
        if (joined) return joined;
      }
      return toJalali(iso);
    };

    const sheets: MiniXlsxSheet[] = [
      {
        sheetType: 'in_transit',
        name: LEGACY_SHEET_NAMES.in_transit,
        headers: [
          'شماره رلیز',
          'تاریخ رلیز',
          'تامین کننده',
          'شماره پکینگ لیست',
          'شماره نگله',
          'شرح کالا',
          'واحد',
          'پیمانکار حمل',
          'شماره بارنامه',
          'شماره پلاک',
          'مبلغ',
          'وضعیت کلی',
        ],
        columnWidths: [18, 13, 26, 20, 16, 36, 12, 22, 20, 22, 20, 14],
        columnAligns: [
          'center',
          'center',
          'text',
          'center',
          'center',
          'text_wrap',
          'center',
          'text',
          'center',
          'center',
          'number',
          'center',
        ],
        rows: store.in_transit.map(({ data: r }) => [
          r.release_no,
          toJalaliOrMulti(r.release_date, r.custom_fields, 'release_date'),
          r.supplier_name,
          r.packing_list_no,
          r.package_no,
          r.description,
          r.unit_code,
          r.carrier_name,
          r.waybill_no,
          r.vehicle_plate,
          includeFinancials ? toNum(r.freight_amount_irr) : null,
          IN_TRANSIT_STATUS_FA[String(r.status ?? '').toUpperCase()] ?? r.status,
        ]),
      },
      {
        sheetType: 'general',
        name: LEGACY_SHEET_NAMES.general,
        headers: [
          'ردیف',
          'تاریخ ورود',
          'شماره رلیز',
          'شماره صورتجلسه ورود',
          'تامین کننده',
          'شماره پکینگ لیست',
          'وزن پکینگ ناخالص',
          'وزن پکینگ خالص',
          'مبلغ کرایه حمل',
          'حمل دستی',
          'شماره فاکتور',
        ],
        columnWidths: [8, 14, 18, 18, 26, 20, 16, 16, 18, 12, 16],
        columnAligns: [
          'row_no',
          'center',
          'center',
          'center',
          'text',
          'center',
          'number',
          'number',
          'number',
          'center',
          'center',
        ],
        rows: store.general.map(({ data: r }, i) => [
          i + 1,
          toJalaliOrMulti(r.arrival_date, r.custom_fields, 'arrival_date'),
          r.release_no,
          r.arrival_notice_no,
          r.supplier_name,
          r.packing_list_no,
          toNum(r.shipment_gross_weight_kg),
          toNum(r.shipment_net_weight_kg),
          includeFinancials ? toNum(String(r.custom_fields['مبلغ کرایه حمل'] ?? '')) : null,
          r.is_hand_carry ? 'بله' : 'خیر',
          r.invoice_no,
        ]),
      },
      {
        sheetType: 'detail',
        name: LEGACY_SHEET_NAMES.detail,
        headers: [
          'ردیف',
          'تاریخ ورود',
          'شماره محموله',
          'شماره نگله',
          'شماره آیتم',
          'شرح',
          'تگ / KKS',
          'واحد',
          'محل نگهداری',
          'کلاس انبارش مپنا',
          'واحد شمارش',
          'مقدار پکینگ',
          'مقدار واقعی',
          'شماره OPI',
          'تاریخ OPI',
          'شماره MIV',
          'تعداد تحویل شده',
        ],
        columnWidths: [8, 14, 20, 15, 11, 36, 18, 12, 14, 14, 11, 13, 13, 16, 14, 22, 14],
        columnAligns: [
          'row_no',
          'center',
          'center',
          'center',
          'center',
          'text_wrap',
          'center',
          'center',
          'center',
          'center',
          'center',
          'number',
          'number',
          'center',
          'center',
          'multiline',
          'number',
        ],
        rows: store.detail.map(({ data: r }, i) => [
          i + 1,
          toJalaliOrMulti(r.arrival_date, r.custom_fields, 'arrival_date'),
          r.packing_list_no,
          r.package_no,
          r.item_no,
          r.description_en,
          r.tag_kks,
          r.unit_code,
          r.location_code,
          r.storage_class,
          r.uom,
          toNum(r.qty_packing_list),
          toNum(r.qty_received),
          r.opi_no,
          toJalaliOrMulti(r.opi_date, r.custom_fields, 'opi_date'),
          r.miv_no_raw,
          toNum(r.qty_miv),
        ]),
      },
      {
        sheetType: 'freight_liquidity',
        name: LEGACY_SHEET_NAMES.freight_liquidity,
        headers: [
          'شماره درخواست',
          'تاریخ درخواست',
          'شماره محموله',
          'مبلغ حمل',
          'مبلغ تخلیه',
          'جمع کل',
          'تاریخ وصول نقدینگی',
          'توضیحات',
        ],
        columnWidths: [18, 14, 24, 18, 18, 18, 20, 34],
        columnAligns: [
          'center',
          'center',
          'multiline',
          'number',
          'number',
          'number',
          'center',
          'text_wrap',
        ],
        rows: store.freight_liquidity.map(({ data: r }) => [
          r.request_no,
          toJalaliOrMulti(r.request_date, r.custom_fields, 'request_date'),
          r.shipment_no,
          includeFinancials ? toNum(r.freight_amount_irr) : null,
          includeFinancials ? toNum(r.unloading_amount_irr) : null,
          includeFinancials ? toNum(r.total_amount_irr) : null,
          toJalaliOrMulti(r.settlement_date, r.custom_fields, 'settlement_date'),
          includeFinancials ? r.remarks : null,
        ]),
      },
    ];

    const jalaliStamp = formatJalali(tehranToday(), { digits: 'latin' }).replace(/\//g, '-');
    const safeCode = ctx.projectCode.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() || 'PRJ';
    const filename = `SAMAAN-${safeCode}-legacy-${jalaliStamp}${includeFinancials ? '' : '-redacted'}.xlsx`;
    return {
      blob: buildMiniXlsxBlob(sheets),
      filename,
      financials_included: includeFinancials,
    };
  },

  listPdfLinks(ctx: DemoImportContext): { links: LegacyPdfAttachment[] } {
    requirePerm(ctx, 'operational.view');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    return { links: [...store.pdf_links] };
  },

  matchPdfFiles(
    ctx: DemoImportContext,
    files: readonly LegacyPdfFileInput[],
  ): { candidates: LegacyPdfMatchCandidate[] } {
    requirePerm(ctx, 'legacy_import.stage');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);

    const rawEntries: Array<Omit<PdfTargetIndexEntry, 'docNoNorm'>> = [];
    const addEntry = (
      docType: LegacyPdfDocType,
      docNoVal: unknown,
      recordId: string,
      sheetType: ImportSheetType,
      labelPrefix: string,
      labelSuffix = '',
    ) => {
      if (typeof docNoVal !== 'string' && typeof docNoVal !== 'number') return;
      for (const part of String(docNoVal).split(/\r?\n/)) {
        const docNo = part.trim();
        if (!docNo) continue;
        rawEntries.push({
          docType,
          docNo,
          recordId,
          sheetType,
          label: `${labelPrefix} ${docNo}${labelSuffix}`.trim(),
        });
      }
    };

    for (const { data: g } of store.general) {
      addEntry('an', g.arrival_notice_no, g.id, 'general', 'AN');
      addEntry('an', g.custom_fields?.['شماره صورتجلسه ورود کارفرما'], g.id, 'general', 'AN');
      addEntry('opi_invite', g.custom_fields?.['شماره دعوتنامه OPI'], g.id, 'general', 'OPI-INV');
      addEntry('packing', g.packing_list_no, g.id, 'general', 'PL');
    }
    for (const { data: d } of store.detail) {
      const suf = d.description_en ? ` — ${d.description_en.slice(0, 40)}` : '';
      addEntry('mer', d.mer_no, d.id, 'detail', 'MER', suf);
      addEntry('rep', d.custom_fields?.['شماره REP'], d.id, 'detail', 'REP', suf);
      addEntry('bmr', d.bmr_no, d.id, 'detail', 'BMR', suf);
      addEntry('gcv', d.gcv_no, d.id, 'detail', 'GCV', suf);
      addEntry('opi', d.opi_no, d.id, 'detail', 'OPI', suf);
      addEntry('an', d.arrival_notice_no, d.id, 'detail', 'AN', suf);
      addEntry('packing', d.packing_list_no, d.id, 'detail', 'PL', suf);
      addEntry('smr', d.smr_no_raw, d.id, 'detail', 'SMR', suf);
      addEntry('smr', d.custom_fields?.['شماره SMR پیمانکار'], d.id, 'detail', 'SMR', suf);
      addEntry('miv', d.miv_no_raw, d.id, 'detail', 'MIV', suf);
      addEntry('miv', d.custom_fields?.['شماره MIV برگشتی به مپنا'], d.id, 'detail', 'MIV', suf);
      addEntry('daor', d.custom_fields?.['شماره DAOR'], d.id, 'detail', 'DAOR', suf);
      addEntry('mnf', d.custom_fields?.['شماره MNF'], d.id, 'detail', 'MNF', suf);
      for (const m of d.legacy_mivs) {
        addEntry(
          m.entry_type === 'return' ? 'smr' : 'miv',
          m.doc_no,
          d.id,
          'detail',
          m.entry_type === 'return' ? 'SMR' : 'MIV',
          suf,
        );
      }
    }
    for (const { data: t } of store.in_transit) {
      addEntry('packing', t.packing_list_no, t.id, 'in_transit', 'PL');
    }

    const builtIndex = buildPdfTargetIndex(rawEntries);
    return { candidates: matchPdfFilesWithIndex(files, builtIndex) };
  },

  savePdfLinks(
    ctx: DemoImportContext,
    links: readonly LegacyPdfMatchCandidate[],
  ): { saved_count: number; links: LegacyPdfAttachment[] } {
    requirePerm(ctx, 'legacy_import.stage');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const now = new Date().toISOString();
    let saved = 0;
    for (const item of links) {
      const docNoKey = item.matched_doc_no ?? '';
      const existing = store.pdf_links.find(
        (l) =>
          l.filename === item.filename &&
          l.matched_doc_type === item.matched_doc_type &&
          (l.matched_doc_no ?? '') === docNoKey,
      );
      const status = item.matched_doc_no ? 'linked' : 'unmatched';
      if (existing) {
        Object.assign(existing, item, {
          status,
          match_source: item.match_source ?? existing.match_source ?? 'filename',
          is_image_scan: Boolean(item.is_image_scan),
        });
      } else {
        store.pdf_links.unshift({
          ...item,
          status,
          match_source: item.match_source ?? 'filename',
          is_image_scan: Boolean(item.is_image_scan),
          id: uuidv7(),
          project_id: ctx.projectId,
          created_by: ctx.userId,
          created_at: now,
        });
      }
      saved += 1;
    }
    saveRoot(root);
    return { saved_count: saved, links: [...store.pdf_links] };
  },

  deletePdfLink(
    ctx: DemoImportContext,
    linkId: string,
  ): { deleted_id: string; links: LegacyPdfAttachment[] } {
    requirePerm(ctx, 'legacy_import.stage');
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    const idx = store.pdf_links.findIndex((l) => l.id === linkId);
    if (idx < 0) {
      throw new ApiClientError(404, 'PDF_LINK_NOT_FOUND', 'پیوست مورد نظر یافت نشد.');
    }
    store.pdf_links.splice(idx, 1);
    saveRoot(root);
    return { deleted_id: linkId, links: [...store.pdf_links] };
  },

  clearProjectData(ctx: DemoImportContext): ClearImportProjectDataResponseDto {
    const root = loadRoot();
    const store = ensureProjectStore(root, ctx.projectId);
    let stagingCount = 0;
    let issueCount = 0;
    for (const batchRows of Object.values(store.rows)) {
      stagingCount += batchRows.length;
      for (const r of batchRows) {
        issueCount += r.issues?.length ?? 0;
      }
    }
    const deletedCounts = {
      batches: store.batches.length,
      staging_rows: stagingCount,
      issues: issueCount,
      in_transit: store.in_transit.length,
      general: store.general.length,
      detail: store.detail.length,
      legacy_mivs: store.detail.reduce((acc, rec) => acc + (rec.data.legacy_mivs?.length ?? 0), 0),
      stock_moves: store.detail.reduce(
        (acc, rec) =>
          acc + Object.keys(rec.data.ledger_balances ?? {}).filter((k) => k !== 'total').length,
        0,
      ),
      freight_liquidity: store.freight_liquidity.length,
      pdf_links: store.pdf_links.length,
    };

    store.batches = [];
    store.rows = {};
    store.in_transit = [];
    store.general = [];
    store.detail = [];
    store.freight_liquidity = [];
    store.pdf_links = [];
    saveRoot(root);

    return {
      cleared: true,
      project_id: ctx.projectId,
      deleted_counts: deletedCounts,
    };
  },
};
