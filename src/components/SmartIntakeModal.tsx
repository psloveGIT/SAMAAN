import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Cpu,
  FileSpreadsheet,
  FileText,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import {
  apiRequest,
  ApiError,
  postTextToFields,
  postVoiceToFields,
  requestSpreadsheetColumnMapping,
} from '../lib/api.ts';
import {
  applyColumnMappingToMatrix,
  extractEquipmentOffline,
  inferSpreadsheetColumnMappingLocally,
  prepareSpreadsheetSample,
  type CellConfidenceLevel,
  type ExtractionEngine,
  type ExtractionRoute,
  type FieldSchemaDescriptor,
  type SmartGeneralHeaderFields,
} from '../shared/smartExtractor.ts';
import { parseSpreadsheetFile } from '../shared/spreadsheetImport.ts';
import type { DetailedEntry } from '../shared/types.ts';
import {
  PACKAGE_TYPE_OPTIONS_EN,
  PACKAGE_TYPE_OPTIONS_FA,
  VEHICLE_MODEL_OPTIONS_EN,
  VEHICLE_MODEL_OPTIONS_FA,
} from '../shared/validation.ts';

export interface GeneralAiExtractionResult {
  header?: SmartGeneralHeaderFields;
  packages?: Array<{
    packageNo?: string;
    packageType?: string;
    itemCount?: number | null;
    itemDescription?: string;
    island?: string;
    system?: string;
    subSystem?: string;
    unit?: string;
    grossWeight?: number | null;
    netWeight?: number | null;
    lengthCm?: number | null;
    widthCm?: number | null;
    heightCm?: number | null;
    confidence?: Record<string, CellConfidenceLevel>;
    warnings?: string[];
  }>;
  transcript?: string;
  warnings?: string[];
  confidenceByField?: Record<string, CellConfidenceLevel>;
  engine?: ExtractionEngine;
  route?: ExtractionRoute;
}

export interface DetailedAiExtractionResult {
  shipmentNo?: string;
  packageNo?: string;
  items?: Array<{
    itemNo?: string;
    generalDescription?: string;
    description?: string;
    size?: string;
    itemCode?: string;
    mtoRef?: string;
    packingQty?: number | null;
    actualQty?: number | null;
    damagedQty?: number | null;
    countingUnit?: string;
    itemCategory?: DetailedEntry['itemCategory'];
    chemicalType?: string;
    productionDate?: string;
    expirationDate?: string;
    notes?: string;
    confidence?: Record<string, CellConfidenceLevel>;
    warnings?: string[];
  }>;
  transcript?: string;
  warnings?: string[];
  confidenceByField?: Record<string, CellConfidenceLevel>;
  engine?: ExtractionEngine;
  route?: ExtractionRoute;
}

interface EditableGeneralRow {
  id: string;
  included: boolean;
  packageNo: string;
  packageType: string;
  itemCount: string;
  itemDescription: string;
  grossWeight: string;
  netWeight: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  confidence: Record<string, CellConfidenceLevel>;
  warnings: string[];
}

interface EditableDetailedRow {
  id: string;
  included: boolean;
  itemNo: string;
  generalDescription: string;
  description: string;
  size: string;
  itemCode: string;
  mtoRef: string;
  packingQty: string;
  actualQty: string;
  damagedQty: string;
  countingUnit: string;
  itemCategory: DetailedEntry['itemCategory'];
  chemicalType: string;
  notes: string;
  confidence: Record<string, CellConfidenceLevel>;
  warnings: string[];
}

interface SmartIntakeModalProps {
  open: boolean;
  target: 'general' | 'detailed';
  onClose: () => void;
  onApplyGeneral?: (result: GeneralAiExtractionResult) => void;
  onApplyDetailed?: (result: DetailedAiExtractionResult, mode: 'fill_first' | 'save_all') => void | Promise<void>;
}

type IntakeTab = 'file' | 'scan' | 'voice';

const MAX_RECORD_SECONDS = 60;

export function selectBestRecorderMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: 'audio/webm', ext: 'webm' };
  }
  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/mp4', ext: 'm4a' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mimeType: 'audio/ogg', ext: 'ogg' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // ignore
    }
  }
  return { mimeType: 'audio/webm', ext: 'webm' };
}

function readFileAsBase64(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function routeLabel(route: ExtractionRoute | undefined, isFa: boolean): string {
  switch (route) {
    case 'spreadsheet_hybrid':
      return isFa ? 'نگاشت هیبریدی اکسل' : 'Hybrid Sheet Map';
    case 'spreadsheet_standard':
      return isFa ? 'جدول استاندارد' : 'Standard Sheet';
    case 'pdf_ocr':
      return 'Mistral OCR';
    case 'pdf_text':
      return isFa ? 'متن PDF' : 'PDF Text';
    case 'vision':
      return 'Mistral Vision';
    case 'voice':
      return isFa ? 'تبدیل گفتار' : 'Voice Audio';
    case 'text':
      return isFa ? 'دستور متنی' : 'Text Command';
    default:
      return isFa ? 'موتور محلی' : 'Local Engine';
  }
}

function toOptionalNumber(raw: string): number | null {
  const clean = String(raw || '').replace(/[,،٬\s]/g, '').trim();
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

export const SmartIntakeModal: React.FC<SmartIntakeModalProps> = ({
  open,
  target,
  onClose,
  onApplyGeneral,
  onApplyDetailed,
}) => {
  const { prefs, notify } = useApp();
  const isFa = prefs.language === 'fa';
  const [tab, setTab] = useState<IntakeTab>('file');
  const [busy, setBusy] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Engine / route / warnings metadata
  const [engineUsed, setEngineUsed] = useState<ExtractionEngine>('local');
  const [routeUsed, setRouteUsed] = useState<ExtractionRoute>('local');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [transcript, setTranscript] = useState('');

  // Editable General state
  const [hasPreview, setHasPreview] = useState(false);
  const [generalHeader, setGeneralHeader] = useState<SmartGeneralHeaderFields>({});
  const [headerConfidence, setHeaderConfidence] = useState<Record<string, CellConfidenceLevel>>({});
  const [generalRows, setGeneralRows] = useState<EditableGeneralRow[]>([]);

  // Editable Detailed state
  const [detailedShipmentNo, setDetailedShipmentNo] = useState('');
  const [detailedPackageNo, setDetailedPackageNo] = useState('');
  const [detailedRows, setDetailedRows] = useState<EditableDetailedRow[]>([]);

  // Multi-sheet Excel support + re-run capability
  const [parsedWorkbook, setParsedWorkbook] = useState<{
    fileName: string;
    sheetNames: string[];
    sheets: Record<string, string[][]>;
    activeSheet: string;
  } | null>(null);
  const lastRunRef = useRef<(() => Promise<void>) | null>(null);

  // Voice Layer A (MediaRecorder) + Layer B (SpeechRecognition + text command)
  const [voiceCommandText, setVoiceCommandText] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [browserListening, setBrowserListening] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  const fieldSchema: FieldSchemaDescriptor[] = useMemo(() => {
    if (target === 'general') {
      return [
        { key: 'packingListNo', labelFa: 'شماره پکینگ لیست', labelEn: 'Packing List No.', type: 'string', required: true },
        { key: 'arrivalDate', labelFa: 'تاریخ ورود', labelEn: 'Arrival Date', type: 'date' },
        { key: 'supplier', labelFa: 'تامین‌کننده', labelEn: 'Supplier', type: 'string', required: true },
        { key: 'dispatchLocation', labelFa: 'محل ارسال', labelEn: 'Dispatch Location', type: 'string', required: true },
        { key: 'releaseNo', labelFa: 'شماره ریلیز', labelEn: 'Release Note No.', type: 'string' },
        { key: 'billOfLadingNo', labelFa: 'شماره بارنامه', labelEn: 'Bill of Lading No.', type: 'string' },
        { key: 'employerEntryMinutesNo', labelFa: 'شماره صورتجلسه ورود کارفرما', labelEn: 'Employer Minutes No.', type: 'integer' },
        { key: 'vehicleModel', labelFa: 'مدل خودرو', labelEn: 'Vehicle Model', type: 'string', options: isFa ? VEHICLE_MODEL_OPTIONS_FA : VEHICLE_MODEL_OPTIONS_EN },
        { key: 'vehicleNo', labelFa: 'پلاک خودرو', labelEn: 'Vehicle Plate', type: 'plate' },
        { key: 'driverName', labelFa: 'نام راننده', labelEn: 'Driver Name', type: 'string' },
        { key: 'weighbridgeWeight', labelFa: 'وزن باسکول', labelEn: 'Weighbridge Weight', type: 'number' },
        { key: 'freightCost', labelFa: 'کرایه حمل', labelEn: 'Freight Cost', type: 'integer' },
        { key: 'island', labelFa: 'جزیره', labelEn: 'Island', type: 'string' },
        { key: 'system', labelFa: 'سیستم', labelEn: 'System', type: 'string' },
        { key: 'subSystem', labelFa: 'ساب‌سیستم', labelEn: 'Sub-System', type: 'string' },
        { key: 'unit', labelFa: 'واحد', labelEn: 'Unit', type: 'string' },
        { key: 'packageNo', labelFa: 'شماره نگله', labelEn: 'Package No.', type: 'string' },
        { key: 'packageType', labelFa: 'نوع بسته‌بندی', labelEn: 'Package Type', type: 'string', options: isFa ? PACKAGE_TYPE_OPTIONS_FA : PACKAGE_TYPE_OPTIONS_EN },
        { key: 'itemCount', labelFa: 'تعداد اقلام نگله', labelEn: 'Item Count', type: 'integer' },
        { key: 'itemDescription', labelFa: 'شرح کالا', labelEn: 'Item Description', type: 'string' },
        { key: 'grossWeight', labelFa: 'وزن ناخالص', labelEn: 'Gross Weight', type: 'number' },
        { key: 'netWeight', labelFa: 'وزن خالص', labelEn: 'Net Weight', type: 'number' },
      ];
    }
    return [
      { key: 'shipmentNo', labelFa: 'شماره پکینگ لیست', labelEn: 'Packing List No.', type: 'string' },
      { key: 'packageNo', labelFa: 'شماره نگله', labelEn: 'Package No.', type: 'string' },
      { key: 'itemNo', labelFa: 'شماره آیتم', labelEn: 'Item No.', type: 'string' },
      { key: 'description', labelFa: 'شرح کالا', labelEn: 'Description', type: 'string', required: true },
      { key: 'generalDescription', labelFa: 'شرح کلی', labelEn: 'General Description', type: 'string' },
      { key: 'itemCode', labelFa: 'کد کالا', labelEn: 'Item Code', type: 'string' },
      { key: 'size', labelFa: 'سایز', labelEn: 'Size', type: 'string' },
      { key: 'packingQty', labelFa: 'مقدار پکینگ', labelEn: 'Packing Qty', type: 'number', required: true },
      { key: 'countingUnit', labelFa: 'واحد شمارش', labelEn: 'Unit', type: 'string', options: ['عدد', 'متر', 'کیلوگرم', 'لیتر', 'ست', 'بسته', 'جعبه', 'رول', 'جفت'] },
    ];
  }, [target, isFa]);

  const clearPreviewState = () => {
    setHasPreview(false);
    setErrorMsg('');
    setWarnings([]);
    setTranscript('');
    setGeneralHeader({});
    setHeaderConfidence({});
    setGeneralRows([]);
    setDetailedShipmentNo('');
    setDetailedPackageNo('');
    setDetailedRows([]);
  };

  useEffect(() => {
    if (!open) {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setRecording(false);
      setBrowserListening(false);
      return;
    }
    clearPreviewState();
    setParsedWorkbook(null);
    setVoiceCommandText('');
    setBusy(false);
    setStatusLabel('');
    lastRunRef.current = null;
  }, [open]);

  const hydrateGeneralPreview = (
    raw: Record<string, unknown>,
    engine: ExtractionEngine,
    route: ExtractionRoute,
  ) => {
    const nested = (raw.header && typeof raw.header === 'object' ? raw.header : {}) as SmartGeneralHeaderFields;
    const flat = raw as unknown as SmartGeneralHeaderFields;
    const mergedHeader: SmartGeneralHeaderFields = {
      packingListNo: nested.packingListNo || flat.packingListNo || '',
      arrivalDate: nested.arrivalDate || flat.arrivalDate || '',
      releaseNo: nested.releaseNo || flat.releaseNo || '',
      releaseDate: nested.releaseDate || flat.releaseDate || '',
      supplier: nested.supplier || flat.supplier || '',
      requester: nested.requester || flat.requester || '',
      dispatchLocation: nested.dispatchLocation || flat.dispatchLocation || '',
      employerEntryMinutesNo: nested.employerEntryMinutesNo || flat.employerEntryMinutesNo || '',
      mapnaEntryMinutesNo: nested.mapnaEntryMinutesNo || flat.mapnaEntryMinutesNo || '',
      billOfLadingNo: nested.billOfLadingNo || flat.billOfLadingNo || '',
      vehicleModel: nested.vehicleModel || flat.vehicleModel || '',
      vehicleNo: nested.vehicleNo || flat.vehicleNo || '',
      weighbridgeWeight: nested.weighbridgeWeight ?? flat.weighbridgeWeight ?? null,
      freightCost: nested.freightCost ?? flat.freightCost ?? null,
      driverName: nested.driverName || flat.driverName || '',
      island: nested.island || flat.island || '',
      system: nested.system || flat.system || '',
      subSystem: nested.subSystem || flat.subSystem || '',
      unit: nested.unit || flat.unit || '',
    };

    const rawPkgs = Array.isArray(raw.packages)
      ? (raw.packages as NonNullable<GeneralAiExtractionResult['packages']>)
      : [];
    const rows: EditableGeneralRow[] = rawPkgs.map((p, idx) => {
      const conf: Record<string, CellConfidenceLevel> = { ...(p.confidence || {}) };
      const rowWarns = Array.isArray(p.warnings) ? [...p.warnings] : [];
      if (!p.packageNo) conf.packageNo = 'low';
      if (!p.itemDescription) conf.itemDescription = 'low';
      if (!p.packageType) conf.packageType = 'low';
      return {
        id: `g-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        included: true,
        packageNo: String(p.packageNo ?? ''),
        packageType: String(p.packageType ?? ''),
        itemCount: p.itemCount !== null && p.itemCount !== undefined ? String(p.itemCount) : '',
        itemDescription: String(p.itemDescription ?? ''),
        grossWeight: p.grossWeight !== null && p.grossWeight !== undefined ? String(p.grossWeight) : '',
        netWeight: p.netWeight !== null && p.netWeight !== undefined ? String(p.netWeight) : '',
        lengthCm: p.lengthCm !== null && p.lengthCm !== undefined ? String(p.lengthCm) : '',
        widthCm: p.widthCm !== null && p.widthCm !== undefined ? String(p.widthCm) : '',
        heightCm: p.heightCm !== null && p.heightCm !== undefined ? String(p.heightCm) : '',
        confidence: conf,
        warnings: rowWarns,
      };
    });

    setGeneralHeader(mergedHeader);
    setHeaderConfidence(
      (raw.confidenceByField as Record<string, CellConfidenceLevel>) || {
        packingListNo: mergedHeader.packingListNo ? 'high' : 'low',
        supplier: mergedHeader.supplier ? 'high' : 'low',
        dispatchLocation: mergedHeader.dispatchLocation ? 'high' : 'medium',
      },
    );
    setGeneralRows(rows);
    setWarnings(Array.isArray(raw.warnings) ? (raw.warnings as string[]) : []);
    if (typeof raw.transcript === 'string' && raw.transcript.trim()) {
      setTranscript(raw.transcript.trim());
    }
    setEngineUsed(engine);
    setRouteUsed(route);
    setHasPreview(true);
  };

  const hydrateDetailedPreview = (
    raw: Record<string, unknown>,
    engine: ExtractionEngine,
    route: ExtractionRoute,
  ) => {
    setDetailedShipmentNo(String(raw.shipmentNo || ''));
    setDetailedPackageNo(String(raw.packageNo || ''));
    const rawItems = Array.isArray(raw.items)
      ? (raw.items as NonNullable<DetailedAiExtractionResult['items']>)
      : [];
    const rows: EditableDetailedRow[] = rawItems.map((it, idx) => {
      const conf: Record<string, CellConfidenceLevel> = { ...(it.confidence || {}) };
      if (!it.description) conf.description = 'low';
      if (it.packingQty === null || it.packingQty === undefined) conf.packingQty = 'low';
      return {
        id: `d-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        included: true,
        itemNo: String(it.itemNo || idx + 1),
        generalDescription: String(it.generalDescription || ''),
        description: String(it.description || ''),
        size: String(it.size || ''),
        itemCode: String(it.itemCode || ''),
        mtoRef: String(it.mtoRef || ''),
        packingQty: it.packingQty !== null && it.packingQty !== undefined ? String(it.packingQty) : '',
        actualQty: it.actualQty !== null && it.actualQty !== undefined ? String(it.actualQty) : '',
        damagedQty: it.damagedQty !== null && it.damagedQty !== undefined ? String(it.damagedQty) : '',
        countingUnit: String(it.countingUnit || 'عدد'),
        itemCategory: it.itemCategory || '',
        chemicalType: String(it.chemicalType || ''),
        notes: String(it.notes || ''),
        confidence: conf,
        warnings: Array.isArray(it.warnings) ? [...it.warnings] : [],
      };
    });

    setDetailedRows(rows);
    setWarnings(Array.isArray(raw.warnings) ? (raw.warnings as string[]) : []);
    if (typeof raw.transcript === 'string' && raw.transcript.trim()) {
      setTranscript(raw.transcript.trim());
    }
    setEngineUsed(engine);
    setRouteUsed(route);
    setHasPreview(true);
  };

  const runHybridSpreadsheetExtraction = async (matrix: string[][], sheetName: string) => {
    setBusy(true);
    setErrorMsg('');
    setStatusLabel(
      isFa
        ? `در حال تحلیل ساختار ستون‌های شیت «${sheetName}» (${matrix.length.toLocaleString('fa-IR')} ردیف)...`
        : `Analyzing column headers for "${sheetName}" (${matrix.length} rows)...`,
    );
    try {
      const sampleMatrix = prepareSpreadsheetSample(matrix, 16, 35);
      let mappingRes: Awaited<ReturnType<typeof requestSpreadsheetColumnMapping>>;
      try {
        mappingRes = await requestSpreadsheetColumnMapping({
          target,
          sampleMatrix,
          sheetName,
          lang: prefs.language,
        });
      } catch {
        mappingRes = {
          columnMapping: inferSpreadsheetColumnMappingLocally(sampleMatrix, target),
          engine: 'local',
          route: 'spreadsheet_hybrid',
        };
      }

      // Deterministically apply confirmed column mapping across 100% of rows
      const applied = applyColumnMappingToMatrix(matrix, mappingRes.columnMapping, target, {
        calendar: prefs.calendar,
        lang: prefs.language,
        engine: mappingRes.engine,
        route: 'spreadsheet_hybrid',
      });

      if (target === 'general') {
        hydrateGeneralPreview(applied as unknown as Record<string, unknown>, mappingRes.engine, 'spreadsheet_hybrid');
      } else {
        hydrateDetailedPreview(applied as unknown as Record<string, unknown>, mappingRes.engine, 'spreadsheet_hybrid');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isFa
            ? 'خطا در تحلیل ساختار فایل اکسل/CSV.'
            : 'Failed to analyze spreadsheet.',
      );
    } finally {
      setBusy(false);
      setStatusLabel('');
    }
  };

  const runDocumentAiRequest = async (payload: {
    mode: 'file' | 'scan' | 'voice';
    mimeType?: string;
    base64Data?: string;
    textData?: string;
  }) => {
    setBusy(true);
    setErrorMsg('');
    setStatusLabel(
      payload.mode === 'scan'
        ? isFa
          ? 'در حال تحلیل تصویر سند با Mistral Vision...'
          : 'Analyzing document image with Mistral Vision...'
        : payload.mimeType === 'application/pdf'
          ? isFa
            ? 'در حال بررسی متن PDF و اجرای OCR هوشمند...'
            : 'Extracting PDF text / running Mistral OCR...'
          : isFa
            ? 'در حال استخراج هوشمند اطلاعات...'
            : 'Extracting structured data...',
    );

    try {
      const res = await apiRequest<{
        result: Record<string, unknown>;
        engine?: ExtractionEngine;
        route?: ExtractionRoute;
      }>('/api/ai/extract-equipment', {
        method: 'POST',
        body: JSON.stringify({
          target,
          lang: prefs.language,
          calendar: prefs.calendar,
          ...payload,
        }),
      });
      const eng: ExtractionEngine = res.engine === 'mistral' ? 'mistral' : 'local';
      const rt: ExtractionRoute = res.route || (eng === 'mistral' ? 'text' : 'local');
      if (target === 'general') {
        hydrateGeneralPreview(res.result || {}, eng, rt);
      } else {
        hydrateDetailedPreview(res.result || {}, eng, rt);
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 413 || err.status === 415 || err.status === 400)) {
        setErrorMsg(err.message);
      } else {
        const offline = extractEquipmentOffline({
          target,
          mode: payload.mode,
          textData: payload.textData,
          base64Data: payload.base64Data,
          mimeType: payload.mimeType,
          calendar: prefs.calendar,
        });
        const warnMsg =
          err instanceof Error
            ? err.message
            : isFa
              ? 'ارتباط با سرور هوش مصنوعی برقرار نشد؛ استخراج با موتور محلی انجام شد.'
              : 'AI server unavailable; used local deterministic extractor.';
        const merged = {
          ...(offline as unknown as Record<string, unknown>),
          warnings: [warnMsg, ...((offline.warnings as string[]) || [])],
        };
        if (target === 'general') {
          hydrateGeneralPreview(merged, 'local', 'local');
        } else {
          hydrateDetailedPreview(merged, 'local', 'local');
        }
      }
    } finally {
      setBusy(false);
      setStatusLabel('');
    }
  };

  const handleDocumentFileSelected = async (file: File | undefined, sourceMode: 'file' | 'scan') => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg(
        isFa ? 'حجم فایل نباید بیشتر از ۱۵ مگابایت باشد.' : 'File size must not exceed 15 MB.',
      );
      return;
    }
    setErrorMsg('');
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv') || lower.endsWith('.tsv')) {
      setBusy(true);
      setStatusLabel(isFa ? 'در حال خواندن فایل جدولی...' : 'Reading spreadsheet file...');
      try {
        const parsed = await parseSpreadsheetFile(file);
        const activeSheet = parsed.defaultSheet || parsed.sheetNames[0] || 'Sheet1';
        const matrix = parsed.sheets[activeSheet] || [];
        if (matrix.length < 2) {
          setErrorMsg(isFa ? 'شیت انتخاب‌شده داده کافی ندارد.' : 'Selected sheet has no data rows.');
          setBusy(false);
          return;
        }
        setParsedWorkbook({
          fileName: file.name,
          sheetNames: parsed.sheetNames,
          sheets: parsed.sheets,
          activeSheet,
        });
        const runFn = () => runHybridSpreadsheetExtraction(matrix, activeSheet);
        lastRunRef.current = runFn;
        await runFn();
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isFa
              ? 'خطا در خواندن فایل اکسل یا CSV.'
              : 'Failed to read spreadsheet file.',
        );
        setBusy(false);
      }
      return;
    }

    setParsedWorkbook(null);
    if (lower.endsWith('.txt')) {
      const textData = await file.text();
      const runFn = () => runDocumentAiRequest({ mode: sourceMode, mimeType: 'text/plain', textData });
      lastRunRef.current = runFn;
      await runFn();
      return;
    }

    const base64Data = await readFileAsBase64(file);
    const mimeType =
      file.type ||
      (lower.endsWith('.pdf')
        ? 'application/pdf'
        : lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg');
    const runFn = () => runDocumentAiRequest({ mode: sourceMode, mimeType, base64Data });
    lastRunRef.current = runFn;
    await runFn();
  };

  const applyVoiceFieldsToPreview = (res: Awaited<ReturnType<typeof postTextToFields>>) => {
    setTranscript(res.transcript || voiceCommandText);
    setWarnings(res.warnings || []);
    setEngineUsed(res.engine);
    setRouteUsed(res.route);

    if (target === 'general') {
      const f = res.fields || {};
      const hdr: SmartGeneralHeaderFields = {
        ...generalHeader,
        ...(f.packingListNo !== undefined ? { packingListNo: String(f.packingListNo) } : {}),
        ...(f.arrivalDate !== undefined ? { arrivalDate: String(f.arrivalDate) } : {}),
        ...(f.supplier !== undefined ? { supplier: String(f.supplier) } : {}),
        ...(f.dispatchLocation !== undefined ? { dispatchLocation: String(f.dispatchLocation) } : {}),
        ...(f.releaseNo !== undefined ? { releaseNo: String(f.releaseNo) } : {}),
        ...(f.billOfLadingNo !== undefined ? { billOfLadingNo: String(f.billOfLadingNo) } : {}),
        ...(f.employerEntryMinutesNo !== undefined ? { employerEntryMinutesNo: String(f.employerEntryMinutesNo) } : {}),
        ...(f.vehicleModel !== undefined ? { vehicleModel: String(f.vehicleModel) } : {}),
        ...(f.vehicleNo !== undefined ? { vehicleNo: String(f.vehicleNo) } : {}),
        ...(f.driverName !== undefined ? { driverName: String(f.driverName) } : {}),
        ...(f.weighbridgeWeight !== undefined ? { weighbridgeWeight: Number(f.weighbridgeWeight) } : {}),
        ...(f.freightCost !== undefined ? { freightCost: Number(f.freightCost) } : {}),
        ...(f.island !== undefined ? { island: String(f.island) } : {}),
        ...(f.system !== undefined ? { system: String(f.system) } : {}),
        ...(f.subSystem !== undefined ? { subSystem: String(f.subSystem) } : {}),
        ...(f.unit !== undefined ? { unit: String(f.unit) } : {}),
      };
      setGeneralHeader(hdr);
      setHeaderConfidence((prev) => ({ ...prev, ...(res.fieldConfidence || {}) }));

      const hasPkgField =
        f.packageNo !== undefined ||
        f.packageType !== undefined ||
        f.itemCount !== undefined ||
        f.itemDescription !== undefined ||
        f.grossWeight !== undefined ||
        f.netWeight !== undefined;

      if (hasPkgField || generalRows.length === 0) {
        const baseRow: EditableGeneralRow = generalRows[0] || {
          id: `vg-${Date.now()}`,
          included: true,
          packageNo: '1',
          packageType: '',
          itemCount: '1',
          itemDescription: '',
          grossWeight: '',
          netWeight: '',
          lengthCm: '',
          widthCm: '',
          heightCm: '',
          confidence: {},
          warnings: [],
        };
        const updatedRow: EditableGeneralRow = {
          ...baseRow,
          packageNo: f.packageNo !== undefined ? String(f.packageNo) : baseRow.packageNo,
          packageType: f.packageType !== undefined ? String(f.packageType) : baseRow.packageType,
          itemCount: f.itemCount !== undefined ? String(f.itemCount) : baseRow.itemCount,
          itemDescription: f.itemDescription !== undefined ? String(f.itemDescription) : baseRow.itemDescription,
          grossWeight: f.grossWeight !== undefined ? String(f.grossWeight) : baseRow.grossWeight,
          netWeight: f.netWeight !== undefined ? String(f.netWeight) : baseRow.netWeight,
          confidence: { ...baseRow.confidence, ...(res.fieldConfidence || {}) },
        };
        setGeneralRows((prev) => (prev.length > 0 ? [updatedRow, ...prev.slice(1)] : [updatedRow]));
      }
      setHasPreview(true);
    } else {
      const f = res.fields || {};
      if (f.shipmentNo !== undefined) setDetailedShipmentNo(String(f.shipmentNo));
      if (f.packageNo !== undefined) setDetailedPackageNo(String(f.packageNo));
      const baseRow: EditableDetailedRow = detailedRows[0] || {
        id: `vd-${Date.now()}`,
        included: true,
        itemNo: '1',
        generalDescription: '',
        description: '',
        size: '',
        itemCode: '',
        mtoRef: '',
        packingQty: '',
        actualQty: '',
        damagedQty: '',
        countingUnit: 'عدد',
        itemCategory: '',
        chemicalType: '',
        notes: '',
        confidence: {},
        warnings: [],
      };
      const updatedRow: EditableDetailedRow = {
        ...baseRow,
        itemNo: f.itemNo !== undefined ? String(f.itemNo) : baseRow.itemNo,
        description: f.description !== undefined ? String(f.description) : baseRow.description,
        generalDescription: f.generalDescription !== undefined ? String(f.generalDescription) : baseRow.generalDescription,
        itemCode: f.itemCode !== undefined ? String(f.itemCode) : baseRow.itemCode,
        size: f.size !== undefined ? String(f.size) : baseRow.size,
        packingQty: f.packingQty !== undefined ? String(f.packingQty) : baseRow.packingQty,
        countingUnit: f.countingUnit !== undefined ? String(f.countingUnit) : baseRow.countingUnit,
        confidence: { ...baseRow.confidence, ...(res.fieldConfidence || {}) },
      };
      setDetailedRows((prev) => (prev.length > 0 ? [updatedRow, ...prev.slice(1)] : [updatedRow]));
      setHasPreview(true);
    }
  };

  const handleAnalyzeTextCommand = async () => {
    const trimmed = voiceCommandText.trim();
    if (!trimmed) {
      setErrorMsg(isFa ? 'لطفاً ابتدا دستور متنی یا صوتی را وارد کنید.' : 'Please enter a command first.');
      return;
    }
    const runFn = async () => {
      setBusy(true);
      setErrorMsg('');
      setStatusLabel(isFa ? 'در حال نگاشت دستور فارسی به فیلدهای فرم...' : 'Mapping command to form fields...');
      try {
        const res = await postTextToFields({
          text: trimmed,
          target,
          fieldSchema,
          lang: prefs.language,
          calendar: prefs.calendar,
        });
        applyVoiceFieldsToPreview(res);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : isFa ? 'خطا در تحلیل دستور متنی.' : 'Failed to parse command.');
      } finally {
        setBusy(false);
        setStatusLabel('');
      }
    };
    lastRunRef.current = runFn;
    await runFn();
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setRecording(false);
  };

  const startVoiceRecording = async () => {
    setErrorMsg('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg(
        isFa
          ? 'مرورگر امکان دسترسی به میکروفن را ندارد. می‌توانید از کادر دستور متنی (لایه دوم) استفاده کنید.'
          : 'Microphone access is unavailable in this browser. Use the Layer B text command box instead.',
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const best = selectBestRecorderMime();
      const recorder = MediaRecorder.isTypeSupported(best.mimeType)
        ? new MediaRecorder(stream, { mimeType: best.mimeType })
        : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const effectiveMime = recorder.mimeType || best.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: effectiveMime });
        if (blob.size < 400) {
          setErrorMsg(isFa ? 'صدایی ضبط نشد. لطفاً دوباره تلاش کنید.' : 'No audio captured. Please retry.');
          return;
        }
        const audioBase64 = await readFileAsBase64(blob);
        const runFn = async () => {
          setBusy(true);
          setErrorMsg('');
          setStatusLabel(isFa ? 'در حال تبدیل گفتار به متن و استخراج فیلدها...' : 'Transcribing speech & extracting fields...');
          try {
            const res = await postVoiceToFields({
              audioBase64,
              mimeType: effectiveMime,
              filename: `recording.${best.ext}`,
              target,
              fieldSchema,
              lang: prefs.language,
              calendar: prefs.calendar,
              fallbackTranscript: voiceCommandText.trim() || undefined,
            });
            if (res.transcript) setVoiceCommandText(res.transcript);
            applyVoiceFieldsToPreview(res);
          } catch (err) {
            setErrorMsg(
              err instanceof Error
                ? err.message
                : isFa
                  ? 'خطا در تبدیل فایل صوتی.'
                  : 'Failed to transcribe audio.',
            );
          } finally {
            setBusy(false);
            setStatusLabel('');
          }
        };
        lastRunRef.current = runFn;
        await runFn();
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORD_SECONDS) {
            stopRecording();
          }
          return next;
        });
      }, 1000);
    } catch {
      setErrorMsg(
        isFa
          ? 'مجوز میکروفن صادر نشد. لطفاً دسترسی میکروفن را فعال کنید یا از کادر دستور متنی استفاده نمایید.'
          : 'Microphone permission was denied. Enable microphone access or use the text command box.',
      );
    }
  };

  const toggleBrowserDictation = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setErrorMsg(
        isFa
          ? 'دیکته مستقیم مرورگر در این دستگاه پشتیبانی نمی‌شود؛ از دکمه ضبط صوت (لایه اول) یا تایپ دستور استفاده کنید.'
          : 'Browser SpeechRecognition is unavailable on this device; use Layer A audio recording or text command.',
      );
      return;
    }
    if (browserListening) {
      recognitionRef.current?.stop();
      setBrowserListening(false);
      return;
    }
    setErrorMsg('');
    const rec = new SR();
    rec.lang = isFa ? 'fa-IR' : 'en-US';
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const parts: string[] = [];
      for (let i = 0; i < ev.results.length; i += 1) {
        parts.push(ev.results[i][0]?.transcript || '');
      }
      const heard = parts.join(' ').trim();
      if (heard) {
        setVoiceCommandText((prev) => (prev ? `${prev} ${heard}` : heard));
      }
    };
    rec.onerror = () => setBrowserListening(false);
    rec.onend = () => setBrowserListening(false);
    recognitionRef.current = rec;
    setBrowserListening(true);
    rec.start();
  };

  const handleConfirmApply = async (detailedApplyMode: 'fill_first' | 'save_all' = 'save_all') => {
    if (target === 'general' && onApplyGeneral) {
      const selectedPkgs = generalRows.filter((r) => r.included);
      onApplyGeneral({
        header: generalHeader,
        packages: selectedPkgs.map((r) => ({
          packageNo: r.packageNo.trim(),
          packageType: r.packageType.trim(),
          itemCount: toOptionalNumber(r.itemCount),
          itemDescription: r.itemDescription.trim(),
          grossWeight: toOptionalNumber(r.grossWeight),
          netWeight: toOptionalNumber(r.netWeight),
          lengthCm: toOptionalNumber(r.lengthCm),
          widthCm: toOptionalNumber(r.widthCm),
          heightCm: toOptionalNumber(r.heightCm),
        })),
        transcript,
        warnings,
        engine: engineUsed,
        route: routeUsed,
      });
      notify(
        'success',
        isFa
          ? `${selectedPkgs.length.toLocaleString('fa-IR')} ردیف با موفقیت به فرم منتقل شد.`
          : `Applied ${selectedPkgs.length} package rows to the form.`,
      );
      onClose();
      return;
    }

    if (target === 'detailed' && onApplyDetailed) {
      const selectedItems = detailedRows.filter((r) => r.included);
      await onApplyDetailed(
        {
          shipmentNo: detailedShipmentNo.trim(),
          packageNo: detailedPackageNo.trim(),
          items: selectedItems.map((r) => ({
            itemNo: r.itemNo.trim(),
            generalDescription: r.generalDescription.trim(),
            description: r.description.trim(),
            size: r.size.trim(),
            itemCode: r.itemCode.trim(),
            mtoRef: r.mtoRef.trim(),
            packingQty: toOptionalNumber(r.packingQty),
            actualQty: toOptionalNumber(r.actualQty),
            damagedQty: toOptionalNumber(r.damagedQty),
            countingUnit: r.countingUnit.trim() || 'عدد',
            itemCategory: r.itemCategory,
            chemicalType: r.chemicalType.trim(),
            notes: r.notes.trim(),
          })),
          transcript,
          warnings,
          engine: engineUsed,
          route: routeUsed,
        },
        detailedApplyMode,
      );
      onClose();
    }
  };

  if (!open) return null;

  const selectedCount =
    target === 'general'
      ? generalRows.filter((r) => r.included).length
      : detailedRows.filter((r) => r.included).length;

  const cellHighlightClass = (level?: CellConfidenceLevel, emptyRequired?: boolean) => {
    if (emptyRequired || level === 'low') {
      return 'border-amber-500/80 bg-amber-500/10 focus:border-amber-500';
    }
    if (level === 'medium') {
      return 'border-amber-400/50 bg-amber-500/5 focus:border-[var(--accent-primary)]';
    }
    return 'border-[var(--border-subtle)] bg-[var(--bg-surface)] focus:border-[var(--accent-primary)]';
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/55 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      data-testid="smart-intake-modal"
    >
      <div className="w-full max-w-6xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold">
                {isFa ? 'ورود هوشمند اسناد، پکینگ لیست و فرمان صوتی' : 'Smart Document, Packing List & Voice Intake'}
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                {target === 'general'
                  ? isFa
                    ? 'استخراج خودکار فایل‌های اکسل/CSV، PDF (متنی و اسکن‌شده)، عکس و صدای فارسی همراه با جدول ویرایش پیش از ثبت'
                    : 'Extract Excel/CSV, text/scanned PDF, photos & Persian voice with editable validation table before applying'
                  : isFa
                    ? 'استخراج اقلام جزئیات تجهیز از فایل، اسکن سند یا فرمان صوتی با بررسی و ویرایش کامل پیش از ثبت'
                    : 'Extract detailed equipment rows from files, scans, or voice with full inline preview & validation'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
            aria-label={isFa ? 'بستن' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('file')}
            data-testid="smart-tab-file"
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === 'file'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--accent-soft)]/50'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{isFa ? 'فایل اکسل / CSV / PDF' : 'Excel / CSV / PDF'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('scan')}
            data-testid="smart-tab-scan"
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === 'scan'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--accent-soft)]/50'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>{isFa ? 'عکس / اسکن سند (Vision)' : 'Photo / Scan (Vision)'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('voice')}
            data-testid="smart-tab-voice"
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === 'voice'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--accent-soft)]/50'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Mic className="w-4 h-4" />
            <span>{isFa ? 'فرمان صوتی و متنی فارسی' : 'Persian Voice & Text'}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Input Panel per Tab */}
          {tab === 'file' && (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-5 text-center space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center mx-auto">
                <Upload className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-semibold">
                  {isFa
                    ? 'فایل پکینگ لیست تامین‌کننده را انتخاب کنید (هر ساختار ستونی دلخواه)'
                    : 'Upload any supplier packing list file (arbitrary column headers supported)'}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {isFa
                    ? 'فرمت‌های مجاز: XLSX، XLS، CSV، PDF (متنی یا اسکن‌شده با OCR) و TXT — حداکثر ۱۵ مگابایت'
                    : 'Supported: XLSX, XLS, CSV, PDF (text or scanned via OCR), TXT — max 15 MB'}
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.pdf,.txt"
                data-testid="smart-file-input"
                onChange={(e) => {
                  void handleDocumentFileSelected(e.target.files?.[0], 'file');
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <FileText className="w-4 h-4" />
                <span>{isFa ? 'انتخاب فایل پکینگ لیست' : 'Choose Packing List File'}</span>
              </button>

              {parsedWorkbook && parsedWorkbook.sheetNames.length > 1 && (
                <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-xs">
                  <span className="text-[var(--text-secondary)]">
                    {isFa ? 'شیت فعال:' : 'Active Sheet:'}
                  </span>
                  {parsedWorkbook.sheetNames.map((sn) => (
                    <button
                      key={sn}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setParsedWorkbook((prev) => (prev ? { ...prev, activeSheet: sn } : prev));
                        const mat = parsedWorkbook.sheets[sn] || [];
                        const runFn = () => runHybridSpreadsheetExtraction(mat, sn);
                        lastRunRef.current = runFn;
                        void runFn();
                      }}
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                        parsedWorkbook.activeSheet === sn
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {sn}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'scan' && (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-5 text-center space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center mx-auto">
                <Camera className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-semibold">
                  {isFa
                    ? 'تصویر پکینگ لیست، بارنامه یا برچسب نگله را بارگذاری یا با دوربین ثبت کنید'
                    : 'Upload or capture a photo of the packing list, waybill, or crate label'}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {isFa
                    ? 'تصاویر PNG، JPG و WEBP با مدل بینایی Mistral Vision تحلیل می‌شوند (PDF اسکن‌شده از تب فایل با OCR تحلیل می‌شود).'
                    : 'PNG, JPG, WEBP images are analyzed by Mistral Vision (scanned PDFs route via OCR from the File tab).'}
                </p>
              </div>
              <input
                ref={scanInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                capture="environment"
                data-testid="smart-scan-input"
                onChange={(e) => {
                  void handleDocumentFileSelected(e.target.files?.[0], 'scan');
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => scanInputRef.current?.click()}
                className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                <span>{isFa ? 'انتخاب تصویر یا دوربین' : 'Choose Image / Camera'}</span>
              </button>
            </div>
          )}

          {tab === 'voice' && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold">
                    {isFa ? 'ورود صوتی و متنی دولایه فارسی (سازگار با موبایل، آیفون و دسکتاپ)' : 'Dual-Layer Persian Voice & Text Command'}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {isFa
                      ? 'لایه ۱: ضبط صدای مستقیم (حداکثر ۶۰ ثانیه) با تبدیل گفتار سرور | لایه ۲: دیکته سریع مرورگر یا تایپ دستور طبیعی فارسی'
                      : 'Layer A: Cross-device audio recording (max 60s) | Layer B: Quick browser dictation or natural-language command'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {!recording ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={startVoiceRecording}
                      data-testid="smart-voice-record-btn"
                      className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Mic className="w-4 h-4" />
                      <span>{isFa ? 'ضبط صدا (لایه ۱)' : 'Record Audio (Layer A)'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecording}
                      data-testid="smart-voice-stop-btn"
                      className="h-9 px-3.5 rounded-lg bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-2 animate-pulse"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span className="tabular-nums">
                        {isFa ? 'توقف ضبط' : 'Stop'} ({formatTimer(recordSeconds)} / 01:00)
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busy || recording}
                    onClick={toggleBrowserDictation}
                    className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                      browserListening
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-600'
                        : 'border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>{browserListening ? (isFa ? 'در حال شنیدن...' : 'Listening...') : (isFa ? 'دیکته مرورگر' : 'Dictate')}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  rows={2}
                  value={voiceCommandText}
                  onChange={(e) => setVoiceCommandText(e.target.value)}
                  data-testid="smart-voice-textarea"
                  placeholder={
                    isFa
                      ? 'دستور متنی یا صوتی به فرم... مثال: شماره پکینگ PL-4020 تامین‌کننده زیمنس محل ارسال تهران خودرو 60 ایران 985 ع 14 نگله 1 نوع بسته‌بندی صندوق چوبی تعداد اقلام 5 شرح کالا شیر کنترلی وزن ناخالص 420'
                      : 'Type or dictate command... e.g., Packing list PL-4020 supplier Siemens origin Tehran package 1 wooden box 5 items control valve gross weight 420'
                  }
                  className="flex-1 px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs leading-relaxed focus:outline-none focus:border-[var(--accent-primary)]"
                />
                <button
                  type="button"
                  disabled={busy || !voiceCommandText.trim()}
                  onClick={handleAnalyzeTextCommand}
                  data-testid="smart-voice-parse-btn"
                  className="sm:w-36 h-10 sm:h-auto px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{isFa ? 'تحلیل دستور' : 'Parse Command'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Busy Indicator */}
          {busy && (
            <div className="p-4 rounded-xl border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)]/50 flex items-center gap-3 text-xs font-medium text-[var(--accent-primary)]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{statusLabel || (isFa ? 'در حال پردازش...' : 'Processing...')}</span>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-3.5 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-bg)] text-xs text-[var(--status-danger)] flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              {lastRunRef.current && (
                <button
                  type="button"
                  onClick={() => void lastRunRef.current?.()}
                  className="px-2.5 py-1 rounded-md border border-current text-[11px] font-semibold shrink-0"
                >
                  {isFa ? 'تلاش مجدد' : 'Retry'}
                </button>
              )}
            </div>
          )}

          {/* MANDATORY EDITABLE RTL PREVIEW & VALIDATION TABLE */}
          {hasPreview && (
            <div
              className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-4 space-y-4"
              data-testid="smart-intake-preview"
            >
              {/* Preview Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="smart-intake-engine-badge"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold border ${
                      engineUsed === 'mistral'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
                    }`}
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    <span>{engineUsed === 'mistral' ? 'Mistral AI' : isFa ? 'موتور محلی' : 'Local Engine'}</span>
                  </span>
                  <span className="inline-flex items-center px-2 py-1 rounded-md text-[11px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    {routeLabel(routeUsed, isFa)}
                  </span>
                  <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                    {target === 'general'
                      ? isFa
                        ? `${selectedCount.toLocaleString('fa-IR')} از ${generalRows.length.toLocaleString('fa-IR')} نگله انتخاب‌شده`
                        : `${selectedCount} of ${generalRows.length} packages selected`
                      : isFa
                        ? `${selectedCount.toLocaleString('fa-IR')} از ${detailedRows.length.toLocaleString('fa-IR')} قلم انتخاب‌شده`
                        : `${selectedCount} of ${detailedRows.length} items selected`}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {lastRunRef.current && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void lastRunRef.current?.()}
                      data-testid="smart-intake-rerun"
                      className="h-8 px-2.5 rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{isFa ? 'تحلیل مجدد' : 'Re-run'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearPreviewState}
                    className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{isFa ? 'پاک‌سازی' : 'Reset'}</span>
                  </button>
                </div>
              </div>

              {/* Transcript Callout */}
              {transcript && (
                <div
                  data-testid="smart-intake-transcript"
                  className="p-3 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)]/40 text-xs space-y-1"
                >
                  <div className="text-[11px] font-bold text-[var(--accent-primary)]">
                    {isFa ? 'متن تشخیص‌داده‌شده (Transcript):' : 'Recognized Transcript:'}
                  </div>
                  <p className="text-[var(--text-primary)] leading-relaxed">{transcript}</p>
                </div>
              )}

              {/* Warnings */}
              {warnings.length > 0 && (
                <div className="p-3 rounded-lg border border-amber-500/50 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-[11px]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{isFa ? 'نکات نیازمند بازبینی پیش از اعمال:' : 'Validation Notes Before Applying:'}</span>
                  </div>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                    {warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* GENERAL PREVIEW */}
              {target === 'general' && (
                <div className="space-y-4">
                  {/* Editable General Header Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isFa ? 'شماره پکینگ لیست' : 'Packing List No.'}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={generalHeader.packingListNo || ''}
                        onChange={(e) => setGeneralHeader((h) => ({ ...h, packingListNo: e.target.value }))}
                        className={`w-full h-8 px-2.5 rounded-lg border text-xs tabular-nums ${cellHighlightClass(headerConfidence.packingListNo, !generalHeader.packingListNo)}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isFa ? 'تامین‌کننده' : 'Supplier'}
                      </label>
                      <input
                        type="text"
                        value={generalHeader.supplier || ''}
                        onChange={(e) => setGeneralHeader((h) => ({ ...h, supplier: e.target.value }))}
                        className={`w-full h-8 px-2.5 rounded-lg border text-xs ${cellHighlightClass(headerConfidence.supplier, !generalHeader.supplier)}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isFa ? 'محل ارسال' : 'Dispatch Location'}
                      </label>
                      <input
                        type="text"
                        value={generalHeader.dispatchLocation || ''}
                        onChange={(e) => setGeneralHeader((h) => ({ ...h, dispatchLocation: e.target.value }))}
                        className={`w-full h-8 px-2.5 rounded-lg border text-xs ${cellHighlightClass(headerConfidence.dispatchLocation)}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isFa ? 'پلاک خودرو / راننده' : 'Vehicle Plate'}
                      </label>
                      <input
                        type="text"
                        value={generalHeader.vehicleNo || ''}
                        onChange={(e) => setGeneralHeader((h) => ({ ...h, vehicleNo: e.target.value }))}
                        placeholder={generalHeader.driverName || ''}
                        className={`w-full h-8 px-2.5 rounded-lg border text-xs ${cellHighlightClass(headerConfidence.vehicleNo)}`}
                      />
                    </div>
                  </div>

                  {/* Editable Packages Table */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">
                        {isFa ? 'جدول پیش‌نمایش و ویرایش نگله‌ها' : 'Editable Packages Validation Table'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setGeneralRows((prev) => [
                            ...prev,
                            {
                              id: `g-add-${Date.now()}`,
                              included: true,
                              packageNo: String(prev.length + 1),
                              packageType: isFa ? 'صندوق چوبی' : 'Wooden Box',
                              itemCount: '1',
                              itemDescription: '',
                              grossWeight: '',
                              netWeight: '',
                              lengthCm: '',
                              widthCm: '',
                              heightCm: '',
                              confidence: { itemDescription: 'low' },
                              warnings: [],
                            },
                          ])
                        }
                        className="h-7 px-2.5 rounded-md border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{isFa ? 'افزودن ردیف' : 'Add Row'}</span>
                      </button>
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] max-h-[340px]">
                      <table className="w-full text-xs border-collapse min-w-[780px]">
                        <thead className="bg-[var(--bg-subtle)] sticky top-0 z-10 text-[11px] text-[var(--text-secondary)]">
                          <tr>
                            <th className="p-2 w-9 text-center">
                              <input
                                type="checkbox"
                                checked={generalRows.length > 0 && selectedCount === generalRows.length}
                                onChange={(e) =>
                                  setGeneralRows((prev) => prev.map((r) => ({ ...r, included: e.target.checked })))
                                }
                              />
                            </th>
                            <th className="p-2 text-start w-24">{isFa ? 'شماره نگله' : 'Pkg No.'}</th>
                            <th className="p-2 text-start w-32">{isFa ? 'نوع بسته‌بندی' : 'Type'}</th>
                            <th className="p-2 text-start w-20">{isFa ? 'تعداد اقلام' : 'Items'}</th>
                            <th className="p-2 text-start">{isFa ? 'شرح کالا' : 'Description'}</th>
                            <th className="p-2 text-start w-24">{isFa ? 'ناخالص (kg)' : 'Gross'}</th>
                            <th className="p-2 text-start w-24">{isFa ? 'خالص (kg)' : 'Net'}</th>
                            <th className="p-2 text-center w-16">{isFa ? 'وضعیت' : 'Status'}</th>
                            <th className="p-2 w-9" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {generalRows.map((row) => (
                            <tr
                              key={row.id}
                              className={row.included ? '' : 'opacity-45 bg-[var(--bg-subtle)]/40'}
                            >
                              <td className="p-1.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={row.included}
                                  onChange={(e) =>
                                    setGeneralRows((prev) =>
                                      prev.map((r) => (r.id === row.id ? { ...r, included: e.target.checked } : r)),
                                    )
                                  }
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  dir="ltr"
                                  value={row.packageNo}
                                  onChange={(e) =>
                                    setGeneralRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? { ...r, packageNo: e.target.value, confidence: { ...r.confidence, packageNo: 'high' } }
                                          : r,
                                      ),
                                    )
                                  }
                                  className={`w-full h-7 px-2 rounded border text-xs tabular-nums ${cellHighlightClass(row.confidence.packageNo, !row.packageNo)}`}
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  value={row.packageType}
                                  onChange={(e) =>
                                    setGeneralRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? { ...r, packageType: e.target.value, confidence: { ...r.confidence, packageType: 'high' } }
                                          : r,
                                      ),
                                    )
                                  }
                                  className={`w-full h-7 px-2 rounded border text-xs ${cellHighlightClass(row.confidence.packageType, !row.packageType)}`}
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  dir="ltr"
                                  value={row.itemCount}
                                  onChange={(e) =>
                                    setGeneralRows((prev) =>
                                      prev.map((r) => (r.id === row.id ? { ...r, itemCount: e.target.value } : r)),
                                    )
                                  }
                                  className={`w-full h-7 px-2 rounded border text-xs tabular-nums ${cellHighlightClass(row.confidence.itemCount)}`}
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  value={row.itemDescription}
                                  onChange={(e) =>
                                    setGeneralRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? { ...r, itemDescription: e.target.value, confidence: { ...r.confidence, itemDescription: 'high' } }
                                          : r,
                                      ),
                                    )
                                  }
                                  className={`w-full h-7 px-2 rounded border text-xs ${cellHighlightClass(row.confidence.itemDescription, !row.itemDescription)}`}
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  dir="ltr"
                                  value={row.grossWeight}
                                  onChange={(e) =>
                                    setGeneralRows((prev) =>
                                      prev.map((r) => (r.id === row.id ? { ...r, grossWeight: e.target.value } : r)),
                                    )
                                  }
                                  className={`w-full h-7 px-2 rounded border text-xs tabular-nums ${cellHighlightClass(row.confidence.grossWeight)}`}
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  dir="ltr"
                                  value={row.netWeight}
                                  onChange={(e) =>
                                    setGeneralRows((prev) =>
                                      prev.map((r) => (r.id === row.id ? { ...r, netWeight: e.target.value } : r)),
                                    )
                                  }
                                  className={`w-full h-7 px-2 rounded border text-xs tabular-nums ${cellHighlightClass(row.confidence.netWeight)}`}
                                />
                              </td>
                              <td className="p-1.5 text-center">
                                {row.warnings.length > 0 || !row.itemDescription || !row.packageType ? (
                                  <span
                                    title={row.warnings.join(' | ') || (isFa ? 'نیازمند تکمیل فیلد' : 'Needs review')}
                                    className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-amber-500/15 text-amber-600"
                                  >
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-emerald-500/15 text-emerald-600">
                                    <Check className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </td>
                              <td className="p-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => setGeneralRows((prev) => prev.filter((r) => r.id !== row.id))}
                                  className="p-1 text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                                  title={isFa ? 'حذف ردیف' : 'Delete row'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* DETAILED PREVIEW */}
              {target === 'detailed' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isFa ? 'شماره پکینگ لیست' : 'Packing List / Shipment No.'}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={detailedShipmentNo}
                        onChange={(e) => setDetailedShipmentNo(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isFa ? 'شماره نگله' : 'Package No.'}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={detailedPackageNo}
                        onChange={(e) => setDetailedPackageNo(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] max-h-[340px]">
                    <table className="w-full text-xs border-collapse min-w-[760px]">
                      <thead className="bg-[var(--bg-subtle)] sticky top-0 z-10 text-[11px] text-[var(--text-secondary)]">
                        <tr>
                          <th className="p-2 w-9 text-center">
                            <input
                              type="checkbox"
                              checked={detailedRows.length > 0 && selectedCount === detailedRows.length}
                              onChange={(e) =>
                                setDetailedRows((prev) => prev.map((r) => ({ ...r, included: e.target.checked })))
                              }
                            />
                          </th>
                          <th className="p-2 text-start w-16">{isFa ? 'آیتم' : 'Item'}</th>
                          <th className="p-2 text-start">{isFa ? 'شرح کالا' : 'Description'}</th>
                          <th className="p-2 text-start w-32">{isFa ? 'کد کالا' : 'Code'}</th>
                          <th className="p-2 text-start w-24">{isFa ? 'سایز' : 'Size'}</th>
                          <th className="p-2 text-start w-20">{isFa ? 'مقدار' : 'Qty'}</th>
                          <th className="p-2 text-start w-20">{isFa ? 'واحد' : 'Unit'}</th>
                          <th className="p-2 w-9" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {detailedRows.map((row) => (
                          <tr key={row.id} className={row.included ? '' : 'opacity-45 bg-[var(--bg-subtle)]/40'}>
                            <td className="p-1.5 text-center">
                              <input
                                type="checkbox"
                                checked={row.included}
                                onChange={(e) =>
                                  setDetailedRows((prev) =>
                                    prev.map((r) => (r.id === row.id ? { ...r, included: e.target.checked } : r)),
                                  )
                                }
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                dir="ltr"
                                value={row.itemNo}
                                onChange={(e) =>
                                  setDetailedRows((prev) =>
                                    prev.map((r) => (r.id === row.id ? { ...r, itemNo: e.target.value } : r)),
                                  )
                                }
                                className="w-full h-7 px-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs tabular-nums"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                value={row.description}
                                onChange={(e) =>
                                  setDetailedRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? { ...r, description: e.target.value, confidence: { ...r.confidence, description: 'high' } }
                                        : r,
                                    ),
                                  )
                                }
                                className={`w-full h-7 px-2 rounded border text-xs ${cellHighlightClass(row.confidence.description, !row.description)}`}
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                dir="ltr"
                                value={row.itemCode}
                                onChange={(e) =>
                                  setDetailedRows((prev) =>
                                    prev.map((r) => (r.id === row.id ? { ...r, itemCode: e.target.value } : r)),
                                  )
                                }
                                className="w-full h-7 px-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs tabular-nums"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                value={row.size}
                                onChange={(e) =>
                                  setDetailedRows((prev) =>
                                    prev.map((r) => (r.id === row.id ? { ...r, size: e.target.value } : r)),
                                  )
                                }
                                className="w-full h-7 px-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                dir="ltr"
                                value={row.packingQty}
                                onChange={(e) =>
                                  setDetailedRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? { ...r, packingQty: e.target.value, confidence: { ...r.confidence, packingQty: 'high' } }
                                        : r,
                                    ),
                                  )
                                }
                                className={`w-full h-7 px-2 rounded border text-xs tabular-nums ${cellHighlightClass(row.confidence.packingQty, !row.packingQty)}`}
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                value={row.countingUnit}
                                onChange={(e) =>
                                  setDetailedRows((prev) =>
                                    prev.map((r) => (r.id === row.id ? { ...r, countingUnit: e.target.value } : r)),
                                  )
                                }
                                className="w-full h-7 px-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs"
                              />
                            </td>
                            <td className="p-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => setDetailedRows((prev) => prev.filter((r) => r.id !== row.id))}
                                className="p-1 text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-[var(--text-muted)]">
            {isFa
              ? 'سلول‌های با کادر کهربایی نیازمند بازبینی یا تکمیل دستی پیش از اعمال هستند.'
              : 'Amber-bordered cells indicate low/medium confidence and should be reviewed before applying.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-[var(--border-subtle)] text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              {isFa ? 'انصراف' : 'Cancel'}
            </button>
            {target === 'detailed' ? (
              <>
                <button
                  type="button"
                  disabled={!hasPreview || busy || selectedCount === 0}
                  onClick={() => void handleConfirmApply('fill_first')}
                  className="h-9 px-3.5 rounded-lg border border-[var(--accent-primary)] text-[var(--accent-primary)] hover:bg-[var(--accent-soft)] text-xs font-semibold disabled:opacity-45"
                >
                  {isFa ? 'اعمال ردیف اول در فرم' : 'Fill First Row'}
                </button>
                <button
                  type="button"
                  disabled={!hasPreview || busy || selectedCount === 0}
                  onClick={() => void handleConfirmApply('save_all')}
                  data-testid="smart-intake-apply-btn"
                  className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isFa ? 'ذخیره همه ردیف‌های انتخاب‌شده' : 'Save All Selected Rows'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!hasPreview || busy}
                onClick={() => void handleConfirmApply('save_all')}
                data-testid="smart-intake-apply-btn"
                className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isFa ? 'تأیید و اعمال در فرم' : 'Confirm & Apply to Form'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
