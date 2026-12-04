import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Loader2,
  Lock,
  Mic,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiRequest, ApiError, postTextToFields, postVoiceToFields } from '../lib/api.ts';
import { getTodayIso } from '../shared/jalali.ts';
import type {
  CellConfidenceLevel,
  ExtractionEngine,
  FieldSchemaDescriptor,
  VoiceToFieldsResult,
} from '../shared/smartExtractor.ts';
import type { CategoryStore, TransitEntry } from '../shared/types.ts';
import {
  formatThousands,
  hasEnglishLetters,
  hasPersianLetters,
  isValidDecimalNumber,
  isValidDigitsOnly,
  PACKAGE_TYPE_OPTIONS_EN,
  PACKAGE_TYPE_OPTIONS_FA,
  parseNumericInput,
  sanitizeDecimalOnly,
  sanitizeDigitsOnly,
  VEHICLE_MODEL_OPTIONS_EN,
  VEHICLE_MODEL_OPTIONS_FA,
} from '../shared/validation.ts';
import { IranianPlateInput } from './IranianPlateInput.tsx';
import { MultiImageDropzone } from './ItemImageDropzone.tsx';
import { JalaliDateInput } from './JalaliDateInput.tsx';
import {
  type GeneralAiExtractionResult,
  selectBestRecorderMime,
  SmartIntakeModal,
} from './SmartIntakeModal.tsx';

interface PackageLineDraft {
  id: string;
  packageNo: string;
  packageType: string;
  packageCount: string;
  purchasePackageNo: string;
  itemCount: string;
  itemDescription: string;
  island: string;
  system: string;
  subSystem: string;
  unit: string;
  grossWeight: string;
  netWeight: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  itemImages: string[];
  itemImageThumbs: string[];
}

interface PackingCheckResult {
  packingNo: string;
  existsInGeneral: boolean;
  existsInDetailed: boolean;
  existsInTransit: boolean;
  generalPackages?: string[];
  existingPackages: string[];
  isClosed: boolean;
  closedAt: string | null;
  closedBy: string | null;
  mapnaMinutesTaken?: boolean;
  nextSuggestedRowNo: string;
  linkedTransit?: {
    packingListNo: string;
    supplier: string;
    dispatchLocation: string;
    arrivalDate: string;
    releaseNetNo: string;
    releaseNetDate: string;
    billOfLadingNo: string;
    system: string;
    subSystem: string;
    unit: string;
    packageNo: string;
    itemDescription: string;
    amount: number | null;
  } | null;
}

interface PackingWizardModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  onGoToDetailed?: (packingNo: string, packageNo: string) => void;
  categories: CategoryStore;
  prefillFromTransit?: TransitEntry | null;
  prefillPackingNo?: string;
}

function createEmptyLine(prefill?: TransitEntry | null): PackageLineDraft {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    packageNo: prefill?.packageNo || '',
    packageType: '',
    packageCount: '',
    purchasePackageNo: '',
    itemCount: '',
    itemDescription: prefill?.itemDescription || '',
    island: '',
    system: prefill?.system || '',
    subSystem: prefill?.subSystem || '',
    unit: prefill?.unit || '',
    grossWeight: '',
    netWeight: '',
    lengthCm: '',
    widthCm: '',
    heightCm: '',
    itemImages: [],
    itemImageThumbs: [],
  };
}

export const PackingWizardModal: React.FC<PackingWizardModalProps> = ({
  open,
  onClose,
  onSaved,
  onGoToDetailed,
  categories,
  prefillFromTransit,
  prefillPackingNo,
}) => {
  const { prefs, t, notify, formatDate, triggerAutoSnapshot } = useApp();
  const isFa = prefs.language === 'fa';

  // Header (Packing-level) fields
  const [packingListNo, setPackingListNo] = useState('');
  const [arrivalDate, setArrivalDate] = useState(getTodayIso());
  const [releaseNo, setReleaseNo] = useState('');
  const [releaseDate, setReleaseDate] = useState('');
  const [supplier, setSupplier] = useState('');
  const [requester, setRequester] = useState('');
  const [dispatchLocation, setDispatchLocation] = useState('');
  const [employerEntryMinutesNo, setEmployerEntryMinutesNo] = useState('');
  const [billOfLadingNo, setBillOfLadingNo] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [weighbridgeWeight, setWeighbridgeWeight] = useState('');
  const [freightCost, setFreightCost] = useState('');
  const [driverName, setDriverName] = useState('');

  const [lines, setLines] = useState<PackageLineDraft[]>([]);
  const [checkInfo, setCheckInfo] = useState<PackingCheckResult | null>(null);
  const [isContinuation, setIsContinuation] = useState(false);
  const [acknowledgeClosed, setAcknowledgeClosed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [smartOpen, setSmartOpen] = useState(false);
  const lastAutoFilledPkRef = useRef<string>('');
  const releaseEditedRef = useRef<boolean>(false);

  // Inline Dual-Layer Persian Voice & Text-to-Fields state
  const [voiceInputText, setVoiceInputText] = useState('');
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceBanner, setVoiceBanner] = useState<{
    transcript: string;
    engine: ExtractionEngine;
    updatedKeys: string[];
    warnings: string[];
  } | null>(null);
  const [voiceHighlightedFields, setVoiceHighlightedFields] = useState<
    Record<string, CellConfidenceLevel>
  >({});
  const [preVoiceSnapshot, setPreVoiceSnapshot] = useState<{
    packingListNo: string;
    arrivalDate: string;
    releaseNo: string;
    releaseDate: string;
    supplier: string;
    requester: string;
    dispatchLocation: string;
    employerEntryMinutesNo: string;
    billOfLadingNo: string;
    vehicleModel: string;
    vehicleNo: string;
    weighbridgeWeight: string;
    freightCost: string;
    driverName: string;
    lines: PackageLineDraft[];
  } | null>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceRecogRef = useRef<{ stop: () => void } | null>(null);

  // Post-save "Go to Detailed?" prompt
  const [savedNavigationPrompt, setSavedNavigationPrompt] = useState<{
    packingNo: string;
    firstPackageNo: string;
    count: number;
  } | null>(null);

  const packingFieldSchema: FieldSchemaDescriptor[] = useMemo(
    () => [
      { key: 'packingListNo', labelFa: 'شماره پکینگ لیست', labelEn: 'Packing List No.', type: 'string', required: true },
      { key: 'arrivalDate', labelFa: 'تاریخ ورود', labelEn: 'Arrival Date', type: 'date' },
      { key: 'supplier', labelFa: 'تامین‌کننده', labelEn: 'Supplier', type: 'string', options: categories.supplier, required: true },
      { key: 'dispatchLocation', labelFa: 'محل ارسال', labelEn: 'Dispatch Location', type: 'string', options: categories.dispatchLocation, required: true },
      { key: 'requester', labelFa: 'درخواست‌کننده', labelEn: 'Requester', type: 'string' },
      { key: 'employerEntryMinutesNo', labelFa: 'شماره صورتجلسه ورود کارفرما', labelEn: 'Employer Entry Minutes No.', type: 'integer' },
      { key: 'releaseNo', labelFa: 'شماره ریلیز', labelEn: 'Release Note No.', type: 'string' },
      { key: 'releaseDate', labelFa: 'تاریخ ریلیز', labelEn: 'Release Date', type: 'date' },
      { key: 'billOfLadingNo', labelFa: 'شماره بارنامه', labelEn: 'Bill of Lading No.', type: 'string' },
      { key: 'vehicleModel', labelFa: 'مدل خودرو', labelEn: 'Vehicle Model', type: 'string', options: isFa ? VEHICLE_MODEL_OPTIONS_FA : VEHICLE_MODEL_OPTIONS_EN },
      { key: 'vehicleNo', labelFa: 'شماره خودرو / پلاک', labelEn: 'Vehicle Plate', type: 'plate' },
      { key: 'weighbridgeWeight', labelFa: 'وزن باسکول', labelEn: 'Weighbridge Weight', type: 'number' },
      { key: 'freightCost', labelFa: 'مبلغ کرایه حمل', labelEn: 'Freight Cost', type: 'integer' },
      { key: 'driverName', labelFa: 'نام راننده', labelEn: 'Driver Name', type: 'string' },
      { key: 'packageNo', labelFa: 'شماره نگله', labelEn: 'Package No.', type: 'string' },
      { key: 'packageType', labelFa: 'نوع بسته‌بندی', labelEn: 'Package Type', type: 'string', options: isFa ? PACKAGE_TYPE_OPTIONS_FA : PACKAGE_TYPE_OPTIONS_EN },
      { key: 'itemCount', labelFa: 'تعداد اقلام نگله', labelEn: 'Item Count', type: 'integer' },
      { key: 'itemDescription', labelFa: 'شرح کالا', labelEn: 'Item Description', type: 'string' },
      { key: 'island', labelFa: 'جزیره', labelEn: 'Island', type: 'string', options: categories.island },
      { key: 'system', labelFa: 'سیستم', labelEn: 'System', type: 'string', options: categories.system },
      { key: 'subSystem', labelFa: 'ساب‌سیستم', labelEn: 'Sub-System', type: 'string', options: categories.subSystem },
      { key: 'unit', labelFa: 'واحد', labelEn: 'Unit', type: 'string', options: categories.unit },
      { key: 'grossWeight', labelFa: 'وزن ناخالص', labelEn: 'Gross Weight', type: 'number' },
      { key: 'netWeight', labelFa: 'وزن خالص', labelEn: 'Net Weight', type: 'number' },
    ],
    [categories, isFa],
  );

  useEffect(() => {
    if (!open) {
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      try {
        if (voiceRecorderRef.current && voiceRecorderRef.current.state !== 'inactive') {
          voiceRecorderRef.current.stop();
        }
        voiceRecogRef.current?.stop();
      } catch {
        // ignore
      }
      setVoiceRecording(false);
      setVoiceListening(false);
      return;
    }
    setFormError('');
    setSavedNavigationPrompt(null);
    setIsContinuation(Boolean(prefillPackingNo));
    setAcknowledgeClosed(false);
    setSmartOpen(false);
    setVoiceInputText('');
    setVoiceBanner(null);
    setVoiceHighlightedFields({});
    setPreVoiceSnapshot(null);
    setVoiceBusy(false);
    lastAutoFilledPkRef.current = prefillFromTransit?.packingListNo || '';
    releaseEditedRef.current = false;

    const pkInit = prefillFromTransit?.packingListNo || prefillPackingNo || '';
    const arrInit = prefillFromTransit?.arrivalDate || getTodayIso();
    const relNoInit = prefillFromTransit?.releaseNetNo || '';
    setPackingListNo(pkInit);
    setArrivalDate(arrInit);
    setReleaseNo(relNoInit);
    setReleaseDate(relNoInit ? (prefillFromTransit?.releaseNetDate || arrInit) : arrInit);
    setSupplier(prefillFromTransit?.supplier || '');
    setRequester('');
    setDispatchLocation(prefillFromTransit?.dispatchLocation || '');
    setEmployerEntryMinutesNo('');
    setBillOfLadingNo(prefillFromTransit?.billOfLadingNo || '');
    setVehicleModel('');
    setVehicleNo('');
    setWeighbridgeWeight('');
    setFreightCost(
      prefillFromTransit?.amount !== null && prefillFromTransit?.amount !== undefined
        ? formatThousands(prefillFromTransit.amount, isFa)
        : '',
    );
    setDriverName('');
    setLines([createEmptyLine(prefillFromTransit)]);

    apiRequest<PackingCheckResult>(
      `/api/packing/check?scope=general&packingNo=${encodeURIComponent(pkInit)}`,
    )
      .then((res) => setCheckInfo(res))
      .catch(() => {});
  }, [open, prefillFromTransit, prefillPackingNo, isFa]);

  // Auto-sync releaseDate to arrivalDate whenever Release Note is empty
  useEffect(() => {
    if (!releaseNo.trim()) {
      setReleaseDate(arrivalDate);
    } else if (!releaseDate) {
      setReleaseDate(arrivalDate);
    }
  }, [releaseNo, arrivalDate, releaseDate]);

  // Live check whenever Packing List No. changes
  useEffect(() => {
    if (!open) return;
    const trimmed = packingListNo.trim();
    const timer = setTimeout(() => {
      apiRequest<PackingCheckResult>(
        `/api/packing/check?scope=general&packingNo=${encodeURIComponent(trimmed)}`,
      )
        .then((res) => {
          setCheckInfo(res);
          if (!res.existsInGeneral) {
            setIsContinuation(false);
          }
          if (!res.isClosed) {
            setAcknowledgeClosed(false);
          }
          if (
            trimmed &&
            res.existsInTransit &&
            res.linkedTransit &&
            lastAutoFilledPkRef.current !== trimmed
          ) {
            lastAutoFilledPkRef.current = trimmed;
            const tr = res.linkedTransit;
            if (!releaseEditedRef.current && tr.releaseNetNo) {
              setReleaseNo(tr.releaseNetNo);
              if (tr.releaseNetDate) {
                setReleaseDate(tr.releaseNetDate);
              }
            }
            if (tr.supplier) setSupplier((prev) => prev || tr.supplier);
            if (tr.dispatchLocation) setDispatchLocation((prev) => prev || tr.dispatchLocation);
            if (tr.billOfLadingNo) setBillOfLadingNo((prev) => prev || tr.billOfLadingNo);
          }
        })
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [packingListNo, open]);

  if (!open) return null;

  // Duplicate check looks strictly at General so deleted-from-General packings can be re-entered
  const isDuplicatePacking = Boolean(checkInfo?.existsInGeneral);
  const existingGeneralPackages = checkInfo?.generalPackages || checkInfo?.existingPackages || [];

  const addPackageLine = () => {
    setLines((prev) => [...prev, createEmptyLine()]);
  };

  const updateLine = (id: string, patch: Partial<PackageLineDraft>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const removeLine = (id: string) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((l) => l.id !== id));
  };

  const clearFieldHighlight = (key: string) => {
    setVoiceHighlightedFields((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const getVoiceHighlightRing = (key: string): string => {
    const level = voiceHighlightedFields[key];
    if (!level) return '';
    return level === 'high'
      ? 'ring-2 ring-emerald-500/80 border-emerald-500 bg-emerald-500/5'
      : 'ring-2 ring-amber-500/80 border-amber-500 bg-amber-500/5';
  };

  const applyVoiceFieldsResult = (res: VoiceToFieldsResult) => {
    const fields = res.fields || {};
    const updatedKeys = res.updatedKeys || Object.keys(fields);

    if (updatedKeys.length > 0) {
      setPreVoiceSnapshot({
        packingListNo,
        arrivalDate,
        releaseNo,
        releaseDate,
        supplier,
        requester,
        dispatchLocation,
        employerEntryMinutesNo,
        billOfLadingNo,
        vehicleModel,
        vehicleNo,
        weighbridgeWeight,
        freightCost,
        driverName,
        lines: lines.map((l) => ({ ...l })),
      });
    }

    if (fields.packingListNo !== undefined) setPackingListNo(String(fields.packingListNo));
    if (fields.arrivalDate !== undefined) setArrivalDate(String(fields.arrivalDate));
    if (fields.releaseNo !== undefined) {
      releaseEditedRef.current = true;
      setReleaseNo(String(fields.releaseNo));
    }
    if (fields.releaseDate !== undefined) setReleaseDate(String(fields.releaseDate));
    if (fields.supplier !== undefined) setSupplier(String(fields.supplier));
    if (fields.requester !== undefined) setRequester(String(fields.requester));
    if (fields.dispatchLocation !== undefined) setDispatchLocation(String(fields.dispatchLocation));
    if (fields.employerEntryMinutesNo !== undefined) {
      setEmployerEntryMinutesNo(sanitizeDigitsOnly(String(fields.employerEntryMinutesNo)));
    }
    if (fields.billOfLadingNo !== undefined) setBillOfLadingNo(String(fields.billOfLadingNo));
    if (fields.vehicleModel !== undefined) setVehicleModel(String(fields.vehicleModel));
    if (fields.vehicleNo !== undefined) setVehicleNo(String(fields.vehicleNo));
    if (fields.weighbridgeWeight !== undefined) {
      setWeighbridgeWeight(sanitizeDecimalOnly(String(fields.weighbridgeWeight)));
    }
    if (fields.freightCost !== undefined) {
      setFreightCost(formatThousands(String(fields.freightCost), isFa));
    }
    if (fields.driverName !== undefined) setDriverName(String(fields.driverName));

    const pkgPatch: Partial<PackageLineDraft> = {};
    if (fields.packageNo !== undefined) pkgPatch.packageNo = String(fields.packageNo);
    if (fields.packageType !== undefined) {
      let pt = String(fields.packageType).trim();
      if (isFa && hasEnglishLetters(pt)) pt = pt.replace(/[A-Za-z]/g, '').trim();
      if (!isFa && hasPersianLetters(pt)) pt = pt.replace(/[\u0600-\u06FF]/g, '').trim();
      if (pt) pkgPatch.packageType = pt;
    }
    if (fields.itemCount !== undefined) pkgPatch.itemCount = sanitizeDigitsOnly(String(fields.itemCount));
    if (fields.itemDescription !== undefined) pkgPatch.itemDescription = String(fields.itemDescription);
    if (fields.island !== undefined) pkgPatch.island = String(fields.island);
    if (fields.system !== undefined) pkgPatch.system = String(fields.system);
    if (fields.subSystem !== undefined) pkgPatch.subSystem = String(fields.subSystem);
    if (fields.unit !== undefined) pkgPatch.unit = String(fields.unit);
    if (fields.grossWeight !== undefined) pkgPatch.grossWeight = sanitizeDecimalOnly(String(fields.grossWeight));
    if (fields.netWeight !== undefined) pkgPatch.netWeight = sanitizeDecimalOnly(String(fields.netWeight));

    if (Object.keys(pkgPatch).length > 0) {
      setLines((prev) =>
        prev.length > 0
          ? prev.map((l, idx) => (idx === 0 ? { ...l, ...pkgPatch } : l))
          : [{ ...createEmptyLine(), ...pkgPatch }],
      );
    }

    const nextHighlights: Record<string, CellConfidenceLevel> = {};
    for (const k of updatedKeys) {
      nextHighlights[k] = res.fieldConfidence?.[k] || 'high';
    }
    setVoiceHighlightedFields(nextHighlights);
    setVoiceBanner({
      transcript: res.transcript || voiceInputText.trim(),
      engine: res.engine,
      updatedKeys,
      warnings: res.warnings || [],
    });
  };

  const handleUndoVoiceFill = () => {
    if (!preVoiceSnapshot) return;
    setPackingListNo(preVoiceSnapshot.packingListNo);
    setArrivalDate(preVoiceSnapshot.arrivalDate);
    setReleaseNo(preVoiceSnapshot.releaseNo);
    setReleaseDate(preVoiceSnapshot.releaseDate);
    setSupplier(preVoiceSnapshot.supplier);
    setRequester(preVoiceSnapshot.requester);
    setDispatchLocation(preVoiceSnapshot.dispatchLocation);
    setEmployerEntryMinutesNo(preVoiceSnapshot.employerEntryMinutesNo);
    setBillOfLadingNo(preVoiceSnapshot.billOfLadingNo);
    setVehicleModel(preVoiceSnapshot.vehicleModel);
    setVehicleNo(preVoiceSnapshot.vehicleNo);
    setWeighbridgeWeight(preVoiceSnapshot.weighbridgeWeight);
    setFreightCost(preVoiceSnapshot.freightCost);
    setDriverName(preVoiceSnapshot.driverName);
    setLines(preVoiceSnapshot.lines);
    setPreVoiceSnapshot(null);
    setVoiceHighlightedFields({});
    setVoiceBanner(null);
  };

  const handleApplyVoiceTextCommand = async () => {
    const trimmed = voiceInputText.trim();
    if (!trimmed) return;
    setVoiceBusy(true);
    setFormError('');
    try {
      const res = await postTextToFields({
        text: trimmed,
        target: 'general',
        fieldSchema: packingFieldSchema,
        lang: prefs.language,
        calendar: prefs.calendar,
      });
      applyVoiceFieldsResult(res);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : isFa ? 'خطا در تحلیل دستور متنی.' : 'Failed to parse command.',
      );
    } finally {
      setVoiceBusy(false);
    }
  };

  const stopInlineVoiceRecording = () => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceRecorderRef.current && voiceRecorderRef.current.state !== 'inactive') {
      try {
        voiceRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setVoiceRecording(false);
  };

  const startInlineVoiceRecording = async () => {
    setFormError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setFormError(
        isFa
          ? 'مرورگر امکان ضبط صدا ندارد؛ لطفاً دستور فارسی را در کادر متنی وارد کنید.'
          : 'Microphone capture is unavailable; please type your command in the box.',
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const best = selectBestRecorderMime();
      const recorder = MediaRecorder.isTypeSupported(best.mimeType)
        ? new MediaRecorder(stream, { mimeType: best.mimeType })
        : new MediaRecorder(stream);
      voiceChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const effectiveMime = recorder.mimeType || best.mimeType || 'audio/webm';
        const blob = new Blob(voiceChunksRef.current, { type: effectiveMime });
        if (blob.size < 400) return;
        const audioBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const s = typeof reader.result === 'string' ? reader.result : '';
            const idx = s.indexOf(',');
            resolve(idx >= 0 ? s.slice(idx + 1) : s);
          };
          reader.onerror = () => reject(new Error('Failed to read recording'));
          reader.readAsDataURL(blob);
        });
        setVoiceBusy(true);
        try {
          const res = await postVoiceToFields({
            audioBase64,
            mimeType: effectiveMime,
            filename: `recording.${best.ext}`,
            target: 'general',
            fieldSchema: packingFieldSchema,
            lang: prefs.language,
            calendar: prefs.calendar,
            fallbackTranscript: voiceInputText.trim() || undefined,
          });
          if (res.transcript) setVoiceInputText(res.transcript);
          applyVoiceFieldsResult(res);
        } catch (err) {
          setFormError(
            err instanceof Error ? err.message : isFa ? 'خطا در تبدیل گفتار به فیلدها.' : 'Voice-to-fields failed.',
          );
        } finally {
          setVoiceBusy(false);
        }
      };

      voiceRecorderRef.current = recorder;
      recorder.start();
      setVoiceRecording(true);
      setVoiceSeconds(0);
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = setInterval(() => {
        setVoiceSeconds((prev) => {
          const next = prev + 1;
          if (next >= 60) stopInlineVoiceRecording();
          return next;
        });
      }, 1000);
    } catch {
      setFormError(
        isFa
          ? 'مجوز میکروفن رد شد. می‌توانید از کادر دستور متنی فارسی استفاده کنید.'
          : 'Microphone permission denied. Use the text command input instead.',
      );
    }
  };

  const toggleInlineDictation = () => {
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
      setFormError(
        isFa
          ? 'دیکته سریع مرورگر در این دستگاه پشتیبانی نمی‌شود؛ از دکمه ضبط صدا یا تایپ دستور استفاده کنید.'
          : 'Browser dictation is not supported here; use audio recording or text command.',
      );
      return;
    }
    if (voiceListening) {
      voiceRecogRef.current?.stop();
      setVoiceListening(false);
      return;
    }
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
      if (heard) setVoiceInputText((prev) => (prev ? `${prev} ${heard}` : heard));
    };
    rec.onerror = () => setVoiceListening(false);
    rec.onend = () => setVoiceListening(false);
    voiceRecogRef.current = rec;
    setVoiceListening(true);
    rec.start();
  };

  const handleApplySmartGeneral = (result: GeneralAiExtractionResult) => {
    const h = result.header || {};
    if (h.packingListNo) setPackingListNo(h.packingListNo);
    if (h.arrivalDate) setArrivalDate(h.arrivalDate);
    if (h.releaseNo !== undefined && h.releaseNo) setReleaseNo(h.releaseNo);
    if (h.releaseDate) setReleaseDate(h.releaseDate);
    if (h.supplier) setSupplier(h.supplier);
    if (h.dispatchLocation) setDispatchLocation(h.dispatchLocation);
    if (h.employerEntryMinutesNo) setEmployerEntryMinutesNo(sanitizeDigitsOnly(h.employerEntryMinutesNo));
    if (h.billOfLadingNo) setBillOfLadingNo(h.billOfLadingNo);
    if (h.vehicleNo) setVehicleNo(h.vehicleNo);
    if (h.weighbridgeWeight !== undefined && h.weighbridgeWeight !== null) {
      setWeighbridgeWeight(sanitizeDecimalOnly(String(h.weighbridgeWeight)));
    }
    if (h.freightCost !== undefined && h.freightCost !== null) {
      setFreightCost(formatThousands(h.freightCost, isFa));
    }
    if (h.driverName) setDriverName(h.driverName);

    if (result.packages && result.packages.length > 0) {
      setLines(
        result.packages.map((p) => {
          let pkgType = (p.packageType || '').trim();
          if (isFa && hasEnglishLetters(pkgType)) pkgType = pkgType.replace(/[A-Za-z]/g, '').trim();
          if (!isFa && hasPersianLetters(pkgType)) pkgType = pkgType.replace(/[\u0600-\u06FF]/g, '').trim();
          return {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            packageNo: (p.packageNo || '').trim(),
            packageType: pkgType,
            packageCount: '',
            purchasePackageNo: '',
            itemCount: p.itemCount ? sanitizeDigitsOnly(String(p.itemCount)) : '',
            itemDescription: (p.itemDescription || '').trim(),
            island: h.island || '',
            system: h.system || '',
            subSystem: h.subSystem || '',
            unit: h.unit || '',
            grossWeight: p.grossWeight !== undefined && p.grossWeight !== null ? sanitizeDecimalOnly(String(p.grossWeight)) : '',
            netWeight: p.netWeight !== undefined && p.netWeight !== null ? sanitizeDecimalOnly(String(p.netWeight)) : '',
            lengthCm: p.lengthCm !== undefined && p.lengthCm !== null ? sanitizeDecimalOnly(String(p.lengthCm)) : '',
            widthCm: p.widthCm !== undefined && p.widthCm !== null ? sanitizeDecimalOnly(String(p.widthCm)) : '',
            heightCm: p.heightCm !== undefined && p.heightCm !== null ? sanitizeDecimalOnly(String(p.heightCm)) : '',
            itemImages: [],
            itemImageThumbs: [],
          };
        }),
      );
    }
  };

  const handlePackageTypeChange = (lineId: string, raw: string) => {
    if (isFa && hasEnglishLetters(raw)) {
      setFormError(
        'در حالت زبان فارسی، فیلد نوع بسته‌بندی فقط باید به زبان فارسی نوشته شود.',
      );
      return;
    }
    if (!isFa && hasPersianLetters(raw)) {
      setFormError('In English mode, Package Type must be entered in English only.');
      return;
    }
    setFormError('');
    updateLine(lineId, { packageType: raw });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const pk = packingListNo.trim();
    if (!pk) {
      setFormError(isFa ? 'شماره پکینگ لیست الزامی است.' : 'Packing List No. is required.');
      return;
    }
    if (!supplier.trim()) {
      setFormError(isFa ? 'فیلد تامین‌کننده نمی‌تواند خالی بماند.' : 'Supplier is required.');
      return;
    }
    if (!dispatchLocation.trim()) {
      setFormError(isFa ? 'فیلد محل ارسال نمی‌تواند خالی بماند.' : 'Dispatch Location is required.');
      return;
    }
    if (employerEntryMinutesNo.trim() && !isValidDigitsOnly(employerEntryMinutesNo)) {
      setFormError(isFa ? 'شماره صورتجلسه ورود کارفرما فقط باید عدد باشد.' : 'Employer Entry Minutes No. must be digits only.');
      return;
    }
    if (weighbridgeWeight.trim() && !isValidDecimalNumber(weighbridgeWeight)) {
      setFormError(isFa ? 'وزن باسکول سایت / بارنامه فقط باید عدد باشد.' : 'Weighbridge weight must be numeric.');
      return;
    }
    if (freightCost.trim() && parseNumericInput(freightCost) === null) {
      setFormError(isFa ? 'مبلغ کرایه حمل فقط باید عدد باشد.' : 'Freight cost must be numeric.');
      return;
    }

    if (isDuplicatePacking && !isContinuation) {
      setFormError(
        isFa
          ? 'شماره پکینگ لیست تکراری است. لطفاً مشخص کنید آیا ادامه پکینگ قبلی است یا شماره را اصلاح کنید.'
          : 'Duplicate Packing List No. Please confirm continuation or change the number.',
      );
      return;
    }

    if (checkInfo?.isClosed && !acknowledgeClosed) {
      setFormError(t.packing.closedWarningBody);
      return;
    }

    for (let idx = 0; idx < lines.length; idx++) {
      const l = lines[idx];
      const rowLabel = isFa ? `نگله #${(idx + 1).toLocaleString('fa-IR')}` : `Package #${idx + 1}`;
      if (!l.packageNo.trim()) {
        setFormError(isFa ? `شماره نگله در ${rowLabel} نمی‌تواند خالی بماند.` : `Package No. in ${rowLabel} is required.`);
        return;
      }
      if (!l.packageType.trim()) {
        setFormError(isFa ? `نوع بسته‌بندی در ${rowLabel} نمی‌تواند خالی بماند.` : `Package Type in ${rowLabel} is required.`);
        return;
      }
      if (isFa && hasEnglishLetters(l.packageType)) {
        setFormError(isFa ? `نوع بسته‌بندی در ${rowLabel} در زبان فارسی فقط باید فارسی باشد.` : `Package Type must be Persian.`);
        return;
      }
      if (!isFa && hasPersianLetters(l.packageType)) {
        setFormError(`Package Type in ${rowLabel} must be in English only.`);
        return;
      }
      const cnt = parseNumericInput(l.itemCount);
      if (cnt === null || cnt < 1 || !Number.isInteger(cnt)) {
        setFormError(isFa ? `تعداد اقلام نگله در ${rowLabel} الزامی و باید عدد صحیح مثبت باشد.` : `Item count in ${rowLabel} must be a positive integer.`);
        return;
      }
      if (!l.itemDescription.trim()) {
        setFormError(isFa ? `شرح کالا در ${rowLabel} نمی‌تواند خالی بماند.` : `Item Description in ${rowLabel} is required.`);
        return;
      }
      if (!l.island.trim() || !l.system.trim() || !l.subSystem.trim() || !l.unit.trim()) {
        setFormError(
          isFa
            ? `فیلدهای جزیره، سیستم، ساب‌سیستم و واحد در ${rowLabel} نمی‌توانند خالی بمانند.`
            : `Island, System, Sub-System, and Unit in ${rowLabel} cannot be empty.`,
        );
        return;
      }
      if (
        (l.grossWeight.trim() && !isValidDecimalNumber(l.grossWeight)) ||
        (l.netWeight.trim() && !isValidDecimalNumber(l.netWeight))
      ) {
        setFormError(isFa ? `وزن پکینگ ناخالص و خالص در ${rowLabel} فقط باید عدد باشد.` : `Gross/Net weights in ${rowLabel} must be numeric.`);
        return;
      }
      if (
        (l.lengthCm.trim() && !isValidDecimalNumber(l.lengthCm)) ||
        (l.widthCm.trim() && !isValidDecimalNumber(l.widthCm)) ||
        (l.heightCm.trim() && !isValidDecimalNumber(l.heightCm))
      ) {
        setFormError(isFa ? `طول، عرض و ارتفاع در ${rowLabel} فقط باید عدد (به متر) باشد.` : `Length, width, and height in ${rowLabel} must be numeric (meters).`);
        return;
      }
    }

    if (isContinuation && existingGeneralPackages.length > 0) {
      for (const l of lines) {
        const pkg = l.packageNo.trim();
        if (!pkg || existingGeneralPackages.includes(pkg)) {
          setFormError(t.packing.duplicatePackageError);
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      const effectiveReleaseDate = releaseNo.trim() ? (releaseDate || arrivalDate) : arrivalDate;
      const entries = lines.map((l) => ({
        arrivalDate,
        releaseNo: releaseNo.trim(),
        releaseDate: effectiveReleaseDate,
        supplier: supplier.trim(),
        requester: requester.trim(),
        dispatchLocation: dispatchLocation.trim(),
        employerEntryMinutesNo: sanitizeDigitsOnly(employerEntryMinutesNo),
        mapnaEntryMinutesNo: '',
        packingListNo: pk,
        packageNo: l.packageNo.trim(),
        packageType: l.packageType.trim(),
        packageCount: parseNumericInput(l.packageCount),
        purchasePackageNo: l.purchasePackageNo.trim(),
        itemCount: parseNumericInput(l.itemCount),
        itemDescription: l.itemDescription.trim(),
        island: l.island.trim(),
        system: l.system.trim(),
        subSystem: l.subSystem.trim(),
        unit: l.unit.trim(),
        grossWeight: parseNumericInput(l.grossWeight),
        netWeight: parseNumericInput(l.netWeight),
        lengthCm: parseNumericInput(l.lengthCm),
        widthCm: parseNumericInput(l.widthCm),
        heightCm: parseNumericInput(l.heightCm),
        billOfLadingNo: billOfLadingNo.trim(),
        vehicleModel: vehicleModel.trim(),
        vehicleNo: vehicleNo.trim(),
        weighbridgeWeight: parseNumericInput(weighbridgeWeight),
        freightCost: parseNumericInput(freightCost),
        driverName: driverName.trim(),
        itemImages: l.itemImages.slice(0, 2),
        itemImageThumbs: l.itemImageThumbs.slice(0, 2),
      }));

      const res = await apiRequest<{ transitUpdated: number }>('/api/general/batch', {
        method: 'POST',
        body: JSON.stringify({
          packingListNo: pk,
          isContinuation,
          acknowledgeClosed,
          entries,
        }),
      });

      notify(
        'success',
        isFa
          ? `پکینگ لیست ${pk} با ${entries.length} نگله ثبت شد${
              res.transitUpdated > 0 ? ' و وضعیت در راه به «رسیده» تغییر یافت' : ''
            }.`
          : `Packing List ${pk} saved (${entries.length} rows)${
              res.transitUpdated > 0 ? ' and In-Transit updated to Arrived' : ''
            }.`,
      );
      triggerAutoSnapshot(`Packing ${pk}`);
      onSaved();

      setSavedNavigationPrompt({
        packingNo: pk,
        firstPackageNo: lines[0]?.packageNo.trim() || '',
        count: entries.length,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError('Failed to save packing entry');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const packageTypeOptions = isFa ? PACKAGE_TYPE_OPTIONS_FA : PACKAGE_TYPE_OPTIONS_EN;
  const vehicleModelOptions = isFa ? VEHICLE_MODEL_OPTIONS_FA : VEHICLE_MODEL_OPTIONS_EN;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-5xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xl max-h-[92vh] flex flex-col">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4 shrink-0">
          <h3 className="text-base font-bold">{t.packing.wizardTitle}</h3>
          <div className="flex items-center gap-2">
            {!savedNavigationPrompt && (
              <button
                type="button"
                onClick={() => setSmartOpen(true)}
                className="h-9 px-3 rounded-lg border border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] hover:opacity-90 text-xs font-semibold flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isFa ? 'ثبت خودکار (فایل / اسکن / صدا)' : 'Auto Intake (File / Scan / Voice)'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Post-Save Navigation Prompt ("Go to Detailed?") */}
        {savedNavigationPrompt ? (
          <div className="p-8 flex flex-col items-center text-center space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-[var(--status-success-bg)] text-[var(--status-success)] flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-md">
              <h4 className="text-base font-bold">{t.packing.goDetailedPromptTitle}</h4>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {t.packing.goDetailedPromptBody}
              </p>
              <div className="text-xs font-semibold text-[var(--accent-primary)] pt-1 tabular-nums bidi-plaintext">
                {t.headers.packingListNo}: {savedNavigationPrompt.packingNo}
                {savedNavigationPrompt.firstPackageNo
                  ? ` · ${t.headers.packageNo}: ${savedNavigationPrompt.firstPackageNo}`
                  : ''}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {onGoToDetailed && (
                <button
                  type="button"
                  onClick={() => {
                    const target = savedNavigationPrompt;
                    onClose();
                    onGoToDetailed(target.packingNo, target.firstPackageNo);
                  }}
                  className="h-10 px-5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold flex items-center gap-2"
                >
                  <span>{t.packing.goDetailedYes}</span>
                  {isFa ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-xl border border-[var(--border-subtle)] text-xs font-medium hover:bg-[var(--bg-subtle)]"
              >
                {t.packing.goDetailedNo}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Body */}
            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
              {checkInfo?.existsInTransit && (
                <div className="p-3.5 rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-soft)] flex items-start gap-2.5 text-xs text-[var(--accent-primary)]">
                  <Truck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{t.packing.inTransitAutoNotice}</span>
                </div>
              )}

              {isDuplicatePacking && !isContinuation && (
                <div className="p-4 rounded-xl border border-[var(--status-warning)] bg-[var(--status-warning-bg)] space-y-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-[var(--status-warning)] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-[var(--status-warning)]">
                        {t.packing.duplicatePromptTitle}
                      </div>
                      <p className="text-xs text-[var(--text-primary)] mt-1">
                        {t.packing.duplicatePromptBody}
                      </p>
                      {existingGeneralPackages.length > 0 && (
                        <div className="text-xs text-[var(--text-secondary)] mt-1.5 tabular-nums bidi-plaintext">
                          {isFa ? 'نگله‌های ثبت‌شده قبلی:' : 'Existing packages:'}{' '}
                          <span className="font-semibold" dir="ltr">
                            {existingGeneralPackages.join(' · ')}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsContinuation(true)}
                      className="h-8 px-3 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-medium flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{t.packing.confirmContinuation}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsContinuation(false);
                        setPackingListNo('');
                      }}
                      className="h-8 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium"
                    >
                      {t.packing.rejectContinuation}
                    </button>
                  </div>
                </div>
              )}

              {isDuplicatePacking && isContinuation && (
                <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[var(--accent-primary)]">
                      {isFa ? 'حالت ادامه پکینگ لیست فعال شد' : 'Continuation Mode Active'}
                    </span>
                    {existingGeneralPackages.length > 0 && (
                      <span className="text-[var(--text-secondary)] ms-2 tabular-nums">
                        ({isFa ? 'نگله‌های موجود:' : 'Existing packages:'}{' '}
                        <span dir="ltr">{existingGeneralPackages.join('، ')}</span>)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsContinuation(false)}
                    className="text-xs underline text-[var(--text-secondary)]"
                  >
                    {t.controls.cancel}
                  </button>
                </div>
              )}

              {checkInfo?.isClosed && (
                <div className="p-4 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-bg)] space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <Lock className="w-5 h-5 text-[var(--status-danger)] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-[var(--status-danger)]">
                        {t.packing.closedWarningTitle}
                      </div>
                      <p className="text-xs text-[var(--text-primary)] mt-1">
                        {t.packing.closedWarningBody}
                        {checkInfo.closedAt && (
                          <span className="ms-1 text-[var(--text-muted)] tabular-nums">
                            ({formatDate(checkInfo.closedAt.slice(0, 10))})
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acknowledgeClosed}
                      onChange={(e) => setAcknowledgeClosed(e.target.checked)}
                      className="rounded border-[var(--border-strong)]"
                    />
                    <span>{t.packing.acknowledgeClosed}</span>
                  </label>
                </div>
              )}

              {formError && (
                <div className="p-3 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-bg)] text-xs font-medium text-[var(--status-danger)]">
                  {formError}
                </div>
              )}

              {/* Inline Dual-Layer Persian Voice & Text-to-Fields Bar */}
              <div
                data-testid="packing-voice-bar"
                className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {!voiceRecording ? (
                    <button
                      type="button"
                      disabled={voiceBusy}
                      onClick={startInlineVoiceRecording}
                      data-testid="packing-voice-record-btn"
                      className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>{isFa ? 'ضبط صوت' : 'Voice'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopInlineVoiceRecording}
                      className="h-9 px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 animate-pulse"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span className="tabular-nums">
                        {String(Math.floor(voiceSeconds / 60)).padStart(2, '0')}:
                        {String(voiceSeconds % 60).padStart(2, '0')} / 01:00
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={voiceBusy || voiceRecording}
                    onClick={toggleInlineDictation}
                    title={isFa ? 'دیکته سریع مرورگر (لایه دوم)' : 'Quick browser dictation (Layer B)'}
                    className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
                      voiceListening
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-600'
                        : 'border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{voiceListening ? (isFa ? 'در حال شنیدن...' : 'Listening...') : (isFa ? 'دیکته' : 'Dictate')}</span>
                  </button>

                  <input
                    type="text"
                    value={voiceInputText}
                    onChange={(e) => setVoiceInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleApplyVoiceTextCommand();
                      }
                    }}
                    data-testid="packing-voice-text-input"
                    placeholder={
                      isFa
                        ? 'دستور متنی یا صوتی به فرم... (مثلاً: شماره پکینگ PL-4020 تامین‌کننده زیمنس محل ارسال تهران خودرو 60 ایران 985 ع 14)'
                        : 'Voice or text command to fill fields... (e.g., Packing PL-4020 supplier Siemens origin Tehran)'
                    }
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs focus:outline-none focus:border-[var(--accent-primary)]"
                  />

                  <button
                    type="button"
                    disabled={voiceBusy || !voiceInputText.trim()}
                    onClick={() => void handleApplyVoiceTextCommand()}
                    data-testid="packing-voice-apply-btn"
                    className="h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-45"
                  >
                    {voiceBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>{isFa ? 'اعمال دستور' : 'Fill Fields'}</span>
                  </button>
                </div>

                {voiceBanner && (
                  <div
                    data-testid="packing-voice-transcript"
                    className="p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs flex flex-wrap items-start justify-between gap-2"
                  >
                    <div className="space-y-1 flex-1 min-w-[200px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                          <Cpu className="w-3 h-3" />
                          {voiceBanner.engine === 'mistral' ? 'Mistral AI' : isFa ? 'موتور محلی' : 'Local Engine'}
                        </span>
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {isFa
                            ? `${voiceBanner.updatedKeys.length.toLocaleString('fa-IR')} فیلد تکمیل/به‌روزرسانی شد`
                            : `${voiceBanner.updatedKeys.length} field(s) auto-populated`}
                        </span>
                      </div>
                      {voiceBanner.transcript && (
                        <p className="text-[11px] text-[var(--text-primary)]">
                          <span className="font-semibold text-[var(--text-secondary)]">
                            {isFa ? 'متن تشخیص‌داده‌شده: ' : 'Transcript: '}
                          </span>
                          {voiceBanner.transcript}
                        </p>
                      )}
                      {voiceBanner.warnings.length > 0 && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300">
                          {voiceBanner.warnings.join(' · ')}
                        </p>
                      )}
                    </div>
                    {preVoiceSnapshot && (
                      <button
                        type="button"
                        onClick={handleUndoVoiceFill}
                        data-testid="packing-voice-undo"
                        className="h-7 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{isFa ? 'بازگردانی' : 'Undo'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Packing Header Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.packingListNo} *
                  </label>
                  <input
                    type="text"
                    required
                    dir={isFa && !packingListNo ? 'rtl' : 'ltr'}
                    value={packingListNo}
                    data-voice-updated={voiceHighlightedFields.packingListNo ? 'true' : undefined}
                    onChange={(e) => {
                      clearFieldHighlight('packingListNo');
                      setPackingListNo(e.target.value);
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                      isFa && !packingListNo ? 'text-right' : 'text-left'
                    } ${getVoiceHighlightRing('packingListNo')}`}
                  />
                </div>

                <div className={voiceHighlightedFields.arrivalDate ? 'rounded-lg ring-2 ring-emerald-500/70 p-0.5' : ''}>
                  <JalaliDateInput
                    label={t.headers.arrivalDate}
                    value={arrivalDate}
                    onChange={(val) => {
                      clearFieldHighlight('arrivalDate');
                      setArrivalDate(val);
                    }}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.supplier} *
                  </label>
                  <input
                    type="text"
                    required
                    dir={!supplier ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="samaan-suppliers"
                    value={supplier}
                    data-voice-updated={voiceHighlightedFields.supplier ? 'true' : undefined}
                    onChange={(e) => {
                      clearFieldHighlight('supplier');
                      setSupplier(e.target.value);
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${getVoiceHighlightRing('supplier')}`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.dispatchLocation} *
                  </label>
                  <input
                    type="text"
                    required
                    dir={!dispatchLocation ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="samaan-dispatch"
                    value={dispatchLocation}
                    data-voice-updated={voiceHighlightedFields.dispatchLocation ? 'true' : undefined}
                    onChange={(e) => {
                      clearFieldHighlight('dispatchLocation');
                      setDispatchLocation(e.target.value);
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${getVoiceHighlightRing('dispatchLocation')}`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.employerEntryMinutesNo}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir={isFa && !employerEntryMinutesNo ? 'rtl' : 'ltr'}
                    value={employerEntryMinutesNo}
                    onChange={(e) => setEmployerEntryMinutesNo(sanitizeDigitsOnly(e.target.value))}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                      isFa && !employerEntryMinutesNo ? 'text-right' : 'text-left'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.requester}
                  </label>
                  <input
                    type="text"
                    dir={!requester ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    value={requester}
                    onChange={(e) => setRequester(e.target.value)}
                    placeholder={isFa ? 'نام پیمانکار یا واحد درخواست‌کننده' : 'Contractor or requester'}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.releaseNo}
                  </label>
                  <input
                    type="text"
                    dir={isFa && !releaseNo ? 'rtl' : 'ltr'}
                    value={releaseNo}
                    onChange={(e) => {
                      releaseEditedRef.current = true;
                      setReleaseNo(e.target.value);
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                      isFa && !releaseNo ? 'text-right' : 'text-left'
                    }`}
                  />
                </div>

                <div>
                  <JalaliDateInput
                    label={t.headers.releaseDate}
                    disabled={!releaseNo.trim()}
                    value={releaseNo.trim() ? releaseDate : arrivalDate}
                    onChange={setReleaseDate}
                  />
                  {!releaseNo.trim() && (
                    <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                      {isFa
                        ? 'بدون Release Note برابر تاریخ ورود است'
                        : 'Defaults to Arrival Date when Release Note is empty'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.billOfLadingNo}
                  </label>
                  <input
                    type="text"
                    dir={isFa && !billOfLadingNo ? 'rtl' : 'ltr'}
                    value={billOfLadingNo}
                    onChange={(e) => setBillOfLadingNo(e.target.value)}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                      isFa && !billOfLadingNo ? 'text-right' : 'text-left'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.vehicleModel}
                  </label>
                  <input
                    type="text"
                    list="samaan-vehicle-models"
                    dir={!vehicleModel ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    value={vehicleModel}
                    onChange={(e) => setVehicleModel(e.target.value)}
                    placeholder={isFa ? 'خاور / کامیون / کفی تریلی...' : 'Flatbed / Truck / Pickup...'}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>

                <div
                  className={`lg:col-span-2 ${voiceHighlightedFields.vehicleNo ? 'rounded-lg ring-2 ring-emerald-500/80 p-1 bg-emerald-500/5' : ''}`}
                  data-voice-updated={voiceHighlightedFields.vehicleNo ? 'true' : undefined}
                >
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.vehicleNo}
                  </label>
                  <IranianPlateInput
                    value={vehicleNo}
                    onChange={(val) => {
                      clearFieldHighlight('vehicleNo');
                      setVehicleNo(val);
                    }}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.weighbridgeWeight}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir={isFa && !weighbridgeWeight ? 'rtl' : 'ltr'}
                    value={weighbridgeWeight}
                    data-voice-updated={voiceHighlightedFields.weighbridgeWeight ? 'true' : undefined}
                    onChange={(e) => {
                      clearFieldHighlight('weighbridgeWeight');
                      setWeighbridgeWeight(sanitizeDecimalOnly(e.target.value));
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                      isFa && !weighbridgeWeight ? 'text-right' : 'text-left'
                    } ${getVoiceHighlightRing('weighbridgeWeight')}`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.freightCost}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir={isFa && !freightCost ? 'rtl' : 'ltr'}
                    value={freightCost}
                    data-voice-updated={voiceHighlightedFields.freightCost ? 'true' : undefined}
                    onChange={(e) => {
                      clearFieldHighlight('freightCost');
                      setFreightCost(formatThousands(e.target.value, isFa));
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                      isFa && !freightCost ? 'text-right' : 'text-left'
                    } ${getVoiceHighlightRing('freightCost')}`}
                  />
                  <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                    {isFa ? 'تمامی مبالغ وارد شده به ریال می‌باشد' : 'All monetary amounts are in Rials (IRR)'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    {t.headers.driverName}
                  </label>
                  <input
                    type="text"
                    dir={!driverName ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    value={driverName}
                    data-voice-updated={voiceHighlightedFields.driverName ? 'true' : undefined}
                    onChange={(e) => {
                      clearFieldHighlight('driverName');
                      setDriverName(e.target.value);
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${getVoiceHighlightRing('driverName')}`}
                  />
                </div>
              </div>

              {/* Packages & Items Section */}
              <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold">{t.packing.packagesSection}</h4>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      ({t.packing.rowNoAuto})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={addPackageLine}
                    className="h-8 px-3 rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-xs font-medium flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.packing.addPackage}</span>
                  </button>
                </div>

                <div className="space-y-4">
                  {lines.map((line, index) => (
                    <div
                      key={line.id}
                      className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--accent-primary)] tabular-nums">
                          #{index + 1}
                        </span>
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeLine(line.id)}
                            className="p-1 text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.packageNo} *
                          </label>
                          <input
                            type="text"
                            required
                            dir={isFa && !line.packageNo ? 'rtl' : 'ltr'}
                            value={line.packageNo}
                            onChange={(e) => updateLine(line.id, { packageNo: e.target.value })}
                            className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                              isFa && !line.packageNo ? 'text-right' : 'text-left'
                            }`}
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.packageType} *
                          </label>
                          <input
                            type="text"
                            required
                            list="samaan-package-types"
                            dir={isFa ? 'rtl' : 'ltr'}
                            value={line.packageType}
                            onChange={(e) => handlePackageTypeChange(line.id, e.target.value)}
                            placeholder={isFa ? 'صندوق چوبی / پالت / کارتن...' : 'Wooden Box / Pallet / Crate...'}
                            className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.purchasePackageNo}
                          </label>
                          <input
                            type="text"
                            dir={isFa && !line.purchasePackageNo ? 'rtl' : 'ltr'}
                            value={line.purchasePackageNo}
                            onChange={(e) => updateLine(line.id, { purchasePackageNo: e.target.value })}
                            placeholder={isFa ? 'اختیاری (مثال: PO-102)' : 'Optional (e.g. PO-102)'}
                            className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                              isFa && !line.purchasePackageNo ? 'text-right' : 'text-left'
                            }`}
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.packageCount}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            dir={isFa && !line.packageCount ? 'rtl' : 'ltr'}
                            value={line.packageCount}
                            onChange={(e) => updateLine(line.id, { packageCount: sanitizeDigitsOnly(e.target.value) })}
                            placeholder={isFa ? 'تعداد بسته (پیش‌فرض ۱)' : 'Package count (default 1)'}
                            className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                              isFa && !line.packageCount ? 'text-right' : 'text-left'
                            }`}
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.itemCount} *
                          </label>
                          <input
                            type="text"
                            required
                            inputMode="numeric"
                            dir={isFa && !line.itemCount ? 'rtl' : 'ltr'}
                            value={line.itemCount}
                            onChange={(e) => updateLine(line.id, { itemCount: sanitizeDigitsOnly(e.target.value) })}
                            className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                              isFa && !line.itemCount ? 'text-right' : 'text-left'
                            }`}
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.itemDescription} *
                          </label>
                          <input
                            type="text"
                            required
                            dir={!line.itemDescription ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                            value={line.itemDescription}
                            onChange={(e) => updateLine(line.id, { itemDescription: e.target.value })}
                            className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.island} *
                          </label>
                          <input
                            type="text"
                            required
                            dir={!line.island ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                            list="samaan-islands"
                            value={line.island}
                            onChange={(e) => updateLine(line.id, { island: e.target.value })}
                            className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.system} *
                          </label>
                          <input
                            type="text"
                            required
                            dir={!line.system ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                            list="samaan-systems"
                            value={line.system}
                            onChange={(e) => updateLine(line.id, { system: e.target.value })}
                            className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.subSystem} *
                          </label>
                          <input
                            type="text"
                            required
                            dir={!line.subSystem ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                            list="samaan-subsystems"
                            value={line.subSystem}
                            onChange={(e) => updateLine(line.id, { subSystem: e.target.value })}
                            className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.unit} *
                          </label>
                          <input
                            type="text"
                            required
                            dir={!line.unit ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                            list="samaan-units"
                            value={line.unit}
                            onChange={(e) => updateLine(line.id, { unit: e.target.value })}
                            className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.grossWeight}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            dir={isFa && !line.grossWeight ? 'rtl' : 'ltr'}
                            value={line.grossWeight}
                            onChange={(e) => updateLine(line.id, { grossWeight: sanitizeDecimalOnly(e.target.value) })}
                            className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                              isFa && !line.grossWeight ? 'text-right' : 'text-left'
                            }`}
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                            {t.headers.netWeight}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            dir={isFa && !line.netWeight ? 'rtl' : 'ltr'}
                            value={line.netWeight}
                            onChange={(e) => updateLine(line.id, { netWeight: sanitizeDecimalOnly(e.target.value) })}
                            className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm tabular-nums bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] ${
                              isFa && !line.netWeight ? 'text-right' : 'text-left'
                            }`}
                          />
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 sm:col-span-2">
                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                              {t.headers.lengthCm}
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              dir={isFa && !line.lengthCm ? 'rtl' : 'ltr'}
                              value={line.lengthCm}
                              onChange={(e) => updateLine(line.id, { lengthCm: sanitizeDecimalOnly(e.target.value) })}
                              className={`w-full h-9 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm tabular-nums ${
                                isFa && !line.lengthCm ? 'text-right' : 'text-left'
                              }`}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                              {t.headers.widthCm}
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              dir={isFa && !line.widthCm ? 'rtl' : 'ltr'}
                              value={line.widthCm}
                              onChange={(e) => updateLine(line.id, { widthCm: sanitizeDecimalOnly(e.target.value) })}
                              className={`w-full h-9 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm tabular-nums ${
                                isFa && !line.widthCm ? 'text-right' : 'text-left'
                              }`}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                              {t.headers.heightCm}
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              dir={isFa && !line.heightCm ? 'rtl' : 'ltr'}
                              value={line.heightCm}
                              onChange={(e) => updateLine(line.id, { heightCm: sanitizeDecimalOnly(e.target.value) })}
                              className={`w-full h-9 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm tabular-nums ${
                                isFa && !line.heightCm ? 'text-right' : 'text-left'
                              }`}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Up to 2 photos + live camera capture per package */}
                      <div className="pt-2 border-t border-[var(--border-subtle)]/70">
                        <MultiImageDropzone
                          images={line.itemImages}
                          thumbs={line.itemImageThumbs}
                          maxImages={2}
                          compact
                          isFa={isFa}
                          onChange={({ itemImages, itemImageThumbs }) =>
                            updateLine(line.id, { itemImages, itemImageThumbs })
                          }
                          onError={(msg) => setFormError(msg)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Category Datalists */}
              <datalist id="samaan-islands">
                {categories.island.map((v) => <option key={v} value={v} />)}
              </datalist>
              <datalist id="samaan-systems">
                {categories.system.map((v) => <option key={v} value={v} />)}
              </datalist>
              <datalist id="samaan-subsystems">
                {categories.subSystem.map((v) => <option key={v} value={v} />)}
              </datalist>
              <datalist id="samaan-units">
                {categories.unit.map((v) => <option key={v} value={v} />)}
              </datalist>
              <datalist id="samaan-suppliers">
                {categories.supplier.map((v) => <option key={v} value={v} />)}
              </datalist>
              <datalist id="samaan-dispatch">
                {categories.dispatchLocation.map((v) => <option key={v} value={v} />)}
              </datalist>
              <datalist id="samaan-package-types">
                {packageTypeOptions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
              <datalist id="samaan-vehicle-models">
                {vehicleModelOptions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
            </form>

            {/* Footer */}
            <div className="px-6 py-3.5 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-lg border border-[var(--border-subtle)] text-xs font-medium hover:bg-[var(--bg-subtle)]"
              >
                {t.controls.cancel}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="h-9 px-5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {t.controls.save}
              </button>
            </div>
          </>
        )}
      </div>

      <SmartIntakeModal
        open={smartOpen}
        target="general"
        onClose={() => setSmartOpen(false)}
        onApplyGeneral={handleApplySmartGeneral}
      />
    </div>
  );
};
