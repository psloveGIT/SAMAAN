import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronLeft,
  ChevronRight,
  Cog,
  Edit3,
  Eye,
  EyeOff,
  FlaskConical,
  Image as ImageIcon,
  Link2,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiRequest, ApiError } from '../lib/api.ts';
import { AuthMediaImage } from './AuthMediaImage.tsx';
import { computeSelectionFormulaSummary, isMerOpen, isRepOpen } from '../shared/formulas.ts';
import { formatGeneralDescriptionCase, inferGeneralDescription } from '../shared/generalDescription.ts';
import { isCableGeneralDescription } from '../shared/nekaProject.ts';
import { inferSizeFromDescription } from '../shared/sizeExtractor.ts';
import { formatDisplayNumber, formatMultiValueCell, getTodayIso } from '../shared/jalali.ts';
import {
  formatCountingUnit,
  normalizeCountingUnitToFa,
  PERSIAN_COUNTING_UNIT_SUGGESTIONS,
} from '../shared/normalizers.ts';
import { EMPTY_CELL_TOKEN } from '../shared/tableQuery.ts';
import type {
  CategoryStore,
  DetailedComputed,
  DetailedEntry,
  SelectionFormulaSummary,
} from '../shared/types.ts';
import { ConfirmDeleteModal, type LinkedGeneralSummary } from './ConfirmDeleteModal.tsx';
import { ExcelColumnFilter } from './ExcelColumnFilter.tsx';
import { ItemImageDropzone } from './ItemImageDropzone.tsx';
import { ItemImageLightbox } from './ItemImageLightbox.tsx';
import { JalaliDateInput } from './JalaliDateInput.tsx';
import { PrintReportModal } from './PrintReportModal.tsx';
import {
  ReprocurementMatchModal,
  type ReprocurementSourceSummary,
} from './ReprocurementMatchModal.tsx';
import { SelectionSummaryBar } from './SelectionSummaryBar.tsx';
import { type DetailedAiExtractionResult, SmartIntakeModal } from './SmartIntakeModal.tsx';
import { StickyTableWrapper } from './StickyTableWrapper.tsx';
import { TablePaginationBar } from './TablePaginationBar.tsx';

interface DetailedListResponse {
  items: DetailedComputed[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filteredSummary: SelectionFormulaSummary;
  chemicalAlertSummary?: {
    expiredCount: number;
    expiringSoonCount: number;
    totalAlertCount: number;
  };
}

interface GeneralSharedInfo {
  arrivalDate: string;
  supplier: string;
  dispatchLocation: string;
  island: string;
  system: string;
  subSystem: string;
  unit: string;
  packageNo: string;
  expectedItemCount?: number | null;
  existingDetailedCount?: number;
  packageCounts?: Record<string, number | null>;
  packagesForPacking?: string[];
}

interface GeneralLookupResponse {
  packings: string[];
  packagesForPacking: string[];
  shared: GeneralSharedInfo | null;
  lastDetailedDefaults: {
    shipmentNo: string;
    packageNo: string;
    countingUnit: string;
  };
}

interface PackingDetailedCheckResponse {
  packingNo: string;
  existsInGeneral: boolean;
  isClosed: boolean;
  itemNoTaken: boolean;
  nextSuggestedItemNo: string;
  linkedGeneral: GeneralSharedInfo | null;
  lastDetailedDefaults: {
    shipmentNo: string;
    packageNo: string;
    countingUnit: string;
  };
}

interface DetailedViewProps {
  categories: CategoryStore;
  refreshSignal: number;
  initialShipmentFilter?: string;
  initialPackageFilter?: string;
  autoOpenToken?: number;
  onConsumeAutoOpen?: () => void;
  onDataChanged: () => void;
  onNavigateGeneral?: () => void;
}

function emptyDetailedDraft(): Partial<DetailedEntry> {
  return {
    rowNo: '',
    arrivalDate: getTodayIso(),
    supplier: '',
    origin: '',
    shipmentNo: '',
    packageNo: '',
    itemNo: '1',
    generalDescription: '',
    description: '',
    size: '',
    itemCode: '',
    packingQty: null,
    actualQty: null,
    damagedQty: null,
    mtoRef: '',
    repNo: '',
    repStatus: '',
    repDescription: '',
    countingUnit: '',
    island: '',
    system: '',
    subSystem: '',
    unit: '',
    opiNo: '',
    opiDate: '',
    merNo: '',
    merStatus: '',
    merDescription: '',
    notes: '',
    materialBalanceNo: '',
    balanceStatus: '',
    storageLocation: '',
    gcvReceiptNo: '',
    receiver: '',
    gcvDeliveredQty: null,
    mivContractorNo: '',
    mivContractorDate: '',
    mivContractorQty: null,
    smrContractorNo: '',
    smrContractorDate: '',
    smrContractorQty: null,
    smrContractorNote: '',
    smrMapnaNo: '',
    smrMapnaDate: '',
    smrMapnaQty: null,
    smrMapnaNote: '',
    mivMapnaNo: '',
    mivMapnaDate: '',
    mivMapnaQty: null,
    stocktakeInfo: '',
    stocktakeStatus: '',
    stocktakeDate: '',
    itemCategory: '',
    chemicalType: '',
    productionDate: '',
    expirationDate: '',
    cableStartNumber: '',
    cableEndNumber: '',
    itemImage: '',
    itemImageThumb: '',
  };
}

function getChemDaysRemaining(expIso?: string): number | null {
  if (!expIso || !/^\d{4}-\d{2}-\d{2}$/.test(expIso.trim())) return null;
  const todayIso = getTodayIso();
  const fromMs = Date.parse(`${todayIso}T00:00:00Z`);
  const toMs = Date.parse(`${expIso.trim()}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null;
  return Math.ceil((toMs - fromMs) / (1000 * 60 * 60 * 24));
}

const ENGLISH_COUNTING_UNIT_SUGGESTIONS = ['PC', 'PCs', 'SET', 'M', 'KG', 'L', 'BOX', 'ROLL', 'PAIR'];

export const DetailedView: React.FC<DetailedViewProps> = ({
  categories,
  refreshSignal,
  initialShipmentFilter = '',
  initialPackageFilter = '',
  autoOpenToken = 0,
  onConsumeAutoOpen,
  onDataChanged,
  onNavigateGeneral,
}) => {
  const { prefs, t, user, notify, formatDate, triggerAutoSnapshot } = useApp();
  const isFa = prefs.language === 'fa';
  const canEdit = user?.role === 'admin' || user?.role === 'operator';

  const [shipmentFilter, setShipmentFilter] = useState(initialShipmentFilter);
  const [packageFilter, setPackageFilter] = useState(initialPackageFilter);
  const [island, setIsland] = useState('');
  const [system, setSystem] = useState('');
  const [unit, setUnit] = useState('');
  const [supplier, setSupplier] = useState('');
  const [origin, setOrigin] = useState('');
  const [itemCategoryFilter, setItemCategoryFilter] = useState('');
  const [shortageOnly, setShortageOnly] = useState(false);
  const [damagedOnly, setDamagedOnly] = useState(false);
  const [discrepancyOnly, setDiscrepancyOnly] = useState(false);
  const [replacedOnly, setReplacedOnly] = useState(false);
  const [employerStockOnly, setEmployerStockOnly] = useState(false);
  const [contractorStockOnly, setContractorStockOnly] = useState(false);
  const [chemicalExpiryFilter, setChemicalExpiryFilter] = useState<'' | 'all' | 'expired' | 'expiring_soon'>('');
  const [chemAlertDismissed, setChemAlertDismissed] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [colFilters, setColFilters] = useState<Record<string, string[]>>({});
  const [sortBy, setSortBy] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc' | ''>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [showExtraCols, setShowExtraCols] = useState(false);

  const [data, setData] = useState<DetailedListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMap, setSelectedMap] = useState<Record<string, DetailedComputed>>({});
  const [allFilteredIds, setAllFilteredIds] = useState<string[] | null>(null);
  const [selectingAll, setSelectingAll] = useState(false);
  const [printRowsOverride, setPrintRowsOverride] = useState<DetailedComputed[] | null>(null);
  const [inspected, setInspected] = useState<DetailedComputed | null>(null);
  const [photoTarget, setPhotoTarget] = useState<DetailedComputed | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  // Add/Edit Modal
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [smartOpen, setSmartOpen] = useState(false);
  const [aiClassifying, setAiClassifying] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<DetailedEntry>>(emptyDetailedDraft());
  const [loadingEditImage, setLoadingEditImage] = useState(false);
  const [imageTouched, setImageTouched] = useState(false);
  const [closedWarningVisible, setClosedWarningVisible] = useState(false);
  const [ackClosed, setAckClosed] = useState(false);
  const [rowError, setRowError] = useState('');
  const [itemNoTaken, setItemNoTaken] = useState(false);
  const [itemNoManual, setItemNoManual] = useState(false);
  const [genDescManual, setGenDescManual] = useState(false);
  const [sizeManual, setSizeManual] = useState(false);
  const [saving, setSaving] = useState(false);
  const [knownPackings, setKnownPackings] = useState<string[]>([]);
  const [knownPackages, setKnownPackages] = useState<string[]>([]);
  const [linkedGeneral, setLinkedGeneral] = useState<GeneralSharedInfo | null>(null);
  const [isSubReprocurement, setIsSubReprocurement] = useState(false);
  const [isShortageReprocurement, setIsShortageReprocurement] = useState(false);
  const [reprocModalState, setReprocModalState] = useState<{
    open: boolean;
    sourceItem: ReprocurementSourceSummary | null;
    enableSub: boolean;
    enableShortage: boolean;
  }>({ open: false, sourceItem: null, enableSub: false, enableShortage: false });
  const [pkgCountAlert, setPkgCountAlert] = useState<{
    type: 'under' | 'over';
    mode: 'close' | 'next';
    shipmentNo: string;
    packageNo: string;
    declared: number;
    projectedCount: number;
    existingCount: number;
  } | null>(null);

  // Safe Delete Confirmation
  const [deleteTarget, setDeleteTarget] = useState<DetailedComputed | null>(null);
  const [deleteImpactGeneralRows, setDeleteImpactGeneralRows] = useState<LinkedGeneralSummary[]>([]);

  // Bulk Edit / Bulk Delete
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkPatch, setBulkPatch] = useState({
    arrivalDate: '',
    supplier: '',
    origin: '',
    island: '',
    system: '',
    subSystem: '',
    unit: '',
    storageLocation: '',
    receiver: '',
    countingUnit: '',
    itemCategory: '' as '' | 'standard' | 'special_tools' | 'chemicals' | 'spare_parts',
    chemicalType: '',
    productionDate: '',
    expirationDate: '',
    merStatus: '',
    repStatus: '',
  });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteCascadeGeneral, setBulkDeleteCascadeGeneral] = useState(false);
  const [bulkDeleteImpactGeneralRows, setBulkDeleteImpactGeneralRows] = useState<LinkedGeneralSummary[]>([]);

  // Shortage Backfill Modal
  const [backfillTarget, setBackfillTarget] = useState<DetailedComputed | null>(null);
  const [backfillQty, setBackfillQty] = useState('');
  const [backfillDate, setBackfillDate] = useState(getTodayIso());
  const [backfillShipmentNo, setBackfillShipmentNo] = useState('');
  const [backfillPackageNo, setBackfillPackageNo] = useState('');
  const [backfillNote, setBackfillNote] = useState('');

  const lastAutoOpenTokenRef = useRef(0);

  useEffect(() => {
    setShipmentFilter(initialShipmentFilter);
    setPackageFilter(initialPackageFilter);
    setSelectedMap({});
    setAllFilteredIds(null);
    setPage(1);
  }, [initialShipmentFilter, initialPackageFilter]);

  const countingUnitOptions = useMemo(() => {
    const base = isFa ? PERSIAN_COUNTING_UNIT_SUGGESTIONS : ENGLISH_COUNTING_UNIT_SUGGESTIONS;
    const set = new Set<string>(base);
    for (const v of categories.countingUnit || []) {
      const formatted = formatCountingUnit(v, prefs.language);
      if (formatted) set.add(formatted);
    }
    return Array.from(set);
  }, [isFa, prefs.language, categories.countingUnit]);

  const buildFilterParams = useCallback(() => {
    return new URLSearchParams({
      ...(shipmentFilter ? { shipmentNo: shipmentFilter } : {}),
      ...(packageFilter ? { packageNo: packageFilter } : {}),
      ...(island ? { island } : {}),
      ...(system ? { system } : {}),
      ...(unit ? { unit } : {}),
      ...(supplier ? { supplier } : {}),
      ...(origin ? { origin } : {}),
      ...(itemCategoryFilter ? { itemCategory: itemCategoryFilter } : {}),
      ...(shortageOnly ? { shortageOnly: 'true' } : {}),
      ...(damagedOnly ? { damagedOnly: 'true' } : {}),
      ...(discrepancyOnly ? { discrepancyOnly: 'true' } : {}),
      ...(replacedOnly ? { replacedOnly: 'true' } : {}),
      ...(employerStockOnly ? { hasEmployerStock: 'true' } : {}),
      ...(contractorStockOnly ? { hasContractorStock: 'true' } : {}),
      ...(chemicalExpiryFilter ? { chemicalExpiry: chemicalExpiryFilter } : {}),
      ...(fromDate ? { fromDate } : {}),
      ...(toDate ? { toDate } : {}),
      ...(Object.keys(colFilters).length > 0
        ? { colFilters: JSON.stringify(colFilters), calendar: prefs.calendar }
        : {}),
      ...(sortBy && sortDir ? { sortBy, sortDir } : {}),
    });
  }, [
    shipmentFilter,
    packageFilter,
    island,
    system,
    unit,
    supplier,
    origin,
    itemCategoryFilter,
    shortageOnly,
    damagedOnly,
    discrepancyOnly,
    replacedOnly,
    employerStockOnly,
    contractorStockOnly,
    chemicalExpiryFilter,
    fromDate,
    toDate,
    colFilters,
    prefs.calendar,
    sortBy,
    sortDir,
  ]);

  const loadSeqRef = useRef(0);

  const loadData = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const params = buildFilterParams();
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));
      const res = await apiRequest<DetailedListResponse>(`/api/detailed?${params.toString()}`);
      if (seq === loadSeqRef.current) {
        setData(res);
      }
    } catch (err) {
      if (seq === loadSeqRef.current && err instanceof ApiError) notify('error', err.message);
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [page, pageSize, buildFilterParams, notify]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  const openCreateModal = useCallback(
    async (overrideShipment?: string, overridePackage?: string) => {
      setEditingId(null);
      setLoadingEditImage(false);
      setImageTouched(false);
      setClosedWarningVisible(false);
      setAckClosed(false);
      setRowError('');
      setItemNoTaken(false);
      setItemNoManual(false);
      setGenDescManual(false);
      setSizeManual(false);
      setIsSubReprocurement(false);
      setIsShortageReprocurement(false);

      const base = emptyDetailedDraft();
      const targetShipment = (overrideShipment ?? shipmentFilter).trim();
      const targetPackage = (overridePackage ?? packageFilter).trim();

      try {
        const lookup = await apiRequest<GeneralLookupResponse>(
          `/api/general/lookup?packingNo=${encodeURIComponent(targetShipment)}&packageNo=${encodeURIComponent(targetPackage)}`,
        );
        setKnownPackings(lookup.packings || []);
        setKnownPackages(lookup.packagesForPacking || []);

        const finalShipment = targetShipment || lookup.lastDetailedDefaults.shipmentNo || '';
        const finalPackage =
          targetPackage ||
          (finalShipment === lookup.lastDetailedDefaults.shipmentNo
            ? lookup.lastDetailedDefaults.packageNo
            : '') ||
          '';

        const check = await apiRequest<PackingDetailedCheckResponse>(
          `/api/packing/check?scope=detailed&packingNo=${encodeURIComponent(finalShipment)}&packageNo=${encodeURIComponent(finalPackage)}`,
        );

        const shared = check.linkedGeneral;
        setLinkedGeneral(shared);
        setClosedWarningVisible(check.isClosed);

        setDraft({
          ...base,
          shipmentNo: finalShipment,
          packageNo: finalPackage,
          itemNo: check.nextSuggestedItemNo || '1',
          countingUnit: normalizeCountingUnitToFa(lookup.lastDetailedDefaults.countingUnit) || 'عدد',
          arrivalDate: shared?.arrivalDate || base.arrivalDate,
          supplier: shared?.supplier || '',
          origin: shared?.dispatchLocation || '',
          island: shared?.island || '',
          system: shared?.system || '',
          subSystem: shared?.subSystem || '',
          unit: shared?.unit || '',
          generalDescription: '',
        });
      } catch {
        setLinkedGeneral(null);
        setDraft({
          ...base,
          shipmentNo: targetShipment,
          packageNo: targetPackage,
          itemNo: '1',
          countingUnit: 'عدد',
        });
      }
      setFormModalOpen(true);
    },
    [shipmentFilter, packageFilter],
  );

  // Trigger modal when user arrives from General post-save prompt
  useEffect(() => {
    if (autoOpenToken > 0 && autoOpenToken !== lastAutoOpenTokenRef.current) {
      lastAutoOpenTokenRef.current = autoOpenToken;
      onConsumeAutoOpen?.();
      if (canEdit) {
        openCreateModal(initialShipmentFilter, initialPackageFilter);
      }
    }
  }, [autoOpenToken, initialShipmentFilter, initialPackageFilter, canEdit, openCreateModal, onConsumeAutoOpen]);

  // Live check when Shipment No, Package No, or Item No changes inside the modal
  useEffect(() => {
    if (!formModalOpen) return;
    const pk = (draft.shipmentNo || '').trim();
    const pkg = (draft.packageNo || '').trim();
    const itm = (draft.itemNo || '').trim();
    if (!pk) {
      setLinkedGeneral(null);
      setKnownPackages([]);
      setItemNoTaken(false);
      setClosedWarningVisible(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const [check, lookup] = await Promise.all([
          apiRequest<PackingDetailedCheckResponse>(
            `/api/packing/check?scope=detailed&packingNo=${encodeURIComponent(pk)}&packageNo=${encodeURIComponent(pkg)}&itemNo=${encodeURIComponent(itm)}${
              editingId ? `&excludeId=${encodeURIComponent(editingId)}` : ''
            }`,
          ),
          apiRequest<GeneralLookupResponse>(
            `/api/general/lookup?packingNo=${encodeURIComponent(pk)}&packageNo=${encodeURIComponent(pkg)}`,
          ),
        ]);
        setKnownPackings(lookup.packings || []);
        setKnownPackages(lookup.packagesForPacking || []);
        setClosedWarningVisible(check.isClosed);
        setItemNoTaken(Boolean(check.itemNoTaken));
        setLinkedGeneral(check.linkedGeneral);

        if (!editingId) {
          setDraft((prev) => {
            const shared = check.linkedGeneral;
            const next = { ...prev };
            if (!itemNoManual && check.nextSuggestedItemNo) {
              next.itemNo = check.nextSuggestedItemNo;
            }
            if (shared) {
              if (shared.arrivalDate) next.arrivalDate = shared.arrivalDate;
              if (shared.supplier) next.supplier = shared.supplier;
              if (shared.dispatchLocation) next.origin = shared.dispatchLocation;
              if (shared.island) next.island = shared.island;
              if (shared.system) next.system = shared.system;
              if (shared.subSystem) next.subSystem = shared.subSystem;
              if (shared.unit) next.unit = shared.unit;
            }
            return next;
          });
        }
      } catch {
        // Ignore transient lookup issues
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [formModalOpen, draft.shipmentNo, draft.packageNo, draft.itemNo, editingId, itemNoManual]);

  const items = data?.items || [];
  const selectedRows = useMemo(() => Object.values(selectedMap), [selectedMap]);
  const selectedIds = useMemo(
    () => (allFilteredIds !== null ? allFilteredIds : selectedRows.map((r) => r.id)),
    [allFilteredIds, selectedRows],
  );
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedCount = selectedIds.length;

  const activeSummary = useMemo(() => {
    if (allFilteredIds !== null) {
      return (
        data?.filteredSummary || {
          count: 0,
          grossWeightSum: 0,
          netWeightSum: 0,
          weighbridgeWeightSum: 0,
          freightCostSum: 0,
          packingQtySum: 0,
          actualQtySum: 0,
          effectiveActualQtySum: 0,
          shortageSum: 0,
          surplusSum: 0,
          damagedQtySum: 0,
          gcvDeliveredSum: 0,
          mapnaInventorySum: 0,
          contractorInventorySum: 0,
          mivContractorQtySum: 0,
          smrContractorQtySum: 0,
          smrMapnaQtySum: 0,
          mivMapnaQtySum: 0,
          transitAmountSum: 0,
        }
      );
    }
    if (selectedRows.length > 0) {
      return computeSelectionFormulaSummary({ detailed: selectedRows });
    }
    return (
      data?.filteredSummary || {
        count: 0,
        grossWeightSum: 0,
        netWeightSum: 0,
        weighbridgeWeightSum: 0,
        freightCostSum: 0,
        packingQtySum: 0,
        actualQtySum: 0,
        effectiveActualQtySum: 0,
        shortageSum: 0,
        surplusSum: 0,
        damagedQtySum: 0,
        gcvDeliveredSum: 0,
        mapnaInventorySum: 0,
        contractorInventorySum: 0,
        mivContractorQtySum: 0,
        smrContractorQtySum: 0,
        smrMapnaQtySum: 0,
        mivMapnaQtySum: 0,
        transitAmountSum: 0,
      }
    );
  }, [allFilteredIds, selectedRows, data]);

  type DetailedGroupId =
    | 'base'
    | 'packing'
    | 'specs'
    | 'quantities'
    | 'usage'
    | 'opening'
    | 'substitution'
    | 'balance'
    | 'gcv'
    | 'miv'
    | 'smr'
    | 'stocktake'
    | 'classification';

  const groupMeta = useMemo<
    Record<DetailedGroupId, { labelFa: string; labelEn: string; bandClass: string; subHeadClass: string }>
  >(
    () => ({
      base: {
        labelFa: 'پایه',
        labelEn: 'Base',
        bandClass: 'border-t-2 border-t-slate-400 bg-slate-500/8 text-slate-700 dark:text-slate-300',
        subHeadClass: 'bg-slate-500/[0.04]',
      },
      packing: {
        labelFa: 'اطلاعات پکینگ لیست',
        labelEn: 'Packing List Info',
        bandClass: 'border-t-2 border-t-teal-600 bg-teal-500/10 text-teal-800 dark:text-teal-300',
        subHeadClass: 'bg-teal-500/[0.04]',
      },
      specs: {
        labelFa: 'مشخصات تجهیزات',
        labelEn: 'Equipment Specs',
        bandClass: 'border-t-2 border-t-sky-600 bg-sky-500/10 text-sky-800 dark:text-sky-300',
        subHeadClass: 'bg-sky-500/[0.04]',
      },
      quantities: {
        labelFa: 'تعداد تجهیزات',
        labelEn: 'Quantities & Stock',
        bandClass: 'border-t-2 border-t-emerald-600 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
        subHeadClass: 'bg-emerald-500/[0.04]',
      },
      usage: {
        labelFa: 'محل مصرف',
        labelEn: 'Usage Location',
        bandClass: 'border-t-2 border-t-indigo-500 bg-indigo-500/10 text-indigo-800 dark:text-indigo-300',
        subHeadClass: 'bg-indigo-500/[0.04]',
      },
      opening: {
        labelFa: 'وضعیت بازگشایی',
        labelEn: 'Opening & Discrepancy',
        bandClass: 'border-t-2 border-t-amber-600 bg-amber-500/10 text-amber-800 dark:text-amber-300',
        subHeadClass: 'bg-amber-500/[0.04]',
      },
      substitution: {
        labelFa: 'جایگزینی تجهیزات',
        labelEn: 'Substitution',
        bandClass: 'border-t-2 border-t-purple-600 bg-purple-500/10 text-purple-800 dark:text-purple-300',
        subHeadClass: 'bg-purple-500/[0.04]',
      },
      balance: {
        labelFa: 'بالانس متریال',
        labelEn: 'Material Balance',
        bandClass: 'border-t-2 border-t-cyan-600 bg-cyan-500/10 text-cyan-800 dark:text-cyan-300',
        subHeadClass: 'bg-cyan-500/[0.04]',
      },
      gcv: {
        labelFa: 'رسید مصرف',
        labelEn: 'Consumption Receipt',
        bandClass: 'border-t-2 border-t-lime-600 bg-lime-500/10 text-lime-800 dark:text-lime-300',
        subHeadClass: 'bg-lime-500/[0.04]',
      },
      miv: {
        labelFa: 'حواله متریال',
        labelEn: 'Material Issue (MIV)',
        bandClass: 'border-t-2 border-t-blue-600 bg-blue-500/10 text-blue-800 dark:text-blue-300',
        subHeadClass: 'bg-blue-500/[0.04]',
      },
      smr: {
        labelFa: 'برگشت متریال',
        labelEn: 'Material Return (SMR)',
        bandClass: 'border-t-2 border-t-rose-600 bg-rose-500/10 text-rose-800 dark:text-rose-300',
        subHeadClass: 'bg-rose-500/[0.04]',
      },
      stocktake: {
        labelFa: 'انبارگردانی',
        labelEn: 'Stocktake',
        bandClass: 'border-t-2 border-t-orange-600 bg-orange-500/10 text-orange-800 dark:text-orange-300',
        subHeadClass: 'bg-orange-500/[0.04]',
      },
      classification: {
        labelFa: 'دسته‌بندی تخصصی',
        labelEn: 'Specialized Class',
        bandClass: 'border-t-2 border-t-fuchsia-600 bg-fuchsia-500/10 text-fuchsia-800 dark:text-fuchsia-300',
        subHeadClass: 'bg-fuchsia-500/[0.04]',
      },
    }),
    [],
  );

  // Ordered strictly in semantic operational groups; extra columns stay hidden until user enables "نمایش ستون‌های اضافی"
  const columns = useMemo(
    () => [
      // 1. پایه
      { key: 'rowNo', group: 'base' as DetailedGroupId, header: t.headers.rowNo, isNum: true, isLtr: true, get: (r: DetailedComputed) => r.rowNo },
      { key: 'arrivalDate', group: 'base' as DetailedGroupId, header: t.headers.arrivalDate, isDate: true, isLtr: true, get: (r: DetailedComputed) => r.arrivalDate },

      // 2. اطلاعات پکینگ لیست
      { key: 'shipmentNo', group: 'packing' as DetailedGroupId, header: t.headers.shipmentNo, isLtr: true, get: (r: DetailedComputed) => r.shipmentNo },
      { key: 'packageNo', group: 'packing' as DetailedGroupId, header: t.headers.packageNo, isLtr: true, get: (r: DetailedComputed) => r.packageNo },
      { key: 'itemNo', group: 'packing' as DetailedGroupId, header: t.headers.itemNo, isLtr: true, get: (r: DetailedComputed) => r.itemNo },

      // 3. مشخصات تجهیزات
      { key: 'generalDescription', group: 'specs' as DetailedGroupId, header: t.headers.generalDescription, hideInTable: true, get: (r: DetailedComputed) => r.generalDescription },
      { key: 'cableStartNumber', group: 'specs' as DetailedGroupId, header: t.headers.cableStartNumber, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.cableStartNumber || '' },
      { key: 'cableEndNumber', group: 'specs' as DetailedGroupId, header: t.headers.cableEndNumber, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.cableEndNumber || '' },
      { key: 'description', group: 'specs' as DetailedGroupId, header: t.headers.description, get: (r: DetailedComputed) => r.description },
      { key: 'size', group: 'specs' as DetailedGroupId, header: t.headers.size, isLtr: true, get: (r: DetailedComputed) => r.size },
      { key: 'itemCode', group: 'specs' as DetailedGroupId, header: t.headers.itemCode, isLtr: true, get: (r: DetailedComputed) => r.itemCode },
      { key: 'storageLocation', group: 'specs' as DetailedGroupId, header: t.headers.storageLocation, get: (r: DetailedComputed) => r.storageLocation },
      { key: 'receiver', group: 'specs' as DetailedGroupId, header: t.headers.receiver, hideInTable: true, get: (r: DetailedComputed) => r.receiver },
      { key: 'supplier', group: 'specs' as DetailedGroupId, header: t.headers.supplier, hideInTable: true, get: (r: DetailedComputed) => r.supplier },
      { key: 'origin', group: 'specs' as DetailedGroupId, header: t.headers.origin, hideInTable: true, get: (r: DetailedComputed) => r.origin },
      { key: 'mtoRef', group: 'specs' as DetailedGroupId, header: t.headers.mtoRef, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.mtoRef },
      { key: 'notes', group: 'specs' as DetailedGroupId, header: t.headers.merNotes, hideInTable: true, get: (r: DetailedComputed) => r.notes },

      // 4. تعداد تجهیزات
      { key: 'packingQty', group: 'quantities' as DetailedGroupId, header: t.headers.packingQty, isNum: true, isLtr: true, get: (r: DetailedComputed) => r.packingQty },
      { key: 'actualQty', group: 'quantities' as DetailedGroupId, header: t.headers.actualQty, isNum: true, isLtr: true, get: (r: DetailedComputed) => r.actualQty },
      { key: 'shortage', group: 'quantities' as DetailedGroupId, header: t.headers.shortage, isNum: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => (r.shortage > 0 ? r.shortage : null) },
      { key: 'surplus', group: 'quantities' as DetailedGroupId, header: t.headers.surplus, isNum: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => (r.surplus > 0 ? r.surplus : null) },
      { key: 'damagedQty', group: 'quantities' as DetailedGroupId, header: t.headers.damagedQty, isNum: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.damagedQty },
      {
        key: 'countingUnit',
        group: 'quantities' as DetailedGroupId,
        header: t.headers.countingUnit,
        isLtr: !isFa,
        get: (r: DetailedComputed) => formatCountingUnit(r.countingUnit, prefs.language),
      },
      {
        key: 'mapnaInventory',
        group: 'quantities' as DetailedGroupId,
        header: t.headers.mapnaInventory,
        isNum: true,
        isLtr: true,
        get: (r: DetailedComputed) => (r.opiPending ? null : r.mapnaInventory),
      },
      {
        key: 'contractorInventory',
        group: 'quantities' as DetailedGroupId,
        header: t.headers.contractorInventory,
        isNum: true,
        isLtr: true,
        get: (r: DetailedComputed) => (r.opiPending ? null : r.contractorInventory),
      },

      // 5. محل مصرف
      { key: 'island', group: 'usage' as DetailedGroupId, header: t.headers.island, hideInTable: true, get: (r: DetailedComputed) => r.island },
      { key: 'system', group: 'usage' as DetailedGroupId, header: t.headers.system, hideInTable: true, get: (r: DetailedComputed) => r.system },
      { key: 'subSystem', group: 'usage' as DetailedGroupId, header: t.headers.subSystem, get: (r: DetailedComputed) => r.subSystem },
      { key: 'unit', group: 'usage' as DetailedGroupId, header: t.headers.unit, hideInTable: true, get: (r: DetailedComputed) => r.unit },

      // 6. وضعیت بازگشایی
      { key: 'opiNo', group: 'opening' as DetailedGroupId, header: t.headers.opiNo, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.opiNo },
      { key: 'opiDate', group: 'opening' as DetailedGroupId, header: t.headers.opiDate, isDate: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.opiDate },
      { key: 'merNo', group: 'opening' as DetailedGroupId, header: t.headers.merNo, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.merNo },
      { key: 'merStatus', group: 'opening' as DetailedGroupId, header: t.headers.merStatus, hideInTable: true, get: (r: DetailedComputed) => r.merStatus },
      { key: 'merDescription', group: 'opening' as DetailedGroupId, header: t.headers.merDescription, hideInTable: true, get: (r: DetailedComputed) => r.merDescription },

      // 7. جایگزینی تجهیزات
      { key: 'repNo', group: 'substitution' as DetailedGroupId, header: t.headers.repNo, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.repNo },
      { key: 'repStatus', group: 'substitution' as DetailedGroupId, header: t.headers.repStatus, hideInTable: true, get: (r: DetailedComputed) => r.repStatus },
      { key: 'repReprocured', group: 'substitution' as DetailedGroupId, header: t.headers.repReprocured, hideInTable: true, get: (r: DetailedComputed) => r.repReprocured || '' },
      { key: 'repDescription', group: 'substitution' as DetailedGroupId, header: t.headers.repDescription, hideInTable: true, get: (r: DetailedComputed) => r.repDescription },

      // 8. بالانس متریال
      { key: 'materialBalanceNo', group: 'balance' as DetailedGroupId, header: t.headers.materialBalanceNo, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.materialBalanceNo },
      { key: 'balanceStatus', group: 'balance' as DetailedGroupId, header: t.headers.balanceStatus, hideInTable: true, get: (r: DetailedComputed) => r.balanceStatus },

      // 9. رسید مصرف
      { key: 'gcvReceiptNo', group: 'gcv' as DetailedGroupId, header: t.headers.gcvReceiptNo, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.gcvReceiptNo },
      { key: 'gcvDeliveredQty', group: 'gcv' as DetailedGroupId, header: t.headers.gcvDeliveredQty, isNum: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.gcvDeliveredQty },

      // 10. حواله متریال
      { key: 'mivContractorNo', group: 'miv' as DetailedGroupId, header: t.headers.mivContractorNo, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.mivContractorNo },
      { key: 'mivContractorDate', group: 'miv' as DetailedGroupId, header: t.headers.mivContractorDate, isDate: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.mivContractorDate },
      { key: 'mivContractorQty', group: 'miv' as DetailedGroupId, header: t.headers.mivContractorQty, isNum: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.mivContractorQty },
      { key: 'mivReceiver', group: 'miv' as DetailedGroupId, header: t.headers.mivReceiver, hideInTable: true, get: (r: DetailedComputed) => r.mivReceiver || '' },

      // 11. برگشت متریال
      { key: 'smrContractorNo', group: 'smr' as DetailedGroupId, header: t.headers.smrContractorNo, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.smrContractorNo },
      { key: 'smrContractorDate', group: 'smr' as DetailedGroupId, header: t.headers.smrContractorDate, isDate: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.smrContractorDate },
      { key: 'smrContractorQty', group: 'smr' as DetailedGroupId, header: t.headers.smrContractorQty, isNum: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.smrContractorQty },
      { key: 'smrMapnaNo', group: 'smr' as DetailedGroupId, header: t.headers.smrMapnaNo, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.smrMapnaNo },
      { key: 'smrMapnaDate', group: 'smr' as DetailedGroupId, header: t.headers.smrMapnaDate, isDate: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.smrMapnaDate },
      { key: 'smrMapnaQty', group: 'smr' as DetailedGroupId, header: t.headers.smrMapnaQty, isNum: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.smrMapnaQty },
      { key: 'smrDeliverer', group: 'smr' as DetailedGroupId, header: t.headers.smrDeliverer, hideInTable: true, get: (r: DetailedComputed) => r.smrDeliverer || '' },

      // 12. انبارگردانی
      { key: 'stocktakeStatus', group: 'stocktake' as DetailedGroupId, header: t.headers.stocktakeStatus, hideInTable: true, get: (r: DetailedComputed) => r.stocktakeStatus || '' },
      { key: 'stocktakeDate', group: 'stocktake' as DetailedGroupId, header: t.headers.stocktakeDate, isDate: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.stocktakeDate || '' },

      // 13. دسته‌بندی تخصصی
      {
        key: 'itemCategory',
        group: 'classification' as DetailedGroupId,
        header: t.headers.itemCategory,
        hideInTable: true,
        get: (r: DetailedComputed) =>
          r.itemCategory ? t.itemCategories[r.itemCategory] : t.itemCategories.standard,
      },
      { key: 'chemicalType', group: 'classification' as DetailedGroupId, header: t.headers.chemicalType, hideInTable: true, get: (r: DetailedComputed) => r.chemicalType || '' },
      { key: 'productionDate', group: 'classification' as DetailedGroupId, header: t.headers.productionDate, isDate: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.productionDate || '' },
      { key: 'expirationDate', group: 'classification' as DetailedGroupId, header: t.headers.expirationDate, isDate: true, isLtr: true, hideInTable: true, get: (r: DetailedComputed) => r.expirationDate || '' },
    ],
    [t, isFa, prefs.language],
  );

  // Extra columns are hidden by default until user enables "نمایش ستون‌های اضافی"
  const visibleColumns = useMemo(() => {
    return showExtraCols ? columns : columns.filter((col) => !col.hideInTable);
  }, [columns, showExtraCols]);

  // Compute contiguous 2-tier group header segments matching visibleColumns
  const visibleColumnGroups = useMemo(() => {
    const segments: Array<{ group: DetailedGroupId; colSpan: number }> = [];
    for (const col of visibleColumns) {
      const last = segments[segments.length - 1];
      if (last && last.group === col.group) {
        last.colSpan += 1;
      } else {
        segments.push({ group: col.group, colSpan: 1 });
      }
    }
    return segments;
  }, [visibleColumns]);

  const openEditModal = async (row: DetailedComputed) => {
    setEditingId(row.id);
    setDraft({ ...row });
    setImageTouched(false);
    setLoadingEditImage(Boolean(row.hasImage));
    setRowError('');
    setAckClosed(false);
    setItemNoTaken(false);
    setItemNoManual(true);
    setGenDescManual(Boolean(row.generalDescription));
    setSizeManual(Boolean(row.size));
    setIsSubReprocurement(false);
    setIsShortageReprocurement(false);
    setFormModalOpen(true);

    if (row.hasImage) {
      apiRequest<{ itemImage: string; itemImageThumb: string }>(`/api/detailed/${row.id}/image`)
        .then((imgRes) => {
          setDraft((prev) =>
            prev.id === row.id
              ? {
                  ...prev,
                  itemImage: imgRes.itemImage || prev.itemImage || '',
                  itemImageThumb: imgRes.itemImageThumb || prev.itemImageThumb || '',
                }
              : prev,
          );
        })
        .catch(() => {})
        .finally(() => setLoadingEditImage(false));
    }

    try {
      const [check, lookup] = await Promise.all([
        apiRequest<PackingDetailedCheckResponse>(
          `/api/packing/check?scope=detailed&packingNo=${encodeURIComponent(row.shipmentNo)}&packageNo=${encodeURIComponent(row.packageNo)}&itemNo=${encodeURIComponent(row.itemNo)}&excludeId=${encodeURIComponent(row.id)}`,
        ),
        apiRequest<GeneralLookupResponse>(
          `/api/general/lookup?packingNo=${encodeURIComponent(row.shipmentNo)}&packageNo=${encodeURIComponent(row.packageNo)}`,
        ),
      ]);
      setClosedWarningVisible(check.isClosed);
      setLinkedGeneral(check.linkedGeneral);
      setKnownPackings(lookup.packings || []);
      setKnownPackages(lookup.packagesForPacking || []);
    } catch {
      setClosedWarningVisible(false);
      setLinkedGeneral(null);
    }
  };

  const handlePackingQtyChange = (valStr: string) => {
    const qty = valStr.trim() === '' ? null : Number(valStr);
    setDraft((prev) => {
      const currentUnit = (prev.countingUnit || '').trim();
      const upper = currentUnit.toUpperCase();
      let nextUnit = currentUnit;
      if (!currentUnit || upper === 'PC' || upper === 'PCS') {
        if (qty !== null && Number.isFinite(qty)) {
          nextUnit = isFa ? 'عدد' : qty === 1 ? 'PC' : 'PCs';
        }
      }
      return { ...prev, packingQty: qty, countingUnit: nextUnit };
    });
  };

  const submitDetailedForm = async (
    mode: 'close' | 'next',
    opts?: { skipPkgCountCheck?: boolean; navigateGeneralAfter?: boolean },
  ) => {
    setRowError('');
    if (!draft.shipmentNo?.trim()) {
      setRowError(isFa ? 'شماره پکینگ لیست / محموله الزامی است.' : 'Shipment / Packing List No. is required.');
      return;
    }
    if (!draft.description?.trim()) {
      setRowError(isFa ? 'شرح کالا الزامی است.' : 'Description is required.');
      return;
    }
    if (draft.packingQty === null || draft.packingQty === undefined) {
      setRowError(isFa ? 'مقدار پکینگ الزامی است.' : 'Packing Qty is required.');
      return;
    }
    if (itemNoTaken) {
      setRowError(
        isFa
          ? `شماره آیتم ${draft.itemNo} برای پکینگ «${draft.shipmentNo}» و نگله «${draft.packageNo || '-'}» تکراری است.`
          : `Item No. ${draft.itemNo} already exists for Packing "${draft.shipmentNo}" and Package "${draft.packageNo || '-'}".`,
      );
      return;
    }

    if (draft.itemCategory === 'chemicals' && !draft.chemicalType?.trim() && !draft.expirationDate?.trim()) {
      setRowError(
        isFa
          ? 'برای مواد شیمیایی حداقل نوع ماده شیمیایی یا تاریخ انقضاء را وارد کنید.'
          : 'For chemicals, please enter chemical type or expiration date.',
      );
      return;
    }

    if (
      !editingId &&
      !opts?.skipPkgCountCheck &&
      linkedGeneral?.expectedItemCount &&
      linkedGeneral.expectedItemCount > 0
    ) {
      const declared = linkedGeneral.expectedItemCount;
      const existingCount = linkedGeneral.existingDetailedCount || 0;
      const projectedCount = existingCount + 1;
      if (projectedCount > declared) {
        setPkgCountAlert({
          type: 'over',
          mode,
          shipmentNo: (draft.shipmentNo || '').trim(),
          packageNo: (draft.packageNo || '').trim() || '-',
          declared,
          projectedCount,
          existingCount,
        });
        return;
      }
      if (mode === 'close' && projectedCount < declared) {
        setPkgCountAlert({
          type: 'under',
          mode,
          shipmentNo: (draft.shipmentNo || '').trim(),
          packageNo: (draft.packageNo || '').trim() || '-',
          declared,
          projectedCount,
          existingCount,
        });
        return;
      }
    }

    const finalGenDesc = draft.generalDescription?.trim()
      ? formatGeneralDescriptionCase(draft.generalDescription)
      : inferGeneralDescription(draft.description || '');

    const isChem = draft.itemCategory === 'chemicals';
    const itemCategoryVal = draft.itemCategory || '';
    const chemTypeVal = isChem ? (draft.chemicalType || '').trim() : '';
    const prodDateVal = isChem ? (draft.productionDate || '').trim() : '';
    const expDateVal = isChem ? (draft.expirationDate || '').trim() : '';
    const isCableFinal = isCableGeneralDescription(finalGenDesc);
    const cableStartVal = isCableFinal ? (draft.cableStartNumber || '').trim() : '';
    const cableEndVal = isCableFinal ? (draft.cableEndNumber || '').trim() : '';

    setSaving(true);
    try {
      if (editingId) {
        const payload: Partial<DetailedEntry> & { acknowledgeClosed: boolean } = {
          ...draft,
          generalDescription: finalGenDesc,
          cableStartNumber: cableStartVal,
          cableEndNumber: cableEndVal,
          itemCategory: itemCategoryVal,
          chemicalType: chemTypeVal,
          productionDate: prodDateVal,
          expirationDate: expDateVal,
          acknowledgeClosed: ackClosed,
        };
        delete payload.rowNo;
        if (!imageTouched) {
          delete payload.itemImage;
          delete payload.itemImageThumb;
        }
        const patchRes = await apiRequest<{ item?: DetailedComputed }>(`/api/detailed/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('success', isFa ? 'آیتم جزئیات ویرایش شد.' : 'Detailed item updated.');
        setFormModalOpen(false);
        if (isSubReprocurement || isShortageReprocurement) {
          const saved = patchRes?.item;
          setReprocModalState({
            open: true,
            sourceItem: {
              id: saved?.id || editingId,
              shipmentNo: saved?.shipmentNo || draft.shipmentNo || '',
              packingQty: Number(saved?.packingQty ?? draft.packingQty ?? 0),
              countingUnit: saved?.countingUnit || draft.countingUnit || '',
              itemCode: saved?.itemCode || draft.itemCode || '',
              description: saved?.description || draft.description || '',
              generalDescription: saved?.generalDescription || finalGenDesc || '',
            },
            enableSub: isSubReprocurement,
            enableShortage: isShortageReprocurement,
          });
          setIsSubReprocurement(false);
          setIsShortageReprocurement(false);
        }
      } else {
        const payload: Partial<DetailedEntry> & { acknowledgeClosed: boolean } = {
          arrivalDate: draft.arrivalDate,
          supplier: draft.supplier,
          origin: draft.origin,
          shipmentNo: draft.shipmentNo,
          packageNo: draft.packageNo,
          itemNo: draft.itemNo,
          generalDescription: finalGenDesc,
          cableStartNumber: cableStartVal,
          cableEndNumber: cableEndVal,
          description: draft.description,
          size: draft.size?.trim() || inferSizeFromDescription(draft.description),
          itemCode: draft.itemCode,
          packingQty: draft.packingQty ?? null,
          actualQty: draft.actualQty ?? draft.packingQty ?? null,
          damagedQty: null,
          countingUnit: draft.countingUnit,
          island: draft.island,
          system: draft.system,
          subSystem: draft.subSystem,
          unit: draft.unit,
          storageLocation: draft.storageLocation,
          receiver: draft.receiver,
          itemCategory: itemCategoryVal,
          chemicalType: chemTypeVal,
          productionDate: prodDateVal,
          expirationDate: expDateVal,
          ...(draft.itemImage
            ? {
                itemImage: draft.itemImage,
                itemImageThumb: draft.itemImageThumb || draft.itemImage,
              }
            : {}),
          notes: draft.notes,
          acknowledgeClosed: ackClosed,
        };
        const postRes = await apiRequest<{ item?: DetailedComputed }>('/api/detailed', {
          method: 'POST',
          body: JSON.stringify(payload),
        });

        const shouldOpenReproc = isSubReprocurement || isShortageReprocurement;
        const reprocSource: ReprocurementSourceSummary | null = shouldOpenReproc
          ? {
              id: postRes?.item?.id || '',
              shipmentNo: postRes?.item?.shipmentNo || draft.shipmentNo || '',
              packingQty: Number(postRes?.item?.packingQty ?? draft.packingQty ?? 0),
              countingUnit: postRes?.item?.countingUnit || draft.countingUnit || '',
              itemCode: postRes?.item?.itemCode || draft.itemCode || '',
              description: postRes?.item?.description || draft.description || '',
              generalDescription: postRes?.item?.generalDescription || finalGenDesc || '',
            }
          : null;
        const enableSubFlag = isSubReprocurement;
        const enableShortageFlag = isShortageReprocurement;

        triggerAutoSnapshot(`Detailed ${draft.shipmentNo}`);
        onDataChanged();
        loadData();

        if (mode === 'next') {
          const pk = (draft.shipmentNo || '').trim();
          const pkg = (draft.packageNo || '').trim();
          const check = await apiRequest<PackingDetailedCheckResponse>(
            `/api/packing/check?scope=detailed&packingNo=${encodeURIComponent(pk)}&packageNo=${encodeURIComponent(pkg)}`,
          ).catch(() => null);

          notify(
            'success',
            isFa
              ? `آیتم ${draft.itemNo} ثبت شد — آماده ثبت آیتم ${check?.nextSuggestedItemNo || 'بعدی'}`
              : `Item ${draft.itemNo} saved — ready for item ${check?.nextSuggestedItemNo || 'next'}`,
          );

          setLinkedGeneral(check?.linkedGeneral || linkedGeneral);
          setGenDescManual(false);
          setSizeManual(false);
          setItemNoManual(false);
          setItemNoTaken(false);
          setIsSubReprocurement(false);
          setIsShortageReprocurement(false);
          setDraft((prev) => ({
            ...emptyDetailedDraft(),
            shipmentNo: prev.shipmentNo,
            packageNo: prev.packageNo,
            itemNo: check?.nextSuggestedItemNo || String((Number(prev.itemNo) || 0) + 1),
            arrivalDate: prev.arrivalDate,
            supplier: prev.supplier,
            origin: prev.origin,
            island: prev.island,
            system: prev.system,
            subSystem: prev.subSystem,
            unit: prev.unit,
            countingUnit: normalizeCountingUnitToFa(prev.countingUnit) || 'عدد',
          }));
          if (shouldOpenReproc && reprocSource) {
            setReprocModalState({
              open: true,
              sourceItem: reprocSource,
              enableSub: enableSubFlag,
              enableShortage: enableShortageFlag,
            });
          }
          setSaving(false);
          return;
        } else {
          notify('success', isFa ? 'جزئیات آیتم ثبت و فرم بسته شد.' : 'Detailed item saved and closed.');
          setFormModalOpen(false);
          setIsSubReprocurement(false);
          setIsShortageReprocurement(false);
          if (shouldOpenReproc && reprocSource) {
            setReprocModalState({
              open: true,
              sourceItem: reprocSource,
              enableSub: enableSubFlag,
              enableShortage: enableShortageFlag,
            });
          } else if (opts?.navigateGeneralAfter) {
            onNavigateGeneral?.();
          }
        }
      }

      if (editingId) {
        triggerAutoSnapshot(`Detailed ${draft.shipmentNo}`);
        onDataChanged();
        loadData();
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'CLOSED_PACKING_WARNING') {
          setClosedWarningVisible(true);
        }
        setRowError(err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitDetailedForm('close');
  };

  const handleSubmitBackfill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backfillTarget) return;
    const qtyNum = Number(backfillQty);
    if (!qtyNum || qtyNum <= 0) return;

    try {
      await apiRequest(`/api/detailed/${backfillTarget.id}/backfill`, {
        method: 'POST',
        body: JSON.stringify({
          qty: qtyNum,
          arrivalDate: backfillDate,
          shipmentNo: backfillShipmentNo.trim() || backfillTarget.shipmentNo,
          packageNo: backfillPackageNo.trim(),
          note: backfillNote.trim(),
        }),
      });
      notify(
        'success',
        isFa ? 'جبران کسری با موفقیت ثبت شد.' : 'Shortage fulfillment recorded.',
      );
      setBackfillTarget(null);
      setBackfillQty('');
      setBackfillNote('');
      triggerAutoSnapshot(`Backfill ${backfillTarget.rowNo}`);
      onDataChanged();
      loadData();
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
    }
  };

  useEffect(() => {
    if (!deleteTarget) {
      setDeleteImpactGeneralRows([]);
      return;
    }
    let cancelled = false;
    apiRequest<{ affectedGeneralRows: LinkedGeneralSummary[] }>('/api/detailed/delete-impact', {
      method: 'POST',
      body: JSON.stringify({ ids: [deleteTarget.id] }),
    })
      .then((res) => {
        if (!cancelled) setDeleteImpactGeneralRows(res.affectedGeneralRows || []);
      })
      .catch(() => {
        if (!cancelled) setDeleteImpactGeneralRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [deleteTarget]);

  useEffect(() => {
    if (!bulkDeleteOpen || selectedIds.length === 0) {
      setBulkDeleteImpactGeneralRows([]);
      setBulkDeleteCascadeGeneral(false);
      return;
    }
    let cancelled = false;
    apiRequest<{ affectedGeneralRows: LinkedGeneralSummary[] }>('/api/detailed/delete-impact', {
      method: 'POST',
      body: JSON.stringify({ ids: selectedIds }),
    })
      .then((res) => {
        if (!cancelled) setBulkDeleteImpactGeneralRows(res.affectedGeneralRows || []);
      })
      .catch(() => {
        if (!cancelled) setBulkDeleteImpactGeneralRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [bulkDeleteOpen, selectedIds]);

  const handleConfirmDelete = async (cascadeGeneral: boolean) => {
    if (!deleteTarget) return;
    try {
      const res = await apiRequest<{ ok: boolean; trashedGeneralCount?: number }>(
        `/api/detailed/${deleteTarget.id}?cascadeGeneral=${cascadeGeneral ? 'true' : 'false'}`,
        { method: 'DELETE' },
      );
      notify(
        'success',
        isFa
          ? `ردیف ${deleteTarget.rowNo} به سطل بازیافت منتقل شد${
              res.trashedGeneralCount
                ? ` (${res.trashedGeneralCount.toLocaleString('fa-IR')} ردیف متناظر کلی نیز حذف شد)`
                : ''
            }.`
          : `Row ${deleteTarget.rowNo} moved to Recycle Bin${
              res.trashedGeneralCount ? ` (${res.trashedGeneralCount} matching General row(s) deleted)` : ''
            }.`,
      );
      const deletedId = deleteTarget.id;
      setDeleteTarget(null);
      setDeleteImpactGeneralRows([]);
      setSelectedMap((prev) => {
        if (!prev[deletedId]) return prev;
        const next = { ...prev };
        delete next[deletedId];
        return next;
      });
      setAllFilteredIds((prev) => {
        if (!prev) return prev;
        const next = prev.filter((id) => id !== deletedId);
        return next.length > 0 ? next : null;
      });
      onDataChanged();
      loadData();
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
    }
  };

  const clearSelection = useCallback(() => {
    setSelectedMap({});
    setAllFilteredIds(null);
  }, []);

  const handleBulkEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    const cleanPatch: Record<string, string> = {};
    for (const [k, v] of Object.entries(bulkPatch)) {
      if (k === 'itemCategory') {
        if (v === 'standard') cleanPatch[k] = '';
        else if (v) cleanPatch[k] = v;
        continue;
      }
      if (typeof v === 'string' && v.trim()) {
        cleanPatch[k] = v.trim();
      }
    }
    if (Object.keys(cleanPatch).length === 0) {
      notify('error', isFa ? 'حداقل یک فیلد را برای ویرایش گروهی پر کنید.' : 'Enter at least one field to update.');
      return;
    }
    setBulkBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; updatedCount: number }>('/api/detailed/bulk', {
        method: 'PATCH',
        body: JSON.stringify({ ids: selectedIds, patch: cleanPatch }),
      });
      notify(
        'success',
        isFa
          ? `ویرایش گروهی برای ${formatDisplayNumber(res.updatedCount, 'fa')} ردیف انجام شد.`
          : `Updated ${res.updatedCount} rows.`,
      );
      setBulkEditOpen(false);
      setBulkPatch({
        arrivalDate: '', supplier: '', origin: '', island: '', system: '', subSystem: '',
        unit: '', storageLocation: '', receiver: '', countingUnit: '', itemCategory: '',
        chemicalType: '', productionDate: '', expirationDate: '', merStatus: '', repStatus: '',
      });
      clearSelection();
      triggerAutoSnapshot('Bulk Edit Detailed');
      onDataChanged();
      loadData();
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDeleteConfirm = async () => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; deletedCount: number; trashedGeneralCount?: number }>(
        '/api/detailed/bulk-delete',
        {
          method: 'POST',
          body: JSON.stringify({
            ids: selectedIds,
            cascadeGeneral: bulkDeleteCascadeGeneral,
          }),
        },
      );
      notify(
        'success',
        isFa
          ? `${formatDisplayNumber(res.deletedCount, 'fa')} ردیف به سطل بازیافت منتقل شد${
              res.trashedGeneralCount
                ? ` (${formatDisplayNumber(res.trashedGeneralCount, 'fa')} ردیف متناظر کلی نیز حذف شد)`
                : ''
            }.`
          : `Moved ${res.deletedCount} row(s) to Recycle Bin${
              res.trashedGeneralCount ? ` (${res.trashedGeneralCount} matching General row(s) deleted)` : ''
            }.`,
      );
      setBulkDeleteOpen(false);
      setBulkDeleteCascadeGeneral(false);
      setBulkDeleteImpactGeneralRows([]);
      clearSelection();
      triggerAutoSnapshot('Bulk Delete Detailed');
      onDataChanged();
      loadData();
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const toggleRow = (row: DetailedComputed) => {
    if (allFilteredIds !== null) {
      const nextIds = allFilteredIds.includes(row.id)
        ? allFilteredIds.filter((id) => id !== row.id)
        : [...allFilteredIds, row.id];
      setAllFilteredIds(nextIds.length > 0 ? nextIds : null);
      return;
    }
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[row.id]) delete next[row.id];
      else next[row.id] = row;
      return next;
    });
  };

  const toggleAllOnPage = () => {
    if (allFilteredIds !== null) {
      clearSelection();
      return;
    }
    const allSelected = items.length > 0 && items.every((r) => Boolean(selectedMap[r.id]));
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (allSelected) {
        for (const r of items) delete next[r.id];
      } else {
        for (const r of items) next[r.id] = r;
      }
      return next;
    });
  };

  const toggleSelectAllTable = async () => {
    if (allFilteredIds !== null) {
      clearSelection();
      return;
    }
    setSelectingAll(true);
    try {
      const params = buildFilterParams();
      params.set('allIds', 'true');
      const res = await apiRequest<{ ids: string[]; total: number }>(`/api/detailed?${params.toString()}`);
      setAllFilteredIds(res.ids || []);
      setSelectedMap({});
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
    } finally {
      setSelectingAll(false);
    }
  };

  const handleOpenPrint = async () => {
    if (allFilteredIds !== null) {
      if (data && data.totalPages <= 1) {
        setPrintRowsOverride(items.filter((r) => selectedIdSet.has(r.id)));
      } else {
        try {
          const params = buildFilterParams();
          params.set('all', 'true');
          const res = await apiRequest<DetailedListResponse>(`/api/detailed?${params.toString()}`);
          const idSet = new Set(allFilteredIds);
          setPrintRowsOverride((res.items || []).filter((r) => idSet.has(r.id)));
        } catch (err) {
          if (err instanceof ApiError) notify('error', err.message);
          return;
        }
      }
    } else {
      setPrintRowsOverride(null);
    }
    setPrintOpen(true);
  };

  useEffect(() => {
    const onShortcutAction = (e: Event) => {
      const action = (e as CustomEvent<{ action?: string }>).detail?.action;
      if (action === 'print' || action === 'exportExcel') {
        e.preventDefault();
        void handleOpenPrint();
      } else if (action === 'clearFilters') {
        e.preventDefault();
        setColFilters({});
        setSortBy('');
        setPage(1);
        notify('info', isFa ? 'فیلترهای جدول پاک شد.' : 'Table filters cleared.');
      }
    };
    window.addEventListener('samaan:shortcut-action', onShortcutAction);
    return () => window.removeEventListener('samaan:shortcut-action', onShortcutAction);
  });

  const handleAiClassifyDraft = async () => {
    if (!draft.description?.trim()) {
      notify('warning', isFa ? 'ابتدا شرح کالا را وارد کنید تا هوش مصنوعی دسته‌بندی را انجام دهد.' : 'Enter item description first for AI classification.');
      return;
    }
    setAiClassifying(true);
    try {
      const res = await apiRequest<{
        classification: {
          generalDescription?: string;
          itemCategory?: '' | 'special_tools' | 'chemicals' | 'spare_parts';
          chemicalType?: string;
          countingUnit?: string;
          notes?: string;
        };
      }>('/api/ai/classify-item', {
        method: 'POST',
        body: JSON.stringify({
          description: draft.description,
          size: draft.size || '',
          itemCode: draft.itemCode || '',
          lang: prefs.language,
        }),
      });
      const c = res.classification || {};
      if (c.generalDescription) setGenDescManual(true);
      setDraft((prev) => ({
        ...prev,
        generalDescription: c.generalDescription || prev.generalDescription || '',
        itemCategory: c.itemCategory ?? prev.itemCategory ?? '',
        chemicalType: c.chemicalType || prev.chemicalType || '',
        countingUnit: prev.countingUnit || c.countingUnit || '',
        notes: prev.notes || c.notes || '',
      }));
      notify('success', isFa ? 'تکمیل هوشمند فیلدها با هوش مصنوعی انجام شد.' : 'AI item classification applied.');
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
    } finally {
      setAiClassifying(false);
    }
  };

  const handleApplySmartDetailed = async (
    result: DetailedAiExtractionResult,
    mode: 'fill_first' | 'save_all',
  ) => {
    const itemsList = result.items || [];
    if (itemsList.length === 0) return;

    const targetShipment = (result.shipmentNo || draft.shipmentNo || '').trim();
    const targetPackage = (result.packageNo || draft.packageNo || '').trim();

    if (mode === 'fill_first') {
      const first = itemsList[0];
      const desc = first.description || first.generalDescription || '';
      const genDesc = first.generalDescription
        ? formatGeneralDescriptionCase(first.generalDescription)
        : inferGeneralDescription(desc);
      if (first.itemNo) setItemNoManual(true);
      setGenDescManual(Boolean(first.generalDescription));
      setDraft((prev) => ({
        ...prev,
        shipmentNo: targetShipment,
        packageNo: targetPackage,
        itemNo: first.itemNo || prev.itemNo || '1',
        description: desc,
        generalDescription: genDesc,
        size: first.size || prev.size || '',
        itemCode: first.itemCode || prev.itemCode || '',
        mtoRef: first.mtoRef || prev.mtoRef || '',
        packingQty: first.packingQty ?? prev.packingQty ?? null,
        countingUnit: normalizeCountingUnitToFa(first.countingUnit || prev.countingUnit) || 'عدد',
        itemCategory: first.itemCategory || prev.itemCategory || '',
        chemicalType: first.chemicalType || prev.chemicalType || '',
        productionDate: first.productionDate || prev.productionDate || '',
        expirationDate: first.expirationDate || prev.expirationDate || '',
        notes: first.notes || prev.notes || '',
      }));
      notify('success', isFa ? 'اطلاعات آیتم در فرم جایگذاری شد.' : 'Item populated into form.');
      return;
    }

    // Batch save all extracted items
    if (!targetShipment) {
      setRowError(isFa ? 'شماره پکینگ لیست برای ثبت خودکار الزامی است.' : 'Shipment / Packing No. is required.');
      return;
    }
    setSaving(true);
    try {
      let savedCount = 0;
      const baseItemNo = Math.max(1, Number(draft.itemNo) || 1);
      for (let i = 0; i < itemsList.length; i++) {
        const it = itemsList[i];
        const desc = (it.description || it.generalDescription || '').trim();
        if (!desc) continue;
        const genDesc = it.generalDescription
          ? formatGeneralDescriptionCase(it.generalDescription)
          : inferGeneralDescription(desc);
        await apiRequest('/api/detailed', {
          method: 'POST',
          body: JSON.stringify({
            arrivalDate: draft.arrivalDate,
            supplier: draft.supplier,
            origin: draft.origin,
            shipmentNo: targetShipment,
            packageNo: targetPackage,
            itemNo: it.itemNo || String(baseItemNo + i),
            generalDescription: genDesc,
            description: desc,
            size: it.size || inferSizeFromDescription(desc),
            itemCode: it.itemCode || '',
            mtoRef: it.mtoRef || '',
            packingQty: it.packingQty ?? 1,
            actualQty: it.actualQty ?? it.packingQty ?? 1,
            damagedQty: null,
            countingUnit: normalizeCountingUnitToFa(it.countingUnit || draft.countingUnit) || 'عدد',
            itemCategory: it.itemCategory || '',
            chemicalType: it.chemicalType || '',
            productionDate: it.productionDate || '',
            expirationDate: it.expirationDate || '',
            island: draft.island,
            system: draft.system,
            subSystem: draft.subSystem,
            unit: draft.unit,
            storageLocation: draft.storageLocation,
            receiver: draft.receiver,
            notes: it.notes || '',
            acknowledgeClosed: ackClosed,
          }),
        });
        savedCount++;
      }
      notify(
        'success',
        isFa
          ? `${formatDisplayNumber(savedCount, 'fa')} آیتم جزئیات به‌صورت خودکار ثبت شد.`
          : `${savedCount} detailed item(s) saved automatically.`,
      );
      triggerAutoSnapshot(`Smart Detailed ${targetShipment}`);
      onDataChanged();
      loadData();
      setFormModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError) setRowError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const numInput = (val: number | null | undefined) => (val === null || val === undefined ? '' : String(val));

  const hasTopFilters = Boolean(
    island ||
      system ||
      unit ||
      supplier ||
      origin ||
      itemCategoryFilter ||
      fromDate ||
      toDate ||
      shortageOnly ||
      damagedOnly ||
      discrepancyOnly ||
      replacedOnly ||
      employerStockOnly ||
      contractorStockOnly ||
      chemicalExpiryFilter,
  );

  const clearTopFilters = () => {
    setIsland('');
    setSystem('');
    setUnit('');
    setSupplier('');
    setOrigin('');
    setItemCategoryFilter('');
    setFromDate('');
    setToDate('');
    setShortageOnly(false);
    setDamagedOnly(false);
    setDiscrepancyOnly(false);
    setReplacedOnly(false);
    setEmployerStockOnly(false);
    setContractorStockOnly(false);
    setChemicalExpiryFilter('');
    clearSelection();
    setPage(1);
  };

  return (
    <div className="space-y-4 samaan-animate-in">
      {/* Toolbar */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] p-4.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => { setShortageOnly((v) => !v); clearSelection(); setPage(1); }}
              className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
                shortageOnly
                  ? 'border-[var(--status-danger)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{t.shortage.hasShortageBadge}</span>
            </button>

            <button
              type="button"
              onClick={() => { setDamagedOnly((v) => !v); clearSelection(); setPage(1); }}
              className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
                damagedOnly
                  ? 'border-[var(--status-warning)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{t.shortage.hasDamagedBadge}</span>
            </button>

            <button
              type="button"
              onClick={() => { setDiscrepancyOnly((v) => !v); clearSelection(); setPage(1); }}
              className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
                discrepancyOnly
                  ? 'border-[var(--status-warning)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{isFa ? 'دارای مغایرت' : 'Discrepancy'}</span>
            </button>

            <button
              type="button"
              onClick={() => { setReplacedOnly((v) => !v); clearSelection(); setPage(1); }}
              className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
                replacedOnly
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{isFa ? 'جایگزین شده' : 'Replaced'}</span>
            </button>

            <button
              type="button"
              data-testid="filter-employer-stock"
              onClick={() => { setEmployerStockOnly((v) => !v); clearSelection(); setPage(1); }}
              className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                employerStockOnly
                  ? 'border-emerald-600 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${employerStockOnly ? 'bg-emerald-600' : 'bg-emerald-500/60'}`} />
              <span>{isFa ? 'موجودی کارفرما' : 'Employer Stock'}</span>
            </button>

            <button
              type="button"
              data-testid="filter-contractor-stock"
              onClick={() => { setContractorStockOnly((v) => !v); clearSelection(); setPage(1); }}
              className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                contractorStockOnly
                  ? 'border-sky-600 bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold'
                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${contractorStockOnly ? 'bg-sky-600' : 'bg-sky-500/60'}`} />
              <span>{isFa ? 'موجودی پیمانکار' : 'Contractor Stock'}</span>
            </button>

            {hasTopFilters && (
              <button
                type="button"
                onClick={clearTopFilters}
                className="h-9 px-2.5 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-bg)] text-[var(--status-danger)] text-xs font-semibold flex items-center gap-1 hover:opacity-90 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>{isFa ? 'پاک‌کردن فیلترها' : 'Clear Filters'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowExtraCols((v) => !v)}
              className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
                showExtraCols
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {showExtraCols ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showExtraCols ? t.controls.showAllCols : t.controls.hideEmptyCols}</span>
            </button>

            {canEdit && (
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="h-9 px-3.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-[0_1px_2px_rgba(13,122,114,0.24)] transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isFa ? 'ثبت جزئیات آیتم' : 'Add Detailed Item'}</span>
              </button>
            )}
          </div>
        </div>

        {(shipmentFilter || packageFilter) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
            <span className="font-semibold text-[var(--text-secondary)]">
              {isFa ? 'فیلتر ارجاع‌شده از پکینگ:' : 'Linked Packing Filter:'}
            </span>
            {shipmentFilter && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium">
                <span className="bidi-plaintext">
                  {t.headers.shipmentNo}: <span dir="ltr">{shipmentFilter}</span>
                </span>
                <button
                  type="button"
                  onClick={() => { setShipmentFilter(''); clearSelection(); setPage(1); }}
                  className="hover:opacity-75"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {packageFilter && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium">
                <span className="bidi-plaintext">
                  {t.headers.packageNo}: <span dir="ltr">{packageFilter}</span>
                </span>
                <button
                  type="button"
                  onClick={() => { setPackageFilter(''); clearSelection(); setPage(1); }}
                  className="hover:opacity-75"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
        )}

        {(Object.keys(colFilters).length > 0 || (sortBy && sortDir)) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
            <span className="font-semibold text-[var(--text-secondary)]">
              {isFa ? 'فیلترهای فعال ستون‌ها:' : 'Active Column Filters:'}
            </span>
            {Object.entries(colFilters).map(([key, vals]) => {
              const colDef = columns.find((c) => c.key === key);
              const previewText = vals
                .slice(0, 2)
                .map((v) => {
                  if (key === 'itemCategory') {
                    if (v === EMPTY_CELL_TOKEN || v === '' || v === 'standard') return t.itemCategories.standard;
                    if (v === 'special_tools') return t.itemCategories.special_tools;
                    if (v === 'chemicals') return t.itemCategories.chemicals;
                    if (v === 'spare_parts') return t.itemCategories.spare_parts;
                  }
                  return v === EMPTY_CELL_TOKEN ? (isFa ? '(خالی)' : '(Blank)') : v;
                })
                .join('، ');
              return (
                <span
                  key={key}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                >
                  <span>
                    {colDef?.header || key}: {previewText}
                    {vals.length > 2 ? ` (+${formatDisplayNumber(vals.length - 2, prefs.language)})` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setColFilters((prev) => {
                        const next = { ...prev };
                        delete next[key];
                        return next;
                      });
                      clearSelection();
                      setPage(1);
                    }}
                    className="hover:opacity-75"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            {sortBy && sortDir && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
                <span>
                  {isFa ? 'مرتب‌سازی:' : 'Sort:'} {columns.find((c) => c.key === sortBy)?.header || sortBy} ({sortDir === 'asc' ? '↑' : '↓'})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSortBy('');
                    setSortDir('');
                    setPage(1);
                  }}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setColFilters({});
                setSortBy('');
                setSortDir('');
                clearSelection();
                setPage(1);
              }}
              className="px-2 py-0.5 rounded text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] font-semibold"
            >
              {isFa ? 'پاک‌کردن همه' : 'Clear All'}
            </button>
          </div>
        )}

        {/* Hidden-Field Category & Date Filters (not present in default visible table) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          <select
            value={island}
            onChange={(e) => { setIsland(e.target.value); clearSelection(); setPage(1); }}
            className="h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
          >
            <option value="">{t.headers.island}: {t.controls.all}</option>
            {categories.island.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <select
            value={system}
            onChange={(e) => { setSystem(e.target.value); clearSelection(); setPage(1); }}
            className="h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
          >
            <option value="">{t.headers.system}: {t.controls.all}</option>
            {categories.system.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <select
            value={unit}
            onChange={(e) => { setUnit(e.target.value); clearSelection(); setPage(1); }}
            className="h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
          >
            <option value="">{t.headers.unit}: {t.controls.all}</option>
            {categories.unit.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <select
            value={supplier}
            onChange={(e) => { setSupplier(e.target.value); clearSelection(); setPage(1); }}
            className="h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
          >
            <option value="">{t.headers.supplier}: {t.controls.all}</option>
            {categories.supplier.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <select
            value={origin}
            onChange={(e) => { setOrigin(e.target.value); clearSelection(); setPage(1); }}
            className="h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
          >
            <option value="">{t.headers.origin}: {t.controls.all}</option>
            {(categories.origin || []).map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <select
            value={itemCategoryFilter}
            onChange={(e) => { setItemCategoryFilter(e.target.value); clearSelection(); setPage(1); }}
            className="h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
          >
            <option value="">{t.headers.itemCategory}: {t.controls.all}</option>
            <option value="standard">{t.itemCategories.standard}</option>
            <option value="special_tools">{t.itemCategories.special_tools}</option>
            <option value="chemicals">{t.itemCategories.chemicals}</option>
            <option value="spare_parts">{t.itemCategories.spare_parts}</option>
          </select>
          <JalaliDateInput
            value={fromDate}
            onChange={(v) => { setFromDate(v); clearSelection(); setPage(1); }}
            placeholder={t.controls.fromDate}
          />
          <JalaliDateInput
            value={toDate}
            onChange={(v) => { setToDate(v); clearSelection(); setPage(1); }}
            placeholder={t.controls.toDate}
          />
        </div>
      </div>

      {/* Compact Dismissible Chemical Expiration Alert (In-Stock Only) */}
      {(() => {
        const chemSummary = data?.chemicalAlertSummary;
        const totalAlerts = chemSummary?.totalAlertCount ?? 0;
        if (totalAlerts <= 0 || (chemAlertDismissed && !chemicalExpiryFilter)) return null;
        return (
          <div
            data-testid="detailed-chem-alert"
            className="rounded-xl border border-amber-500/35 bg-gradient-to-l from-rose-500/[0.06] via-amber-500/[0.06] to-transparent px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
                <FlaskConical className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {isFa ? 'هشدار انقضای مواد شیمیایی موجود در انبار:' : 'In-Stock Chemical Expiry Alert:'}
                </span>
              </div>

              {(chemSummary?.expiredCount ?? 0) > 0 && (
                <button
                  type="button"
                  data-testid="chem-filter-expired"
                  onClick={() => {
                    setChemicalExpiryFilter((prev) => (prev === 'expired' ? '' : 'expired'));
                    clearSelection();
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums transition-all ${
                    chemicalExpiryFilter === 'expired'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                      : 'bg-rose-600/12 text-rose-700 dark:text-rose-300 border-rose-600/35 hover:bg-rose-600/20'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${chemicalExpiryFilter === 'expired' ? 'bg-white' : 'bg-rose-600'}`} />
                  <span>
                    {isFa
                      ? `${formatDisplayNumber(chemSummary?.expiredCount ?? 0, prefs.language)} قلم منقضی‌شده`
                      : `${chemSummary?.expiredCount ?? 0} Expired`}
                  </span>
                </button>
              )}

              {(chemSummary?.expiringSoonCount ?? 0) > 0 && (
                <button
                  type="button"
                  data-testid="chem-filter-expiring"
                  onClick={() => {
                    setChemicalExpiryFilter((prev) => (prev === 'expiring_soon' ? '' : 'expiring_soon'));
                    clearSelection();
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums transition-all ${
                    chemicalExpiryFilter === 'expiring_soon'
                      ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${chemicalExpiryFilter === 'expiring_soon' ? 'bg-white' : 'bg-amber-500'}`} />
                  <span>
                    {isFa
                      ? `${formatDisplayNumber(chemSummary?.expiringSoonCount ?? 0, prefs.language)} قلم در شرف انقضا`
                      : `${chemSummary?.expiringSoonCount ?? 0} Expiring (< 30d)`}
                  </span>
                </button>
              )}

              <button
                type="button"
                data-testid="chem-filter-all"
                onClick={() => {
                  setChemicalExpiryFilter((prev) => (prev === 'all' ? '' : 'all'));
                  clearSelection();
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                  chemicalExpiryFilter === 'all'
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)] border-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {chemicalExpiryFilter === 'all'
                  ? isFa
                    ? 'لغو فیلتر انقضا'
                    : 'Clear Expiry Filter'
                  : isFa
                    ? `فیلتر همه (${formatDisplayNumber(totalAlerts, prefs.language)})`
                    : `Show All (${totalAlerts})`}
              </button>
            </div>

            <button
              type="button"
              data-testid="dismiss-chem-alert"
              onClick={() => {
                setChemAlertDismissed(true);
                if (chemicalExpiryFilter) {
                  setChemicalExpiryFilter('');
                  setPage(1);
                }
              }}
              title={isFa ? 'بستن اعلان' : 'Dismiss alert'}
              className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })()}

      {/* Formula Selection Summary Bar */}
      {(items.length > 0 || selectedCount > 0) && (
        <SelectionSummaryBar
          scope="detailed"
          selectedCount={selectedCount}
          summary={activeSummary}
          isFilteredFallback={selectedCount === 0}
          onClearSelection={clearSelection}
          onPrintSelected={handleOpenPrint}
        />
      )}

      {/* Select-All Table Bar & Bulk Operations Bar */}
      {(data?.total || 0) > 0 && (
        <div
          className={`rounded-2xl border px-4.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs shadow-[var(--shadow-card)] ${
            selectedCount > 0
              ? 'border-[var(--accent-primary)]/35 bg-[var(--accent-soft)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            {(() => {
              const allOnPageSelected =
                allFilteredIds !== null
                  ? items.length > 0 && items.every((r) => selectedIdSet.has(r.id))
                  : items.length > 0 && items.every((r) => Boolean(selectedMap[r.id]));
              return (
                <button
                  type="button"
                  onClick={toggleAllOnPage}
                  disabled={items.length === 0}
                  className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
                    allOnPageSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <span>
                    {allOnPageSelected
                      ? isFa
                        ? 'لغو انتخاب صفحه'
                        : 'Unselect Page'
                      : isFa
                        ? 'انتخاب صفحه'
                        : 'Select Page'}
                  </span>
                </button>
              );
            })()}
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={selectingAll}
                checked={allFilteredIds !== null && allFilteredIds.length > 0 && allFilteredIds.length >= (data?.total || 0)}
                onChange={toggleSelectAllTable}
              />
              <span>
                {isFa
                  ? `انتخاب کل ردیف‌های جدول (${formatDisplayNumber(data?.total || 0, 'fa')} ردیف)`
                  : `Select all table rows (${formatDisplayNumber(data?.total || 0, 'en')} rows)`}
              </span>
            </label>
            {selectedCount > 0 && (
              <span className="font-bold text-[var(--accent-primary)] tabular-nums">
                {isFa
                  ? `— ${formatDisplayNumber(selectedCount, 'fa')} ردیف انتخاب شده است`
                  : `— ${selectedCount} row(s) selected`}
              </span>
            )}
          </div>
          {canEdit && selectedCount > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setBulkEditOpen(true)}
                className="h-8 px-3 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] font-semibold flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{isFa ? 'ویرایش گروهی' : 'Bulk Edit'}</span>
              </button>
              <button
                type="button"
                onClick={() => setBulkDeleteOpen(true)}
                className="h-8 px-3 rounded-lg bg-[var(--status-danger)] text-white font-semibold flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isFa ? 'حذف گروهی' : 'Bulk Delete'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Detailed Table */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] overflow-x-clip">
        <StickyTableWrapper>
          <table className="w-full text-xs">
            <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              {/* Row 1: Semantic Color-Coded Column Group Bands */}
              <tr className="border-b border-[var(--border-subtle)]/80">
                <th rowSpan={2} className="py-2 px-3 w-9 align-middle border-e border-[var(--border-subtle)]/60">
                  <input
                    type="checkbox"
                    checked={
                      allFilteredIds !== null
                        ? items.length > 0 && items.every((r) => selectedIdSet.has(r.id))
                        : items.length > 0 && items.every((r) => Boolean(selectedMap[r.id]))
                    }
                    onChange={toggleAllOnPage}
                    aria-label={t.controls.selectAllPage}
                  />
                </th>
                <th
                  rowSpan={2}
                  className="py-2 px-2 text-center font-semibold whitespace-nowrap w-12 align-middle border-e border-[var(--border-subtle)]/60"
                >
                  {isFa ? 'تصویر' : 'Photo'}
                </th>
                {visibleColumnGroups.map((seg, segIdx) => {
                  const meta = groupMeta[seg.group];
                  return (
                    <th
                      key={`${seg.group}-${segIdx}`}
                      colSpan={seg.colSpan}
                      className={`py-1.5 px-2.5 text-center text-[11px] font-bold tracking-tight whitespace-nowrap border-x border-[var(--border-subtle)]/60 ${meta.bandClass}`}
                    >
                      {isFa ? meta.labelFa : meta.labelEn}
                    </th>
                  );
                })}
                <th
                  rowSpan={2}
                  className="py-2 px-3 text-start font-semibold whitespace-nowrap align-middle border-s border-[var(--border-subtle)]/60"
                >
                  {isFa ? 'وضعیت / دسته‌بندی' : 'Status / Class'}
                </th>
                <th
                  rowSpan={2}
                  className="py-2 px-3 text-end font-semibold whitespace-nowrap align-middle border-s border-[var(--border-subtle)]/60"
                >
                  {isFa ? 'عملیات' : 'Actions'}
                </th>
              </tr>

              {/* Row 2: Individual Column Headers with Excel Filters */}
              <tr className="border-b border-[var(--border-subtle)]">
                {visibleColumns.map((col, colIdx) => {
                  const meta = groupMeta[col.group];
                  const isGroupStart = colIdx === 0 || visibleColumns[colIdx - 1].group !== col.group;
                  return (
                    <th
                      key={col.key}
                      className={`py-2 px-2.5 font-semibold whitespace-nowrap ${meta.subHeadClass} ${
                        col.isNum ? 'text-end' : 'text-start'
                      } ${isGroupStart ? 'border-s border-[var(--border-subtle)]/60' : ''}`}
                    >
                      <ExcelColumnFilter
                        scope="detailed"
                        colKey={col.key}
                        label={col.header}
                        calendar={prefs.calendar}
                        lang={prefs.language}
                        isNum={col.isNum}
                        activeValues={colFilters[col.key]}
                        sortDir={sortBy === col.key ? (sortDir || null) : null}
                        refreshSignal={refreshSignal}
                        onSortChange={(k, dir) => {
                          setSortBy(dir ? k : '');
                          setSortDir(dir || '');
                          setPage(1);
                        }}
                        onApplyFilter={(k, vals) => {
                          setColFilters((prev) => {
                            const next = { ...prev };
                            if (vals === undefined) delete next[k];
                            else next[k] = vals;
                            return next;
                          });
                          clearSelection();
                          setPage(1);
                        }}
                      />
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {loading ? (
                <tr>
                  <td colSpan={visibleColumns.length + 4} className="py-12 text-center text-[var(--text-muted)]">
                    {t.controls.loading}
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={visibleColumns.length + 4} className="py-12 text-center text-[var(--text-muted)]">
                    {t.controls.noData}
                  </td>
                </tr>
              ) : (
                items.map((row) => {
                  const chemDays = row.itemCategory === 'chemicals' ? getChemDaysRemaining(row.expirationDate) : null;
                  const merOpen = isMerOpen(row);
                  const repOpen = isRepOpen(row);
                  return (
                  <tr
                    key={row.id}
                    onClick={() => setInspected(row)}
                    className={`cursor-pointer hover:bg-[var(--bg-subtle)]/60 transition-colors ${
                      row.hasShortage ? 'bg-[var(--status-danger-bg)]/45' : ''
                    }`}
                  >
                    <td className="py-2 px-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={allFilteredIds !== null ? selectedIdSet.has(row.id) : Boolean(selectedMap[row.id])}
                        onChange={() => toggleRow(row)}
                      />
                    </td>

                    <td className="py-1.5 px-2 text-center align-middle" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        data-testid={`detailed-photo-trigger-${row.id}`}
                        onClick={() => setPhotoTarget(row)}
                        title={
                          row.hasImage
                            ? isFa
                              ? 'مشاهده تصویر کامل تجهیز'
                              : 'View full equipment photo'
                            : canEdit
                              ? isFa
                                ? 'افزودن تصویر تجهیز (کلیک یا Drag & Drop)'
                                : 'Add equipment photo (Click or Drag & Drop)'
                              : isFa
                                ? 'تصویری ثبت نشده است'
                                : 'No photo attached'
                        }
                        className={`w-9 h-9 mx-auto rounded-lg overflow-hidden flex items-center justify-center transition-all ${
                          row.hasImage && row.itemImageThumb
                            ? 'border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:ring-2 hover:ring-[var(--accent-primary)] shadow-xs'
                            : 'border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[var(--text-muted)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] hover:bg-[var(--accent-soft)]/40'
                        }`}
                      >
                        {row.hasImage && row.itemImageThumb ? (
                          <AuthMediaImage
                            src={row.itemImageThumb}
                            alt={row.description || 'Item photo'}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Camera className="w-4 h-4" />
                        )}
                      </button>
                    </td>

                    {visibleColumns.map((col) => {
                      const raw = col.get(row);
                      const display =
                        typeof raw === 'number'
                          ? formatDisplayNumber(raw, prefs.language)
                          : formatMultiValueCell(raw, {
                              isDate: Boolean(col.isDate),
                              calendar: prefs.calendar,
                              lang: prefs.language,
                            });
                      return (
                        <td
                          key={col.key}
                          className={`py-2 px-2.5 whitespace-pre-line align-middle leading-snug tabular-nums bidi-plaintext ${
                            col.key === 'description' ? 'min-w-[185px] max-w-[265px]' : 'max-w-[210px]'
                          } ${
                            col.isNum ? 'text-end' : 'text-start'
                          } ${
                            col.key === 'shortage' && row.hasShortage
                              ? 'font-bold text-[var(--status-danger)]'
                              : col.key === 'damagedQty' && row.hasDamaged
                                ? 'font-bold text-[var(--status-warning)]'
                                : col.key === 'mapnaInventory'
                                  ? 'font-semibold text-[var(--accent-primary)]'
                                  : col.key === 'expirationDate' && chemDays !== null && chemDays < 0 && (row.mapnaInventory > 0 || row.contractorInventory > 0)
                                    ? 'font-bold text-rose-600 dark:text-rose-400'
                                    : col.key === 'expirationDate' && chemDays !== null && chemDays >= 0 && chemDays <= 30 && (row.mapnaInventory > 0 || row.contractorInventory > 0)
                                      ? 'font-bold text-amber-700 dark:text-amber-400'
                                      : ''
                          }`}
                          title={String(display)}
                        >
                          {col.isLtr && display ? (
                            <span dir="ltr" className="inline-block whitespace-pre-line">
                              {display}
                            </span>
                          ) : (
                            display
                          )}
                        </td>
                      );
                    })}

                    <td className="py-2 px-2.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {row.hasShortage && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--status-danger)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-danger)] shrink-0" />
                            <span>{t.shortage.hasShortageBadge}</span>
                          </span>
                        )}
                        {row.hasDamaged && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--status-warning)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)] shrink-0" />
                            <span>{t.shortage.hasDamagedBadge}</span>
                          </span>
                        )}
                        {merOpen && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--status-warning)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)] shrink-0" />
                            <span>MER {isFa ? 'باز' : 'Open'}</span>
                          </span>
                        )}
                        {repOpen && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--status-warning)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)] shrink-0" />
                            <span>REP {isFa ? 'باز' : 'Open'}</span>
                          </span>
                        )}
                        {!row.itemCategory && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-success)] shrink-0" />
                            <span>{t.itemCategories.standard}</span>
                          </span>
                        )}
                        {row.itemCategory === 'special_tools' && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] shrink-0" />
                            <Wrench className="w-3 h-3 shrink-0 opacity-80" />
                            <span>{t.itemCategories.special_tools}</span>
                          </span>
                        )}
                        {row.itemCategory === 'spare_parts' && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)] shrink-0" />
                            <Cog className="w-3 h-3 shrink-0 opacity-75" />
                            <span>{t.itemCategories.spare_parts}</span>
                          </span>
                        )}
                        {row.itemCategory === 'chemicals' && (() => {
                          const hasChemStock = row.mapnaInventory > 0 || row.contractorInventory > 0;
                          const isExpiredChem = chemDays !== null && chemDays < 0;
                          const isNearExpiryChem = hasChemStock && chemDays !== null && chemDays >= 0 && chemDays <= 30;
                          return (
                            <span
                              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                                isExpiredChem
                                  ? hasChemStock
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-[var(--text-muted)]'
                                  : isNearExpiryChem
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-[var(--accent-primary)]'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  isExpiredChem
                                    ? hasChemStock
                                      ? 'bg-rose-600'
                                      : 'bg-[var(--text-muted)]'
                                    : isNearExpiryChem
                                      ? 'bg-amber-500'
                                      : 'bg-[var(--accent-primary)]'
                                }`}
                              />
                              <FlaskConical className="w-3 h-3 shrink-0 opacity-80" />
                              <span>
                                {t.itemCategories.chemicals}
                                {isExpiredChem
                                  ? ` (${isFa ? 'منقضی' : 'Expired'})`
                                  : isNearExpiryChem && chemDays !== null
                                    ? ` (${formatDisplayNumber(chemDays, prefs.language)} ${isFa ? 'روز مانده' : 'd left'})`
                                    : ''}
                              </span>
                            </span>
                          );
                        })()}
                      </div>
                    </td>

                    <td className="py-2 px-3 whitespace-nowrap text-end" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setInspected(row)}
                          title={isFa ? 'مشاهده اطلاعات کامل سطر' : 'Inspect Row Details'}
                          className="p-1.5 rounded-md hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              title={t.controls.edit}
                              className="p-1.5 rounded-md hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(row)}
                              title={t.controls.delete}
                              className="p-1.5 rounded-md hover:bg-[var(--status-danger-bg)] text-[var(--status-danger)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </StickyTableWrapper>

        <TablePaginationBar
          page={data?.page || page}
          totalPages={data?.totalPages || 1}
          total={data?.total || 0}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            clearSelection();
            setPage(1);
          }}
          lang={prefs.language}
        />
      </div>

      {/* Item Inspector Drawer — Strictly hides empty fields */}
      {inspected && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end" onClick={() => setInspected(null)}>
          <div
            className="w-full max-w-xl bg-[var(--bg-surface)] h-full overflow-y-auto p-6 border-s border-[var(--border-subtle)] space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-[var(--border-subtle)]">
              <div>
                <h3 className="text-base font-bold bidi-plaintext">
                  {inspected.description || inspected.generalDescription}
                </h3>
                <div className="text-xs text-[var(--text-muted)] mt-1 tabular-nums bidi-plaintext">
                  {t.headers.shipmentNo}: <span dir="ltr">{inspected.shipmentNo}</span>
                  {inspected.packageNo ? (
                    <>
                      {' · '}
                      {t.headers.packageNo}: <span dir="ltr">{inspected.packageNo}</span>
                    </>
                  ) : null}
                  {inspected.itemNo ? (
                    <>
                      {' · '}
                      {t.headers.itemNo}: <span dir="ltr">{inspected.itemNo}</span>
                    </>
                  ) : null}
                </div>
              </div>
              <button type="button" onClick={() => setInspected(null)} className="p-1.5 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Equipment Photo Preview Card inside Inspector */}
            <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setPhotoTarget(inspected)}
                  className="w-14 h-14 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden flex items-center justify-center shrink-0 hover:ring-2 hover:ring-[var(--accent-primary)] transition-all"
                >
                  {inspected.hasImage && inspected.itemImageThumb ? (
                    <AuthMediaImage
                      src={inspected.itemImageThumb}
                      alt={inspected.description || 'Equipment photo'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-[var(--text-muted)]" />
                  )}
                </button>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    {isFa ? 'تصویر تجهیز' : 'Equipment Photo'}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {inspected.hasImage
                      ? isFa
                        ? 'برای نمایش بزرگ‌تر، دانلود یا تغییر تصویر کلیک کنید.'
                        : 'Click to view full size, download, or replace.'
                      : isFa
                        ? 'تصویری برای این قلم ثبت نشده است.'
                        : 'No photo attached to this item yet.'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPhotoTarget(inspected)}
                className="h-8 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Camera className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <span>
                  {inspected.hasImage
                    ? isFa
                      ? 'مشاهده تصویر'
                      : 'View Photo'
                    : canEdit
                      ? isFa
                        ? 'افزودن تصویر'
                        : 'Add Photo'
                      : isFa
                        ? 'مشاهده'
                        : 'Open'}
                </span>
              </button>
            </div>

            {inspected.opiPending && (
              <div className="p-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                {isFa
                  ? 'نتیجه بازرسی (مقدار واقعی) برای این قلم هنوز ثبت نشده است. برای ثبت مقدار واقعی به بخش «دعوتنامه گشایش و بازرسی بسته‌ها» مراجعه کنید.'
                  : 'Inspection results (Actual Qty) have not been recorded yet. Use Package Opening & Inspection Invitation to record inspection results.'}
              </div>
            )}

            {inspected.hasShortage && canEdit && (
              <div className="p-3.5 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-bg)] flex items-center justify-between gap-3">
                <div className="text-xs font-semibold text-[var(--status-danger)] tabular-nums">
                  {t.shortage.remainingShortage}: {formatDisplayNumber(inspected.shortage, prefs.language)}
                  {inspected.countingUnit ? ` ${formatCountingUnit(inspected.countingUnit, prefs.language)}` : ''}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBackfillTarget(inspected);
                    setBackfillQty(String(inspected.shortage));
                    setBackfillShipmentNo(inspected.shipmentNo);
                    setBackfillPackageNo(inspected.packageNo);
                    setBackfillDate(getTodayIso());
                    setInspected(null);
                  }}
                  className="h-8 px-3 rounded-lg bg-[var(--status-danger)] text-white text-xs font-medium"
                >
                  {t.shortage.backfillBtn}
                </button>
              </div>
            )}

            <div className="space-y-4">
              {(
                [
                  {
                    title: isFa ? 'پایه و اطلاعات پکینگ لیست' : 'Base & Packing List Info',
                    keys: ['rowNo', 'arrivalDate', 'shipmentNo', 'packageNo', 'itemNo'],
                  },
                  {
                    title: isFa ? 'مشخصات تجهیزات و محل مصرف' : 'Equipment Specs & Usage Location',
                    keys: ['generalDescription', 'cableStartNumber', 'cableEndNumber', 'description', 'size', 'itemCode', 'storageLocation', 'receiver', 'supplier', 'origin', 'mtoRef', 'notes', 'island', 'system', 'subSystem', 'unit'],
                  },
                  {
                    title: isFa ? 'تعداد تجهیزات و موجودی انبار' : 'Quantities & Warehouse Stock',
                    keys: ['packingQty', 'actualQty', 'shortage', 'surplus', 'damagedQty', 'countingUnit', 'mapnaInventory', 'contractorInventory'],
                  },
                  {
                    title: isFa ? 'وضعیت بازگشایی و جایگزینی تجهیزات' : 'Opening, Discrepancy & Substitution',
                    keys: ['opiNo', 'opiDate', 'merNo', 'merStatus', 'merDescription', 'repNo', 'repStatus', 'repReprocured', 'repDescription'],
                  },
                  {
                    title: isFa ? 'بالانس متریال، رسید مصرف، حواله و برگشت متریال' : 'Balance, Consumption Receipt, MIV & SMR',
                    keys: ['materialBalanceNo', 'balanceStatus', 'gcvReceiptNo', 'gcvDeliveredQty', 'mivContractorNo', 'mivContractorDate', 'mivContractorQty', 'mivReceiver', 'smrContractorNo', 'smrContractorDate', 'smrContractorQty', 'smrMapnaNo', 'smrMapnaDate', 'smrMapnaQty', 'smrDeliverer'],
                  },
                  {
                    title: isFa ? 'انبارگردانی و دسته‌بندی تخصصی' : 'Stocktake & Specialized Class',
                    keys: ['stocktakeStatus', 'stocktakeDate', 'itemCategory', 'chemicalType', 'productionDate', 'expirationDate'],
                  },
                ] as const
              ).map((group) => (
                <div key={group.title}>
                  <div className="text-[11px] font-bold text-[var(--text-muted)] mb-2">
                    {group.title}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {group.keys.map((colKey) => {
                      const c = columns.find((col) => col.key === colKey);
                      if (!c) return null;
                      const raw = c.get(inspected);
                      const formatted =
                        typeof raw === 'number'
                          ? formatDisplayNumber(raw, prefs.language)
                          : formatMultiValueCell(raw, {
                              isDate: Boolean(c.isDate),
                              calendar: prefs.calendar,
                              lang: prefs.language,
                            });
                      const isBlank = formatted === '';
                      return (
                        <div
                          key={c.key}
                          className={`p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] ${
                            c.key === 'description' || c.key === 'notes' || c.key === 'repDescription' || c.key === 'merDescription' ? 'sm:col-span-2' : ''
                          }`}
                        >
                          <div className="text-[11px] text-[var(--text-muted)]">{c.header}</div>
                          <div className={`text-xs font-semibold mt-0.5 tabular-nums whitespace-pre-line break-words bidi-plaintext ${isBlank ? 'text-[var(--text-muted)]' : ''}`}>
                            {isBlank ? '—' : c.isLtr ? <span dir="ltr">{formatted}</span> : formatted}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {inspected.shortageBackfills && inspected.shortageBackfills.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                <h4 className="text-xs font-bold">{t.shortage.backfillHistory}</h4>
                <div className="space-y-2">
                  {inspected.shortageBackfills.map((b) => (
                    <div
                      key={b.id}
                      className="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs flex justify-between items-center"
                    >
                      <div>
                        <div className="font-semibold tabular-nums bidi-plaintext">
                          +<span dir="ltr">{b.qty}</span> · <span dir="ltr">{b.shipmentNo}</span>
                          {b.packageNo ? <span dir="ltr"> ({b.packageNo})</span> : ''}
                        </div>
                        {b.note && <div className="text-[11px] text-[var(--text-muted)] bidi-plaintext">{b.note}</div>}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] tabular-nums" dir="ltr">
                        {formatDate(b.arrivalDate)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Shortage Backfill Modal */}
      {backfillTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">{t.shortage.backfillTitle}</h3>
              <button type="button" onClick={() => setBackfillTarget(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs space-y-1">
              <div className="font-semibold bidi-plaintext">{backfillTarget.description || backfillTarget.generalDescription}</div>
              <div className="text-[var(--status-danger)] font-bold tabular-nums">
                {t.shortage.remainingShortage}: {formatDisplayNumber(backfillTarget.shortage, prefs.language)}
                {backfillTarget.countingUnit ? ` ${formatCountingUnit(backfillTarget.countingUnit, prefs.language)}` : ''}
              </div>
            </div>
            <form onSubmit={handleSubmitBackfill} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {t.shortage.backfillQty} *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.001"
                  required
                  dir={isFa && !backfillQty ? 'rtl' : 'ltr'}
                  value={backfillQty}
                  onChange={(e) => setBackfillQty(e.target.value)}
                  className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm tabular-nums ${
                    isFa && !backfillQty ? 'text-right' : 'text-left'
                  }`}
                />
              </div>
              <JalaliDateInput
                label={t.shortage.backfillDate}
                value={backfillDate}
                onChange={setBackfillDate}
              />
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {t.shortage.backfillShipmentNo}
                </label>
                <input
                  type="text"
                  dir={isFa && !backfillShipmentNo ? 'rtl' : 'ltr'}
                  value={backfillShipmentNo}
                  onChange={(e) => setBackfillShipmentNo(e.target.value)}
                  className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm tabular-nums ${
                    isFa && !backfillShipmentNo ? 'text-right' : 'text-left'
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {t.shortage.backfillPackageNo}
                </label>
                <input
                  type="text"
                  dir={isFa && !backfillPackageNo ? 'rtl' : 'ltr'}
                  value={backfillPackageNo}
                  onChange={(e) => setBackfillPackageNo(e.target.value)}
                  className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm tabular-nums ${
                    isFa && !backfillPackageNo ? 'text-right' : 'text-left'
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {t.shortage.backfillNote}
                </label>
                <input
                  type="text"
                  dir={!backfillNote ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                  value={backfillNote}
                  onChange={(e) => setBackfillNote(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm bidi-plaintext"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBackfillTarget(null)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-subtle)] text-xs font-medium"
                >
                  {t.controls.cancel}
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-semibold"
                >
                  {t.controls.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create / Edit Detailed Modal */}
      {formModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-bold">
                  {editingId ? t.controls.edit : isFa ? 'ثبت جزئیات آیتم' : 'Add Detailed Item'}
                </h3>
                <span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)] text-[11px] font-medium tabular-nums">
                  {editingId
                    ? `${t.headers.rowNo}: ${draft.rowNo}`
                    : `${t.headers.rowNo}: ${t.packing.rowNoAuto}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {!editingId && (
                  <button
                    type="button"
                    onClick={() => setSmartOpen(true)}
                    className="h-8 px-3 rounded-lg border border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] hover:opacity-90 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isFa ? 'ثبت خودکار (فایل / اسکن / متن)' : 'Auto Intake (File / Scan / Text)'}</span>
                  </button>
                )}
                <button type="button" onClick={() => setFormModalOpen(false)}>
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveForm} className="p-6 overflow-y-auto space-y-4">
              {closedWarningVisible && (
                <div className="p-3 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-bg)] space-y-2 text-xs">
                  <div className="font-bold text-[var(--status-danger)]">{t.packing.closedWarningTitle}</div>
                  <p>{t.packing.closedWarningBody}</p>
                  <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ackClosed}
                      onChange={(e) => setAckClosed(e.target.checked)}
                    />
                    <span>{t.packing.acknowledgeClosed}</span>
                  </label>
                </div>
              )}

              {rowError && (
                <div className="p-3 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-bg)] text-xs text-[var(--status-danger)] font-medium">
                  {rowError}
                </div>
              )}

              {/* Package Item Count Progress Strip (when package itemCount is defined in General) */}
              {!editingId && linkedGeneral?.expectedItemCount ? (
                <div
                  className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    (linkedGeneral.existingDetailedCount || 0) >= linkedGeneral.expectedItemCount
                      ? 'border-[var(--status-danger)]/50 bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                      : 'border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  }`}
                >
                  <div className="font-semibold tabular-nums">
                    {(linkedGeneral.existingDetailedCount || 0) >= linkedGeneral.expectedItemCount
                      ? isFa
                        ? `ظرفیت اعلامی نگله «${draft.packageNo || '-'}» (${linkedGeneral.expectedItemCount} آیتم) تکمیل شده است؛ برای افزودن آیتم بیشتر ابتدا تعداد آیتم را در بخش کلی افزایش دهید.`
                        : `Declared count (${linkedGeneral.expectedItemCount}) for package "${draft.packageNo || '-'}" is already reached.`
                      : isFa
                        ? `پیشرفت ثبت اقلام نگله «${draft.packageNo || '-'}»: در حال ثبت آیتم ${(linkedGeneral.existingDetailedCount || 0) + 1} از ${linkedGeneral.expectedItemCount}`
                        : `Package "${draft.packageNo || '-'}" progress: Entering item ${(linkedGeneral.existingDetailedCount || 0) + 1} of ${linkedGeneral.expectedItemCount}`}
                  </div>
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {isFa
                      ? `ثبت‌شده فعلی: ${linkedGeneral.existingDetailedCount || 0} قلم`
                      : `Recorded so far: ${linkedGeneral.existingDetailedCount || 0}`}
                  </span>
                </div>
              ) : null}

              {!linkedGeneral && draft.shipmentNo?.trim() ? (
                <div className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[11px] text-[var(--text-muted)]">
                  {isFa
                    ? 'این شماره پکینگ لیست در بخش کلی یافت نشد؛ در صورت نیاز اطلاعات جزیره و سیستم را به‌صورت دستی تکمیل کنید.'
                    : 'This Packing List was not found in General yet; fill Island/System manually if needed.'}
                </div>
              ) : null}

              {/* Primary Identifiers */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.shipmentNo} *
                  </label>
                  <input
                    type="text"
                    required
                    dir={isFa && !draft.shipmentNo ? 'rtl' : 'ltr'}
                    list="detailed-packings-datalist"
                    value={draft.shipmentNo || ''}
                    onChange={(e) => {
                      setItemNoManual(false);
                      setDraft({ ...draft, shipmentNo: e.target.value });
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs tabular-nums ${
                      isFa && !draft.shipmentNo ? 'text-right' : 'text-left'
                    }`}
                  />
                  <datalist id="detailed-packings-datalist">
                    {knownPackings.map((pk) => (
                      <option key={pk} value={pk} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.packageNo}
                  </label>
                  <input
                    type="text"
                    dir={isFa && !draft.packageNo ? 'rtl' : 'ltr'}
                    list="detailed-packages-datalist"
                    value={draft.packageNo || ''}
                    onChange={(e) => {
                      setItemNoManual(false);
                      setDraft({ ...draft, packageNo: e.target.value });
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs tabular-nums ${
                      isFa && !draft.packageNo ? 'text-right' : 'text-left'
                    }`}
                  />
                  <datalist id="detailed-packages-datalist">
                    {knownPackages.map((pkg) => (
                      <option key={pkg} value={pkg} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.itemNo} *
                  </label>
                  <input
                    type="text"
                    required
                    dir={isFa && !draft.itemNo ? 'rtl' : 'ltr'}
                    value={draft.itemNo || ''}
                    onChange={(e) => {
                      setItemNoManual(true);
                      setDraft({ ...draft, itemNo: e.target.value });
                    }}
                    className={`w-full h-9 px-3 rounded-lg border bg-[var(--bg-canvas)] text-xs tabular-nums ${
                      isFa && !draft.itemNo ? 'text-right' : 'text-left'
                    } ${
                      itemNoTaken
                        ? 'border-[var(--status-danger)] text-[var(--status-danger)]'
                        : 'border-[var(--border-subtle)]'
                    }`}
                  />
                  {itemNoTaken && (
                    <div className="text-[10px] text-[var(--status-danger)] mt-1">
                      {isFa
                        ? 'این شماره آیتم برای این پکینگ و نگله تکراری است'
                        : 'Duplicate Item No. in this Packing & Package'}
                    </div>
                  )}
                </div>

                <JalaliDateInput
                  label={t.headers.arrivalDate}
                  value={draft.arrivalDate || ''}
                  onChange={(v) => setDraft({ ...draft, arrivalDate: v })}
                />

                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.description} *
                  </label>
                  <input
                    type="text"
                    required
                    dir={!draft.description ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    value={draft.description || ''}
                    onChange={(e) => {
                      const nextDesc = e.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        description: nextDesc,
                        ...(genDescManual ? {} : { generalDescription: inferGeneralDescription(nextDesc) }),
                        ...(sizeManual ? {} : { size: inferSizeFromDescription(nextDesc) }),
                      }));
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.generalDescription}
                  </label>
                  <input
                    type="text"
                    dir={!draft.generalDescription ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    value={draft.generalDescription || ''}
                    onChange={(e) => {
                      setGenDescManual(e.target.value.trim().length > 0);
                      setDraft({ ...draft, generalDescription: e.target.value });
                    }}
                    onBlur={() => {
                      if (draft.generalDescription?.trim()) {
                        setDraft((prev) => ({
                          ...prev,
                          generalDescription: formatGeneralDescriptionCase(prev.generalDescription || ''),
                        }));
                      }
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                </div>

                {isCableGeneralDescription(draft.generalDescription) && (
                  <>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--accent-primary)] mb-1">
                        {t.headers.cableStartNumber}
                      </label>
                      <input
                        type="text"
                        dir={isFa && !draft.cableStartNumber ? 'rtl' : 'ltr'}
                        data-testid="detailed-cable-start-input"
                        value={draft.cableStartNumber || ''}
                        onChange={(e) => setDraft({ ...draft, cableStartNumber: e.target.value })}
                        placeholder={isFa ? 'اختیاری (مثال: 0 یا 125)' : 'Optional (e.g. 0 or 125)'}
                        className={`w-full h-9 px-3 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)]/25 text-xs tabular-nums ${
                          isFa && !draft.cableStartNumber ? 'text-right' : 'text-left'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--accent-primary)] mb-1">
                        {t.headers.cableEndNumber}
                      </label>
                      <input
                        type="text"
                        dir={isFa && !draft.cableEndNumber ? 'rtl' : 'ltr'}
                        data-testid="detailed-cable-end-input"
                        value={draft.cableEndNumber || ''}
                        onChange={(e) => setDraft({ ...draft, cableEndNumber: e.target.value })}
                        placeholder={isFa ? 'اختیاری (مثال: 500)' : 'Optional (e.g. 500)'}
                        className={`w-full h-9 px-3 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)]/25 text-xs tabular-nums ${
                          isFa && !draft.cableEndNumber ? 'text-right' : 'text-left'
                        }`}
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.itemCode}
                  </label>
                  <input
                    type="text"
                    dir={isFa && !draft.itemCode ? 'rtl' : 'ltr'}
                    value={draft.itemCode || ''}
                    onChange={(e) => setDraft({ ...draft, itemCode: e.target.value })}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs tabular-nums ${
                      isFa && !draft.itemCode ? 'text-right' : 'text-left'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.size}
                  </label>
                  <input
                    type="text"
                    dir={isFa && !draft.size ? 'rtl' : 'ltr'}
                    value={draft.size || ''}
                    onChange={(e) => {
                      setSizeManual(e.target.value.trim().length > 0);
                      setDraft({ ...draft, size: e.target.value });
                    }}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs tabular-nums ${
                      isFa && !draft.size ? 'text-right' : 'text-left'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.packingQty} *
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    dir={isFa && (draft.packingQty === null || draft.packingQty === undefined) ? 'rtl' : 'ltr'}
                    value={numInput(draft.packingQty)}
                    onChange={(e) => handlePackingQtyChange(e.target.value)}
                    className={`w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs tabular-nums ${
                      isFa && (draft.packingQty === null || draft.packingQty === undefined) ? 'text-right' : 'text-left'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.countingUnit}
                  </label>
                  <input
                    type="text"
                    dir={!draft.countingUnit ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="counting-unit-datalist"
                    value={draft.countingUnit || ''}
                    onChange={(e) => setDraft({ ...draft, countingUnit: e.target.value })}
                    onBlur={() => {
                      if (isFa && draft.countingUnit?.trim()) {
                        setDraft((prev) => ({
                          ...prev,
                          countingUnit: normalizeCountingUnitToFa(prev.countingUnit),
                        }));
                      }
                    }}
                    placeholder={isFa ? 'عدد / متر / ست / کیلوگرم...' : 'PC / SET / M / KG...'}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                  <datalist id="counting-unit-datalist">
                    {countingUnitOptions.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>

                {/* Synced Classification & Storage */}
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.island}
                  </label>
                  <input
                    type="text"
                    dir={!draft.island ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="detailed-island-datalist"
                    value={draft.island || ''}
                    onChange={(e) => setDraft({ ...draft, island: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                  <datalist id="detailed-island-datalist">
                    {categories.island.map((v) => <option key={v} value={v} />)}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.system}
                  </label>
                  <input
                    type="text"
                    dir={!draft.system ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="detailed-system-datalist"
                    value={draft.system || ''}
                    onChange={(e) => setDraft({ ...draft, system: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                  <datalist id="detailed-system-datalist">
                    {categories.system.map((v) => <option key={v} value={v} />)}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.subSystem}
                  </label>
                  <input
                    type="text"
                    dir={!draft.subSystem ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="detailed-subsystem-datalist"
                    value={draft.subSystem || ''}
                    onChange={(e) => setDraft({ ...draft, subSystem: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                  <datalist id="detailed-subsystem-datalist">
                    {categories.subSystem.map((v) => <option key={v} value={v} />)}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.unit}
                  </label>
                  <input
                    type="text"
                    dir={!draft.unit ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="detailed-unit-datalist"
                    value={draft.unit || ''}
                    onChange={(e) => setDraft({ ...draft, unit: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                  <datalist id="detailed-unit-datalist">
                    {categories.unit.map((v) => <option key={v} value={v} />)}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.supplier}
                  </label>
                  <input
                    type="text"
                    dir={!draft.supplier ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="detailed-supplier-datalist"
                    value={draft.supplier || ''}
                    onChange={(e) => setDraft({ ...draft, supplier: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                  <datalist id="detailed-supplier-datalist">
                    {(categories.supplier || []).map((v) => <option key={v} value={v} />)}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.origin}
                  </label>
                  <input
                    type="text"
                    dir={!draft.origin ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="detailed-origin-datalist"
                    value={draft.origin || ''}
                    onChange={(e) => setDraft({ ...draft, origin: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                  <datalist id="detailed-origin-datalist">
                    {(categories.origin || []).map((v) => <option key={v} value={v} />)}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.storageLocation}
                  </label>
                  <input
                    type="text"
                    dir={!draft.storageLocation ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="detailed-storage-datalist"
                    value={draft.storageLocation || ''}
                    onChange={(e) => setDraft({ ...draft, storageLocation: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                  <datalist id="detailed-storage-datalist">
                    {categories.storageLocation.map((v) => <option key={v} value={v} />)}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.receiver}
                  </label>
                  <input
                    type="text"
                    dir={!draft.receiver ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="detailed-receiver-datalist"
                    value={draft.receiver || ''}
                    onChange={(e) => setDraft({ ...draft, receiver: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext"
                  />
                  <datalist id="detailed-receiver-datalist">
                    {(categories.receiver || []).map((v) => <option key={v} value={v} />)}
                  </datalist>
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.merNotes}
                  </label>
                  <textarea
                    rows={2}
                    dir={!draft.notes ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    value={draft.notes || ''}
                    onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext resize-y"
                  />
                </div>
              </div>

              {/* Specialized Item Classification (Special Tools, Chemicals, Spare Parts) */}
              <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {isFa
                      ? 'مشخصات تخصصی قلم (ابزار مخصوص / مواد شیمیایی / لوازم یدکی)'
                      : 'Specialized Item Classification (Tools / Chemicals / Spare Parts)'}
                  </span>
                  <button
                    type="button"
                    disabled={aiClassifying}
                    onClick={handleAiClassifyDraft}
                    className="h-8 px-3 rounded-lg border border-[var(--accent-primary)]/60 bg-[var(--accent-soft)] text-[var(--accent-primary)] hover:opacity-90 text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>
                      {aiClassifying
                        ? isFa
                          ? 'در حال تحلیل با AI...'
                          : 'Analyzing with AI...'
                        : isFa
                          ? 'تکمیل هوشمند با AI'
                          : 'AI Auto-Classify'}
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {(
                    [
                      { key: '', label: t.itemCategories.standard },
                      { key: 'special_tools', label: t.itemCategories.special_tools },
                      { key: 'chemicals', label: t.itemCategories.chemicals },
                      { key: 'spare_parts', label: t.itemCategories.spare_parts },
                    ] as const
                  ).map((opt) => {
                    const active = (draft.itemCategory || '') === opt.key;
                    return (
                      <button
                        key={opt.key || 'std'}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, itemCategory: opt.key }))}
                        className={`h-9 px-3 rounded-lg border font-semibold text-xs transition-colors ${
                          active
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {draft.itemCategory === 'chemicals' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)]/70">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {t.headers.chemicalType} *
                      </label>
                      <input
                        type="text"
                        dir={!draft.chemicalType ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                        value={draft.chemicalType || ''}
                        onChange={(e) => setDraft({ ...draft, chemicalType: e.target.value })}
                        placeholder={isFa ? 'مثلاً روغن توربین / اسید / رزین...' : 'e.g. Resin, Solvent, Inhibitor...'}
                        className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs bidi-plaintext"
                      />
                    </div>
                    <JalaliDateInput
                      label={t.headers.productionDate}
                      value={draft.productionDate || ''}
                      onChange={(v) => setDraft({ ...draft, productionDate: v })}
                    />
                    <JalaliDateInput
                      label={t.headers.expirationDate}
                      value={draft.expirationDate || ''}
                      onChange={(v) => setDraft({ ...draft, expirationDate: v })}
                    />
                  </div>
                )}
              </div>

              {/* Equipment Photo Drag & Drop Attachment */}
              <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <ItemImageDropzone
                  imageDataUrl={draft.itemImage || ''}
                  thumbDataUrl={draft.itemImageThumb || ''}
                  loadingExisting={loadingEditImage}
                  isFa={isFa}
                  onChange={({ itemImage, itemImageThumb }) => {
                    setImageTouched(true);
                    setDraft((prev) => ({
                      ...prev,
                      itemImage,
                      itemImageThumb,
                    }));
                  }}
                  onError={(msg) => notify('error', msg)}
                />
              </div>

              {editingId ? (
                <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs space-y-3">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {isFa ? 'وضعیت کسری/مغایرت و جایگزینی و خلاصه عملیاتی' : 'Discrepancy, Substitution & Operational Summary'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        {t.headers.merStatus}
                      </label>
                      <select
                        value={draft.merStatus || ''}
                        onChange={(e) => setDraft({ ...draft, merStatus: e.target.value })}
                        data-testid="detailed-edit-mer-status"
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs"
                      >
                        <option value="">{isFa ? '— بدون وضعیت —' : '— None —'}</option>
                        <option value="باز">{isFa ? 'باز' : 'Open (باز)'}</option>
                        <option value="بسته">{isFa ? 'بسته' : 'Closed (بسته)'}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        {t.headers.repStatus}
                      </label>
                      <select
                        value={draft.repStatus === 'باز' || draft.repStatus === 'بسته' ? draft.repStatus : ''}
                        onChange={(e) => setDraft({ ...draft, repStatus: e.target.value })}
                        data-testid="detailed-edit-rep-status"
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs"
                      >
                        <option value="">{isFa ? '— بدون وضعیت —' : '— None —'}</option>
                        <option value="باز">{isFa ? 'باز' : 'Open (باز)'}</option>
                        <option value="بسته">{isFa ? 'بسته' : 'Closed (بسته)'}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        {t.headers.merDescription}
                      </label>
                      <textarea
                        rows={2}
                        dir={!draft.merDescription ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                        value={draft.merDescription || ''}
                        onChange={(e) => setDraft({ ...draft, merDescription: e.target.value })}
                        data-testid="detailed-edit-mer-description"
                        className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs bidi-plaintext resize-y"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        {t.headers.repDescription}
                      </label>
                      <textarea
                        rows={2}
                        dir={!draft.repDescription ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                        value={draft.repDescription || ''}
                        onChange={(e) => setDraft({ ...draft, repDescription: e.target.value })}
                        data-testid="detailed-edit-rep-description"
                        className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs bidi-plaintext resize-y"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums pt-2 border-t border-[var(--border-subtle)]/70">
                    <span>{t.headers.opiNo}: {draft.opiNo || '-'}</span>
                    <span>{t.headers.actualQty}: {draft.actualQty ?? (isFa ? 'در انتظار بازگشایی' : 'Pending Opening')}</span>
                    <span>{t.headers.repReprocured}: {draft.repReprocured || '-'}</span>
                    <span>{t.headers.gcvReceiptNo}: {draft.gcvReceiptNo || '-'}</span>
                    <span>{t.headers.mivContractorNo}: {draft.mivContractorNo || '-'}</span>
                    {draft.mivReceiver ? <span>{t.headers.mivReceiver} ({isFa ? 'حواله' : 'MIV'}): {draft.mivReceiver}</span> : null}
                    {draft.smrDeliverer ? <span>{t.headers.smrDeliverer}: {draft.smrDeliverer}</span> : null}
                    <span>{t.headers.materialBalanceNo}: {draft.materialBalanceNo || '-'}</span>
                    <span>{t.headers.stocktakeStatus}: {draft.stocktakeStatus || '-'}</span>
                  </div>
                </div>
              ) : null}

              {/* Re-procurement matching checkboxes (side-by-side) */}
              <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isSubReprocurement}
                    onChange={(e) => setIsSubReprocurement(e.target.checked)}
                    data-testid="detailed-reproc-sub-checkbox"
                    className="w-4 h-4 rounded accent-[var(--accent-primary)]"
                  />
                  <span>
                    {isFa
                      ? 'این کالا، تأمین مجدد کالای جایگزین شده است'
                      : 'This item is a re-procurement of a substituted item'}
                  </span>
                </label>
                <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isShortageReprocurement}
                    onChange={(e) => setIsShortageReprocurement(e.target.checked)}
                    data-testid="detailed-reproc-shortage-checkbox"
                    className="w-4 h-4 rounded accent-[var(--accent-primary)]"
                  />
                  <span>
                    {isFa
                      ? 'این کالا، تأمین مجدد کسری تجهیزات است'
                      : 'This item is a re-procurement of equipment shortage'}
                  </span>
                </label>
              </div>

              <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-subtle)] text-xs font-medium"
                >
                  {t.controls.cancel}
                </button>
                {!editingId && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => submitDetailedForm('next')}
                    className="h-9 px-4 rounded-lg border border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] hover:opacity-90 text-xs font-semibold disabled:opacity-50"
                  >
                    {t.controls.saveAndNext}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-semibold disabled:opacity-50"
                >
                  {editingId ? t.controls.save : t.controls.saveAndClose}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Package Item Count Mismatch Alert Modal */}
      {pkgCountAlert && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4" data-testid="pkg-count-alert-modal">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--status-warning)]/60 bg-[var(--bg-surface)] shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--status-warning-bg)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[var(--status-warning)] font-bold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {pkgCountAlert.type === 'over'
                    ? isFa
                      ? 'هشدار مغایرت تعداد آیتم نگله (بیش از تعداد اعلامی)'
                      : 'Package Item Count Exceeded'
                    : isFa
                      ? 'هشدار تکمیل‌نشدن تعداد آیتم‌های نگله'
                      : 'Package Item Count Incomplete'}
                </span>
              </div>
              <button type="button" onClick={() => setPkgCountAlert(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs leading-6 text-[var(--text-primary)]">
              {pkgCountAlert.type === 'over' ? (
                <p>
                  {isFa
                    ? `برای شماره نگله «${pkgCountAlert.packageNo}» (پکینگ ${pkgCountAlert.shipmentNo}) در بخش ثبت کلی پکینگ، تعداد ${formatDisplayNumber(pkgCountAlert.declared, 'fa')} آیتم اعلام شده و تاکنون ${formatDisplayNumber(pkgCountAlert.existingCount, 'fa')} آیتم ثبت شده است. نمی‌توان آیتم اضافه‌تر ثبت کرد؛ یا از ثبت منصرف شوید و یا به صفحه کلی تجهیزات برگشته و تعداد آیتم این نگله را افزایش دهید.`
                    : `Package "${pkgCountAlert.packageNo}" (${pkgCountAlert.shipmentNo}) declares ${pkgCountAlert.declared} items in General and already has ${pkgCountAlert.existingCount} items recorded. Return to General Equipment to increase the item count before adding more.`}
                </p>
              ) : (
                <p>
                  {isFa
                    ? `برای شماره نگله «${pkgCountAlert.packageNo}» (پکینگ ${pkgCountAlert.shipmentNo}) در بخش ثبت کلی پکینگ، تعداد ${formatDisplayNumber(pkgCountAlert.declared, 'fa')} آیتم اعلام شده است، اما با ثبت این آیتم مجموعاً ${formatDisplayNumber(pkgCountAlert.projectedCount, 'fa')} آیتم ثبت می‌شود. می‌توانید ثبت آیتم باقی‌مانده را ادامه دهید یا به صفحه کلی تجهیزات برگشته و تعداد آیتم این نگله را به ${formatDisplayNumber(pkgCountAlert.projectedCount, 'fa')} تغییر دهید.`
                    : `Package "${pkgCountAlert.packageNo}" (${pkgCountAlert.shipmentNo}) declares ${pkgCountAlert.declared} items, but saving this item brings the total to ${pkgCountAlert.projectedCount}. Continue adding the remaining item(s) or return to General Equipment to update the count to ${pkgCountAlert.projectedCount}.`}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setPkgCountAlert(null)}
                  className="h-9 px-3.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium"
                >
                  {isFa ? 'انصراف' : 'Cancel'}
                </button>
                {pkgCountAlert.type === 'over' ? (
                  <button
                    type="button"
                    data-testid="pkg-count-go-general-btn"
                    onClick={() => {
                      setPkgCountAlert(null);
                      setFormModalOpen(false);
                      onNavigateGeneral?.();
                    }}
                    className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-semibold"
                  >
                    {isFa ? 'مراجعه به صفحه کلی تجهیزات' : 'Go to General Equipment'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      data-testid="pkg-count-save-and-general-btn"
                      onClick={() => {
                        setPkgCountAlert(null);
                        void submitDetailedForm('close', { skipPkgCountCheck: true, navigateGeneralAfter: true });
                      }}
                      className="h-9 px-3.5 rounded-lg border border-[var(--status-warning)] bg-[var(--status-warning-bg)] text-[var(--status-warning)] text-xs font-semibold"
                    >
                      {isFa
                        ? `ثبت و بازگشت به کلی جهت تغییر به ${formatDisplayNumber(pkgCountAlert.projectedCount, 'fa')}`
                        : `Save & Go to General (${pkgCountAlert.projectedCount})`}
                    </button>
                    <button
                      type="button"
                      data-testid="pkg-count-save-and-continue-btn"
                      onClick={() => {
                        setPkgCountAlert(null);
                        void submitDetailedForm('next', { skipPkgCountCheck: true });
                      }}
                      className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-semibold"
                    >
                      {isFa ? 'ثبت این آیتم و ورود آیتم بعدی' : 'Save & Enter Next Item'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Safe Delete Confirmation Modal */}
      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title={isFa ? 'حذف آیتم جزئیات' : 'Delete Detailed Item'}
        itemLabel={
          deleteTarget
            ? `${deleteTarget.shipmentNo} / ${deleteTarget.packageNo || '-'} / #${deleteTarget.itemNo || deleteTarget.rowNo} — ${
                deleteTarget.description || deleteTarget.generalDescription || ''
              }`
            : ''
        }
        linkedGeneralRows={deleteImpactGeneralRows}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteImpactGeneralRows([]);
        }}
      />

      {/* Bulk Edit Modal */}
      {bulkEditOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-bold tabular-nums">
                {isFa
                  ? `ویرایش گروهی (${formatDisplayNumber(selectedCount, 'fa')} ردیف)`
                  : `Bulk Edit (${selectedCount} rows)`}
              </h3>
              <button type="button" onClick={() => setBulkEditOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleBulkEditSubmit} className="p-6 overflow-y-auto space-y-4">
              <p className="text-xs text-[var(--text-secondary)]">
                {isFa
                  ? 'فقط فیلدهایی که مقدار آن‌ها را وارد کنید در تمام ردیف‌های انتخاب‌شده به‌روزرسانی می‌شوند.'
                  : 'Only fields you fill in will be updated across all selected rows.'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <JalaliDateInput
                  label={t.headers.arrivalDate}
                  value={bulkPatch.arrivalDate}
                  onChange={(v) => setBulkPatch((p) => ({ ...p, arrivalDate: v }))}
                />
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">{t.headers.storageLocation}</label>
                  <input
                    type="text"
                    value={bulkPatch.storageLocation}
                    onChange={(e) => setBulkPatch((p) => ({ ...p, storageLocation: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">{t.headers.island}</label>
                  <input
                    type="text"
                    value={bulkPatch.island}
                    onChange={(e) => setBulkPatch((p) => ({ ...p, island: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">{t.headers.system}</label>
                  <input
                    type="text"
                    value={bulkPatch.system}
                    onChange={(e) => setBulkPatch((p) => ({ ...p, system: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">{t.headers.merStatus}</label>
                  <select
                    value={bulkPatch.merStatus}
                    onChange={(e) => setBulkPatch((p) => ({ ...p, merStatus: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  >
                    <option value="">{isFa ? '-- بدون تغییر --' : '-- No Change --'}</option>
                    <option value="باز">{isFa ? 'باز' : 'Open (باز)'}</option>
                    <option value="بسته">{isFa ? 'بسته' : 'Closed (بسته)'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">{t.headers.repStatus}</label>
                  <select
                    value={bulkPatch.repStatus}
                    onChange={(e) => setBulkPatch((p) => ({ ...p, repStatus: e.target.value }))}
                    data-testid="detailed-bulk-rep-status"
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  >
                    <option value="">{isFa ? '-- بدون تغییر --' : '-- No Change --'}</option>
                    <option value="باز">{isFa ? 'باز' : 'Open (باز)'}</option>
                    <option value="بسته">{isFa ? 'بسته' : 'Closed (بسته)'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">{t.headers.itemCategory}</label>
                  <select
                    value={bulkPatch.itemCategory}
                    onChange={(e) =>
                      setBulkPatch((p) => ({
                        ...p,
                        itemCategory: e.target.value as typeof bulkPatch.itemCategory,
                      }))
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  >
                    <option value="">{isFa ? '-- بدون تغییر --' : '-- No Change --'}</option>
                    <option value="standard">{t.itemCategories.standard}</option>
                    <option value="special_tools">{t.itemCategories.special_tools}</option>
                    <option value="chemicals">{t.itemCategories.chemicals}</option>
                    <option value="spare_parts">{t.itemCategories.spare_parts}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">{t.headers.chemicalType}</label>
                  <input
                    type="text"
                    value={bulkPatch.chemicalType}
                    onChange={(e) => setBulkPatch((p) => ({ ...p, chemicalType: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <JalaliDateInput
                  label={t.headers.productionDate}
                  value={bulkPatch.productionDate}
                  onChange={(v) => setBulkPatch((p) => ({ ...p, productionDate: v }))}
                />
                <JalaliDateInput
                  label={t.headers.expirationDate}
                  value={bulkPatch.expirationDate}
                  onChange={(v) => setBulkPatch((p) => ({ ...p, expirationDate: v }))}
                />
              </div>
              <div className="pt-3 border-t border-[var(--border-subtle)] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBulkEditOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-subtle)] text-xs font-medium"
                >
                  {t.controls.cancel}
                </button>
                <button
                  type="submit"
                  disabled={bulkBusy}
                  className="h-9 px-5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-semibold disabled:opacity-50"
                >
                  {isFa ? 'تأیید و اعمال تغییرات گروهی' : 'Confirm & Apply'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {bulkDeleteOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4">
            <h3 className="text-sm font-bold text-[var(--status-danger)]">
              {isFa ? 'تأیید حذف گروهی ردیف‌ها' : 'Confirm Bulk Deletion'}
            </h3>
            <p className="text-xs text-[var(--text-primary)]">
              {isFa
                ? `آیا از انتقال ${formatDisplayNumber(selectedCount, 'fa')} ردیف انتخاب‌شده به سطل بازیافت مطمئن هستید؟`
                : `Are you sure you want to move ${selectedCount} selected row(s) to the Recycle Bin?`}
            </p>
            {bulkDeleteImpactGeneralRows.length > 0 && (
              <div className="p-3.5 rounded-xl border border-[var(--status-warning)] bg-[var(--status-warning-bg)] space-y-2">
                <div className="text-xs font-semibold text-[var(--status-warning)]">
                  {isFa
                    ? `با حذف این ردیف‌ها، برای ${bulkDeleteImpactGeneralRows.length.toLocaleString('fa-IR')} بسته در بخش کلی هیچ آیتم جزئیاتی باقی نمی‌ماند:`
                    : `Deleting these items leaves ${bulkDeleteImpactGeneralRows.length} General package(s) with zero Detailed items:`}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] space-y-0.5 tabular-nums bidi-plaintext">
                  {bulkDeleteImpactGeneralRows.slice(0, 4).map((g) => (
                    <div key={g.id}>
                      • {g.packingListNo || '-'} / {g.packageNo || '-'}
                    </div>
                  ))}
                  {bulkDeleteImpactGeneralRows.length > 4 && (
                    <div>
                      {isFa
                        ? `و ${(bulkDeleteImpactGeneralRows.length - 4).toLocaleString('fa-IR')} مورد دیگر...`
                        : `and ${bulkDeleteImpactGeneralRows.length - 4} more...`}
                    </div>
                  )}
                </div>
                <label className="flex items-start gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={bulkDeleteCascadeGeneral}
                    onChange={(e) => setBulkDeleteCascadeGeneral(e.target.checked)}
                    className="mt-0.5 rounded border-[var(--border-strong)]"
                  />
                  <span>
                    {isFa
                      ? 'آیا ردیف(های) متناظر در بخش کلی تجهیزات نیز حذف شوند؟'
                      : 'Also delete corresponding General Equipment row(s)?'}
                  </span>
                </label>
              </div>
            )}
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkDeleteOpen(false)}
                className="h-9 px-4 rounded-lg border border-[var(--border-subtle)] text-xs font-medium"
              >
                {t.controls.cancel}
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleBulkDeleteConfirm}
                className="h-9 px-5 rounded-lg bg-[var(--status-danger)] text-white text-xs font-semibold disabled:opacity-50"
              >
                {isFa ? 'تأیید حذف گروهی' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      <PrintReportModal
        open={printOpen}
        onClose={() => { setPrintOpen(false); setPrintRowsOverride(null); }}
        title={t.nav.detailed}
        rows={printRowsOverride ?? (selectedRows.length > 0 ? selectedRows : items)}
        columns={columns.map((c) => ({
          key: c.key,
          header: c.header,
          isDate: c.isDate,
          getValue: c.get,
        }))}
        defaultSelectedKeys={visibleColumns.map((c) => c.key)}
      />

      <SmartIntakeModal
        open={smartOpen}
        target="detailed"
        onClose={() => setSmartOpen(false)}
        onApplyDetailed={handleApplySmartDetailed}
      />

      <ItemImageLightbox
        item={photoTarget}
        isFa={isFa}
        canEdit={canEdit}
        onClose={() => setPhotoTarget(null)}
        onNotify={notify}
        onImageUpdated={(itemId, res) => {
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((it) =>
                    it.id === itemId
                      ? { ...it, hasImage: res.hasImage, itemImageThumb: res.itemImageThumb }
                      : it,
                  ),
                }
              : prev,
          );
          setInspected((prev) =>
            prev && prev.id === itemId
              ? { ...prev, hasImage: res.hasImage, itemImageThumb: res.itemImageThumb }
              : prev,
          );
          setPhotoTarget((prev) =>
            prev && prev.id === itemId
              ? { ...prev, hasImage: res.hasImage, itemImageThumb: res.itemImageThumb }
              : prev,
          );
          onDataChanged();
        }}
      />

      <ReprocurementMatchModal
        open={reprocModalState.open}
        onClose={() =>
          setReprocModalState({
            open: false,
            sourceItem: null,
            enableSub: false,
            enableShortage: false,
          })
        }
        sourceItem={reprocModalState.sourceItem}
        enableSubstitutionMatch={reprocModalState.enableSub}
        enableShortageMatch={reprocModalState.enableShortage}
        onApplied={() => {
          onDataChanged();
          loadData();
        }}
      />
    </div>
  );
};
