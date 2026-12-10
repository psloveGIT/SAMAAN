import type { MapnaStorageClass } from '@samaan/shared';

export type DemoDocKind = 'miv' | 'gcv' | 'arrival' | 'opi' | 'guard' | 'smr';
export type DemoDocStatus = 'posted' | 'partial' | 'pending' | 'quarantine' | 'draft';

export interface BilingualText {
  fa: string;
  en: string;
}

export interface DemoDocumentRow {
  id: string;
  code: string;
  kind: DemoDocKind;
  material: BilingualText;
  kks: string;
  unitCode: string;
  locationCode: string;
  storageClass: MapnaStorageClass;
  dateIso: string;
  qty: string;
  issuedParts?: { done: number; total: number };
  party: BilingualText;
  lotBatch: string;
  status: DemoDocStatus;
}

const MATERIALS: readonly { text: BilingualText; kks: string; cls: MapnaStorageClass }[] = [
  {
    text: {
      fa: 'فیلتر هوای ورودی توربین گاز — سری صنعتی',
      en: 'Gas Turbine Air Intake Filter — Industrial Series',
    },
    kks: '10MBA10AT001',
    cls: 'C',
  },
  {
    text: {
      fa: 'شیر فشارقوی بویلر بازیاب (HRSG)',
      en: 'HRSG High-Pressure Isolation Valve',
    },
    kks: '20LBA20AA014',
    cls: 'B',
  },
  {
    text: {
      fa: 'کابل کنترل شیلددار ۴×۲٫۵ میلی‌متر مربع',
      en: 'Shielded Control Cable 4x2.5 mm2',
    },
    kks: '00BFA10WC042',
    cls: 'B',
  },
  {
    text: {
      fa: 'سیم مسی لخت ارتینگ ۲۴۰ میلی‌متر مربع',
      en: 'Bare Copper Earthing Conductor 240 mm2',
    },
    kks: '00BGA05WE008',
    cls: 'C',
  },
  {
    text: {
      fa: 'کارت ابزاردقیق کنترل توربین بخار (حساس به رطوبت)',
      en: 'Steam Turbine Instrumentation I/O Module',
    },
    kks: '30CJA12GH003',
    cls: 'D',
  },
  {
    text: {
      fa: 'رنگ صنعتی اپوکسی کد RAL 7035 با هاردنر',
      en: 'Industrial Epoxy Coating RAL 7035 with Hardener',
    },
    kks: '00UZA01CP019',
    cls: 'D',
  },
  {
    text: {
      fa: 'فلنج جوشی گردن‌دار کلاس ۶۰۰ کربن‌استیل',
      en: 'Weld Neck Flange Class 600 Carbon Steel',
    },
    kks: '10LBB14BR022',
    cls: 'A',
  },
  {
    text: {
      fa: 'مجموعه گسکت و پیچ‌ومهره کلکتور بخار',
      en: 'Steam Header Gasket & Stud Bolt Assembly',
    },
    kks: '30LBA31BT011',
    cls: 'C',
  },
];

const PARTIES: readonly BilingualText[] = [
  { fa: 'تأمین‌کننده نمونه الف', en: 'Sample Supplier Alpha' },
  { fa: 'پیمانکار نصب نمونه ب', en: 'Sample Erector Beta' },
  { fa: 'سازنده تجهیزات نمونه ج', en: 'Sample Manufacturer Gamma' },
  { fa: 'شرکت حمل نمونه د', en: 'Sample Carrier Delta' },
  { fa: 'کارگاه پشتیبانی نمونه ه', en: 'Sample Workshop Epsilon' },
];

const UNITS = ['GAS1', 'GAS2', 'STEAM1', 'Common', 'Substation'] as const;
const LOCATIONS = ['W1-B4', 'W2-C2', 'W3-A1', 'S/SS-B2', 'CR-02', 'CH-0'] as const;

const KIND_TEMPLATES: readonly {
  kind: DemoDocKind;
  prefix: string;
  baseNum: number;
  status: DemoDocStatus;
}[] = [
  { kind: 'miv', prefix: 'MIV', baseNum: 342, status: 'partial' },
  { kind: 'gcv', prefix: 'GCV', baseNum: 118, status: 'posted' },
  { kind: 'arrival', prefix: 'AN', baseNum: 77, status: 'posted' },
  { kind: 'opi', prefix: 'OPI', baseNum: 88, status: 'pending' },
  { kind: 'guard', prefix: 'NK-GP', baseNum: 41, status: 'posted' },
  { kind: 'smr', prefix: 'SMR', baseNum: 19, status: 'quarantine' },
];

const ISO_DATES = [
  '2026-12-08',
  '2026-12-07',
  '2026-12-06',
  '2026-12-05',
  '2026-12-04',
  '2026-12-02',
  '2026-11-30',
  '2026-11-28',
  '2026-11-25',
  '2026-11-22',
] as const;

const QTYS = [
  '12.500',
  '240.000',
  '4.000',
  '85.250',
  '16.000',
  '500.000',
  '3.500',
  '42.000',
] as const;

export function buildDemoDocuments(count = 200): DemoDocumentRow[] {
  const rows: DemoDocumentRow[] = [];

  for (let i = 0; i < count; i += 1) {
    const tpl = KIND_TEMPLATES[i % KIND_TEMPLATES.length] ?? KIND_TEMPLATES[0];
    const mat = MATERIALS[i % MATERIALS.length] ?? MATERIALS[0];
    const party = PARTIES[i % PARTIES.length] ?? PARTIES[0];
    const unitCode = UNITS[i % UNITS.length] ?? 'GAS1';
    const locationCode = LOCATIONS[i % LOCATIONS.length] ?? 'W1-B4';
    const dateIso = ISO_DATES[i % ISO_DATES.length] ?? '2026-12-08';
    const qty = QTYS[i % QTYS.length] ?? '10.000';

    const serial = Math.max(1, tpl.baseNum - Math.floor(i / KIND_TEMPLATES.length));
    const padded = String(serial).padStart(tpl.prefix === 'OPI' ? 3 : 4, '0');
    const code = tpl.prefix === 'NK-GP' ? `${tpl.prefix}-${padded}` : `${tpl.prefix}-${padded}-NK`;

    const status: DemoDocStatus = i % 17 === 0 ? 'draft' : i % 11 === 0 ? 'quarantine' : tpl.status;

    const issuedParts =
      tpl.kind === 'miv'
        ? {
            done: (i % 4) + 1,
            total: 5,
          }
        : undefined;

    rows.push({
      id: `demo-doc-${i + 1}`,
      code,
      kind: tpl.kind,
      material: mat.text,
      kks: mat.kks,
      unitCode,
      locationCode,
      storageClass: mat.cls,
      dateIso,
      qty,
      issuedParts,
      party,
      lotBatch: `LOT-26-${String((i % 89) + 10).padStart(2, '0')}`,
      status,
    });
  }

  return rows;
}
