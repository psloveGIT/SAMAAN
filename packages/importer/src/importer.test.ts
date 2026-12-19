import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { LEGACY_SHEET_NAMES } from '@samaan/shared';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  buildPdfTargetIndex,
  computeLegacyLotLedgerDeltas,
  computeLegacyLotTargetBuckets,
  DETAIL_COLUMNS,
  detectReplacementSignal,
  exportLegacyWorkbook,
  FREIGHT_LIQUIDITY_COLUMNS,
  GENERAL_COLUMNS,
  IN_TRANSIT_COLUMNS,
  matchPdfFiles,
  normalizeStatus,
  normalizeStorageClass,
  normalizeTrackingCode,
  normalizeUnitCode,
  normalizeUom,
  parseLegacyDate,
  parseLegacyDecimal,
  parseLegacyWorkbook,
  parseMultiJalaliDates,
  splitMultilineMivEntries,
} from './index.js';

const HERE = dirname(fileURLToPath(import.meta.url));

async function buildSyntheticWorkbookBuffer(opts?: { extraDetailRows?: number }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();

  // Sheet 1: در راه (In-Transit)
  const wsTransit = wb.addWorksheet('در راه', { views: [{ rightToLeft: true }] });
  wsTransit.addRow([
    'ردیف',
    'شماره مجوز ترخیص',
    'تاریخ مجوز ترخیص',
    'تأمین‌کننده',
    'مبدأ ارسال',
    'شماره پکینگ لیست',
    'شماره نگله',
    'شرح کالا',
    'سیستم',
    'زیرسیستم',
    'واحد',
    'شرکت حمل',
    'شماره بارنامه',
    'شماره پلاک',
    'کرایه حمل (ریال)',
    'وضعیت',
    'ستون اضافی پروژه',
  ]);
  wsTransit.addRow([
    1,
    'RN - SYN - 1001',
    '03.10.15',
    'SYN-VEND-A',
    'شهرك صنعتی نمونه',
    'MPD- NK - 025',
    'PKG-01',
    'Auxilary Control Valve',
    'Lube Oil',
    'Cooling',
    '2',
    'حمل‌ونقل نمونه',
    'WB-9000101',
    '12 ع 345 - ایران 62',
    45_000_000,
    'In Transit',
    'ZONE-NORTH',
  ]);
  // Row 2: swapped plate & waybill + non-release text
  wsTransit.addRow([
    2,
    'تأیید صورت جلسه ورود',
    '04.03.22.',
    'Synthetic Vendor Beta',
    'تهران',
    'SYN-PL-002',
    'PKG-02',
    'Expantion Joint',
    'Steam',
    'Bypass',
    '3',
    'حمل نمونه دو',
    '45 ب 789 - ایران 21',
    'WB-9000202',
    32_500_000,
    'Arrived',
    'ZONE-SOUTH',
  ]);

  // Sheet 2: جنرال (General)
  const wsGeneral = wb.addWorksheet('جنرال', { views: [{ rightToLeft: true }] });
  wsGeneral.addRow([
    'ردیف',
    'تاریخ ورود',
    'شماره مجوز ترخیص',
    'شماره صورتجلسه ورود',
    'حمل دستی',
    'تأمین‌کننده',
    'شماره پکینگ لیست',
    'تعداد نگله',
    'نوع بسته‌بندی',
    'وزن ناخالص محموله (kg)',
    'وزن خالص محموله (kg)',
    'وزن باسکول (kg)',
    'طول (mm)',
    'عرض (mm)',
    'ارتفاع (mm)',
    'کد استراتژی / سند',
    'شماره فاکتور',
    'ملاحظات',
  ]);
  wsGeneral.addRow([
    1,
    '02.12.20',
    '3270/2325',
    'HC-SYN-007',
    '',
    'Synthetic Vendor Alpha',
    'MPD-NK-025',
    2,
    'Wooden Box',
    1200,
    1100,
    1210,
    1800,
    1200,
    900,
    'SYN-STR-01',
    'INV-SYN-1',
    'نمونه حمل دستی',
  ]);
  // Row 2: gross < net + scale outlier + repeated shipment weight trigger with row 3
  wsGeneral.addRow([
    2,
    45361, // Excel serial for 2024-03-10 -> 1402/12/20
    'RN-SYN-888',
    'AN-SYN-088A',
    '',
    'Synthetic Vendor Beta',
    'SYN-PL-888',
    1,
    'Pallet',
    10810,
    10950,
    95000,
    2000,
    1500,
    10810, // weight placed in height column
    'SYN-STR-02',
    'INV-SYN-2',
    '؟',
  ]);
  wsGeneral.addRow([
    3,
    '1402/12/21',
    'RN-SYN-888',
    'AN-SYN-088B',
    '',
    'Synthetic Vendor Beta',
    'SYN-PL-888',
    1,
    'Pallet',
    10810,
    9500,
    10820,
    2000,
    1500,
    1100,
    'SYN-STR-02',
    'INV-SYN-2',
    '',
  ]);

  // Sheet 3: دیتیل (Detail — 2-row merged header + extra custom column)
  const wsDetail = wb.addWorksheet('دیتیل', { views: [{ rightToLeft: true }] });
  wsDetail.addRow([
    'اطلاعات پایه',
    '',
    '',
    'تأمین و ورود',
    '',
    '',
    '',
    'مشخصات کالا',
    '',
    '',
    'انبارش و لات',
    '',
    'مقادیر',
    '',
    '',
    '',
    'OPI',
    '',
    '',
    'MER',
    '',
    'GCV',
    '',
    '',
    '',
    'MIV',
    '',
    '',
    'SMR',
    '',
    'BMR و مانده',
    '',
    'فیلد اختصاصی کارگاه',
  ]);
  wsDetail.addRow([
    'ردیف',
    'واحد',
    'سیستم',
    'تأمین‌کننده',
    'شماره پکینگ لیست',
    'شماره نگله',
    'شماره آیتم',
    'شرح کالا (لاتین)',
    'تگ / KKS',
    'یدکی ۵ ساله',
    'لوکیشن',
    'کلاس انبارش مپنا',
    'واحد شمارش',
    'مقدار پکینگ لیست',
    'مقدار دریافتی',
    'مقدار قرنطینه / آسیب',
    'وضعیت',
    'شماره',
    'تاریخ',
    'وضعیت',
    'شماره',
    'پیمانکار',
    'شماره',
    'تاریخ',
    'مقدار',
    'شماره حواله',
    'تاریخ حواله',
    'مقدار حواله',
    'شماره برگشت',
    'مقدار برگشتی',
    'شماره BMR',
    'وضعیت مانده',
    '', // vertically merged A? here AG1:AG2
  ]);
  wsDetail.mergeCells('A1:C1');
  wsDetail.mergeCells('D1:G1');
  wsDetail.mergeCells('H1:J1');
  wsDetail.mergeCells('K1:L1');
  wsDetail.mergeCells('M1:P1');
  wsDetail.mergeCells('Q1:S1');
  wsDetail.mergeCells('T1:U1');
  wsDetail.mergeCells('V1:Y1');
  wsDetail.mergeCells('Z1:AB1');
  wsDetail.mergeCells('AC1:AD1');
  wsDetail.mergeCells('AE1:AF1');
  wsDetail.mergeCells('AG1:AG2');

  // Row 3: Clean normalized row + 4 multi-line MIV entries + float artifact
  wsDetail.addRow([
    1,
    '2',
    'Latteral Piping',
    'SYN-VEND-A',
    'MPD- NK - 025',
    'BOX-01',
    '001',
    'Globe Valve DN50',
    '10SYN10AA001',
    'بله',
    'W1-B4',
    'MAPNA C',
    'PCs',
    10.400000000000002,
    10,
    1,
    'Close',
    'OPI-SYN-01',
    '02.12.20',
    '03.05.12', // date typed inside MER status column!
    '',
    'پیمانکار نمونه',
    'GCV-SYN-01',
    '03.01.10',
    8,
    'MIV-SYN-01\nMIV-SYN-02\nMIV-SYN-03\nMIV-SYN-04',
    '03.01.15\n03.01.20\n03.02.05\n03.02.18',
    6,
    'SMR-SYN-01',
    1,
    'BMR-SYN-01',
    'Open',
    'CUSTOM-VAL-99',
  ]);
  // Row 4: Duplicate of row 3 packing/package/item/tag + unequal MIV dates + invalid storage class
  wsDetail.addRow([
    2,
    '1',
    'Main Steam',
    'Synthetic Vendor Beta',
    'MPD-NK-025',
    'BOX-01',
    '001',
    'Duplicate Check Valve',
    '10SYN10AA001',
    'خیر',
    'YD1-N1',
    'INVALID_X',
    'عدد',
    5,
    5,
    0,
    'Open',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    'MIV-SYN-10\nMIV-SYN-11\nMIV-SYN-12',
    '03.03.01\n03.03.05',
    2,
    '',
    0,
    '',
    'Open',
    '',
  ]);
  // Row 5: Impossible date + delivered > received
  wsDetail.addRow([
    3,
    'GAS1',
    'Cooling',
    'Synthetic Vendor Beta',
    'SYN-PL-900',
    'BOX-99',
    '009',
    'Bad Date Flange',
    '10SYN99AA999',
    'خیر',
    'CR-01',
    'D',
    'Pcs',
    16,
    16,
    0,
    'Closed',
    'OPI-SYN-99',
    '03.21.21',
    '',
    '',
    '',
    '',
    '',
    '',
    'MIV-SYN-99',
    '03.04.01',
    17,
    '',
    0,
    '',
    'Closed',
    '',
  ]);

  const extra = opts?.extraDetailRows ?? 0;
  for (let i = 0; i < extra; i += 1) {
    wsDetail.addRow([
      10 + i,
      'GAS1',
      'BOP',
      'Synthetic Vendor Alpha',
      'SYN-BULK-PL',
      `PKG-${String(i + 1).padStart(4, '0')}`,
      String(i + 1),
      `Bulk Bolt M12 #${i + 1}`,
      `10BULK${i + 1}`,
      'خیر',
      'W1-A1',
      'C',
      'PCS',
      100,
      100,
      0,
      'CLOSED',
      `OPI-B-${i + 1}`,
      '1403/01/10',
      'NA',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      0,
      '',
      0,
      '',
      'OPEN',
      '',
    ]);
  }

  // Blank trailing rows (must be ignored)
  wsDetail.addRow([]);
  wsDetail.addRow([null, '', '   ']);

  // Sheet 4: نقدینگی حمل (Freight Liquidity)
  const wsLiq = wb.addWorksheet('نقدینگی حمل', { views: [{ rightToLeft: true }] });
  wsLiq.addRow([
    'ردیف',
    'شماره درخواست نقدینگی',
    'تاریخ درخواست',
    'شماره محموله / بارنامه',
    'ذی‌نفع / شرکت حمل',
    'مبلغ کرایه حمل (ریال)',
    'مبلغ تخلیه (ریال)',
    'جمع کل (ریال)',
    'تاریخ تسویه',
    'ملاحظات',
  ]);
  wsLiq.addRow([
    1,
    'LIQ-NK-001',
    '03.10.20',
    'WB-9000101',
    'حمل‌ونقل نمونه',
    45_000_000,
    5_000_000,
    50_000_000,
    '03.10.28',
    'تسویه کامل نمونه',
  ]);
  wsLiq.addRow([
    2,
    'LIQ-045',
    '03.11.01',
    '1977',
    'حمل نمونه دو',
    10_000_000,
    2_000_000,
    13_000_000, // mismatch!
    '',
    'مغایرت نمونه',
  ]);

  // Auxiliary sheets (must be safely drained & ignored)
  const wsAux1 = wb.addWorksheet('صورت وضعیت AN');
  wsAux1.addRow(['Summary', 'Count']);
  wsAux1.addRow(['Total', 12]);
  const wsAux2 = wb.addWorksheet('SMR Tag');
  wsAux2.addRow(['Tag']);

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

describe('@samaan/importer — schema & anti-OOM streaming guards', () => {
  it('defines exact canonical column counts matching docs/legacy-mapping.md', () => {
    expect(IN_TRANSIT_COLUMNS).toHaveLength(20);
    expect(GENERAL_COLUMNS).toHaveLength(32);
    expect(DETAIL_COLUMNS).toHaveLength(52);
    expect(FREIGHT_LIQUIDITY_COLUMNS).toHaveLength(8);
  });

  it('enforces streaming WorkbookReader only (no readFile/load) in parser.ts', () => {
    const src = readFileSync(resolve(HERE, 'parser.ts'), 'utf8');
    expect(src).toContain('ExcelJS.stream.xlsx.WorkbookReader');
    expect(src).toContain("sharedStrings: 'cache'");
    expect(src).toContain("hyperlinks: 'ignore'");
    expect(src).toContain("styles: 'ignore'");
    expect(src).toContain("worksheets: 'emit'");
    expect(src).not.toMatch(/\.xlsx\.readFile\s*\(/);
    expect(src).not.toMatch(/\.xlsx\.load\s*\(/);
  });
});

describe('@samaan/importer — deterministic normalizers', () => {
  it('normalizes 2-digit Jalali dates, trailing dots, Excel serials, and rejects impossible dates', () => {
    const d1 = parseLegacyDate('02.12.20');
    expect(d1.ok).toBe(true);
    if (d1.ok) {
      expect(d1.jalali).toBe('1402/12/20');
      expect(d1.iso).toBe('2024-03-10');
      expect(d1.ruleCode).toBe('TWO_DIGIT_JALALI');
    }

    const d2 = parseLegacyDate('03.10.15');
    expect(d2.ok && d2.jalali).toBe('1403/10/15');

    const d3 = parseLegacyDate('99.08.06');
    expect(d3.ok && d3.jalali).toBe('1399/08/06');

    const d4 = parseLegacyDate('00.01.17');
    expect(d4.ok && d4.jalali).toBe('1400/01/17');

    const d5 = parseLegacyDate('۰۴.۰۳.۲۲.');
    expect(d5.ok && d5.jalali).toBe('1404/03/22');

    const serial = parseLegacyDate(45361);
    expect(serial.ok).toBe(true);
    if (serial.ok) {
      expect(serial.iso).toBe('2024-03-10');
      expect(serial.jalali).toBe('1402/12/20');
      expect(serial.ruleCode).toBe('EXCEL_SERIAL_DATE');
    }

    const bad = parseLegacyDate('03.21.21');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toBe('impossible_date');
  });

  it('normalizes UOMs, statuses, tracking codes, units, decimals, and MD1-only storage classes', () => {
    expect(normalizeUom('PCs').value).toBe('PCS');
    expect(normalizeUom('PC').value).toBe('PCS');
    expect(normalizeUom('Pcs').value).toBe('PCS');
    expect(normalizeUom('عدد').value).toBe('PCS');

    expect(normalizeStatus('Close').value).toBe('CLOSED');
    expect(normalizeStatus('Closed').value).toBe('CLOSED');
    expect(normalizeStatus('بسته').value).toBe('CLOSED');
    expect(normalizeStatus('Open').value).toBe('OPEN');

    expect(normalizeTrackingCode('MPD- NK - 025').value).toBe('MPD-NK-025');
    expect(normalizeTrackingCode('3270 / 2325').value).toBe('3270/2325');

    expect(normalizeUnitCode('2').value).toBe('GAS2');
    expect(normalizeUnitCode('واحد ۱').value).toBe('GAS1');

    const fltStr = parseLegacyDecimal('1042.4000000000001', 3);
    expect(fltStr.ok && fltStr.value).toBe('1042.400');
    expect(fltStr.ok && fltStr.floatArtifact).toBe(true);
    const fltNum = parseLegacyDecimal(0.1 + 0.2, 3);
    expect(fltNum.ok && fltNum.value).toBe('0.300');
    expect(fltNum.ok && fltNum.floatArtifact).toBe(true);

    expect(normalizeStorageClass('A')).toEqual({ value: 'A', changed: false, invalid: false });
    expect(normalizeStorageClass('MAPNA C')).toEqual({ value: 'C', changed: true, invalid: false });
    expect(normalizeStorageClass('کلاس B')).toEqual({ value: 'B', changed: true, invalid: false });
    expect(normalizeStorageClass('CLASS_E').invalid).toBe(true);
    expect(normalizeStorageClass('CLASS_E').value).toBeNull();
  });

  it('splits multi-line MIV cells cleanly and flags unequal counts', () => {
    const four = splitMultilineMivEntries(
      'MIV-01\nMIV-02\nMIV-03\nMIV-04',
      '03.01.10\n03.01.15\n03.02.01\n03.02.20',
      '1\n2\n1\n2',
      'issue',
    );
    expect(four.entries).toHaveLength(4);
    expect(four.isAggregated).toBe(true);
    expect(four.unequalDateCounts).toBe(false);
    expect(four.totalQtyFromLines).toBe('6.000');
    expect(four.entries.every((e) => e.is_legacy_aggregated)).toBe(true);

    const unequal = splitMultilineMivEntries(
      'MIV-01\nMIV-02\nMIV-03',
      '03.01.10\n03.01.15',
      null,
      'issue',
    );
    expect(unequal.entries).toHaveLength(3);
    expect(unequal.unequalDateCounts).toBe(true);
    expect(unequal.entries[0]?.pairing_warning).toBe(true);
    expect(unequal.entries[2]?.doc_date).toBeNull();
  });
});

describe('@samaan/importer — streaming parser & anomaly detection', () => {
  it('parses all 4 sheets with merged headers, custom columns, aliases, and anomalies', async () => {
    const buf = await buildSyntheticWorkbookBuffer();
    const parsed = await parseLegacyWorkbook(buf, {
      aliases: [
        {
          alias_type: 'party',
          source_value: 'SYN-VEND-A',
          canonical_value: 'Synthetic Vendor Alpha',
        },
      ],
    });

    expect(parsed.detected_sheets).toEqual([
      'in_transit',
      'general',
      'detail',
      'freight_liquidity',
    ]);
    expect(parsed.ignored_sheets).toContain('صورت وضعیت AN');
    expect(parsed.ignored_sheets).toContain('SMR Tag');
    expect(
      parsed.summary.sheets.map((s) => `${s.sheet_type}:h${s.header_rows}:r${s.total_rows}`),
    ).toEqual(['in_transit:h1:r2', 'general:h1:r3', 'detail:h2:r3', 'freight_liquidity:h1:r2']);
    expect(parsed.summary.total_rows).toBe(2 + 3 + 3 + 2);

    // Check In-Transit row 1 & swapped row 2
    const transitRows = parsed.rows.filter((r) => r.sheet_type === 'in_transit');
    expect(transitRows[0]?.normalized_json.supplier_name).toBe('Synthetic Vendor Alpha');
    expect(transitRows[0]?.normalized_json.packing_list_no).toBe('MPD-NK-025');
    expect(transitRows[0]?.normalized_json.unit_code).toBe('GAS2');
    expect(transitRows[0]?.normalized_json.description).toBe('Auxiliary Control Valve');
    expect(transitRows[0]?.custom_fields['ستون اضافی پروژه']).toBe('ZONE-NORTH');

    expect(transitRows[1]?.issues.some((i) => i.rule_code === 'SWAPPED_PLATE_WAYBILL')).toBe(true);
    expect(transitRows[1]?.issues.some((i) => i.rule_code === 'NON_RELEASE_TEXT')).toBe(true);

    // Check General anomalies
    const genRows = parsed.rows.filter((r) => r.sheet_type === 'general');
    expect(genRows[0]?.normalized_json.is_hand_carry).toBe(true);
    expect(genRows[0]?.normalized_json.release_no).toBe('3270/2325');
    expect(genRows[0]?.normalized_json.arrival_date_jalali).toBe('1402/12/20');
    expect(genRows[1]?.issues.some((i) => i.rule_code === 'GROSS_LESS_THAN_NET')).toBe(true);
    expect(genRows[1]?.issues.some((i) => i.rule_code === 'SCALE_WEIGHT_OUTLIER')).toBe(true);
    expect(genRows[1]?.issues.some((i) => i.rule_code === 'WEIGHT_IN_HEIGHT_COLUMN')).toBe(true);
    expect(genRows[1]?.issues.some((i) => i.rule_code === 'QUESTION_MARK_PLACEHOLDER')).toBe(true);
    expect(genRows[2]?.issues.some((i) => i.rule_code === 'REPEATED_SHIPMENT_WEIGHT')).toBe(true);
    expect(genRows[2]?.custom_fields._shipment_weight_shared).toBe(true);

    // Check Detail merged 2-row headers, 4-line MIV, MER date anomaly, duplicate, impossible date
    const detailRows = parsed.rows.filter((r) => r.sheet_type === 'detail');
    const detailSummary = parsed.summary.sheets.find((s) => s.sheet_type === 'detail');
    expect(detailSummary?.header_rows).toBe(2);

    const d0 = detailRows[0];
    expect(d0?.normalized_json.unit_code).toBe('GAS2');
    expect(d0?.normalized_json.storage_class).toBe('C');
    expect(d0?.normalized_json.uom).toBe('PCS');
    expect(d0?.normalized_json.opi_status).toBe('CLOSED');
    expect(d0?.normalized_json.opi_no).toBe('OPI-SYN-01');
    expect(d0?.normalized_json.qty_packing_list).toBe('10.400');
    expect(d0?.normalized_json.is_spare_part).toBe(true);
    expect(d0?.custom_fields['فیلد اختصاصی کارگاه']).toBe('CUSTOM-VAL-99');
    expect(d0?.issues.some((i) => i.rule_code === 'DATE_IN_STATUS_COLUMN')).toBe(true);
    expect(d0?.issues.some((i) => i.rule_code === 'MULTILINE_MIV_SPLIT')).toBe(true);
    const mivs = d0?.normalized_json._legacy_mivs as Array<{
      entry_type: string;
      is_legacy_aggregated: boolean;
    }>;
    expect(mivs.filter((m) => m.entry_type === 'issue')).toHaveLength(4);
    expect(mivs.filter((m) => m.entry_type === 'return')).toHaveLength(1);
    expect(mivs.filter((m) => m.entry_type === 'issue').every((m) => m.is_legacy_aggregated)).toBe(
      true,
    );

    const partialDupIssue = detailRows[1]?.issues.find(
      (i) => i.rule_code === 'PARTIAL_DUPLICATE_REVIEW',
    );
    expect(partialDupIssue).toBeDefined();
    expect(partialDupIssue?.message_fa).toContain('تفاوت در:');
    expect(partialDupIssue?.message_en).toContain('differs in:');
    expect(detailRows[1]?.issues.some((i) => i.rule_code === 'MULTILINE_MIV_UNEQUAL_COUNTS')).toBe(
      true,
    );
    expect(detailRows[1]?.issues.some((i) => i.rule_code === 'INVALID_STORAGE_CLASS')).toBe(true);
    expect(detailRows[1]?.normalized_json.storage_class).toBeNull();

    expect(
      detailRows[2]?.issues.some(
        (i) => i.rule_code === 'IMPOSSIBLE_DATE' && i.severity === 'error',
      ),
    ).toBe(true);
    expect(
      detailRows[2]?.issues.some(
        (i) => i.rule_code === 'DELIVERED_EXCEEDS_RECEIVED' && i.severity === 'warning',
      ),
    ).toBe(true);

    // Check Freight Liquidity anomalies
    const liqRows = parsed.rows.filter((r) => r.sheet_type === 'freight_liquidity');
    expect(liqRows[0]?.normalized_json.total_amount_irr).toBe('50000000');
    expect(liqRows[1]?.issues.some((i) => i.rule_code === 'OUT_OF_SERIES_LIQUIDITY_NO')).toBe(true);
    expect(liqRows[1]?.issues.some((i) => i.rule_code === 'LIQUIDITY_TOTAL_MISMATCH')).toBe(true);
    expect(liqRows[1]?.issues.some((i) => i.rule_code === 'FREE_TEXT_SHIPMENT_REF')).toBe(true);
  });

  it('streams a Readable input containing 1,000 Detail rows cleanly with low overhead', async () => {
    const buf = await buildSyntheticWorkbookBuffer({ extraDetailRows: 1000 });
    const parsed = await parseLegacyWorkbook(Readable.from([buf]));
    const detailCount = parsed.rows.filter((r) => r.sheet_type === 'detail').length;
    expect(detailCount).toBe(1003);
  });
});

describe('@samaan/importer — ledger bucket math & 4-sheet RTL exporter round-trip', () => {
  it('computes exact append-only ledger deltas and zero deltas on unchanged re-import', () => {
    const targets = computeLegacyLotTargetBuckets({
      opi_status: 'CLOSED',
      qty_received: '10.000',
      qty_damaged: '1.000',
      qty_gcv: '8.000',
      qty_miv: '6.000',
      qty_smr: '1.000',
    });
    // goodBase=9, installed=5, contractor=3, org_good=1, org_quarantine=1 (sum=10)
    expect(targets).toEqual(
      expect.arrayContaining([
        { owner_bucket: 'org', quality_bucket: 'good', qty: '1.000' },
        { owner_bucket: 'org', quality_bucket: 'quarantine', qty: '1.000' },
        { owner_bucket: 'contractor', quality_bucket: 'good', qty: '3.000' },
        { owner_bucket: 'site_installed', quality_bucket: 'good', qty: '5.000' },
      ]),
    );

    const firstDeltas = computeLegacyLotLedgerDeltas(new Map(), targets);
    expect(firstDeltas).toHaveLength(4);
    expect(firstDeltas.every((d) => d.move_type === 'legacy_baseline')).toBe(true);

    const existing = new Map(
      firstDeltas.map((d) => [`${d.owner_bucket}|${d.quality_bucket}`, d.qty_delta]),
    );
    expect(computeLegacyLotLedgerDeltas(existing, targets)).toHaveLength(0);
  });

  it('exports exact 4 RTL sheets with real numeric cells and redacts financials when disabled', async () => {
    const sampleData = {
      in_transit: [
        {
          release_no: 'RN-SYN-1',
          release_date: '2025-01-04',
          supplier_name: 'Synthetic Vendor Alpha',
          packing_list_no: 'SYN-PL-1',
          package_no: 'PKG-1',
          description: 'Valve',
          unit_code: 'GAS2',
          freight_amount_irr: '45000000',
          status: 'IN_TRANSIT',
        },
      ],
      general: [
        {
          arrival_date: '2024-03-10',
          release_no: 'RN-SYN-1',
          arrival_notice_no: 'AN-SYN-1',
          is_hand_carry: false,
          supplier_name: 'Synthetic Vendor Alpha',
          packing_list_no: 'SYN-PL-1',
          package_count: 2,
          shipment_gross_weight_kg: '1240.500',
          shipment_net_weight_kg: '1100.000',
          length_mm: '1800.0',
        },
      ],
      detail: [
        {
          unit_code: 'GAS2',
          packing_list_no: 'SYN-PL-1',
          package_no: 'PKG-1',
          item_no: '001',
          description_en: 'Globe Valve DN50',
          storage_class: 'C',
          uom: 'PCS',
          qty_packing_list: '10.000',
          qty_received: '10.000',
          opi_status: 'CLOSED',
          opi_no: 'OPI-SYN-1',
          opi_date: '2024-03-15',
          mer_status: 'OPEN',
          miv_no_raw: 'MIV-1\nMIV-2',
          miv_date_raw: '03.01.10\n03.01.15',
          qty_miv: '4.000',
          ledger_balances: {
            org_good: '4.000',
            org_quarantine: '1.000',
            contractor_good: '3.000',
            site_installed_good: '2.000',
            total: '10.000',
          },
        },
      ],
      freight_liquidity: [
        {
          request_no: 'LIQ-NK-001',
          request_date: '2025-01-09',
          shipment_no: 'WB-9000101',
          payee_name: 'Synthetic Carrier',
          freight_amount_irr: '45000000',
          unloading_amount_irr: '5000000',
          total_amount_irr: '50000000',
          remarks: 'Secret note 45000000',
        },
      ],
    };

    const fullBuf = await exportLegacyWorkbook(sampleData, { includeFinancials: true });
    const fullWb = new ExcelJS.Workbook();
    await fullWb.xlsx.load(fullBuf as unknown as ArrayBuffer);

    expect(fullWb.worksheets.map((w) => w.name)).toEqual([
      LEGACY_SHEET_NAMES.in_transit,
      LEGACY_SHEET_NAMES.general,
      LEGACY_SHEET_NAMES.detail,
      LEGACY_SHEET_NAMES.freight_liquidity,
    ]);
    for (const ws of fullWb.worksheets) {
      expect(ws.views[0]?.rightToLeft).toBe(true);
    }
    const detailWs = fullWb.getWorksheet('دیتیل');
    expect(detailWs?.getRow(1).cellCount).toBe(52);
    expect(detailWs?.getRow(2).getCell(22).value).toBe('سیستم');
    expect(detailWs?.getRow(2).getCell(23).value).toBe('ساب سیستم');
    expect(detailWs?.getRow(2).getCell(35).value).toBe('موجودی \u0645\u067E\u0646\u0627');
    expect(detailWs?.getRow(3).getCell(13).value).toBe(10); // real numeric cell (col M)
    expect(typeof detailWs?.getRow(3).getCell(13).value).toBe('number');
    expect(detailWs?.getRow(3).getCell(13).numFmt).toBe('#,##0'); // zero trailing dot on integer
    expect(detailWs?.getRow(3).getCell(26).value).toBe('1402/12/25'); // col Z (opi_date)
    expect(detailWs?.getRow(3).getCell(28).value).toBe('OPEN'); // col AB (mer_status)
    expect(detailWs?.getRow(3).getCell(35).value).toBe(5); // col AI mapna stock = 4 + 1
    expect(detailWs?.getRow(3).getCell(35).numFmt).toBe('#,##0');
    expect(detailWs?.getRow(3).getCell(37).value).toBe('1403/01/10\n1403/01/15'); // col AK normalized 4-digit Jalali
    expect(detailWs?.getRow(3).getCell(39).value).toBe(3); // col AM contractor stock
    expect(detailWs?.getRow(3).getCell(39).numFmt).toBe('#,##0');

    const transitWs = fullWb.getWorksheet('در راه');
    expect(transitWs?.getRow(1).cellCount).toBe(20);
    expect(transitWs?.getRow(1).getCell(4).value).toBe('رلیز نوت');
    expect(transitWs?.getRow(1).getCell(6).value).toBe('اعلام حمل به \u0645\u067E\u0646\u0627');
    expect(transitWs?.model.merges).toEqual(
      expect.arrayContaining([
        'A1:A2',
        'B1:B2',
        'C1:C2',
        'D1:E1',
        'F1:F2',
        'I1:I2',
        'J1:J2',
        'K1:Q1',
      ]),
    );
    expect(transitWs?.getRow(3).getCell(2).value).toBe('در راه');
    expect(transitWs?.getRow(3).getCell(20).value).toBe(45_000_000); // col T

    const generalWs = fullWb.getWorksheet('جنرال');
    expect(generalWs?.getRow(1).cellCount).toBe(32);
    expect(generalWs?.getRow(2).getCell(8).value).toBe('\u0645\u067E\u0646\u0627');
    expect(generalWs?.getRow(3).getCell(16).value).toBe(1240.5); // col P gross weight
    expect(generalWs?.getRow(3).getCell(16).numFmt).toBe('#,##0.###');
    expect(generalWs?.getRow(3).getCell(17).value).toBe(1100); // col Q net weight integer
    expect(generalWs?.getRow(3).getCell(17).numFmt).toBe('#,##0');
    expect(generalWs?.getRow(3).getCell(18).numFmt).toBe('#,##0'); // length integer

    const liqWs = fullWb.getWorksheet('نقدینگی حمل');
    expect(liqWs?.getRow(1).cellCount).toBe(8);
    expect(liqWs?.getRow(2).getCell(4).value).toBe(45_000_000); // col D
    expect(liqWs?.getRow(2).getCell(6).value).toBe(50_000_000); // col F

    // Re-parse via streaming parser to confirm exact round-trip parity
    const reparsed = await parseLegacyWorkbook(fullBuf);
    expect(reparsed.detected_sheets).toEqual([
      'in_transit',
      'general',
      'detail',
      'freight_liquidity',
    ]);
    expect(reparsed.summary.total_rows).toBe(4);
    expect(reparsed.summary.error_count).toBe(0);
    expect(reparsed.rows.find((r) => r.sheet_type === 'in_transit')?.normalized_json.status).toBe(
      'IN_TRANSIT',
    );

    // Redacted export (includeFinancials: false)
    const redactedBuf = await exportLegacyWorkbook(
      {
        ...sampleData,
        general: [
          {
            ...sampleData.general[0],
            custom_fields: { 'مبلغ کرایه حمل': '45000000', جزیره: 'BOP' },
          },
        ],
      },
      { includeFinancials: false },
    );
    const redactedWb = new ExcelJS.Workbook();
    await redactedWb.xlsx.load(redactedBuf as unknown as ArrayBuffer);
    expect(redactedWb.getWorksheet('در راه')?.getRow(3).getCell(20).value).toBeNull();
    expect(redactedWb.getWorksheet('جنرال')?.getRow(3).getCell(24).value).toBeNull();
    expect(redactedWb.getWorksheet('نقدینگی حمل')?.getRow(2).getCell(4).value).toBeNull();
    expect(redactedWb.getWorksheet('نقدینگی حمل')?.getRow(2).getCell(5).value).toBeNull();
    expect(redactedWb.getWorksheet('نقدینگی حمل')?.getRow(2).getCell(6).value).toBeNull();
    expect(redactedWb.getWorksheet('نقدینگی حمل')?.getRow(2).getCell(8).value).toBeNull();
  });

  it('parses trailing-space sheet name "نقدینگی حمل " and 4 separate single-sheet workbooks with real 20/32/52/8 headers', async () => {
    // 1. Separate In-Transit (20 cols, row 1 legend, rows 2-4 merged 3-tier header)
    const wbTr = new ExcelJS.Workbook();
    const wsTr = wbTr.addWorksheet('در راه', { views: [{ rightToLeft: true }] });
    wsTr.addRow(['راهنمای رنگ‌ها']);
    const trR2 = new Array<string>(20).fill('');
    trR2[0] = 'تاریخ ورود';
    trR2[1] = 'وضعیت کلی';
    trR2[2] = 'درخواست بازرسی';
    trR2[3] = 'رلیزنت';
    trR2[5] = 'اعلام حمل به مپنا';
    trR2[6] = 'علی الحساب';
    trR2[8] = 'مشخصات پکینگ لیست';
    wsTr.addRow(trR2);
    const trR3 = new Array<string>(20).fill('');
    trR3[8] = 'تامین کننده';
    trR3[9] = 'محل ارسال';
    trR3[10] = 'شماره پکینگ لیست';
    trR3[11] = 'شماره نگله';
    trR3[12] = 'شرح کالا';
    trR3[13] = 'سیستم';
    trR3[15] = 'واحد';
    trR3[16] = 'کد تامین تجهیزات';
    wsTr.addRow(trR3);
    const trR4 = new Array<string>(20).fill('');
    trR4[3] = 'شماره';
    trR4[4] = 'تاریخ';
    trR4[6] = 'شماره';
    trR4[7] = 'تاریخ';
    trR4[14] = 'ساب سیستم';
    trR4[17] = 'پیمانکار حمل';
    trR4[18] = 'شماره بارنامه';
    trR4[19] = 'مبلغ';
    wsTr.addRow(trR4);
    wsTr.addRow([
      '03.11.05',
      'In Transit',
      'IR-SYN-1',
      'RN-SYN-20',
      '03.10.20',
      '03.10.21',
      'PRV-1',
      '03.10.19',
      'Synthetic Alpha',
      'تهران',
      'SYN-PL-20',
      'PKG-20',
      'Valve Assembly',
      'Lube Oil',
      'Filter',
      '2',
      'EQ-20',
      'حمل نمونه',
      'WB-20001',
      62_000_000,
    ]);
    const parsedTr = await parseLegacyWorkbook(Buffer.from(await wbTr.xlsx.writeBuffer()));
    expect(parsedTr.detected_sheets).toEqual(['in_transit']);
    expect(parsedTr.rows).toHaveLength(1);
    expect(parsedTr.rows[0]?.normalized_json.release_no).toBe('RN-SYN-20');
    expect(parsedTr.rows[0]?.normalized_json.subsystem_name).toBe('Filter');
    expect(parsedTr.rows[0]?.normalized_json.freight_amount_irr).toBe('62000000');
    expect(parsedTr.rows[0]?.custom_fields['شماره علی الحساب']).toBe('PRV-1');

    // 2. Separate General (32 cols, row 1 filter, row 2 column numbers 1..29, rows 3-4 header)
    const wbGn = new ExcelJS.Workbook();
    const wsGn = wbGn.addWorksheet('جنرال', { views: [{ rightToLeft: true }] });
    wsGn.addRow(['فیلتر', '', '']);
    wsGn.addRow(Array.from({ length: 29 }, (_, i) => i + 1));
    const gnR3 = GENERAL_COLUMNS.map((c) => c.groupFa ?? c.labelFa);
    gnR3[7] = '';
    gnR3[29] = 'مدارک صورت وضعبت'; // real typo
    wsGn.addRow(gnR3);
    const gnR4 = new Array<string>(32).fill('');
    gnR4[6] = 'کارفرما';
    gnR4[7] = 'مپنا';
    wsGn.addRow(gnR4);
    const gnData = new Array<unknown>(32).fill('');
    gnData[0] = 1;
    gnData[1] = '03.09.10';
    gnData[2] = 'RN-SYN-32';
    gnData[4] = 'Synthetic Beta';
    gnData[6] = 'AN-CL-32';
    gnData[7] = 'AN-MP-32';
    gnData[8] = 'SYN-PL-32';
    gnData[15] = 2400;
    gnData[16] = 2100;
    gnData[23] = 55_000_000;
    gnData[29] = 'تحویل شد';
    gnData[31] = 'INV-32';
    wsGn.addRow(gnData);
    const parsedGn = await parseLegacyWorkbook(Buffer.from(await wbGn.xlsx.writeBuffer()));
    expect(parsedGn.detected_sheets).toEqual(['general']);
    expect(parsedGn.rows).toHaveLength(1);
    expect(parsedGn.rows[0]?.normalized_json.arrival_notice_no).toBe('AN-MP-32');
    expect(parsedGn.rows[0]?.custom_fields['شماره صورتجلسه ورود کارفرما']).toBe('AN-CL-32');
    expect(parsedGn.rows[0]?.custom_fields['مبلغ کرایه حمل']).toBe('55000000');
    expect(parsedGn.rows[0]?.custom_fields['مدارک صورت وضعیت']).toBe('تحویل شد');

    // 3. Separate Detail (52 cols, row 1 numbers 1..51, rows 2-3 merged group/sub headers)
    const wbDt = new ExcelJS.Workbook();
    const wsDt = wbDt.addWorksheet('دیتیل', { views: [{ rightToLeft: true }] });
    wsDt.addRow(Array.from({ length: 51 }, (_, i) => i + 1));
    let prevGrp = '';
    const dtR2 = DETAIL_COLUMNS.map((c) => {
      if (!c.groupFa) {
        prevGrp = '';
        return c.labelFa;
      }
      if (c.groupFa === prevGrp) return '';
      prevGrp = c.groupFa;
      return c.groupFa;
    });
    const dtR3 = DETAIL_COLUMNS.map((c) => (c.groupFa ? c.labelFa : ''));
    wsDt.addRow(dtR2);
    wsDt.addRow(dtR3);
    const dtData = new Array<unknown>(52).fill('');
    dtData[0] = 1;
    dtData[1] = '03.08.15';
    dtData[2] = 'Synthetic Gamma';
    dtData[4] = 'SYN-PL-52';
    dtData[5] = 'PKG-52';
    dtData[6] = '001';
    dtData[8] = 'Pressure Gauge';
    dtData[12] = 20;
    dtData[13] = 20;
    dtData[19] = 'Pcs';
    dtData[23] = '2';
    dtData[24] = 'OPI-52';
    dtData[25] = '03.08.20';
    dtData[35] = 'MIV-52A\nMIV-52B';
    dtData[36] = '03.09.01\n03.09.05';
    dtData[37] = 5;
    dtData[39] = 'SMR-C-52'; // contractor SMR
    dtData[43] = 'BMR-52';
    dtData[44] = 'SMR-M-52'; // MAPNA SMR
    dtData[46] = 1;
    dtData[48] = 'MIV-RET-52'; // returned-to-MAPNA MIV
    dtData[51] = 'B';
    wsDt.addRow(dtData);
    const parsedDt = await parseLegacyWorkbook(Buffer.from(await wbDt.xlsx.writeBuffer()));
    expect(parsedDt.detected_sheets).toEqual(['detail']);
    expect(parsedDt.rows).toHaveLength(1);
    expect(parsedDt.rows[0]?.normalized_json.packing_list_no).toBe('SYN-PL-52');
    expect(parsedDt.rows[0]?.normalized_json.uom).toBe('PCS');
    expect(parsedDt.rows[0]?.normalized_json.unit_code).toBe('GAS2');
    expect(parsedDt.rows[0]?.normalized_json.bmr_no).toBe('BMR-52');
    expect(parsedDt.rows[0]?.normalized_json.smr_no_raw).toBe('SMR-M-52');
    expect(parsedDt.rows[0]?.normalized_json.storage_class).toBe('B');
    expect(parsedDt.rows[0]?.custom_fields['شماره SMR پیمانکار']).toBe('SMR-C-52');
    expect(parsedDt.rows[0]?.custom_fields['شماره MIV برگشتی به مپنا']).toBe('MIV-RET-52');

    // 4. Separate Freight Liquidity with trailing space "نقدینگی حمل " + typo "تاریخ درحواست" + multiline shipment
    const wbLq = new ExcelJS.Workbook();
    const wsLq = wbLq.addWorksheet('نقدینگی حمل ', { views: [{ rightToLeft: true }] });
    wsLq.addRow([]);
    wsLq.addRow([
      'شماره درخواست',
      'تاریخ درحواست',
      'شماره محموله',
      'مبلغ حمل',
      'مبلغ تخلیه',
      'جمع کل',
      'تاریخ وصول نقدینگی',
      'توضیحات',
    ]);
    wsLq.addRow([
      'LIQ-SYN-008',
      '03.11.01',
      'WB - 801\nWB - 802',
      30_000_000,
      4_000_000,
      34_000_000,
      '03.11.09',
      'تسویه نمونه',
    ]);
    const parsedLq = await parseLegacyWorkbook(Buffer.from(await wbLq.xlsx.writeBuffer()));
    expect(parsedLq.detected_sheets).toEqual(['freight_liquidity']);
    expect(parsedLq.rows).toHaveLength(1);
    expect(parsedLq.rows[0]?.normalized_json.request_no).toBe('LIQ-SYN-008');
    expect(parsedLq.rows[0]?.normalized_json.request_date_jalali).toBe('1403/11/01');
    expect(parsedLq.rows[0]?.normalized_json.shipment_no).toBe('WB-801\nWB-802');
    expect(parsedLq.rows[0]?.normalized_json.total_amount_irr).toBe('34000000');
  });

  it('parses stacked, space/comma/hyphen-separated, and padded multi-dates with deduplication', () => {
    const stacked = parseMultiJalaliDates('02.06.08\n02.06.09');
    expect(stacked.ok).toBe(true);
    if (stacked.ok) {
      expect(stacked.isMulti).toBe(true);
      expect(stacked.dates).toHaveLength(2);
      expect(stacked.dates.map((d) => d.jalali)).toEqual(['1402/06/08', '1402/06/09']);
    }

    const spaced = parseMultiJalaliDates('02.06.08 02.06.09');
    expect(spaced.ok).toBe(true);
    if (spaced.ok) {
      expect(spaced.isMulti).toBe(true);
      expect(spaced.dates.map((d) => d.jalali)).toEqual(['1402/06/08', '1402/06/09']);
    }

    const comma = parseMultiJalaliDates('1402/06/08, 1402/06/09');
    expect(comma.ok).toBe(true);
    if (comma.ok) {
      expect(comma.dates.map((d) => d.jalali)).toEqual(['1402/06/08', '1402/06/09']);
    }

    const hyphen = parseMultiJalaliDates('02.06.08-02.06.09');
    expect(hyphen.ok).toBe(true);
    if (hyphen.ok) {
      expect(hyphen.dates.map((d) => d.jalali)).toEqual(['1402/06/08', '1402/06/09']);
    }

    const padded = parseMultiJalaliDates('1402 / 06 / 08');
    expect(padded.ok).toBe(true);
    if (padded.ok) {
      expect(padded.isMulti).toBe(false);
      expect(padded.primary.jalali).toBe('1402/06/08');
    }

    const dedup = parseMultiJalaliDates('02.06.08 02.06.08');
    expect(dedup.ok).toBe(true);
    if (dedup.ok) {
      expect(dedup.isMulti).toBe(false);
      expect(dedup.dates.map((d) => d.jalali)).toEqual(['1402/06/08']);
    }

    expect(parseMultiJalaliDates('02.06.08 foo').ok).toBe(false);
    const impossible = parseMultiJalaliDates('03.21.21');
    expect(impossible.ok).toBe(false);
    if (!impossible.ok) {
      expect(impossible.error).toBe('impossible_date');
    }
  });

  it('preserves multi-day MIV delivery dates and clarifies unequal count warnings', () => {
    const oneMivTwoDates = splitMultilineMivEntries(
      'MIV-SYN-01',
      '03.01.10\n03.01.12',
      '2',
      'issue',
    );
    expect(oneMivTwoDates.entries).toHaveLength(1);
    expect(oneMivTwoDates.unequalDateCounts).toBe(true);
    expect(oneMivTwoDates.dateCount).toBe(2);
    expect(oneMivTwoDates.preservedDates.map((d) => d.jalali)).toEqual([
      '1403/01/10',
      '1403/01/12',
    ]);
    expect(oneMivTwoDates.entries[0]?.doc_dates).toHaveLength(2);
    expect(oneMivTwoDates.entries[0]?.doc_date_raw).toContain('1403/01/10');
    expect(oneMivTwoDates.entries[0]?.doc_date_raw).toContain('1403/01/12');

    const threeMivsOneDate = splitMultilineMivEntries(
      'MIV-A\nMIV-B\nMIV-C',
      '03.02.05',
      '1\n1\n1',
      'issue',
    );
    expect(threeMivsOneDate.entries).toHaveLength(3);
    expect(threeMivsOneDate.unequalDateCounts).toBe(true);
    expect(threeMivsOneDate.dateCount).toBe(1);
    const expectedIso = threeMivsOneDate.preservedDates[0]?.iso;
    expect(expectedIso).toBeTruthy();
    expect(threeMivsOneDate.entries.every((e) => e.doc_date === expectedIso)).toBe(true);

    const sameDay = splitMultilineMivEntries(
      'MIV-20\nMIV-21',
      '03.01.10\n03.01.10',
      '1\n2',
      'issue',
    );
    expect(sameDay.entries).toHaveLength(2);
    expect(sameDay.unequalDateCounts).toBe(false);
    expect(sameDay.dateCount).toBe(2);
  });

  it('detects replacement rows via description & REP fields, distinguishes exact vs partial duplicates, and round-trips multi-dates via ExcelJS', async () => {
    const descRepSignal = detectReplacementSignal({
      شرح: 'Globe Valve DN50 - جایگزین کسری',
    });
    expect(descRepSignal?.keyword).toBe('جایگزین');
    expect(descRepSignal?.isPersian).toBe(true);

    const wb = new ExcelJS.Workbook();
    const genWs = wb.addWorksheet('جنرال');
    genWs.addRow(['تاریخ ورود', 'پکینگ لیست', 'شماره نگله', 'شماره AN', 'توضیحات']);
    genWs.addRow(['02.06.08 02.06.09', 'PL-GEN-MULTI', '1', 'AN-MULTI-1', 'محموله اول']);
    genWs.addRow(['02.06.10', 'PL-GEN-MULTI', '2', 'AN-MULTI-2', 'محموله دوم']);

    const detWs = wb.addWorksheet('دیتیل');
    detWs.addRow([
      'واحد',
      'تاریخ ورود',
      'شماره محموله',
      'شماره نگله',
      'شماره آیتم',
      'شرح',
      'مقدار پکینگ',
      'مقدار واقعی',
      'واحد شمارش',
      'شماره MIV',
      'تاریخ MIV',
      'توضیحات REP',
    ]);
    // d0: stacked multi-date + 1 MIV with 2 delivery dates
    detWs.addRow([
      'GAS2',
      '02.06.08\n02.06.09',
      'PK-REP-1',
      'P1',
      '1',
      'Globe Valve DN50',
      5,
      5,
      'PCS',
      'MIV-MULTI-1',
      '03.01.10\n03.01.12',
      '',
    ]);
    // d1: same key, replacement marker inside description text -> info_normalized ONLY
    detWs.addRow([
      'GAS2',
      '02.08.01',
      'PK-REP-1',
      'P1',
      '1',
      'Globe Valve DN50 - جایگزین کسری',
      2,
      2,
      'PCS',
      '',
      '',
      '',
    ]);
    // d2: same key, replacement marker inside REP remarks -> info_normalized ONLY
    detWs.addRow([
      'GAS2',
      '02.09.01',
      'PK-REP-1',
      'P1',
      '1',
      'Globe Valve DN50',
      1,
      1,
      'PCS',
      '',
      '',
      'تامین مجدد خسارت',
    ]);
    // d3 + d4: exact full-row duplicates across all columns -> EXACT_FULL_ROW_DUPLICATE warning
    detWs.addRow([
      'GAS1',
      '02.07.01',
      'PK-EXACT-1',
      'P9',
      '1',
      'Control Relay 24V',
      4,
      4,
      'PCS',
      '',
      '',
      '',
    ]);
    detWs.addRow([
      'GAS1',
      '02.07.01',
      'PK-EXACT-1',
      'P9',
      '1',
      'Control Relay 24V',
      4,
      4,
      'PCS',
      '',
      '',
      '',
    ]);

    const parsed = await parseLegacyWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(parsed.summary.error_count).toBe(0);

    const genRows = parsed.rows.filter((r) => r.sheet_type === 'general');
    expect(genRows).toHaveLength(2);
    expect(
      genRows.some((r) =>
        r.issues.some(
          (i) =>
            i.rule_code === 'EXACT_FULL_ROW_DUPLICATE' ||
            i.rule_code === 'PARTIAL_DUPLICATE_REVIEW',
        ),
      ),
    ).toBe(false);
    expect(genRows[0]?.issues.some((i) => i.rule_code === 'MULTI_DATE_PRESERVED')).toBe(true);

    const detRows = parsed.rows.filter((r) => r.sheet_type === 'detail');
    expect(detRows).toHaveLength(5);

    const d0 = detRows[0];
    expect(d0?.issues.some((i) => i.rule_code === 'IMPOSSIBLE_DATE')).toBe(false);
    expect(d0?.issues.some((i) => i.rule_code === 'MULTI_DATE_PRESERVED')).toBe(true);
    const d0TwoDigit = d0?.issues.find((i) => i.rule_code === 'MULTI_DATE_PRESERVED');
    expect(d0TwoDigit?.message_fa).toContain('\u2066');

    const d0MultiDates = (
      (d0?.custom_fields ?? {}) as {
        _multi_dates?: { arrival_date?: Array<{ jalali: string; iso: string }> };
      }
    )._multi_dates?.arrival_date;
    expect(d0MultiDates?.map((d) => d.jalali)).toEqual(['1402/06/08', '1402/06/09']);

    const d0MivMismatch = d0?.issues.find((i) => i.rule_code === 'MULTILINE_MIV_UNEQUAL_COUNTS');
    expect(d0MivMismatch?.message_fa).toContain('هر دو تاریخ حفظ شدند');
    expect(d0MivMismatch?.message_fa).not.toMatch(/\(\d+\)\s*MIV/);

    const d1 = detRows[1];
    expect(
      d1?.issues.some(
        (i) => i.rule_code === 'REPLACEMENT_ROW_DETECTED' && i.severity === 'info_normalized',
      ),
    ).toBe(true);
    expect(
      d1?.issues.some(
        (i) =>
          i.rule_code === 'EXACT_FULL_ROW_DUPLICATE' || i.rule_code === 'PARTIAL_DUPLICATE_REVIEW',
      ),
    ).toBe(false);
    expect(d1?.row_hash).not.toBe(d0?.row_hash);

    const d2 = detRows[2];
    expect(
      d2?.issues.some(
        (i) => i.rule_code === 'REPLACEMENT_ROW_DETECTED' && i.severity === 'info_normalized',
      ),
    ).toBe(true);
    expect(d2?.row_hash).not.toBe(d0?.row_hash);

    const d4 = detRows[4];
    expect(
      d4?.issues.some(
        (i) => i.rule_code === 'EXACT_FULL_ROW_DUPLICATE' && i.severity === 'warning',
      ),
    ).toBe(true);

    // Export Detail multi-date row -> verify stacked newline cell with wrapText -> re-parse cleanly
    const exportedBuf = await exportLegacyWorkbook(
      {
        in_transit: [],
        general: [],
        detail: [
          {
            unit_code: 'GAS2',
            arrival_date: d0?.normalized_json.arrival_date as string,
            packing_list_no: 'PK-REP-1',
            package_no: 'P1',
            item_no: '1',
            description_en: 'Globe Valve DN50',
            uom: 'PCS',
            qty_packing_list: '5',
            qty_received: '5',
            custom_fields: d0?.custom_fields as Record<string, unknown>,
          },
        ],
        freight_liquidity: [],
      },
      { includeFinancials: false, sheets: ['detail'] },
    );

    const expWb = new ExcelJS.Workbook();
    await expWb.xlsx.load(exportedBuf as unknown as ArrayBuffer);
    const expWs = expWb.getWorksheet('دیتیل');
    const arrivalColIdx = DETAIL_COLUMNS.findIndex((c) => c.field === 'arrival_date') + 1;
    const exportedCell = expWs?.getRow(3).getCell(arrivalColIdx);
    expect(exportedCell?.value).toBe('1402/06/08\n1402/06/09');
    expect(exportedCell?.alignment?.wrapText).toBe(true);

    const reParsed = await parseLegacyWorkbook(exportedBuf);
    expect(reParsed.summary.error_count).toBe(0);
    const reMultiDates = (
      (reParsed.rows[0]?.custom_fields ?? {}) as {
        _multi_dates?: { arrival_date?: Array<{ jalali: string }> };
      }
    )._multi_dates?.arrival_date;
    expect(reMultiDates?.map((d) => d.jalali)).toEqual(['1402/06/08', '1402/06/09']);
  });

  it('parses ExcelJS RichText, تا/و ranges, slash/dash multi-dates and normalizes all optional date fields on در راه & جنرال without breaking plain numbers or text', async () => {
    const rich = parseMultiJalaliDates({
      richText: [{ text: '02.06.08' }, { text: '\n02.06.09' }],
    });
    expect(rich.ok).toBe(true);
    if (rich.ok) {
      expect(rich.isMulti).toBe(true);
      expect(rich.dates.map((d) => d.jalali)).toEqual(['1402/06/08', '1402/06/09']);
    }

    for (const sample of [
      '02.06.08 تا 02.06.09',
      '02.06.08 و 02.06.09',
      '02/06/08 02/06/09',
      '02.06.08/02.06.09',
      '02.06.08-02.06.09',
      '۰۲.۰۶.۰۸ ۰۲.۰۶.۰۹',
    ]) {
      const parsedSample = parseMultiJalaliDates(sample);
      expect(parsedSample.ok).toBe(true);
      if (parsedSample.ok) {
        expect(parsedSample.dates.map((d) => d.jalali)).toEqual(['1402/06/08', '1402/06/09']);
      }
    }

    const wb = new ExcelJS.Workbook();
    const wsT = wb.addWorksheet('در راه');
    wsT.addRow([
      'تاریخ ورود',
      'وضعیت کلی',
      'درخواست بازرسی',
      'اعلام حمل به مپنا',
      'شماره علی الحساب',
      'تاریخ علی الحساب',
      'شماره پکینگ لیست',
      'شرح کالا',
    ]);
    wsT.addRow([
      '03.11.17',
      'In Transit',
      '03.11.17 تا 03.11.18',
      '03.11.19',
      'PROV-01',
      '03.11.16',
      'SYN-PL-DT-1',
      'Gate Valve',
    ]);
    wsT.addRow([
      '03.11.20',
      'In Transit',
      'ارسال شد',
      '—',
      'PROV-02',
      '',
      'SYN-PL-DT-2',
      'Check Valve',
    ]);
    wsT.addRow(['03.11.21', 'In Transit', 1234, '', 'PROV-03', '', 'SYN-PL-DT-3', 'Relief Valve']);

    const wsG = wb.addWorksheet('جنرال');
    wsG.addRow([
      'ردیف',
      'تاریخ ورود',
      'شماره رلیز',
      'تاریخ',
      'تامین کننده',
      'شماره پکینگ لیست',
      'شماره دعوتنامه OPI',
      'تاریخ دعوتنامه OPI',
    ]);
    wsG.addRow([
      1,
      '03.09.12',
      'RN-DT-1',
      '03.09.12\n03.09.13',
      'Synthetic Vendor Alpha',
      'SYN-PL-GEN-1',
      'OPI-INV-9',
      '03.09.14',
    ]);

    const parsed = await parseLegacyWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(parsed.summary.error_count).toBe(0);

    const tRows = parsed.rows.filter((r) => r.sheet_type === 'in_transit');
    expect(tRows).toHaveLength(3);
    expect(tRows[0]?.custom_fields['تاریخ ورود']).toBe('1403/11/17');
    expect(tRows[0]?.custom_fields['اعلام حمل به مپنا']).toBe('1403/11/19');
    expect(tRows[0]?.custom_fields['تاریخ علی الحساب']).toBe('1403/11/16');
    const inspMulti = (
      (tRows[0]?.custom_fields._multi_dates ?? {}) as Record<string, Array<{ jalali: string }>>
    )['درخواست بازرسی'];
    expect(inspMulti?.map((d) => d.jalali)).toEqual(['1403/11/17', '1403/11/18']);

    expect(tRows[1]?.custom_fields['درخواست بازرسی']).toBe('ارسال شد');
    expect(tRows[2]?.custom_fields['درخواست بازرسی']).toBe('1234');

    const gRows = parsed.rows.filter((r) => r.sheet_type === 'general');
    expect(gRows).toHaveLength(1);
    expect(gRows[0]?.custom_fields['تاریخ دعوتنامه OPI']).toBe('1403/09/14');
    const relMulti = (
      (gRows[0]?.custom_fields._multi_dates ?? {}) as Record<string, Array<{ jalali: string }>>
    )['تاریخ رلیز'];
    expect(relMulti?.map((d) => d.jalali)).toEqual(['1403/09/12', '1403/09/13']);
  });

  it('deducts SMR returns before flagging MIV over-issuance and exports numeric custom cells & AF1:AI1/AJ1:AM1 merges', async () => {
    const wb = new ExcelJS.Workbook();
    const wsD = wb.addWorksheet('دیتیل', { views: [{ rightToLeft: true }] });
    wsD.addRow([
      'شماره محموله',
      'شماره نگله',
      'شماره آیتم',
      'شرح',
      'مقدار پکینگ',
      'مقدار واقعی',
      'کسری',
      'اضافی',
      'وضعیت REP',
      'واحد شمارش',
      'شماره MIV',
      'مقدار حواله',
      'وضعیت برگشت متریال به انبار پیمانکار تعداد smr',
      'شماره SMR',
      'مقدار SMR',
      'حواله های متریال برگشتی به مپنا تعداد تحویل شده',
    ]);

    // Row 2: 10 received, 12 MIV issued, 4 SMR returned (net 8 <= 10 -> SMR_REISSUE_VERIFIED info, NO warning)
    wsD.addRow([
      'SYN-SMR-01',
      'PKG-1',
      '001',
      'Gauge Reissue',
      10,
      10,
      0,
      2.5,
      'Close',
      'PCS',
      'MIV-R1',
      12,
      2,
      'SMR-R1',
      2,
      3,
    ]);
    // Row 3: 10 received, 15 MIV issued, 2 SMR returned (net 13 > 10 -> DELIVERED_EXCEEDS_RECEIVED warning)
    wsD.addRow([
      'SYN-SMR-02',
      'PKG-2',
      '002',
      'Valve Net Over',
      10,
      10,
      1,
      0,
      'Open',
      'PCS',
      'MIV-R2',
      15,
      1,
      'SMR-R2',
      1,
      0,
    ]);

    const parsed = await parseLegacyWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(parsed.summary.error_count).toBe(0);
    const detailRows = parsed.rows.filter((r) => r.sheet_type === 'detail');
    expect(detailRows).toHaveLength(2);

    // Row 2: SMR deduction clears over-issuance cleanly + REP status normalized
    expect(detailRows[0]?.custom_fields['وضعیت REP']).toBe('CLOSED');
    expect(detailRows[0]?.issues.some((i) => i.rule_code === 'SMR_REISSUE_VERIFIED')).toBe(true);
    expect(detailRows[0]?.issues.some((i) => i.rule_code === 'DELIVERED_EXCEEDS_RECEIVED')).toBe(
      false,
    );

    // Row 3: net 13 > 10 -> warning with all 4 numbers
    expect(detailRows[1]?.custom_fields['وضعیت REP']).toBe('OPEN');
    const netWarn = detailRows[1]?.issues.find(
      (i) => i.rule_code === 'DELIVERED_EXCEEDS_RECEIVED' && i.severity === 'warning',
    );
    expect(netWarn).toBeDefined();
    expect(netWarn?.message_en).toContain('13');
    expect(netWarn?.message_en).toContain('2');

    // Verify 4-sheet export writes real numbers in O(15), P(16), AP(42), AY(51) and AF1:AI1 / AJ1:AM1 merge bounds
    const exportedBuf = await exportLegacyWorkbook(
      {
        in_transit: [],
        general: [],
        detail: detailRows.map((r, idx) => ({
          source_row_no: idx + 1,
          packing_list_no: String(r.normalized_json.packing_list_no ?? ''),
          package_no: String(r.normalized_json.package_no ?? ''),
          item_no: String(r.normalized_json.item_no ?? ''),
          description_en: String(r.normalized_json.description_en ?? ''),
          qty_packing_list: String(r.normalized_json.qty_packing_list ?? ''),
          qty_received: String(r.normalized_json.qty_received ?? ''),
          qty_miv: String(r.normalized_json.qty_miv ?? ''),
          qty_smr: String(r.normalized_json.qty_smr ?? ''),
          custom_fields: r.custom_fields,
        })),
        freight_liquidity: [],
      },
      { includeFinancials: true },
    );

    const outWb = new ExcelJS.Workbook();
    await outWb.xlsx.load(exportedBuf as unknown as ArrayBuffer);
    const outDetail = outWb.getWorksheet('دیتیل');
    expect(outDetail).toBeDefined();
    expect(outDetail?.model.merges).toContain('AF1:AI1');
    expect(outDetail?.model.merges).toContain('AJ1:AM1');

    const expRow1 = outDetail?.getRow(3);
    expect(expRow1?.getCell(15).value).toBe(0);
    expect(expRow1?.getCell(15).numFmt).toBe('#,##0');
    expect(expRow1?.getCell(16).value).toBe(2.5);
    expect(expRow1?.getCell(16).numFmt).toBe('#,##0.###');
    expect(expRow1?.getCell(42).value).toBe(2);
    expect(expRow1?.getCell(42).numFmt).toBe('#,##0');
    expect(expRow1?.getCell(51).value).toBe(3);
    expect(expRow1?.getCell(51).numFmt).toBe('#,##0');
  });

  it('matches MER/REP/BMR/GCV columns accurately, expands multi-doc PDF packets, and flags image scans', () => {
    const index = buildPdfTargetIndex([
      {
        docType: 'mer',
        docNo: 'SYN-DOC-9001',
        recordId: 'lot-1',
        sheetType: 'detail',
        label: 'MER SYN-DOC-9001 — Pressure Transmitter',
      },
      {
        docType: 'rep',
        docNo: 'SYN-REP-404',
        recordId: 'lot-2',
        sheetType: 'detail',
        label: 'REP SYN-REP-404',
      },
      {
        docType: 'bmr',
        docNo: 'SYN-BMR-77',
        recordId: 'lot-3',
        sheetType: 'detail',
        label: 'BMR SYN-BMR-77',
      },
      {
        docType: 'gcv',
        docNo: 'SYN-GCV-88',
        recordId: 'lot-4',
        sheetType: 'detail',
        label: 'GCV SYN-GCV-88',
      },
    ]);

    const results = matchPdfFiles(
      [
        {
          filename: 'SYN-DOC-9001.pdf',
          file_size_bytes: 120_000,
          extracted_text: 'MAPNA Form FQP02/12-04 Material Exception SYN-DOC-9001 & SYN-BMR-77',
          has_text_layer: true,
          pages_scanned: 2,
        },
        {
          filename: 'SYN-REP-404-scan.pdf',
          file_size_bytes: 450_000,
          extracted_text: '',
          has_text_layer: false,
          pages_scanned: 1,
        },
        {
          filename: 'UNMATCHED-20-17-F.pdf',
          file_size_bytes: 80_000,
          extracted_text: 'Form 20-17-F Replacement Notice without DB code',
          has_text_layer: true,
          pages_scanned: 1,
        },
      ],
      index,
    );

    const packetHits = results.filter((r) => r.filename === 'SYN-DOC-9001.pdf');
    expect(packetHits).toHaveLength(2);
    expect(packetHits[0]?.matched_doc_type).toBe('mer');
    expect(packetHits[0]?.match_source).toBe('filename');
    expect(packetHits[0]?.packet_index).toBe(1);
    expect(packetHits[0]?.packet_total).toBe(2);
    expect(packetHits[0]?.detected_form_codes).toContain('FQP02/12-04');
    expect(packetHits[1]?.matched_doc_type).toBe('bmr');
    expect(packetHits[1]?.match_source).toBe('pdf_text');
    expect(packetHits[1]?.packet_index).toBe(2);
    expect(packetHits[1]?.packet_total).toBe(2);

    const scanHit = results.find((r) => r.filename === 'SYN-REP-404-scan.pdf');
    expect(scanHit?.status).toBe('matched');
    expect(scanHit?.matched_doc_type).toBe('rep');
    expect(scanHit?.is_image_scan).toBe(true);

    const unmatchedForm = results.find((r) => r.filename === 'UNMATCHED-20-17-F.pdf');
    expect(unmatchedForm?.status).toBe('unmatched');
    expect(unmatchedForm?.matched_doc_type).toBe('rep');
    expect(unmatchedForm?.match_source).toBe('form_code');
    expect(unmatchedForm?.detected_form_codes).toContain('20-17-F');
  });
});
