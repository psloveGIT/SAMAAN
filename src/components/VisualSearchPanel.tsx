import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpLeft,
  Camera,
  CheckCircle2,
  Cpu,
  Image as ImageIcon,
  Images,
  Loader2,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ApiError, postVisualSearch } from '../lib/api.ts';
import {
  compressQueryPhotoForVisualSearch,
  type CompressedVisualQueryImage,
} from '../lib/visualImageCompress.ts';
import {
  VISUAL_SEARCH_MAX_BATCH,
  type VisualSearchMatch,
  type VisualSearchResponse,
} from '../shared/visualSearch.ts';
import { AuthMediaImage } from './AuthMediaImage.tsx';

interface VisualSearchPanelProps {
  onJumpToDetailed: (shipmentNo: string, packageNo: string) => void;
  onJumpToGeneral?: (packingNo: string) => void;
}

export const VisualSearchPanel: React.FC<VisualSearchPanelProps> = ({
  onJumpToDetailed,
  onJumpToGeneral,
}) => {
  const { prefs, notify } = useApp();
  const isFa = prefs.language === 'fa';
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [photos, setPhotos] = useState<CompressedVisualQueryImage[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [manualKeywords, setManualKeywords] = useState('');
  const [onlyWithImages, setOnlyWithImages] = useState(true);
  const [enableVisualVerify, setEnableVisualVerify] = useState(true);
  const [searching, setSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [response, setResponse] = useState<VisualSearchResponse | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const handleModeChange = (nextMode: 'single' | 'batch') => {
    setMode(nextMode);
    if (nextMode === 'single' && photos.length > 1) {
      setPhotos((prev) => prev.slice(0, 1));
    }
  };

  const ingestFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList || []);
      if (incoming.length === 0) return;

      const maxAllowed = mode === 'single' ? 1 : VISUAL_SEARCH_MAX_BATCH;
      const baseExisting = mode === 'single' ? [] : photos;
      const remainingSlots = Math.max(0, maxAllowed - baseExisting.length);

      if (remainingSlots === 0) {
        notify(
          'error',
          isFa
            ? `حداکثر ${VISUAL_SEARCH_MAX_BATCH} تصویر در حالت دسته‌ای قابل انتخاب است.`
            : `Maximum ${VISUAL_SEARCH_MAX_BATCH} photos allowed in batch mode.`,
        );
        return;
      }

      const toProcess = incoming.slice(0, remainingSlots);
      if (incoming.length > remainingSlots && mode === 'batch') {
        notify(
          'info',
          isFa
            ? `تنها ${remainingSlots.toLocaleString('fa-IR')} تصویر اول تا سقف ${VISUAL_SEARCH_MAX_BATCH} عکس اضافه شد.`
            : `Added first ${remainingSlots} photo(s) up to the ${VISUAL_SEARCH_MAX_BATCH}-photo batch limit.`,
        );
      }

      setCompressing(true);
      setErrorMsg(null);
      try {
        const compressed: CompressedVisualQueryImage[] = [];
        for (let i = 0; i < toProcess.length; i += 1) {
          const item = await compressQueryPhotoForVisualSearch(toProcess[i], baseExisting.length + i);
          compressed.push(item);
        }
        setPhotos([...baseExisting, ...compressed]);
        setResponse(null);
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : isFa
              ? 'فشرده‌سازی یا خواندن تصویر انتخاب‌شده ناموفق بود.'
              : 'Failed to read or compress the selected photo.';
        setErrorMsg(msg);
        notify('error', msg);
      } finally {
        setCompressing(false);
      }
    },
    [mode, photos, notify, isFa],
  );

  const removePhoto = (id: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== id));
    setResponse(null);
  };

  const clearAll = () => {
    setPhotos([]);
    setManualKeywords('');
    setResponse(null);
    setErrorMsg(null);
  };

  const runVisualSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (photos.length === 0 && !manualKeywords.trim()) {
      setErrorMsg(
        isFa
          ? 'حداقل یک تصویر تجهیز بارگذاری کنید یا کلیدواژه/تگ برای فیلتر محلی وارد نمایید.'
          : 'Upload at least one equipment photo or enter keywords/tags for local filtering.',
      );
      return;
    }

    setSearching(true);
    setErrorMsg(null);
    try {
      const res = await postVisualSearch({
        images: photos.map((p) => ({
          id: p.id,
          fileName: p.fileName,
          mimeType: p.mimeType,
          base64Data: p.base64Data,
        })),
        manualKeywords: manualKeywords.trim() || undefined,
        onlyWithImages,
        enableVisualVerify,
        maxResults: 12,
      });
      setResponse(res);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error && err.message
            ? err.message
            : isFa
              ? 'خطا در اجرای جستجوی تصویری'
              : 'Visual search request failed';
      setErrorMsg(msg);
      notify('error', msg);
    } finally {
      setSearching(false);
    }
  };

  const handleJumpToMatch = (match: VisualSearchMatch) => {
    if (match.scope === 'detailed') {
      onJumpToDetailed(match.packingNo, match.packageNo);
      return;
    }
    if (onJumpToGeneral) {
      onJumpToGeneral(match.packingNo);
    } else {
      onJumpToDetailed(match.packingNo, match.packageNo);
    }
  };

  const confidenceStyle = (score: number): string => {
    if (score >= 75) {
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    }
    if (score >= 45) {
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
    }
    return 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]';
  };

  const photoPreviewById = new Map(photos.map((p) => [p.id, p]));

  return (
    <div data-testid="visual-search-panel" className="space-y-5">
      <form
        onSubmit={runVisualSearch}
        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-4"
      >
        {/* Top bar: Single vs Batch toggle + offline badge */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-lg bg-[var(--accent-primary)]/12 text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <Camera className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isFa ? 'جستجوی تصویری تجهیزات انبار (Z.AI Vision)' : 'Visual / Image Equipment Search (Z.AI Vision)'}
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {isFa
                  ? 'فشرده‌سازی خودکار عکس (حداکثر ۱۰۲۴ پیکسل) و تطبیق دومرحله‌ای با ردیف‌های دارای تصویر در پروژه فعال'
                  : 'Client-side photo compression (max 1024px) & 2-step matching prioritized across image-bearing rows'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                <WifiOff className="w-3.5 h-3.5" />
                {isFa ? 'حالت آفلاین (فیلتر محلی)' : 'Offline (Local Filter)'}
              </span>
            )}
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5">
              <button
                type="button"
                data-testid="visual-mode-single"
                onClick={() => handleModeChange('single')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  mode === 'single'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                {isFa ? 'تک‌تصویر' : 'Single Photo'}
              </button>
              <button
                type="button"
                data-testid="visual-mode-batch"
                onClick={() => handleModeChange('batch')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  mode === 'batch'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Images className="w-3.5 h-3.5" />
                {isFa ? `دسته‌ای (تا ${VISUAL_SEARCH_MAX_BATCH} عکس)` : `Batch (up to ${VISUAL_SEARCH_MAX_BATCH})`}
              </button>
            </div>
          </div>
        </div>

        {/* Upload / Camera Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (e.dataTransfer.files?.length) {
              void ingestFiles(e.dataTransfer.files);
            }
          }}
          className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
            dragActive
              ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/5'
              : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40'
          }`}
        >
          <input
            ref={fileInputRef}
            data-testid="visual-file-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple={mode === 'batch'}
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void ingestFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            data-testid="visual-camera-input"
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void ingestFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />

          <div className="flex flex-col items-center gap-2.5">
            <div className="w-11 h-11 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--accent-primary)]">
              {compressing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
            </div>
            <div className="space-y-0.5">
              <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                {mode === 'batch'
                  ? isFa
                    ? `تا ${VISUAL_SEARCH_MAX_BATCH} عکس تجهیز را بکشید و رها کنید یا از دستگاه انتخاب نمایید`
                    : `Drop up to ${VISUAL_SEARCH_MAX_BATCH} equipment photos here or choose from your device`
                  : isFa
                    ? 'عکس تجهیز، پلاک فنی یا بسته‌بندی را بارگذاری یا با دوربین ثبت کنید'
                    : 'Upload or capture a photo of an equipment item, nameplate, or package'}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {isFa
                  ? 'فرمت‌های مجاز: JPG، PNG، WEBP · پردازش دسته‌ای به‌صورت صف ترتیبی ایمن (Concurrency = 1)'
                  : 'Allowed: JPG, PNG, WEBP · Batch mode processes serially (concurrency = 1) for rate-limit safety'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={compressing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {mode === 'batch'
                  ? isFa
                    ? 'انتخاب عکس‌ها از گالری / فایل'
                    : 'Choose Photos'
                  : isFa
                    ? 'انتخاب عکس از گالری / فایل'
                    : 'Choose Photo'}
              </button>
              <button
                type="button"
                disabled={compressing}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs font-semibold disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                {isFa ? 'عکس‌برداری با دوربین' : 'Capture with Camera'}
              </button>
            </div>
          </div>
        </div>

        {/* Selected Compressed Photo Strip */}
        {photos.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                {isFa
                  ? `تصاویر آماده جستجو (${photos.length.toLocaleString('fa-IR')} / ${(mode === 'batch' ? VISUAL_SEARCH_MAX_BATCH : 1).toLocaleString('fa-IR')})`
                  : `Queued query photos (${photos.length} / ${mode === 'batch' ? VISUAL_SEARCH_MAX_BATCH : 1})`}
              </span>
              <button
                type="button"
                onClick={clearAll}
                className="inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400 hover:underline"
              >
                <Trash2 className="w-3 h-3" />
                {isFa ? 'پاک‌سازی همه' : 'Clear all'}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
              {photos.map((p, idx) => (
                <div
                  key={p.id}
                  data-testid="visual-queued-photo"
                  className="relative rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-1.5 flex flex-col gap-1"
                >
                  <button
                    type="button"
                    onClick={() => removePhoto(p.id)}
                    aria-label={isFa ? 'حذف تصویر' : 'Remove photo'}
                    className="absolute top-2 left-2 z-10 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-rose-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                  <img
                    src={p.previewDataUrl}
                    alt={p.fileName}
                    className="w-full h-24 object-cover rounded-md bg-white"
                  />
                  <div className="px-0.5">
                    <div className="text-[11px] font-medium text-[var(--text-primary)] truncate" title={p.fileName}>
                      {idx + 1}. {p.fileName}
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)]">
                      {p.width}×{p.height} · {Math.max(1, Math.round(p.byteSize / 1024))} KB
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Keyword / Tag Hint + Offline Filter Input + Options */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-3 items-end">
          <div className="space-y-1">
            <label
              htmlFor="visual-keywords-input"
              className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5"
            >
              <Tag className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              {isFa
                ? 'کلیدواژه یا کد تگ کمکی (اختیاری در حالت آنلاین · فیلتر فوری در حالت آفلاین)'
                : 'Optional keyword / part tag hint (also enables instant offline filtering)'}
            </label>
            <input
              id="visual-keywords-input"
              data-testid="visual-keywords-input"
              type="text"
              value={manualKeywords}
              onChange={(e) => setManualKeywords(e.target.value)}
              placeholder={
                isFa
                  ? 'مثلاً: Valve DN200، شیر کنترل، زیمنس، PL-401 ...'
                  : 'e.g. Valve DN200, Control Valve, Siemens, PL-401...'
              }
              className="w-full h-10 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
          </div>

          <button
            type="submit"
            data-testid="visual-search-submit-btn"
            disabled={searching || compressing || (photos.length === 0 && !manualKeywords.trim())}
            className="h-10 px-5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0"
          >
            {searching ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {mode === 'batch' && photos.length > 1
                  ? isFa
                    ? `در حال تحلیل ترتیبی ${photos.length.toLocaleString('fa-IR')} تصویر...`
                    : `Analyzing ${photos.length} photos serially...`
                  : isFa
                    ? 'در حال تحلیل و تطبیق...'
                    : 'Analyzing & matching...'}
              </>
            ) : (
              <>
                <Search className="w-4 h-4" />
                {isFa ? 'اجرای جستجوی تصویری' : 'Run Visual Search'}
              </>
            )}
          </button>
        </div>

        {/* Filter checkboxes */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="visual-only-with-images"
              checked={onlyWithImages}
              onChange={(e) => setOnlyWithImages(e.target.checked)}
              className="rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
            />
            <span>
              {isFa
                ? 'جستجو فقط در ردیف‌های دارای تصویر ثبت‌شده (پیشنهادی)'
                : 'Restrict to rows with stored images (recommended)'}
            </span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="visual-enable-verify"
              checked={enableVisualVerify}
              onChange={(e) => setEnableVisualVerify(e.target.checked)}
              className="rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
            />
            <span>
              {isFa
                ? 'تأیید بصری هوشمند روی ۲ تا ۳ گزینه برتر دارای تصویر'
                : 'Bounded visual verification on top 2–3 close image candidates'}
            </span>
          </label>
        </div>
      </form>

      {errorMsg && (
        <div
          data-testid="visual-search-error"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Results Section */}
      {response && (
        <div data-testid="visual-search-results" className="space-y-4">
          {/* Summary + Engine Mode + Offline/Fallback Notice */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="visual-engine-badge"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold border ${
                    response.engine === 'zai'
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  }`}
                >
                  {response.engine === 'zai' ? (
                    <Sparkles className="w-3.5 h-3.5" />
                  ) : (
                    <Cpu className="w-3.5 h-3.5" />
                  )}
                  {response.engine === 'zai'
                    ? 'Z.AI Vision (glm-4.6v-flash)'
                    : isFa
                      ? 'موتور محلی / آفلاین'
                      : 'Local / Offline Engine'}
                </span>
                <span className="text-xs text-[var(--text-secondary)]">
                  {isFa
                    ? `${response.totalImageRowsInProject.toLocaleString('fa-IR')} ردیف دارای تصویر از ${response.totalScannedRows.toLocaleString('fa-IR')} رکورد پروژه فعال بررسی شد`
                    : `Scanned ${response.totalImageRowsInProject} image-bearing rows across ${response.totalScannedRows} records in active project`}
                </span>
              </div>
              {response.mode === 'batch' && (
                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                  {isFa
                    ? `نتیجه دسته (${response.results.length.toLocaleString('fa-IR')} تصویر)`
                    : `Batch results (${response.results.length} photos)`}
                </span>
              )}
            </div>

            {(response.noticeFa || response.noticeEn) && (
              <div
                data-testid="visual-search-notice"
                className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{isFa ? response.noticeFa : response.noticeEn}</span>
              </div>
            )}
          </div>

          {/* Per-Photo Result Cards */}
          {response.results.map((item, idx) => {
            const previewPhoto = photoPreviewById.get(item.queryId);
            const featureChips = [
              ...item.features.partNumbers.map((v) => ({ label: isFa ? `کد: ${v}` : `Part: ${v}`, tone: 'primary' })),
              ...item.features.serialNumbers.map((v) => ({ label: `S/N: ${v}`, tone: 'primary' })),
              ...(item.features.category ? [{ label: item.features.category, tone: 'neutral' }] : []),
              ...(item.features.material ? [{ label: item.features.material, tone: 'neutral' }] : []),
              ...(item.features.color ? [{ label: item.features.color, tone: 'neutral' }] : []),
              ...item.features.keywords.slice(0, 8).map((v) => ({ label: v, tone: 'subtle' })),
            ];

            return (
              <div
                key={`${item.queryId}-${idx}`}
                data-testid="visual-result-group"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
              >
                {/* Query photo + extracted features header */}
                <div className="p-4 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 flex flex-col sm:flex-row gap-3.5">
                  {previewPhoto && (
                    <img
                      src={previewPhoto.previewDataUrl}
                      alt={item.fileName}
                      className="w-20 h-20 rounded-lg object-cover border border-[var(--border-subtle)] bg-white shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {response.results.length > 1 ? `#${idx + 1} · ` : ''}
                          {item.fileName === 'keyword-filter'
                            ? isFa
                              ? 'فیلتر کلیدواژه روی ردیف‌های دارای تصویر'
                              : 'Keyword Filter on Image Rows'
                            : item.fileName}
                        </span>
                        {item.visualVerificationUsed && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                            <CheckCircle2 className="w-3 h-3" />
                            {isFa ? 'تأیید بصری انجام شد' : 'Visually Verified'}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                        {isFa
                          ? `${item.matches.length.toLocaleString('fa-IR')} تطابق یافت شد`
                          : `${item.matches.length} match(es)`}
                      </span>
                    </div>

                    {(item.features.summaryFa || item.features.summaryEn) && (
                      <p className="text-xs text-[var(--text-secondary)]">
                        {isFa ? item.features.summaryFa || item.features.summaryEn : item.features.summaryEn || item.features.summaryFa}
                      </p>
                    )}

                    {featureChips.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {featureChips.map((chip, cIdx) => (
                          <span
                            key={`${chip.label}-${cIdx}`}
                            className={`px-2 py-0.5 rounded-md text-[11px] border ${
                              chip.tone === 'primary'
                                ? 'bg-[var(--accent-primary)]/12 text-[var(--accent-primary)] border-[var(--accent-primary)]/30 font-semibold'
                                : chip.tone === 'neutral'
                                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-subtle)] font-medium'
                                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                            }`}
                          >
                            {chip.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Ranked Matched Rows */}
                {item.matches.length === 0 ? (
                  <div className="p-6 text-center space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {isFa
                        ? 'هیچ ردیف منطبقی با فیلتر فعلی یافت نشد.'
                        : 'No matching warehouse items found with the current filter.'}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {onlyWithImages && response.totalImageRowsInProject === 0
                        ? isFa
                          ? 'در پروژه فعال هنوز تصویری روی ردیف‌ها ثبت نشده است؛ گزینه «فقط ردیف‌های دارای تصویر» را غیرفعال کنید تا کل پایگاه داده جستجو شود.'
                          : 'No rows have stored images in this project yet; uncheck "Restrict to rows with stored images" to search all records.'
                        : isFa
                          ? 'می‌توانید کلیدواژه کمکی اضافه کنید یا گزینه جستجو در کل ردیف‌ها را فعال نمایید.'
                          : 'Try adding a helper keyword or unchecking the image-only filter.'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {item.matches.map((match) => (
                      <div
                        key={`${match.scope}:${match.id}`}
                        data-testid="visual-match-card"
                        className="p-3.5 sm:p-4 hover:bg-[var(--bg-subtle)]/40 transition-colors flex flex-col sm:flex-row sm:items-center gap-3.5"
                      >
                        {/* Thumbnail Preview */}
                        <div className="w-16 h-16 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] overflow-hidden shrink-0 flex items-center justify-center">
                          {match.hasImage && match.thumbnailUrl ? (
                            <AuthMediaImage
                              src={match.thumbnailUrl}
                              alt={match.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-[var(--text-secondary)]/50" />
                          )}
                        </div>

                        {/* Metadata + Match Reason */}
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                              {match.scope === 'detailed'
                                ? isFa
                                  ? 'جزئیات تجهیزات'
                                  : 'Detailed'
                                : isFa
                                  ? 'تجهیزات کلی'
                                  : 'General'}
                            </span>
                            <span
                              data-testid="visual-match-confidence"
                              className={`px-2 py-0.5 rounded text-[11px] font-bold border ${confidenceStyle(match.confidence)}`}
                            >
                              {isFa
                                ? `اطمینان ${match.confidence.toLocaleString('fa-IR')}٪`
                                : `${match.confidence}% match`}
                            </span>
                            {match.visuallyVerified && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="w-3 h-3" />
                                {isFa ? 'تأیید بصری' : 'Verified'}
                              </span>
                            )}
                            {match.itemCode && (
                              <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                                {match.itemCode}
                              </span>
                            )}
                          </div>

                          <div className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
                            {match.title}
                          </div>

                          <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap gap-x-3 gap-y-0.5">
                            {match.subtitle && <span>{match.subtitle}</span>}
                            {match.supplier && (
                              <span>
                                {isFa ? 'تامین‌کننده:' : 'Supplier:'} {match.supplier}
                              </span>
                            )}
                            {match.storageLocation && (
                              <span>
                                {isFa ? 'محل نگهداری:' : 'Location:'} {match.storageLocation}
                              </span>
                            )}
                          </div>

                          <p className="text-[11px] text-[var(--accent-primary)] font-medium">
                            {isFa ? match.reasonFa : match.reasonEn}
                          </p>
                        </div>

                        {/* One-Click Navigation */}
                        <div className="shrink-0 flex sm:flex-col items-end justify-end gap-2">
                          <button
                            type="button"
                            data-testid="visual-match-jump-btn"
                            onClick={() => handleJumpToMatch(match)}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 hover:bg-[var(--accent-primary)] text-[var(--accent-primary)] hover:text-[var(--accent-contrast)] text-xs font-semibold transition-colors"
                          >
                            <span>{isFa ? 'مشاهده قلم' : 'Open Item'}</span>
                            <ArrowUpLeft className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
