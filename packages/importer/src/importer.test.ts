import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { LEGACY_SHEET_NAMES } from '@samaan/shared';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  computeLegacyLotLedgerDeltas,
  computeLegacyLotTargetBuckets,
  DETAIL_COLUMNS,
  exportLegacyWorkbook,
  FREIGHT_LIQUIDITY_COLUMNS,
  GENERAL_COLUMNS,
  IN_TRANSIT_COLUMNS,
  normalizeStatus,
  normalizeStorageClass,
  normalizeTrackingCode,
  normalizeUnitCode,
  normalizeUom,
  parseLegacyDate,
  parseLegacyDecimal,
  parseLegacyWorkbook,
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

    expect(detailRows[1]?.issues.some((i) => i.rule_code === 'DUPLICATE_PACKING_ITEM')).toBe(true);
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
        (i) => i.rule_code === 'DELIVERED_EXCEEDS_RECEIVED' && i.severity === 'error',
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
          miv_no_raw: 'MIV-1\nMIV-2',
          miv_date_raw: '1403/01/10\n1403/01/15',
          qty_miv: '4.000',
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
    expect(detailWs?.getRow(3).getCell(13).value).toBe(10); // real numeric cell (col M)
    expect(typeof detailWs?.getRow(3).getCell(13).value).toBe('number');
    expect(detailWs?.getRow(3).getCell(26).value).toBe('1402/12/25'); // col Z (opi_date)

    const transitWs = fullWb.getWorksheet('در راه');
    expect(transitWs?.getRow(1).cellCount).toBe(20);
    expect(transitWs?.getRow(3).getCell(20).value).toBe(45_000_000); // col T

    const generalWs = fullWb.getWorksheet('جنرال');
    expect(generalWs?.getRow(1).cellCount).toBe(32);
    expect(generalWs?.getRow(3).getCell(16).value).toBe(1240.5); // col P gross weight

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
});
