import { toPersianDigits } from '@samaan/shared';

const UOM_FA: Readonly<Record<string, string>> = {
  PCS: 'عدد',
  PC: 'عدد',
  EA: 'عدد',
  EACH: 'عدد',
  NO: 'عدد',
  NOS: 'عدد',
  SET: 'دست',
  SETS: 'دست',
  M: 'متر',
  MTR: 'متر',
  METER: 'متر',
  PACK: 'بسته',
  PKT: 'بسته',
  BOX: 'جعبه',
  KG: 'کیلوگرم',
  KGS: 'کیلوگرم',
  L: 'لیتر',
  LTR: 'لیتر',
  ROLL: 'رول',
  DRUM: 'درام',
  PAIR: 'جفت',
  LOT: 'لات',
};

const SYNTHETIC_TEXT_FA: Readonly<Record<string, string>> = {
  // Equipment descriptions
  'Control Solenoid Valve': 'شیر برقی کنترل (سولنوئید)',
  'Armored Control Cable 4x2.5': 'کابل کنترل زرهی ۴×۲٫۵',
  'Armored Control Cable 4x2.5 (Synthetic Replacement)': 'کابل کنترل زرهی ۴×۲٫۵ (جایگزینی آزمایشی)',
  'High-Pressure Turbine Seal Kit (5-Yr Spare)': 'کیت آب‌بند توربین فشار بالا (یدکی ۵ ساله)',
  'High Pressure Turbine Seal Kit (5-Yr Spare)': 'کیت آب‌بند توربین فشار بالا (یدکی ۵ ساله)',
  'Spiral Wound Flange Gasket DN150': 'گسکت فلنج مارپیچی DN150',
  'Spiral Wound Flange Gasket DN100': 'گسکت فلنج مارپیچی DN100',
  'Valve Body DN100': 'بدنه شیر DN100',
  'Check Valve DN80': 'شیر یک‌طرفه DN80',
  'Pressure Transmitter': 'ترنسمیتر فشار',
  'Auxiliary Lube Pump': 'پمپ روغن‌کاری کمکی',
  'Control Valve Assembly': 'مجموعه شیر کنترل',
  'Commissioning Valve Kit (Synthetic)': 'کیت شیرآلات راه‌اندازی (آزمایشی)',
  'Stainless Flange Bolt Set M20x90': 'ست پیچ و مهره فلنج استیل M20×90',
  'Epoxy Preservation Coating Kit (Synthetic)': 'کیت پوشش حفاظتی اپوکسی (آزمایشی)',
  'Silica Gel Desiccant Packs (Synthetic)': 'بسته‌های رطوبت‌گیر سیلیکاژل (آزمایشی)',
  'Calibration Seal Stickers & Zip Ties (Synthetic)':
    'برچسب پلمپ کالیبراسیون و بست کمربندی (آزمایشی)',
  'Unlabeled Steel Mounting Bracket Crate (FQP02/03-03)':
    'صندوق بدون برچسب پایه نصب فولادی (FQP02/03-03)',
  'Initial Synthetic Reconciliation Snapshot': 'تصویر پایه موازنه آزمایشی اولیه',
  'Baseline demo reconciliation': 'موازنه پایه نمایشی اولیه',
  'Cycle Count — Rack A Cable Bay (Synthetic)': 'انبارگردانی دوره‌ای — دهانه کابل قفسه A (آزمایشی)',
  'Cycle Count - Rack A Cable Lots (Synthetic)':
    'انبارگردانی دوره‌ای — لات‌های کابل قفسه A (آزمایشی)',

  // Suppliers, contractors, crews, carriers & haulage
  'MAPNA Turbine Manufacturing': 'توربین‌سازی مپنا (آزمایشی)',
  'MAPNA MD1 Site Supply': 'تأمین کارگاهی مپنا توسعه یک',
  'Synthetic Erection Contractor': 'پیمانکار نصب (آزمایشی)',
  'Synthetic Piping Vendor': 'تأمین‌کننده پایپینگ (آزمایشی)',
  'Synthetic Cable Maker': 'سازنده کابل (آزمایشی)',
  'Synthetic Cable Works': 'کارخانه کابل (آزمایشی)',
  'Synthetic Vendor Alpha': 'تأمین‌کننده آلفا (آزمایشی)',
  'Synthetic Vendor Beta': 'تأمین‌کننده بتا (آزمایشی)',
  'Synthetic Heavy Haul': 'حمل سنگین (آزمایشی)',
  'Synthetic Express': 'حمل سریع (آزمایشی)',
  'Synthetic Freight': 'باربری (آزمایشی)',
  'Synthetic Regional Haulage Co.': 'شرکت حمل منطقه‌ای (آزمایشی)',
  'Synthetic Regional Haulage Co': 'شرکت حمل منطقه‌ای (آزمایشی)',
  'Synthetic Heavy Crane Service': 'خدمات جرثقیل سنگین (آزمایشی)',
  'Site Mechanical Crew': 'تیم مکانیک کارگاه',
  'Mech Crew': 'تیم مکانیک کارگاه',
  'Mech Lead': 'سرپرست مکانیک',
  'Mech Foreman': 'سرکارگر مکانیک',
  'Field Foreman 1': 'سرکارگر سایت ۱',
  'Site Engineer A': 'مهندس سایت الف',
  'Site Engineer B': 'مهندس سایت ب',
  'Site Preservation Lead': 'مسئول حفظ و نگهداری سایت',
  'Contractor Store Rep': 'نماینده انبار پیمانکار',
  'Security Desk 1': 'نگهبانی گیت ۱',
  'QC Inspector Demo': 'بازرس کنترل کیفیت (آزمایشی)',
  'Neka Inspection QC': 'بازرسی کنترل کیفیت نکا',
  'Warehouse QA': 'تضمین کیفیت انبار',
  'Sample Driver A': 'راننده نمونه الف',
  'Sample Driver B': 'راننده نمونه ب',
  'Sample Driver C': 'راننده نمونه ج',
  'Responsible Party': 'طرف مسئول',

  // Ledger moves & document notes/reasons
  'Awaiting OPI inspection': 'در انتظار گشایش و بازرسی (OPI)',
  'OPI passed': 'تأیید سلامت در OPI',
  'Minor outer sheath abrasion': 'ساییدگی جزئی روکش خارجی',
  'Minor outer sheath abrasion on 2m section': 'ساییدگی جزئی روکش خارجی در ۲ متر',
  'Stage 1 partial issue': 'مرحله اول تحویل جزئی',
  'First pull stage': 'مرحله اول کابل‌کشی',
  '5-year strategic spare kit': 'قطعه یدکی راهبردی ۵ ساله',
  'Surplus gasket returned in good condition': 'برگشت مازاد گسکت در وضعیت سالم',
  'Verified at main gate, ready to convert to AN':
    'تأییدشده در گیت اصلی، آماده تبدیل به صورتجلسه ورود',
  '2m quarantined for outer jacket inspection': '۲ متر جهت بازرسی روکش خارجی قرنطینه شد',
  'Custody transferred after OPI': 'تحویل امانی پس از بازرسی OPI انجام شد',
  'Two-stage cable pulling request': 'درخواست دو مرحله‌ای کابل‌کشی',
  'Outer jacket abrasion noted on 2m section during OPI':
    'ساییدگی روکش خارجی ۲ متر کابل در بازرسی OPI مشاهده شد',
  'Quarantined during OPI pending disposition': 'قرنطینه‌شده در OPI در انتظار تعیین‌تکلیف',
  'Routine climate room bay reorganization': 'سامان‌دهی دوره‌ای قفسه اتاق کنترل‌شده (کلین‌روم)',
  'Class D to Class D verified move': 'جابه‌جایی تأییدشده کلاس D به کلاس D',
  'Internal shelf realignment': 'جابه‌جایی داخلی قفسه',
  'Notify insurer within 15-day statutory window': 'اعلام خسارت به بیمه در مهلت قانونی ۱۵ روزه',
  'Synthetic case approaching 15-day insurance notification deadline':
    'پرونده آزمایشی نزدیک به پایان مهلت ۱۵ روزه اعلام به بیمه',
  'Detected during yard visual check': 'مشاهده‌شده در بازرسی چشمی محوطه',
  'Handling Impact': 'ضربه حین جابه‌جایی',
  'Drum Flange Dent': 'فرورفتگی لبه قرقره کابل',
  'Isometric drawing quantity exceeds packing allocation':
    'مقدار نقشه ایزومتریک بیش از تخصیص پکینگ لیست است',
  '4 sets short vs isometric drawing': '۴ دست کسری نسبت به نقشه ایزومتریک',
  'Awaiting packing list verification': 'در انتظار تطبیق با پکینگ لیست',
  'Replacement commitment for damaged armored cable meters':
    'تعهد جایگزینی برای متراژ آسیب‌دیده کابل زرهی',
  'Linked to open re-supply obligation': 'متصل به تعهد باز تأمین مجدد',
  'Replacement commitment issued': 'حواله تعهد جایگزینی صادر شد',
  'Partial deliveries allowed directly into ledger': 'تحویل جزئی مستقیم به دفترکل مجاز است',
  'Ready for supervisor/owner approval to post adjustment':
    'آماده تأیید سرپرست / مالک جهت ثبت تعدیل در دفترکل',
  '1m excess verified on drum end measurement': '۱ متر اضافه در اندازه‌گیری انتهای قرقره تأیید شد',
  'Exceeds PM ceiling — Deputy PM approval required':
    'فراتر از سقف مدیر پروژه — نیازمند تأیید جانشین مدیر پروژه',
  'Local approved vendor': 'تأمین‌کننده محلی مجاز',
  'For monthly yard labeling cycle': 'برای چرخه ماهانه برچسب‌گذاری محوطه',
  'Main trailer transport & offload': 'حمل با تریلی اصلی و تخلیه',
  'Pending finance verification': 'در انتظار بررسی مالی',
  'Operator reversal': 'برگشت جبرانی توسط کاربر',
  'Approved by supervisor': 'تأییدشده توسط سرپرست',

  // Warehouse location level labels (Admin Console)
  'Rack A / Level 1': 'قفسه A / طبقه ۱',
  'Rack B / Level 4': 'قفسه B / طبقه ۴',
  'Rack B4 / Level 2': 'قفسه B4 / طبقه ۲',
  'Main Covered Shed': 'سوله مسقف اصلی',
  'Semi-Covered Shed': 'سوله نیمه‌مسقف',
  'Paint & Chemical Room': 'اتاق رنگ و مواد شیمیایی',
  'Climate Room 1': 'اتاق کنترل‌شده ۱ (کلین‌روم)',
  'North Open Yard': 'محوطه باز شمالی',
};

export function localizeUom(uom: string | null | undefined, lang: 'fa' | 'en'): string {
  if (!uom) return '';
  const trimmed = uom.trim();
  if (!trimmed) return '';
  if (lang === 'en') return trimmed;
  return UOM_FA[trimmed.toUpperCase()] ?? trimmed;
}

export function localizeDemoText(text: string | null | undefined, lang: 'fa' | 'en'): string {
  if (!text) return '';
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (lang === 'en') return trimmed;

  const exact = SYNTHETIC_TEXT_FA[trimmed];
  if (exact) return exact;

  // Dynamic synthetic offline queue item created from SyncCenterDrawer
  if (trimmed.startsWith('Synthetic Offline Item')) {
    const suffix = trimmed
      .replace(/^Synthetic Offline Item(?:\s*\(FQP02\/03-03\))?\s*/i, '')
      .trim();
    return suffix
      ? `قلم آفلاین آزمایشی (FQP02/03-03) ${suffix}`
      : 'قلم آفلاین آزمایشی (FQP02/03-03)';
  }

  return trimmed;
}

export function formatPlateDisplay(plate: string | null | undefined, lang: 'fa' | 'en'): string {
  if (!plate) return '';
  const trimmed = plate.trim();
  if (lang === 'en') return trimmed;
  const m = /^(\d{2})-([A-Za-z])-(\d{3})-IR(\d{2})$/i.exec(trimmed);
  if (!m) return toPersianDigits(trimmed);
  const [, p1 = '', letter = '', p2 = '', region = ''] = m;
  return `ایران ${toPersianDigits(region)} | ${toPersianDigits(p2)} ${letter.toUpperCase()} ${toPersianDigits(p1)}`;
}
