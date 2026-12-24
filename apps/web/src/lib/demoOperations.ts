import {
  add,
  aggregateLotMovesToBuckets,
  type BmrFilterQuery,
  type BmrMoveInput,
  type ConvertGuardPreEntryToAnInput,
  type CreateArrivalInput,
  type CreateBmrReportInput,
  type CreateGcvInput,
  type CreateGuardPreEntryInput,
  type CreateMivIssueInput,
  type CreateMivRequestInput,
  type CreateOpiInput,
  type CreateSmrInput,
  type CreateTemporaryEntryInput,
  canApproveSpareOverride,
  canReverseDocument,
  checkSparePartRingFence,
  compareDec,
  computeBmrMetricsFromMoves,
  computeMivRequestStatus,
  computeTemporaryEntryStatus,
  dec,
  EMPTY_LOT_BUCKET_BALANCES,
  hasPermission,
  type MapnaStorageClass,
  normalizeCode,
  OPS_DOC_DEFAULT_PREFIXES,
  type OpsDocType,
  type OwnerBucket,
  type Permission,
  type ProjectPermissionOverrides,
  QTY_SCALE,
  type QualityBucket,
  type RecordTempExitInput,
  type Role,
  roundTo,
  smrConditionToQualityBucket,
  tehranToday,
  type UpdateGuardPreEntryInput,
  uuidv7,
  validateBucketMoves,
} from '@samaan/shared';
import {
  ApiClientError,
  type OpsArrivalDetailDto,
  type OpsArrivalDto,
  type OpsArrivalLineDto,
  type OpsBmrCalculationDto,
  type OpsBmrLineDto,
  type OpsBmrReportDto,
  type OpsGcvDetailDto,
  type OpsGcvDto,
  type OpsGcvLineDto,
  type OpsGuardPreEntryDto,
  type OpsLotBucketBalancesDto,
  type OpsLotLedgerDto,
  type OpsLotSummaryDto,
  type OpsMivDetailDto,
  type OpsMivDto,
  type OpsMivIssueDto,
  type OpsMivRequestLineDto,
  type OpsNextNumberDto,
  type OpsOpiDetailDto,
  type OpsOpiDto,
  type OpsOpiLineDto,
  type OpsRecentDocDto,
  type OpsSmrDetailDto,
  type OpsSmrDto,
  type OpsSmrLineDto,
  type OpsStockMoveDto,
  type OpsSummaryDto,
  type OpsTemporaryEntryDto,
} from './apiTypes';

const DEMO_OPS_STORAGE_KEY = 'samaan.demo.ops.v1';

export interface DemoOpsContext {
  userId: string;
  projectId: string;
  projectCode: string;
  role: Role;
  featureFlags: Record<string, boolean>;
  permissionOverrides?: ProjectPermissionOverrides;
}

interface DemoStockMoveInternal extends OpsStockMoveDto {
  project_id: string;
  lot_id: string;
}

interface DemoProjectOpsStore {
  seeded: boolean;
  sequences: Record<string, number>;
  guardPreEntries: OpsGuardPreEntryDto[];
  temporaryEntries: OpsTemporaryEntryDto[];
  arrivals: OpsArrivalDetailDto[];
  lots: OpsLotSummaryDto[];
  opis: OpsOpiDetailDto[];
  gcvs: OpsGcvDetailDto[];
  mivs: OpsMivDetailDto[];
  smrs: OpsSmrDetailDto[];
  bmrs: OpsBmrReportDto[];
  moves: DemoStockMoveInternal[];
}

type DemoOpsDb = Record<string, DemoProjectOpsStore>;

function addDaysIso(baseIso: string, deltaDays: number): string {
  const ms = Date.parse(`${baseIso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return baseIso;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

function loadOpsDb(): DemoOpsDb {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DEMO_OPS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as DemoOpsDb;
  } catch {
    return {};
  }
}

function saveOpsDb(db: DemoOpsDb): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_OPS_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors in restricted browsers
  }
}

function emptyProjectStore(): DemoProjectOpsStore {
  return {
    seeded: true,
    sequences: {},
    guardPreEntries: [],
    temporaryEntries: [],
    arrivals: [],
    lots: [],
    opis: [],
    gcvs: [],
    mivs: [],
    smrs: [],
    bmrs: [],
    moves: [],
  };
}

function createSeededNekaStore(projectId: string, projectCode: string): DemoProjectOpsStore {
  const today = tehranToday();
  const nowIso = new Date().toISOString();
  const code = projectCode.toUpperCase() || 'NK';
  const date22Ago = addDaysIso(today, -22);
  const date10Ago = addDaysIso(today, -10);
  const date6Ago = addDaysIso(today, -6);
  const date5Ago = addDaysIso(today, -5);
  const date3Ago = addDaysIso(today, -3);
  const date2Ago = addDaysIso(today, -2);
  const dueOverdue = addDaysIso(today, -5);

  const gpeId = uuidv7();
  const tmpId = uuidv7();
  const tmpLine1 = uuidv7();
  const tmpLine2 = uuidv7();
  const anAwaitId = uuidv7();
  const anAwaitLineId = uuidv7();
  const lotAwaitId = uuidv7();
  const anCableId = uuidv7();
  const anCableLineId = uuidv7();
  const lotCableId = uuidv7();
  const anSpareId = uuidv7();
  const anSpareLineId = uuidv7();
  const lotSpareId = uuidv7();
  const anSmrDemoId = uuidv7();
  const anSmrDemoLineId = uuidv7();
  const lotSmrDemoId = uuidv7();
  const opi1Id = uuidv7();
  const gcv1Id = uuidv7();
  const miv1Id = uuidv7();
  const miv1LineId = uuidv7();
  const miv1Iss1Id = uuidv7();
  const miv2Id = uuidv7();
  const miv2LineId = uuidv7();
  const miv2Iss1Id = uuidv7();
  const smr1Id = uuidv7();
  const bmr1Id = uuidv7();

  const moves: DemoStockMoveInternal[] = [
    // Lot A (awaiting OPI, 22 days old -> triggers 15d aging alert!)
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotAwaitId,
      move_type: 'arrival_in',
      owner_bucket: 'org',
      quality_bucket: 'unopened',
      qty_delta: '12.000',
      ref_doc_type: 'arrival',
      ref_doc_no: `AN-${code}-0001`,
      ref_doc_id: anAwaitId,
      reversal_of_move_id: null,
      party_name: 'MAPNA Turbine Manufacturing',
      location_code: 'S/SS-01',
      note: 'Awaiting OPI inspection',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date22Ago}T08:30:00Z`,
    },
    // Lot B (Armored Cable: AN 10 -> OPI 8/2 -> GCV 6 -> partial MIV #1 3)
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotCableId,
      move_type: 'arrival_in',
      owner_bucket: 'org',
      quality_bucket: 'unopened',
      qty_delta: '10.000',
      ref_doc_type: 'arrival',
      ref_doc_no: `AN-${code}-0002`,
      ref_doc_id: anCableId,
      reversal_of_move_id: null,
      party_name: 'Synthetic Cable Works',
      location_code: 'W1-A1',
      note: null,
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date10Ago}T09:00:00Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotCableId,
      move_type: 'opi_pass',
      owner_bucket: 'org',
      quality_bucket: 'unopened',
      qty_delta: '-8.000',
      ref_doc_type: 'opi',
      ref_doc_no: `OPI-${code}-0001`,
      ref_doc_id: opi1Id,
      reversal_of_move_id: null,
      party_name: null,
      location_code: 'W1-A1',
      note: 'OPI passed',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date6Ago}T10:15:00Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotCableId,
      move_type: 'opi_pass',
      owner_bucket: 'org',
      quality_bucket: 'good',
      qty_delta: '8.000',
      ref_doc_type: 'opi',
      ref_doc_no: `OPI-${code}-0001`,
      ref_doc_id: opi1Id,
      reversal_of_move_id: null,
      party_name: null,
      location_code: 'W1-A1',
      note: 'OPI passed',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date6Ago}T10:15:01Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotCableId,
      move_type: 'opi_quarantine',
      owner_bucket: 'org',
      quality_bucket: 'unopened',
      qty_delta: '-2.000',
      ref_doc_type: 'opi',
      ref_doc_no: `OPI-${code}-0001`,
      ref_doc_id: opi1Id,
      reversal_of_move_id: null,
      party_name: null,
      location_code: 'W1-A1',
      note: 'Minor outer sheath abrasion',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date6Ago}T10:15:02Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotCableId,
      move_type: 'opi_quarantine',
      owner_bucket: 'org',
      quality_bucket: 'quarantine',
      qty_delta: '2.000',
      ref_doc_type: 'opi',
      ref_doc_no: `OPI-${code}-0001`,
      ref_doc_id: opi1Id,
      reversal_of_move_id: null,
      party_name: null,
      location_code: 'W1-A1',
      note: 'Minor outer sheath abrasion',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date6Ago}T10:15:03Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotCableId,
      move_type: 'gcv_to_contractor',
      owner_bucket: 'org',
      quality_bucket: 'good',
      qty_delta: '-6.000',
      ref_doc_type: 'gcv',
      ref_doc_no: `GCV-${code}-0001`,
      ref_doc_id: gcv1Id,
      reversal_of_move_id: null,
      party_name: 'Synthetic Erection Contractor',
      location_code: 'W1-A1',
      note: null,
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date5Ago}T11:20:00Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotCableId,
      move_type: 'gcv_to_contractor',
      owner_bucket: 'contractor',
      quality_bucket: 'good',
      qty_delta: '6.000',
      ref_doc_type: 'gcv',
      ref_doc_no: `GCV-${code}-0001`,
      ref_doc_id: gcv1Id,
      reversal_of_move_id: null,
      party_name: 'Synthetic Erection Contractor',
      location_code: 'W1-A1',
      note: null,
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date5Ago}T11:20:01Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotCableId,
      move_type: 'miv_issue',
      owner_bucket: 'contractor',
      quality_bucket: 'good',
      qty_delta: '-3.000',
      ref_doc_type: 'miv_issue',
      ref_doc_no: `MIV-${code}-0001-#1`,
      ref_doc_id: miv1Iss1Id,
      reversal_of_move_id: null,
      party_name: 'Synthetic Erection Contractor',
      location_code: 'W1-A1',
      note: 'Stage 1 partial issue',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date3Ago}T13:10:00Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotCableId,
      move_type: 'miv_issue',
      owner_bucket: 'site_installed',
      quality_bucket: 'good',
      qty_delta: '3.000',
      ref_doc_type: 'miv_issue',
      ref_doc_no: `MIV-${code}-0001-#1`,
      ref_doc_id: miv1Iss1Id,
      reversal_of_move_id: null,
      party_name: 'Synthetic Erection Contractor',
      location_code: 'W1-A1',
      note: 'Stage 1 partial issue',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date3Ago}T13:10:01Z`,
    },
    // Lot C (5-Year Ring-Fenced Spare Part)
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotSpareId,
      move_type: 'arrival_in',
      owner_bucket: 'org',
      quality_bucket: 'good',
      qty_delta: '2.000',
      ref_doc_type: 'arrival',
      ref_doc_no: `AN-${code}-0003`,
      ref_doc_id: anSpareId,
      reversal_of_move_id: null,
      party_name: 'MAPNA Turbine Manufacturing',
      location_code: 'CR-01',
      note: '5-year strategic spare kit',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date10Ago}T07:45:00Z`,
    },
    // Lot D (Gasket demo with posted SMR returning 1 good item)
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotSmrDemoId,
      move_type: 'arrival_in',
      owner_bucket: 'org',
      quality_bucket: 'good',
      qty_delta: '5.000',
      ref_doc_type: 'arrival',
      ref_doc_no: `AN-${code}-0004`,
      ref_doc_id: anSmrDemoId,
      reversal_of_move_id: null,
      party_name: 'Synthetic Piping Vendor',
      location_code: 'W1-B4',
      note: null,
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date10Ago}T12:00:00Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotSmrDemoId,
      move_type: 'miv_issue',
      owner_bucket: 'org',
      quality_bucket: 'good',
      qty_delta: '-3.000',
      ref_doc_type: 'miv_issue',
      ref_doc_no: `MIV-${code}-0002-#1`,
      ref_doc_id: miv2Iss1Id,
      reversal_of_move_id: null,
      party_name: 'Site Mechanical Crew',
      location_code: 'W1-B4',
      note: null,
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date5Ago}T14:00:00Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotSmrDemoId,
      move_type: 'miv_issue',
      owner_bucket: 'site_installed',
      quality_bucket: 'good',
      qty_delta: '3.000',
      ref_doc_type: 'miv_issue',
      ref_doc_no: `MIV-${code}-0002-#1`,
      ref_doc_id: miv2Iss1Id,
      reversal_of_move_id: null,
      party_name: 'Site Mechanical Crew',
      location_code: 'W1-B4',
      note: null,
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date5Ago}T14:00:01Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotSmrDemoId,
      move_type: 'smr_return_good',
      owner_bucket: 'site_installed',
      quality_bucket: 'good',
      qty_delta: '-1.000',
      ref_doc_type: 'smr',
      ref_doc_no: `SMR-${code}-0001`,
      ref_doc_id: smr1Id,
      reversal_of_move_id: null,
      party_name: 'Site Mechanical Crew',
      location_code: 'W1-B4',
      note: 'Unused flange gasket returned intact',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date2Ago}T15:30:00Z`,
    },
    {
      id: uuidv7(),
      project_id: projectId,
      lot_id: lotSmrDemoId,
      move_type: 'smr_return_good',
      owner_bucket: 'org',
      quality_bucket: 'good',
      qty_delta: '1.000',
      ref_doc_type: 'smr',
      ref_doc_no: `SMR-${code}-0001`,
      ref_doc_id: smr1Id,
      reversal_of_move_id: null,
      party_name: 'Site Mechanical Crew',
      location_code: 'W1-B4',
      note: 'Unused flange gasket returned intact',
      is_legacy_baseline: false,
      created_by: null,
      created_at: `${date2Ago}T15:30:01Z`,
    },
  ];

  const lots: OpsLotSummaryDto[] = [
    {
      id: lotAwaitId,
      projectId,
      unitCode: 'GAS1',
      systemName: 'Lube Oil',
      subsystemName: 'Control',
      locationCode: 'S/SS-01',
      storageClass: 'B',
      supplierName: 'MAPNA Turbine Manufacturing',
      contractorName: null,
      arrivalNoticeNo: `AN-${code}-0001`,
      arrivalDate: date22Ago,
      packingListNo: 'SYN-PL-301',
      packageNo: 'PKG-01',
      itemNo: '001',
      tagKks: '10MBV10AA001',
      materialCode: 'MAT-VLV-301',
      descriptionEn: 'Control Solenoid Valve',
      descriptionFa: null,
      uom: 'PCS',
      heatBatchNo: null,
      expiryDate: null,
      drumNo: null,
      cableStartM: null,
      cableEndM: null,
      bareCopperWeightKg: null,
      qcStatus: 'ok',
      hasDiscrepancy: false,
      isSparePart: false,
      opiStatus: 'OPEN',
      opiNo: null,
      gcvNo: null,
      smrNoRaw: null,
    },
    {
      id: lotCableId,
      projectId,
      unitCode: 'GAS1',
      systemName: 'I&C',
      subsystemName: 'Field Cabling',
      locationCode: 'W1-A1',
      storageClass: 'C',
      supplierName: 'Synthetic Cable Works',
      contractorName: 'Synthetic Erection Contractor',
      arrivalNoticeNo: `AN-${code}-0002`,
      arrivalDate: date10Ago,
      packingListNo: 'SYN-PL-302',
      packageNo: 'PKG-02',
      itemNo: '002',
      tagKks: '10CBL20EW002',
      materialCode: 'MAT-CBL-302',
      descriptionEn: 'Armored Control Cable 4x2.5',
      descriptionFa: null,
      uom: 'M',
      heatBatchNo: 'HB-SYN-2026',
      expiryDate: addDaysIso(today, 730),
      drumNo: 'DR-SYN-02',
      cableStartM: '0.000',
      cableEndM: '10.000',
      bareCopperWeightKg: null,
      qcStatus: 'quarantine',
      hasDiscrepancy: true,
      isSparePart: false,
      opiStatus: 'CLOSED',
      opiNo: `OPI-${code}-0001`,
      gcvNo: `GCV-${code}-0001`,
      smrNoRaw: null,
    },
    {
      id: lotSpareId,
      projectId,
      unitCode: 'STEAM1',
      systemName: 'Turbine',
      subsystemName: 'Seal Kit',
      locationCode: 'CR-01',
      storageClass: 'D',
      supplierName: 'MAPNA Turbine Manufacturing',
      contractorName: null,
      arrivalNoticeNo: `AN-${code}-0003`,
      arrivalDate: date10Ago,
      packingListNo: 'SYN-PL-305',
      packageNo: 'PKG-05',
      itemNo: '001',
      tagKks: '20MAA15BR005',
      materialCode: 'MAT-SPR-305',
      descriptionEn: 'High-Pressure Turbine Seal Kit (5-Yr Spare)',
      descriptionFa: null,
      uom: 'SET',
      heatBatchNo: 'HB-SPR-05',
      expiryDate: addDaysIso(today, 1095),
      drumNo: null,
      cableStartM: null,
      cableEndM: null,
      bareCopperWeightKg: null,
      qcStatus: 'ok',
      hasDiscrepancy: false,
      isSparePart: true,
      opiStatus: 'CLOSED',
      opiNo: null,
      gcvNo: null,
      smrNoRaw: null,
    },
    {
      id: lotSmrDemoId,
      projectId,
      unitCode: 'COMMON',
      systemName: 'Piping',
      subsystemName: 'Flanges',
      locationCode: 'W1-B4',
      storageClass: 'C',
      supplierName: 'Synthetic Piping Vendor',
      contractorName: 'Site Mechanical Crew',
      arrivalNoticeNo: `AN-${code}-0004`,
      arrivalDate: date10Ago,
      packingListNo: 'SYN-PL-308',
      packageNo: 'PKG-08',
      itemNo: '003',
      tagKks: '00LBA10GA003',
      materialCode: 'MAT-GSK-308',
      descriptionEn: 'Spiral Wound Flange Gasket DN150',
      descriptionFa: null,
      uom: 'PCS',
      heatBatchNo: 'HB-GSK-08',
      expiryDate: null,
      drumNo: null,
      cableStartM: null,
      cableEndM: null,
      bareCopperWeightKg: null,
      qcStatus: 'ok',
      hasDiscrepancy: false,
      isSparePart: false,
      opiStatus: 'CLOSED',
      opiNo: null,
      gcvNo: null,
      smrNoRaw: `SMR-${code}-0001`,
    },
  ];

  const store: DemoProjectOpsStore = {
    seeded: true,
    lots,
    sequences: {
      [`guard_pre_entry|GPE-${code}`]: 1,
      [`temporary_entry|TMP-${code}`]: 1,
      [`arrival|AN-${code}`]: 4,
      [`opi|OPI-${code}`]: 1,
      [`gcv|GCV-${code}`]: 1,
      [`miv|MIV-${code}`]: 2,
      [`smr|SMR-${code}`]: 1,
      [`bmr|BMR-${code}`]: 1,
    },
    guardPreEntries: [
      {
        id: gpeId,
        projectId,
        permitNo: `GPE-${code}-0001`,
        permitDate: today,
        inTransitRecordId: null,
        supplierName: 'MAPNA Turbine Manufacturing',
        carrierName: 'Synthetic Heavy Haul',
        vehiclePlate: '44-A-712-IR62',
        driverName: 'Sample Driver A',
        billOfLadingNo: 'WB-SYN-410',
        packageCountDeclared: 2,
        grossWeightDeclaredKg: '640.000',
        securityOfficerName: 'Security Desk 1',
        remarks: 'Verified at main gate, ready to convert to AN',
        status: 'verified',
        linkedArrivalId: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    temporaryEntries: [
      {
        id: tmpId,
        projectId,
        entryNo: `TMP-${code}-0001`,
        guardPermitNo: 'SEC-TMP-109',
        entryDate: date10Ago,
        partyId: null,
        partyName: 'Synthetic Erection Contractor',
        vehiclePlate: '21-B-553-IR62',
        driverName: 'Contractor Crew',
        returnDueDate: dueOverdue,
        status: 'open',
        closedAt: null,
        remarks: 'Calibrated rigging and bolting tools',
        is_overdue: true,
        lines: [
          {
            id: tmpLine1,
            temporaryEntryId: tmpId,
            lineNo: 1,
            description: 'Calibrated Hydraulic Torque Wrench',
            serialOrPlate: 'TW-SYN-041',
            uom: 'SET',
            qtyIn: '2.000',
            qtyReturned: '0.000',
            remarks: null,
          },
          {
            id: tmpLine2,
            temporaryEntryId: tmpId,
            lineNo: 2,
            description: 'Certified 20T Crane Sling Set',
            serialOrPlate: 'SL-SYN-20T',
            uom: 'PCS',
            qtyIn: '4.000',
            qtyReturned: '0.000',
            remarks: null,
          },
        ],
        exits: [],
        createdAt: `${date10Ago}T08:00:00Z`,
        updatedAt: `${date10Ago}T08:00:00Z`,
      },
    ],
    arrivals: [
      {
        id: anAwaitId,
        projectId,
        anNo: `AN-${code}-0001`,
        arrivalDate: date22Ago,
        sourceType: 'in_transit',
        inTransitRecordId: null,
        guardPreEntryId: null,
        isHandCarry: false,
        supplierName: 'MAPNA Turbine Manufacturing',
        releaseNo: 'REL-SYN-301',
        packingListNo: 'SYN-PL-301',
        waybillNo: 'WB-SYN-301',
        vehiclePlate: '18-C-204-IR62',
        driverName: 'Sample Driver B',
        carrierName: 'Synthetic Freight',
        unitCode: 'GAS1',
        unloadingPlace: 'S/SS-01',
        packageCount: 1,
        packagingType: 'Wooden Crate',
        grossWeightKg: '120.000',
        netWeightKg: '98.000',
        scaleWeightKg: '121.000',
        lengthMm: '900.0',
        widthMm: '700.0',
        heightMm: '600.0',
        status: 'posted',
        postedAt: `${date22Ago}T08:30:00Z`,
        reversalReason: null,
        remarks: 'Waiting for QC OPI slot',
        createdAt: `${date22Ago}T08:15:00Z`,
        updatedAt: `${date22Ago}T08:30:00Z`,
        lines: [
          {
            id: anAwaitLineId,
            arrivalNoticeId: anAwaitId,
            lineNo: 1,
            lotId: lotAwaitId,
            packageNo: 'PKG-01',
            itemNo: '001',
            tagKks: '10MBV10AA001',
            materialCode: 'MAT-VLV-301',
            descriptionEn: 'Control Solenoid Valve',
            descriptionFa: null,
            technicalInfo: '24VDC DN25',
            uom: 'PCS',
            qtyPackingList: '12.000',
            qtyArrived: '12.000',
            grossWeightKg: '120.000',
            netWeightKg: '98.000',
            unitCode: 'GAS1',
            systemName: 'Lube Oil',
            subsystemName: 'Control',
            locationCode: 'S/SS-01',
            storageClass: 'B',
            isSparePart: false,
            remarks: null,
          },
        ],
      },
      {
        id: anCableId,
        projectId,
        anNo: `AN-${code}-0002`,
        arrivalDate: date10Ago,
        sourceType: 'direct',
        inTransitRecordId: null,
        guardPreEntryId: null,
        isHandCarry: false,
        supplierName: 'Synthetic Cable Works',
        releaseNo: 'REL-SYN-302',
        packingListNo: 'SYN-PL-302',
        waybillNo: 'WB-SYN-302',
        vehiclePlate: '33-D-118-IR62',
        driverName: 'Sample Driver C',
        carrierName: 'Synthetic Express',
        unitCode: 'GAS1',
        unloadingPlace: 'W1-A1',
        packageCount: 1,
        packagingType: 'Cable Drum',
        grossWeightKg: '310.000',
        netWeightKg: '275.000',
        scaleWeightKg: '310.000',
        lengthMm: '1200.0',
        widthMm: '800.0',
        heightMm: '1200.0',
        status: 'posted',
        postedAt: `${date10Ago}T09:00:00Z`,
        reversalReason: null,
        remarks: null,
        createdAt: `${date10Ago}T08:45:00Z`,
        updatedAt: `${date10Ago}T09:00:00Z`,
        lines: [
          {
            id: anCableLineId,
            arrivalNoticeId: anCableId,
            lineNo: 1,
            lotId: lotCableId,
            packageNo: 'PKG-02',
            itemNo: '002',
            tagKks: '10CBL20EW002',
            materialCode: 'MAT-CBL-302',
            descriptionEn: 'Armored Control Cable 4x2.5',
            descriptionFa: null,
            technicalInfo: '0.6/1kV',
            uom: 'M',
            qtyPackingList: '10.000',
            qtyArrived: '10.000',
            grossWeightKg: '310.000',
            netWeightKg: '275.000',
            unitCode: 'GAS1',
            systemName: 'I&C',
            subsystemName: 'Field Cabling',
            locationCode: 'W1-A1',
            storageClass: 'C',
            isSparePart: false,
            remarks: null,
          },
        ],
      },
      {
        id: anSpareId,
        projectId,
        anNo: `AN-${code}-0003`,
        arrivalDate: date10Ago,
        sourceType: 'hand_carry',
        inTransitRecordId: null,
        guardPreEntryId: null,
        isHandCarry: true,
        supplierName: 'MAPNA Turbine Manufacturing',
        releaseNo: 'REL-SYN-305',
        packingListNo: 'SYN-PL-305',
        waybillNo: null,
        vehiclePlate: null,
        driverName: null,
        carrierName: 'Hand Carry',
        unitCode: 'STEAM1',
        unloadingPlace: 'CR-01',
        packageCount: 1,
        packagingType: 'Pelican Case',
        grossWeightKg: '18.000',
        netWeightKg: '14.500',
        scaleWeightKg: '18.000',
        lengthMm: '500.0',
        widthMm: '400.0',
        heightMm: '250.0',
        status: 'posted',
        postedAt: `${date10Ago}T07:45:00Z`,
        reversalReason: null,
        remarks: '5-year strategic spare part',
        createdAt: `${date10Ago}T07:30:00Z`,
        updatedAt: `${date10Ago}T07:45:00Z`,
        lines: [
          {
            id: anSpareLineId,
            arrivalNoticeId: anSpareId,
            lineNo: 1,
            lotId: lotSpareId,
            packageNo: 'PKG-05',
            itemNo: '001',
            tagKks: '20MAA15BR005',
            materialCode: 'MAT-SPR-305',
            descriptionEn: 'High-Pressure Turbine Seal Kit (5-Yr Spare)',
            descriptionFa: null,
            technicalInfo: 'Ring-Fenced Spare',
            uom: 'SET',
            qtyPackingList: '2.000',
            qtyArrived: '2.000',
            grossWeightKg: '18.000',
            netWeightKg: '14.500',
            unitCode: 'STEAM1',
            systemName: 'Turbine',
            subsystemName: 'Seal Kit',
            locationCode: 'CR-01',
            storageClass: 'D',
            isSparePart: true,
            remarks: null,
          },
        ],
      },
      {
        id: anSmrDemoId,
        projectId,
        anNo: `AN-${code}-0004`,
        arrivalDate: date10Ago,
        sourceType: 'direct',
        inTransitRecordId: null,
        guardPreEntryId: null,
        isHandCarry: false,
        supplierName: 'Synthetic Piping Vendor',
        releaseNo: 'REL-SYN-308',
        packingListNo: 'SYN-PL-308',
        waybillNo: 'WB-SYN-308',
        vehiclePlate: null,
        driverName: null,
        carrierName: 'Synthetic Freight',
        unitCode: 'COMMON',
        unloadingPlace: 'W1-B4',
        packageCount: 1,
        packagingType: 'Carton Box',
        grossWeightKg: '22.000',
        netWeightKg: '20.000',
        scaleWeightKg: '22.000',
        lengthMm: '400.0',
        widthMm: '400.0',
        heightMm: '300.0',
        status: 'posted',
        postedAt: `${date10Ago}T12:00:00Z`,
        reversalReason: null,
        remarks: null,
        createdAt: `${date10Ago}T11:45:00Z`,
        updatedAt: `${date10Ago}T12:00:00Z`,
        lines: [
          {
            id: anSmrDemoLineId,
            arrivalNoticeId: anSmrDemoId,
            lineNo: 1,
            lotId: lotSmrDemoId,
            packageNo: 'PKG-08',
            itemNo: '003',
            tagKks: '00LBA10GA003',
            materialCode: 'MAT-GSK-308',
            descriptionEn: 'Spiral Wound Flange Gasket DN150',
            descriptionFa: null,
            technicalInfo: 'PN40 SS316',
            uom: 'PCS',
            qtyPackingList: '5.000',
            qtyArrived: '5.000',
            grossWeightKg: '22.000',
            netWeightKg: '20.000',
            unitCode: 'COMMON',
            systemName: 'Piping',
            subsystemName: 'Flanges',
            locationCode: 'W1-B4',
            storageClass: 'C',
            isSparePart: false,
            remarks: null,
          },
        ],
      },
    ],
    opis: [
      {
        id: opi1Id,
        projectId,
        opiNo: `OPI-${code}-0001`,
        opiDate: date6Ago,
        arrivalNoticeId: anCableId,
        inspectorName: 'QC Inspector Demo',
        hasDiscrepancy: true,
        autoIssueGcv: false,
        gcvNoRequested: null,
        gcvContractorName: null,
        linkedGcvId: null,
        status: 'posted',
        postedAt: `${date6Ago}T10:15:00Z`,
        reversalReason: null,
        remarks: '2m quarantined for outer jacket inspection',
        createdAt: `${date6Ago}T10:00:00Z`,
        updatedAt: `${date6Ago}T10:15:00Z`,
        lines: [
          {
            id: uuidv7(),
            opiRecordId: opi1Id,
            lineNo: 1,
            lotId: lotCableId,
            arrivalNoticeLineId: anCableLineId,
            sourceOwnerBucket: 'org',
            qtyGood: '8.000',
            qtyQuarantine: '2.000',
            gcvQty: null,
            heatBatchNo: 'HB-SYN-2026',
            expiryDate: addDaysIso(today, 730),
            drumNo: 'DR-SYN-02',
            cableStartM: '0.000',
            cableEndM: '10.000',
            bareCopperWeightKg: null,
            storageClass: 'C',
            locationCode: 'W1-A1',
            isSparePart: false,
            hasDiscrepancy: true,
            discrepancyNotes: 'Minor outer sheath abrasion on 2m section',
            remarks: null,
          },
        ],
      },
    ],
    gcvs: [
      {
        id: gcv1Id,
        projectId,
        gcvNo: `GCV-${code}-0001`,
        gcvDate: date5Ago,
        contractorId: null,
        contractorName: 'Synthetic Erection Contractor',
        opiRecordId: opi1Id,
        receiverName: 'Contractor Store Rep',
        status: 'posted',
        postedAt: `${date5Ago}T11:20:00Z`,
        reversalReason: null,
        remarks: 'Custody transferred after OPI',
        createdAt: `${date5Ago}T11:10:00Z`,
        updatedAt: `${date5Ago}T11:20:00Z`,
        lines: [
          {
            id: uuidv7(),
            gcvVoucherId: gcv1Id,
            lineNo: 1,
            lotId: lotCableId,
            qty: '6.000',
            qualityBucket: 'good',
            remarks: null,
          },
        ],
      },
    ],
    mivs: [
      {
        id: miv1Id,
        projectId,
        mivNo: `MIV-${code}-0001`,
        requestDate: date3Ago,
        contractorId: null,
        contractorName: 'Synthetic Erection Contractor',
        requesterName: 'Site Engineer A',
        unitCode: 'GAS1',
        systemName: 'I&C',
        issuanceMode: 'partial',
        status: 'partially_issued',
        cancelReason: null,
        remarks: 'Two-stage cable pulling request',
        createdAt: `${date3Ago}T13:00:00Z`,
        updatedAt: `${date3Ago}T13:10:00Z`,
        lines: [
          {
            id: miv1LineId,
            mivRequestId: miv1Id,
            lineNo: 1,
            lotId: lotCableId,
            requestedQty: '6.000',
            issuedQty: '3.000',
            sourceOwnerBucket: 'contractor',
            sourceQualityBucket: 'good',
            remarks: null,
          },
        ],
        issues: [
          {
            id: miv1Iss1Id,
            mivRequestId: miv1Id,
            issueSeq: 1,
            issueNo: `MIV-${code}-0001-#1`,
            issueDate: date3Ago,
            receiverName: 'Field Foreman 1',
            status: 'posted',
            spareOverrideReason: null,
            quarantineOverrideReason: null,
            remarks: 'First pull stage',
            postedAt: `${date3Ago}T13:10:00Z`,
            lines: [
              {
                id: uuidv7(),
                mivIssueId: miv1Iss1Id,
                mivRequestLineId: miv1LineId,
                lotId: lotCableId,
                issuedQty: '3.000',
                sourceOwnerBucket: 'contractor',
                sourceQualityBucket: 'good',
              },
            ],
          },
        ],
      },
      {
        id: miv2Id,
        projectId,
        mivNo: `MIV-${code}-0002`,
        requestDate: date5Ago,
        contractorId: null,
        contractorName: 'Site Mechanical Crew',
        requesterName: 'Mech Lead',
        unitCode: 'COMMON',
        systemName: 'Piping',
        issuanceMode: 'full',
        status: 'fully_issued',
        cancelReason: null,
        remarks: null,
        createdAt: `${date5Ago}T13:50:00Z`,
        updatedAt: `${date5Ago}T14:00:00Z`,
        lines: [
          {
            id: miv2LineId,
            mivRequestId: miv2Id,
            lineNo: 1,
            lotId: lotSmrDemoId,
            requestedQty: '3.000',
            issuedQty: '3.000',
            sourceOwnerBucket: 'org',
            sourceQualityBucket: 'good',
            remarks: null,
          },
        ],
        issues: [
          {
            id: miv2Iss1Id,
            mivRequestId: miv2Id,
            issueSeq: 1,
            issueNo: `MIV-${code}-0002-#1`,
            issueDate: date5Ago,
            receiverName: 'Mech Foreman',
            status: 'posted',
            spareOverrideReason: null,
            quarantineOverrideReason: null,
            remarks: null,
            postedAt: `${date5Ago}T14:00:00Z`,
            lines: [
              {
                id: uuidv7(),
                mivIssueId: miv2Iss1Id,
                mivRequestLineId: miv2LineId,
                lotId: lotSmrDemoId,
                issuedQty: '3.000',
                sourceOwnerBucket: 'org',
                sourceQualityBucket: 'good',
              },
            ],
          },
        ],
      },
    ],
    smrs: [
      {
        id: smr1Id,
        projectId,
        smrNo: `SMR-${code}-0001`,
        returnDate: date2Ago,
        contractorId: null,
        contractorName: 'Site Mechanical Crew',
        targetOwnerBucket: 'org',
        releaseNoteNo: 'SRN-SYN-01',
        status: 'posted',
        postedAt: `${date2Ago}T15:30:00Z`,
        reversalReason: null,
        remarks: 'Surplus gasket returned to main warehouse',
        createdAt: `${date2Ago}T15:20:00Z`,
        updatedAt: `${date2Ago}T15:30:00Z`,
        lines: [
          {
            id: uuidv7(),
            smrReturnId: smr1Id,
            lineNo: 1,
            lotId: lotSmrDemoId,
            qtyReturned: '1.000',
            conditionGrade: 'good',
            returnReason: 'Excess unit spare',
            remarks: null,
          },
        ],
      },
    ],
    bmrs: [],
    moves,
  };

  const bmrCalc = computeBmrForStore(store, {});
  store.bmrs.push({
    id: bmr1Id,
    projectId,
    bmrNo: `BMR-${code}-0001`,
    reportDate: today,
    title: 'Initial Synthetic Reconciliation Snapshot',
    filterJson: {},
    summaryJson: bmrCalc.summary,
    linesJson: bmrCalc.lines,
    status: 'finalized',
    finalizedAt: nowIso,
    remarks: 'Baseline demo reconciliation',
    createdAt: nowIso,
  });

  return store;
}

function getStore(ctx: DemoOpsContext): { db: DemoOpsDb; store: DemoProjectOpsStore } {
  const db = loadOpsDb();
  let store = db[ctx.projectId];
  if (!store) {
    store =
      ctx.projectCode.toUpperCase() === 'NK'
        ? createSeededNekaStore(ctx.projectId, ctx.projectCode)
        : emptyProjectStore();
    db[ctx.projectId] = store;
    saveOpsDb(db);
  }
  return { db, store };
}

function ensurePermission(ctx: DemoOpsContext, perm: Permission): void {
  if (!hasPermission(ctx.role, perm, ctx.permissionOverrides)) {
    throw new ApiClientError(403, 'FORBIDDEN_PERMISSION', 'Permission denied');
  }
}

function ensureGuardModuleEnabled(ctx: DemoOpsContext): void {
  if (ctx.featureFlags['plugins.guard_pre_entry'] === false) {
    throw new ApiClientError(403, 'MODULE_DISABLED', 'Guard pre-entry module is disabled');
  }
}

function resolvePrefix(docType: OpsDocType, projectCode: string, customPrefix?: string): string {
  const trimmed = customPrefix?.trim();
  if (trimmed) {
    return (
      trimmed.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() || OPS_DOC_DEFAULT_PREFIXES[docType]
    );
  }
  const cleanProj = projectCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return cleanProj
    ? `${OPS_DOC_DEFAULT_PREFIXES[docType]}-${cleanProj}`
    : OPS_DOC_DEFAULT_PREFIXES[docType];
}

function peekNext(
  store: DemoProjectOpsStore,
  projectCode: string,
  docType: OpsDocType,
  customPrefix?: string,
): OpsNextNumberDto {
  const prefix = resolvePrefix(docType, projectCode, customPrefix);
  const key = `${docType}|${prefix}`;
  const seq = (store.sequences[key] ?? 0) + 1;
  return {
    doc_type: docType,
    prefix,
    next_no: `${prefix}-${String(seq).padStart(4, '0')}`,
  };
}

function allocateNext(
  store: DemoProjectOpsStore,
  projectCode: string,
  docType: OpsDocType,
  customPrefix?: string,
): string {
  const prefix = resolvePrefix(docType, projectCode, customPrefix);
  const key = `${docType}|${prefix}`;
  const seq = (store.sequences[key] ?? 0) + 1;
  store.sequences[key] = seq;
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

function getLotBalancesFromStore(
  store: DemoProjectOpsStore,
  lotId: string,
): OpsLotBucketBalancesDto {
  const entries = store.moves
    .filter((m) => m.lot_id === lotId)
    .map((m) => ({
      owner_bucket: m.owner_bucket,
      quality_bucket: m.quality_bucket,
      qty_delta: m.qty_delta,
    }));
  return entries.length > 0
    ? aggregateLotMovesToBuckets(entries)
    : { ...EMPTY_LOT_BUCKET_BALANCES };
}

function appendValidatedDemoMoves(
  store: DemoProjectOpsStore,
  ctx: DemoOpsContext,
  proposed: ReadonlyArray<{
    lot_id: string;
    move_type: string;
    owner_bucket: OwnerBucket;
    quality_bucket: QualityBucket;
    qty_delta: string;
    ref_doc_type: string;
    ref_doc_no: string;
    ref_doc_id: string;
    party_name?: string | null;
    location_code?: string | null;
    note?: string | null;
    reversal_of_move_id?: string | null;
  }>,
  conflictCode = 'INSUFFICIENT_STOCK',
): DemoStockMoveInternal[] {
  const nonZero = proposed
    .map((m) => ({ ...m, qty_delta: roundTo(m.qty_delta, QTY_SCALE) }))
    .filter((m) => !dec(m.qty_delta).isZero());
  if (nonZero.length === 0) return [];

  const byLot = new Map<string, typeof nonZero>();
  for (const m of nonZero) {
    const arr = byLot.get(m.lot_id) ?? [];
    arr.push(m);
    byLot.set(m.lot_id, arr);
  }

  for (const [lotId, lotMoves] of byLot.entries()) {
    const current = getLotBalancesFromStore(store, lotId);
    const res = validateBucketMoves(
      current,
      lotMoves.map((m) => ({
        owner_bucket: m.owner_bucket,
        quality_bucket: m.quality_bucket,
        qty_delta: m.qty_delta,
      })),
    );
    if (!res.ok) {
      throw new ApiClientError(409, conflictCode, conflictCode, {
        lot_id: lotId,
        ...res.violation,
      });
    }
  }

  const nowIso = new Date().toISOString();
  const created: DemoStockMoveInternal[] = nonZero.map((m) => ({
    id: uuidv7(),
    project_id: ctx.projectId,
    lot_id: m.lot_id,
    move_type: m.move_type,
    owner_bucket: m.owner_bucket,
    quality_bucket: m.quality_bucket,
    qty_delta: m.qty_delta,
    ref_doc_type: m.ref_doc_type,
    ref_doc_no: m.ref_doc_no,
    ref_doc_id: m.ref_doc_id,
    reversal_of_move_id: m.reversal_of_move_id ?? null,
    party_name: m.party_name ?? null,
    location_code: m.location_code ?? null,
    note: m.note ?? null,
    is_legacy_baseline: false,
    created_by: ctx.userId,
    created_at: nowIso,
  }));
  store.moves.push(...created);
  return created;
}

function reverseDemoMoves(
  store: DemoProjectOpsStore,
  ctx: DemoOpsContext,
  refDocType: string,
  refDocId: string,
  refDocNo: string,
  reason?: string | null,
): number {
  const originals = store.moves.filter(
    (m) => m.ref_doc_type === refDocType && m.ref_doc_id === refDocId && m.move_type !== 'reversal',
  );
  const reversedIds = new Set(
    store.moves
      .filter((m) => m.move_type === 'reversal' && m.reversal_of_move_id)
      .map((m) => m.reversal_of_move_id as string),
  );
  const pending = originals.filter((m) => !reversedIds.has(m.id));
  if (pending.length === 0) return 0;

  const created = appendValidatedDemoMoves(
    store,
    ctx,
    pending.map((orig) => ({
      lot_id: orig.lot_id,
      move_type: 'reversal',
      owner_bucket: orig.owner_bucket,
      quality_bucket: orig.quality_bucket,
      qty_delta: roundTo(dec(orig.qty_delta).negated(), QTY_SCALE),
      ref_doc_type: refDocType,
      ref_doc_no: refDocNo,
      ref_doc_id: refDocId,
      reversal_of_move_id: orig.id,
      party_name: orig.party_name,
      location_code: orig.location_code,
      note: reason?.trim() || `Reversal of ${refDocNo}`,
    })),
    'CANNOT_REVERSE_CONSUMED_DOWNSTREAM',
  );
  return created.length;
}

function computeBmrForStore(
  store: DemoProjectOpsStore,
  filters: BmrFilterQuery,
): OpsBmrCalculationDto {
  const matchedLots = store.lots.filter((l) => {
    if (filters.lot_id && l.id !== filters.lot_id) return false;
    if (
      filters.unit_code?.trim() &&
      (l.unitCode ?? '').toUpperCase() !== filters.unit_code.trim().toUpperCase()
    ) {
      return false;
    }
    if (
      filters.supplier_name?.trim() &&
      !(l.supplierName ?? '').toLowerCase().includes(filters.supplier_name.trim().toLowerCase())
    ) {
      return false;
    }
    if (
      filters.contractor_name?.trim() &&
      !(l.contractorName ?? '').toLowerCase().includes(filters.contractor_name.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const moveTypeById = new Map<string, string>();
  for (const m of store.moves) moveTypeById.set(m.id, m.move_type);

  const lines: OpsBmrLineDto[] = [];
  for (const lot of matchedLots) {
    const lotMoves: BmrMoveInput[] = store.moves
      .filter((m) => m.lot_id === lot.id)
      .map((m) => ({
        move_type: m.move_type,
        owner_bucket: m.owner_bucket,
        quality_bucket: m.quality_bucket,
        qty_delta: m.qty_delta,
        reversal_of_move_type: m.reversal_of_move_id
          ? (moveTypeById.get(m.reversal_of_move_id) ?? null)
          : null,
      }));
    if (lotMoves.length === 0) continue;
    lines.push({
      lot_id: lot.id,
      unit_code: lot.unitCode,
      supplier_name: lot.supplierName,
      contractor_name: lot.contractorName,
      packing_list_no: lot.packingListNo,
      package_no: lot.packageNo,
      item_no: lot.itemNo,
      tag_kks: lot.tagKks,
      description_en: lot.descriptionEn,
      uom: lot.uom,
      storage_class: lot.storageClass,
      location_code: lot.locationCode,
      is_spare_part: lot.isSparePart,
      arrival_date: lot.arrivalDate,
      ...computeBmrMetricsFromMoves(lotMoves),
    });
  }

  const summary = lines.reduce(
    (acc, line) => ({
      received: roundTo(dec(acc.received).plus(line.received), QTY_SCALE),
      org_unopened: roundTo(dec(acc.org_unopened).plus(line.org_unopened), QTY_SCALE),
      org_good: roundTo(dec(acc.org_good).plus(line.org_good), QTY_SCALE),
      org_quarantine: roundTo(dec(acc.org_quarantine).plus(line.org_quarantine), QTY_SCALE),
      org_balance: roundTo(dec(acc.org_balance).plus(line.org_balance), QTY_SCALE),
      contractor_unopened: roundTo(
        dec(acc.contractor_unopened).plus(line.contractor_unopened),
        QTY_SCALE,
      ),
      contractor_good: roundTo(dec(acc.contractor_good).plus(line.contractor_good), QTY_SCALE),
      contractor_quarantine: roundTo(
        dec(acc.contractor_quarantine).plus(line.contractor_quarantine),
        QTY_SCALE,
      ),
      contractor_balance: roundTo(
        dec(acc.contractor_balance).plus(line.contractor_balance),
        QTY_SCALE,
      ),
      quarantine_balance: roundTo(
        dec(acc.quarantine_balance).plus(line.quarantine_balance),
        QTY_SCALE,
      ),
      site_issued: roundTo(dec(acc.site_issued).plus(line.site_issued), QTY_SCALE),
      smr_returned: roundTo(dec(acc.smr_returned).plus(line.smr_returned), QTY_SCALE),
      net_consumed: roundTo(dec(acc.net_consumed).plus(line.net_consumed), QTY_SCALE),
    }),
    computeBmrMetricsFromMoves([]),
  );

  return { filters, summary, lines, lot_count: lines.length };
}

function postMivIssueInStore(
  store: DemoProjectOpsStore,
  ctx: DemoOpsContext,
  mivReq: OpsMivDetailDto,
  input: CreateMivIssueInput,
): { issue: OpsMivIssueDto; miv_request: OpsMivDto; stock_moves_created: number } {
  if (mivReq.status === 'cancelled') {
    throw new ApiClientError(409, 'MIV_CANCELLED', 'MIV is cancelled');
  }
  if (mivReq.status === 'fully_issued') {
    throw new ApiClientError(409, 'MIV_ALREADY_FULLY_ISSUED', 'MIV is already fully issued');
  }

  const nextSeq = mivReq.issues.reduce((max, i) => Math.max(max, i.issueSeq), 0) + 1;
  const issueNo = `${mivReq.mivNo}-#${nextSeq}`;
  const issueId = uuidv7();
  const canOverride = canApproveSpareOverride(ctx.role, ctx.permissionOverrides);
  let spareOverrideUsed = false;
  let quarantineOverrideUsed = false;

  const lineById = new Map(mivReq.lines.map((l) => [l.id, l]));
  const runningIssued = new Map(mivReq.lines.map((l) => [l.id, l.issuedQty]));
  const issueLines: OpsMivIssueDto['lines'] = [];
  const proposedMoves: Parameters<typeof appendValidatedDemoMoves>[2][number][] = [];

  for (const inp of input.lines) {
    const reqLine = lineById.get(inp.miv_request_line_id);
    if (!reqLine) {
      throw new ApiClientError(404, 'MIV_REQUEST_LINE_NOT_FOUND', 'Line not found');
    }
    const lot = store.lots.find((l) => l.id === reqLine.lotId);
    if (!lot) {
      throw new ApiClientError(404, 'LOT_NOT_FOUND', 'Lot not found');
    }

    const sourceOwner = inp.source_owner_bucket ?? reqLine.sourceOwnerBucket;
    const sourceQuality = inp.source_quality_bucket ?? reqLine.sourceQualityBucket;

    const spareCheck = checkSparePartRingFence({
      isSparePart: lot.isSparePart,
      canOverride,
      reason: input.spare_override_reason,
    });
    if (!spareCheck.allowed) {
      throw new ApiClientError(409, 'SPARE_PART_RINGFENCED', 'Spare part ring-fenced', {
        lot_id: lot.id,
        reason: spareCheck.reason,
      });
    }
    if (spareCheck.overridden) spareOverrideUsed = true;

    if (sourceQuality === 'quarantine') {
      const qReason = input.quarantine_override_reason?.trim() ?? '';
      if (!input.allow_quarantine_override || !canOverride || qReason.length < 3) {
        throw new ApiClientError(409, 'QUARANTINE_ISSUE_BLOCKED', 'Quarantine issue blocked', {
          lot_id: lot.id,
        });
      }
      quarantineOverrideUsed = true;
    }

    const cur = runningIssued.get(reqLine.id) ?? '0.000';
    const next = roundTo(add(cur, inp.issued_qty), QTY_SCALE);
    if (compareDec(next, reqLine.requestedQty) > 0) {
      const overReason = input.over_request_override_reason?.trim() ?? '';
      if (!canOverride || overReason.length < 3) {
        throw new ApiClientError(409, 'MIV_EXCEEDS_REQUESTED', 'Exceeds requested qty');
      }
    }
    runningIssued.set(reqLine.id, next);

    issueLines.push({
      id: uuidv7(),
      mivIssueId: issueId,
      mivRequestLineId: reqLine.id,
      lotId: lot.id,
      issuedQty: inp.issued_qty,
      sourceOwnerBucket: sourceOwner,
      sourceQualityBucket: sourceQuality,
    });

    proposedMoves.push(
      {
        lot_id: lot.id,
        move_type: 'miv_issue',
        owner_bucket: sourceOwner,
        quality_bucket: sourceQuality,
        qty_delta: roundTo(dec(inp.issued_qty).negated(), QTY_SCALE),
        ref_doc_type: 'miv_issue',
        ref_doc_no: issueNo,
        ref_doc_id: issueId,
        party_name: mivReq.contractorName ?? mivReq.requesterName,
        location_code: lot.locationCode,
        note: input.remarks ?? null,
      },
      {
        lot_id: lot.id,
        move_type: 'miv_issue',
        owner_bucket: 'site_installed',
        quality_bucket: sourceQuality,
        qty_delta: inp.issued_qty,
        ref_doc_type: 'miv_issue',
        ref_doc_no: issueNo,
        ref_doc_id: issueId,
        party_name: mivReq.contractorName ?? mivReq.requesterName,
        location_code: lot.locationCode,
        note: input.remarks ?? null,
      },
    );
  }

  const createdMoves = appendValidatedDemoMoves(store, ctx, proposedMoves);
  const nowIso = new Date().toISOString();
  const issue: OpsMivIssueDto = {
    id: issueId,
    mivRequestId: mivReq.id,
    issueSeq: nextSeq,
    issueNo,
    issueDate: input.issue_date,
    receiverName: input.receiver_name,
    status: 'posted',
    spareOverrideReason: spareOverrideUsed ? (input.spare_override_reason?.trim() ?? null) : null,
    quarantineOverrideReason: quarantineOverrideUsed
      ? (input.quarantine_override_reason?.trim() ?? null)
      : null,
    remarks: input.remarks ?? null,
    postedAt: nowIso,
    lines: issueLines,
  };
  mivReq.issues.push(issue);
  for (const rl of mivReq.lines) {
    rl.issuedQty = runningIssued.get(rl.id) ?? rl.issuedQty;
  }
  mivReq.status = computeMivRequestStatus(
    mivReq.lines.map((l) => ({ requested_qty: l.requestedQty, issued_qty: l.issuedQty })),
    mivReq.status,
  );
  mivReq.updatedAt = nowIso;

  const { lines: _l, issues: _i, ...header } = mivReq;
  return { issue, miv_request: header, stock_moves_created: createdMoves.length };
}

export const demoOperations = {
  async getSummary(ctx: DemoOpsContext): Promise<OpsSummaryDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const today = tehranToday();
    let awaitingOpi = 0;
    let aging15d = 0;
    let aging30d = 0;
    let quarantineLots = 0;

    for (const lot of store.lots) {
      const bal = getLotBalancesFromStore(store, lot.id);
      if (compareDec(bal.unopened_org, 0) > 0 || compareDec(bal.unopened_contractor, 0) > 0) {
        awaitingOpi += 1;
        if (lot.arrivalDate) {
          const age = daysBetweenIso(lot.arrivalDate, today);
          if (age >= 30) aging30d += 1;
          else if (age >= 15) aging15d += 1;
        }
      }
      if (compareDec(bal.quarantine_org, 0) > 0 || compareDec(bal.quarantine_contractor, 0) > 0) {
        quarantineLots += 1;
      }
    }

    const openTemp = store.temporaryEntries.filter((t) => t.status !== 'closed');
    const overdueTemp = openTemp.filter((t) => t.returnDueDate !== null && t.returnDueDate < today);

    const recentDocuments: OpsRecentDocDto[] = [
      ...store.arrivals.map((d) => ({
        id: d.id,
        doc_type: 'arrival' as const,
        doc_no: d.anNo,
        status: d.status,
        doc_date: d.arrivalDate,
        created_at: d.createdAt,
      })),
      ...store.opis.map((d) => ({
        id: d.id,
        doc_type: 'opi' as const,
        doc_no: d.opiNo,
        status: d.status,
        doc_date: d.opiDate,
        created_at: d.createdAt,
      })),
      ...store.gcvs.map((d) => ({
        id: d.id,
        doc_type: 'gcv' as const,
        doc_no: d.gcvNo,
        status: d.status,
        doc_date: d.gcvDate,
        created_at: d.createdAt,
      })),
      ...store.mivs.map((d) => ({
        id: d.id,
        doc_type: 'miv' as const,
        doc_no: d.mivNo,
        status: d.status,
        doc_date: d.requestDate,
        created_at: d.createdAt,
      })),
      ...store.smrs.map((d) => ({
        id: d.id,
        doc_type: 'smr' as const,
        doc_no: d.smrNo,
        status: d.status,
        doc_date: d.returnDate,
        created_at: d.createdAt,
      })),
    ]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 15);

    return {
      as_of_date: today,
      guard_pre_entry_enabled: ctx.featureFlags['plugins.guard_pre_entry'] !== false,
      pending_pre_entries: store.guardPreEntries.filter(
        (g) => g.status === 'draft' || g.status === 'verified',
      ).length,
      open_temp_entries: openTemp.length,
      overdue_temp_entries: overdueTemp.length,
      awaiting_opi_lots: awaitingOpi,
      awaiting_opi_15d: aging15d,
      awaiting_opi_30d: aging30d,
      draft_opi_docs: store.opis.filter((o) => o.status === 'draft').length,
      active_partial_mivs: store.mivs.filter((m) => m.status === 'partially_issued').length,
      open_miv_requests: store.mivs.filter(
        (m) => m.status === 'draft' || m.status === 'approved' || m.status === 'partially_issued',
      ).length,
      open_quarantine_lots: quarantineLots,
      recent_documents: recentDocuments,
    };
  },

  async getNextNumber(
    ctx: DemoOpsContext,
    docType: OpsDocType,
    prefix?: string,
  ): Promise<OpsNextNumberDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return peekNext(store, ctx.projectCode, docType, prefix);
  },

  // --- Guard Pre-Entry ---
  async listGuardPreEntries(ctx: DemoOpsContext): Promise<{ items: OpsGuardPreEntryDto[] }> {
    ensurePermission(ctx, 'operational.view');
    ensureGuardModuleEnabled(ctx);
    const { store } = getStore(ctx);
    return {
      items: [...store.guardPreEntries].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  },

  async createGuardPreEntry(
    ctx: DemoOpsContext,
    input: CreateGuardPreEntryInput,
  ): Promise<OpsGuardPreEntryDto> {
    ensurePermission(ctx, 'field_draft.create');
    ensureGuardModuleEnabled(ctx);
    const { db, store } = getStore(ctx);
    const permitNo =
      input.permit_no?.trim() || allocateNext(store, ctx.projectCode, 'guard_pre_entry');
    if (store.guardPreEntries.some((g) => normalizeCode(g.permitNo) === normalizeCode(permitNo))) {
      throw new ApiClientError(409, 'DUPLICATE_DOCUMENT_NO', 'Duplicate document number');
    }
    const nowIso = new Date().toISOString();
    const row: OpsGuardPreEntryDto = {
      id: uuidv7(),
      projectId: ctx.projectId,
      permitNo,
      permitDate: input.permit_date,
      inTransitRecordId: input.in_transit_record_id ?? null,
      supplierName: input.supplier_name ?? null,
      carrierName: input.carrier_name ?? null,
      vehiclePlate: input.vehicle_plate ?? null,
      driverName: input.driver_name ?? null,
      billOfLadingNo: input.bill_of_lading_no ?? null,
      packageCountDeclared: input.package_count_declared ?? null,
      grossWeightDeclaredKg: input.gross_weight_declared_kg ?? null,
      securityOfficerName: input.security_officer_name ?? null,
      remarks: input.remarks ?? null,
      status: input.status,
      linkedArrivalId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.guardPreEntries.unshift(row);
    saveOpsDb(db);
    return row;
  },

  async updateGuardPreEntry(
    ctx: DemoOpsContext,
    id: string,
    input: UpdateGuardPreEntryInput,
  ): Promise<OpsGuardPreEntryDto> {
    ensurePermission(ctx, 'field_draft.create');
    ensureGuardModuleEnabled(ctx);
    const { db, store } = getStore(ctx);
    const row = store.guardPreEntries.find((g) => g.id === id);
    if (!row) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (row.status === 'converted_to_arrival') {
      throw new ApiClientError(409, 'ALREADY_CONVERTED', 'Already converted');
    }
    if (input.permit_date !== undefined) row.permitDate = input.permit_date;
    if (input.supplier_name !== undefined) row.supplierName = input.supplier_name;
    if (input.carrier_name !== undefined) row.carrierName = input.carrier_name;
    if (input.vehicle_plate !== undefined) row.vehiclePlate = input.vehicle_plate;
    if (input.driver_name !== undefined) row.driverName = input.driver_name;
    if (input.bill_of_lading_no !== undefined) row.billOfLadingNo = input.bill_of_lading_no;
    if (input.package_count_declared !== undefined) {
      row.packageCountDeclared = input.package_count_declared;
    }
    if (input.gross_weight_declared_kg !== undefined) {
      row.grossWeightDeclaredKg = input.gross_weight_declared_kg;
    }
    if (input.security_officer_name !== undefined) {
      row.securityOfficerName = input.security_officer_name;
    }
    if (input.remarks !== undefined) row.remarks = input.remarks;
    if (input.status !== undefined) row.status = input.status;
    row.updatedAt = new Date().toISOString();
    saveOpsDb(db);
    return { ...row };
  },

  async convertGuardPreEntryToAn(
    ctx: DemoOpsContext,
    id: string,
    input: ConvertGuardPreEntryToAnInput,
  ): Promise<{
    idempotent: boolean;
    guard_pre_entry: OpsGuardPreEntryDto;
    arrival: OpsArrivalDto | null;
  }> {
    ensurePermission(ctx, 'document.draft');
    ensureGuardModuleEnabled(ctx);
    const { db, store } = getStore(ctx);
    const pre = store.guardPreEntries.find((g) => g.id === id);
    if (!pre) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (pre.status === 'converted_to_arrival' && pre.linkedArrivalId) {
      const existing = store.arrivals.find((a) => a.id === pre.linkedArrivalId) ?? null;
      return { idempotent: true, guard_pre_entry: { ...pre }, arrival: existing };
    }
    if (pre.status === 'cancelled') {
      throw new ApiClientError(409, 'DOCUMENT_CANCELLED', 'Cancelled');
    }

    const anNo = input.an_no?.trim() || allocateNext(store, ctx.projectCode, 'arrival');
    const anId = uuidv7();
    const nowIso = new Date().toISOString();
    const lines: OpsArrivalLineDto[] = (input.lines ?? []).map((l, idx) => ({
      id: uuidv7(),
      arrivalNoticeId: anId,
      lineNo: idx + 1,
      lotId: l.lot_id ?? null,
      packageNo: l.package_no ?? null,
      itemNo: l.item_no ?? null,
      tagKks: l.tag_kks ?? null,
      materialCode: l.material_code ?? null,
      descriptionEn: l.description_en,
      descriptionFa: l.description_fa ?? null,
      technicalInfo: l.technical_info ?? null,
      uom: l.uom ?? 'PCS',
      qtyPackingList: l.qty_packing_list ?? l.qty_arrived,
      qtyArrived: l.qty_arrived,
      grossWeightKg: l.gross_weight_kg ?? null,
      netWeightKg: l.net_weight_kg ?? null,
      unitCode: l.unit_code ?? input.unit_code ?? null,
      systemName: l.system_name ?? null,
      subsystemName: l.subsystem_name ?? null,
      locationCode: l.location_code ?? null,
      storageClass: (l.storage_class as MapnaStorageClass | null | undefined) ?? null,
      isSparePart: Boolean(l.is_spare_part),
      remarks: l.remarks ?? null,
    }));

    const an: OpsArrivalDetailDto = {
      id: anId,
      projectId: ctx.projectId,
      anNo,
      arrivalDate: input.arrival_date ?? pre.permitDate,
      sourceType: 'guard_pre_entry',
      inTransitRecordId: pre.inTransitRecordId,
      guardPreEntryId: pre.id,
      isHandCarry: false,
      supplierName: pre.supplierName,
      releaseNo: input.release_no ?? null,
      packingListNo: input.packing_list_no ?? null,
      waybillNo: pre.billOfLadingNo,
      vehiclePlate: pre.vehiclePlate,
      driverName: pre.driverName,
      carrierName: pre.carrierName,
      unitCode: input.unit_code ?? null,
      unloadingPlace: input.unloading_place ?? null,
      packageCount: pre.packageCountDeclared,
      packagingType: null,
      grossWeightKg: pre.grossWeightDeclaredKg,
      netWeightKg: null,
      scaleWeightKg: null,
      lengthMm: null,
      widthMm: null,
      heightMm: null,
      status: 'draft',
      postedAt: null,
      reversalReason: null,
      remarks: input.remarks ?? pre.remarks,
      createdAt: nowIso,
      updatedAt: nowIso,
      lines,
    };
    store.arrivals.unshift(an);
    pre.status = 'converted_to_arrival';
    pre.linkedArrivalId = anId;
    pre.updatedAt = nowIso;
    saveOpsDb(db);
    const { lines: _l, ...anHeader } = an;
    return { idempotent: false, guard_pre_entry: { ...pre }, arrival: anHeader };
  },

  // --- Temporary Entries ---
  async listTemporaryEntries(ctx: DemoOpsContext): Promise<{ items: OpsTemporaryEntryDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const today = tehranToday();
    return {
      items: store.temporaryEntries
        .map((t) => ({
          ...t,
          is_overdue: t.status !== 'closed' && t.returnDueDate !== null && t.returnDueDate < today,
        }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  },

  async createTemporaryEntry(
    ctx: DemoOpsContext,
    input: CreateTemporaryEntryInput,
  ): Promise<OpsTemporaryEntryDto> {
    ensurePermission(ctx, 'field_draft.create');
    const { db, store } = getStore(ctx);
    const entryNo =
      input.entry_no?.trim() || allocateNext(store, ctx.projectCode, 'temporary_entry');
    if (store.temporaryEntries.some((t) => normalizeCode(t.entryNo) === normalizeCode(entryNo))) {
      throw new ApiClientError(409, 'DUPLICATE_DOCUMENT_NO', 'Duplicate document number');
    }
    const id = uuidv7();
    const nowIso = new Date().toISOString();
    const today = tehranToday();
    const entry: OpsTemporaryEntryDto = {
      id,
      projectId: ctx.projectId,
      entryNo,
      guardPermitNo: input.guard_permit_no ?? null,
      entryDate: input.entry_date,
      partyId: input.party_id ?? null,
      partyName: input.party_name,
      vehiclePlate: input.vehicle_plate ?? null,
      driverName: input.driver_name ?? null,
      returnDueDate: input.return_due_date ?? null,
      status: 'open',
      closedAt: null,
      remarks: input.remarks ?? null,
      is_overdue: Boolean(input.return_due_date && input.return_due_date < today),
      lines: input.lines.map((l, idx) => ({
        id: uuidv7(),
        temporaryEntryId: id,
        lineNo: idx + 1,
        description: l.description,
        serialOrPlate: l.serial_or_plate ?? null,
        uom: l.uom ?? 'PCS',
        qtyIn: l.qty_in,
        qtyReturned: '0.000',
        remarks: l.remarks ?? null,
      })),
      exits: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.temporaryEntries.unshift(entry);
    saveOpsDb(db);
    return entry;
  },

  async recordTemporaryExit(
    ctx: DemoOpsContext,
    id: string,
    input: RecordTempExitInput,
  ): Promise<OpsTemporaryEntryDto> {
    ensurePermission(ctx, 'field_draft.create');
    const { db, store } = getStore(ctx);
    const entry = store.temporaryEntries.find((t) => t.id === id);
    if (!entry) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (entry.status === 'closed')
      throw new ApiClientError(409, 'ALREADY_CLOSED', 'Already closed');

    const lineById = new Map(entry.lines.map((l) => [l.id, l]));
    const running = new Map(entry.lines.map((l) => [l.id, l.qtyReturned]));
    const summary: Array<{ line_id: string; description: string; qty_exit: string }> = [];

    for (const r of input.lines) {
      const line = lineById.get(r.line_id);
      if (!line) throw new ApiClientError(404, 'LINE_NOT_FOUND', 'Line not found');
      const cur = running.get(line.id) ?? '0.000';
      const next = roundTo(add(cur, r.qty_exit), QTY_SCALE);
      if (compareDec(next, line.qtyIn) > 0) {
        throw new ApiClientError(409, 'TEMP_EXIT_EXCEEDS_OPEN_QTY', 'Exit exceeds open qty', {
          qty_in: line.qtyIn,
          qty_returned: cur,
          qty_exit: r.qty_exit,
        });
      }
      running.set(line.id, next);
      summary.push({ line_id: line.id, description: line.description, qty_exit: r.qty_exit });
    }

    const nowIso = new Date().toISOString();
    for (const line of entry.lines) {
      line.qtyReturned = running.get(line.id) ?? line.qtyReturned;
    }
    entry.exits.push({
      id: uuidv7(),
      temporaryEntryId: id,
      exitDate: input.exit_date,
      exitPermitNo: input.exit_permit_no ?? null,
      receiverName: input.receiver_name ?? null,
      linesJson: summary,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
    });
    entry.status = computeTemporaryEntryStatus(
      entry.lines.map((l) => ({ qty_in: l.qtyIn, qty_returned: l.qtyReturned })),
    );
    entry.closedAt = entry.status === 'closed' ? nowIso : null;
    entry.is_overdue =
      entry.status !== 'closed' &&
      entry.returnDueDate !== null &&
      entry.returnDueDate < tehranToday();
    entry.updatedAt = nowIso;
    saveOpsDb(db);
    return { ...entry };
  },

  // --- Arrival Notices ---
  async listArrivals(ctx: DemoOpsContext): Promise<{ items: OpsArrivalDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return {
      items: store.arrivals
        .map(({ lines: _l, ...h }) => h)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  },

  async getArrival(ctx: DemoOpsContext, id: string): Promise<OpsArrivalDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const an = store.arrivals.find((a) => a.id === id);
    if (!an) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    return {
      ...an,
      lines: an.lines.map((l) => ({
        ...l,
        lot_balances: l.lotId ? getLotBalancesFromStore(store, l.lotId) : null,
      })),
    };
  },

  async createArrival(
    ctx: DemoOpsContext,
    input: CreateArrivalInput,
  ): Promise<OpsArrivalDetailDto> {
    ensurePermission(ctx, 'field_draft.create');
    const { db, store } = getStore(ctx);
    const customPrefix = input.is_hand_carry ? `HC-${ctx.projectCode}` : undefined;
    const anNo =
      input.an_no?.trim() || allocateNext(store, ctx.projectCode, 'arrival', customPrefix);
    if (store.arrivals.some((a) => normalizeCode(a.anNo) === normalizeCode(anNo))) {
      throw new ApiClientError(409, 'DUPLICATE_DOCUMENT_NO', 'Duplicate document number');
    }
    const id = uuidv7();
    const nowIso = new Date().toISOString();
    const an: OpsArrivalDetailDto = {
      id,
      projectId: ctx.projectId,
      anNo,
      arrivalDate: input.arrival_date,
      sourceType: input.source_type,
      inTransitRecordId: input.in_transit_record_id ?? null,
      guardPreEntryId: input.guard_pre_entry_id ?? null,
      isHandCarry: input.is_hand_carry,
      supplierName: input.supplier_name ?? null,
      releaseNo: input.release_no ?? null,
      packingListNo: input.packing_list_no ?? null,
      waybillNo: input.waybill_no ?? null,
      vehiclePlate: input.vehicle_plate ?? null,
      driverName: input.driver_name ?? null,
      carrierName: input.carrier_name ?? null,
      unitCode: input.unit_code ?? null,
      unloadingPlace: input.unloading_place ?? null,
      packageCount: input.package_count ?? null,
      packagingType: input.packaging_type ?? null,
      grossWeightKg: input.gross_weight_kg ?? null,
      netWeightKg: input.net_weight_kg ?? null,
      scaleWeightKg: input.scale_weight_kg ?? null,
      lengthMm: input.length_mm ?? null,
      widthMm: input.width_mm ?? null,
      heightMm: input.height_mm ?? null,
      status: 'draft',
      postedAt: null,
      reversalReason: null,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
      lines: input.lines.map((l, idx) => ({
        id: uuidv7(),
        arrivalNoticeId: id,
        lineNo: idx + 1,
        lotId: l.lot_id ?? null,
        packageNo: l.package_no ?? null,
        itemNo: l.item_no ?? null,
        tagKks: l.tag_kks ?? null,
        materialCode: l.material_code ?? null,
        descriptionEn: l.description_en,
        descriptionFa: l.description_fa ?? null,
        technicalInfo: l.technical_info ?? null,
        uom: l.uom ?? 'PCS',
        qtyPackingList: l.qty_packing_list ?? l.qty_arrived,
        qtyArrived: l.qty_arrived,
        grossWeightKg: l.gross_weight_kg ?? null,
        netWeightKg: l.net_weight_kg ?? null,
        unitCode: l.unit_code ?? input.unit_code ?? null,
        systemName: l.system_name ?? null,
        subsystemName: l.subsystem_name ?? null,
        locationCode: l.location_code ?? null,
        storageClass: (l.storage_class as MapnaStorageClass | null | undefined) ?? null,
        isSparePart: Boolean(l.is_spare_part),
        remarks: l.remarks ?? null,
      })),
    };
    store.arrivals.unshift(an);
    saveOpsDb(db);
    return an;
  },

  async postArrival(ctx: DemoOpsContext, id: string) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const an = store.arrivals.find((a) => a.id === id);
    if (!an) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (an.status === 'posted') {
      return { idempotent: true, arrival: an, lines: an.lines, stock_moves_created: 0 };
    }
    if (an.status === 'cancelled') {
      throw new ApiClientError(409, 'DOCUMENT_CANCELLED', 'Cancelled');
    }

    const moves: Parameters<typeof appendValidatedDemoMoves>[2][number][] = [];
    for (const line of an.lines) {
      if (!line.lotId) {
        const lotId = uuidv7();
        line.lotId = lotId;
        store.lots.push({
          id: lotId,
          projectId: ctx.projectId,
          unitCode: line.unitCode ?? an.unitCode,
          systemName: line.systemName,
          subsystemName: line.subsystemName,
          locationCode: line.locationCode,
          storageClass: line.storageClass,
          supplierName: an.supplierName,
          contractorName: null,
          arrivalNoticeNo: an.anNo,
          arrivalDate: an.arrivalDate,
          packingListNo: an.packingListNo,
          packageNo: line.packageNo,
          itemNo: line.itemNo,
          tagKks: line.tagKks,
          materialCode: line.materialCode,
          descriptionEn: line.descriptionEn,
          descriptionFa: line.descriptionFa,
          uom: line.uom,
          heatBatchNo: null,
          expiryDate: null,
          drumNo: null,
          cableStartM: null,
          cableEndM: null,
          bareCopperWeightKg: null,
          qcStatus: 'ok',
          hasDiscrepancy: false,
          isSparePart: line.isSparePart,
          opiStatus: 'OPEN',
          opiNo: null,
          gcvNo: null,
          smrNoRaw: null,
        });
      }
      moves.push({
        lot_id: line.lotId,
        move_type: 'arrival_in',
        owner_bucket: 'org',
        quality_bucket: 'unopened',
        qty_delta: line.qtyArrived,
        ref_doc_type: 'arrival',
        ref_doc_no: an.anNo,
        ref_doc_id: an.id,
        party_name: an.supplierName,
        location_code: line.locationCode,
        note: line.remarks ?? an.remarks,
      });
    }

    const createdMoves = appendValidatedDemoMoves(store, ctx, moves);
    const nowIso = new Date().toISOString();
    an.status = 'posted';
    an.postedAt = nowIso;
    an.updatedAt = nowIso;
    saveOpsDb(db);
    return {
      idempotent: false,
      arrival: an,
      lines: an.lines,
      stock_moves_created: createdMoves.length,
    };
  },

  async reverseArrival(ctx: DemoOpsContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.reverse');
    const { db, store } = getStore(ctx);
    const an = store.arrivals.find((a) => a.id === id);
    if (!an) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (an.status === 'cancelled') return { idempotent: true, arrival: an, reversals_created: 0 };
    const revCount =
      an.status === 'posted' ? reverseDemoMoves(store, ctx, 'arrival', an.id, an.anNo, reason) : 0;
    an.status = 'cancelled';
    an.reversalReason = reason ?? null;
    an.updatedAt = new Date().toISOString();
    saveOpsDb(db);
    return { idempotent: false, arrival: an, reversals_created: revCount };
  },

  // --- OPI ---
  async listOpis(ctx: DemoOpsContext): Promise<{ items: OpsOpiDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return {
      items: store.opis
        .map(({ lines: _l, ...h }) => h)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  },

  async getOpi(ctx: DemoOpsContext, id: string): Promise<OpsOpiDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const opi = store.opis.find((o) => o.id === id);
    if (!opi) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    return opi;
  },

  async createOpi(ctx: DemoOpsContext, input: CreateOpiInput): Promise<OpsOpiDetailDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const opiNo = input.opi_no?.trim() || allocateNext(store, ctx.projectCode, 'opi');
    if (store.opis.some((o) => normalizeCode(o.opiNo) === normalizeCode(opiNo))) {
      throw new ApiClientError(409, 'DUPLICATE_DOCUMENT_NO', 'Duplicate document number');
    }
    const id = uuidv7();
    const nowIso = new Date().toISOString();
    const hasDisc = input.lines.some(
      (l) => l.has_discrepancy || compareDec(l.qty_quarantine, 0) > 0,
    );
    const lines: OpsOpiLineDto[] = input.lines.map((l, idx) => ({
      id: uuidv7(),
      opiRecordId: id,
      lineNo: idx + 1,
      lotId: l.lot_id,
      arrivalNoticeLineId: l.arrival_notice_line_id ?? null,
      sourceOwnerBucket: l.source_owner_bucket,
      qtyGood: l.qty_good,
      qtyQuarantine: l.qty_quarantine,
      gcvQty: l.gcv_qty ?? null,
      heatBatchNo: l.heat_batch_no ?? null,
      expiryDate: l.expiry_date ?? null,
      drumNo: l.drum_no ?? null,
      cableStartM: l.cable_start_m ?? null,
      cableEndM: l.cable_end_m ?? null,
      bareCopperWeightKg: l.bare_copper_weight_kg ?? null,
      storageClass: (l.storage_class as MapnaStorageClass | null | undefined) ?? null,
      locationCode: l.location_code ?? null,
      isSparePart: l.is_spare_part ?? null,
      hasDiscrepancy: l.has_discrepancy || compareDec(l.qty_quarantine, 0) > 0,
      discrepancyNotes: l.discrepancy_notes ?? null,
      remarks: l.remarks ?? null,
    }));
    const opi: OpsOpiDetailDto = {
      id,
      projectId: ctx.projectId,
      opiNo,
      opiDate: input.opi_date,
      arrivalNoticeId: input.arrival_notice_id ?? null,
      inspectorName: input.inspector_name ?? null,
      hasDiscrepancy: hasDisc,
      autoIssueGcv: input.auto_issue_gcv,
      gcvNoRequested: input.gcv_no ?? null,
      gcvContractorName: input.gcv_contractor_name ?? null,
      linkedGcvId: null,
      status: 'draft',
      postedAt: null,
      reversalReason: null,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
      lines,
    };
    store.opis.unshift(opi);
    saveOpsDb(db);
    return opi;
  },

  async postOpi(ctx: DemoOpsContext, id: string) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const opi = store.opis.find((o) => o.id === id);
    if (!opi) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (opi.status === 'posted') {
      return { idempotent: true, opi, linked_gcv: null, stock_moves_created: 0 };
    }
    if (opi.status === 'cancelled')
      throw new ApiClientError(409, 'DOCUMENT_CANCELLED', 'Cancelled');

    const opiMoves: Parameters<typeof appendValidatedDemoMoves>[2][number][] = [];
    const autoGcvLines: Array<{ lotId: string; qty: string; remarks: string | null }> = [];
    for (const line of opi.lines) {
      if (compareDec(line.qtyGood, 0) > 0) {
        opiMoves.push(
          {
            lot_id: line.lotId,
            move_type: 'opi_pass',
            owner_bucket: line.sourceOwnerBucket,
            quality_bucket: 'unopened',
            qty_delta: roundTo(dec(line.qtyGood).negated(), QTY_SCALE),
            ref_doc_type: 'opi',
            ref_doc_no: opi.opiNo,
            ref_doc_id: opi.id,
            location_code: line.locationCode,
            note: line.remarks,
          },
          {
            lot_id: line.lotId,
            move_type: 'opi_pass',
            owner_bucket: line.sourceOwnerBucket,
            quality_bucket: 'good',
            qty_delta: line.qtyGood,
            ref_doc_type: 'opi',
            ref_doc_no: opi.opiNo,
            ref_doc_id: opi.id,
            location_code: line.locationCode,
            note: line.remarks,
          },
        );
      }
      if (compareDec(line.qtyQuarantine, 0) > 0) {
        opiMoves.push(
          {
            lot_id: line.lotId,
            move_type: 'opi_quarantine',
            owner_bucket: line.sourceOwnerBucket,
            quality_bucket: 'unopened',
            qty_delta: roundTo(dec(line.qtyQuarantine).negated(), QTY_SCALE),
            ref_doc_type: 'opi',
            ref_doc_no: opi.opiNo,
            ref_doc_id: opi.id,
            location_code: line.locationCode,
            note: line.discrepancyNotes ?? line.remarks,
          },
          {
            lot_id: line.lotId,
            move_type: 'opi_quarantine',
            owner_bucket: line.sourceOwnerBucket,
            quality_bucket: 'quarantine',
            qty_delta: line.qtyQuarantine,
            ref_doc_type: 'opi',
            ref_doc_no: opi.opiNo,
            ref_doc_id: opi.id,
            location_code: line.locationCode,
            note: line.discrepancyNotes ?? line.remarks,
          },
        );
      }
      if (opi.autoIssueGcv && line.sourceOwnerBucket === 'org') {
        const gQty = line.gcvQty ?? line.qtyGood;
        if (compareDec(gQty, 0) > 0) {
          autoGcvLines.push({ lotId: line.lotId, qty: gQty, remarks: line.remarks });
        }
      }
    }

    const opiCreated = appendValidatedDemoMoves(store, ctx, opiMoves);
    for (const line of opi.lines) {
      const lot = store.lots.find((l) => l.id === line.lotId);
      if (lot) {
        if (line.heatBatchNo !== null) lot.heatBatchNo = line.heatBatchNo;
        if (line.expiryDate !== null) lot.expiryDate = line.expiryDate;
        if (line.drumNo !== null) lot.drumNo = line.drumNo;
        if (line.cableStartM !== null) lot.cableStartM = line.cableStartM;
        if (line.cableEndM !== null) lot.cableEndM = line.cableEndM;
        if (line.bareCopperWeightKg !== null) lot.bareCopperWeightKg = line.bareCopperWeightKg;
        if (line.storageClass !== null) lot.storageClass = line.storageClass;
        if (line.locationCode !== null) lot.locationCode = line.locationCode;
        if (line.isSparePart !== null) lot.isSparePart = line.isSparePart;
        lot.opiStatus = 'CLOSED';
        lot.opiNo = opi.opiNo;
        lot.hasDiscrepancy = line.hasDiscrepancy || compareDec(line.qtyQuarantine, 0) > 0;
        lot.qcStatus = compareDec(line.qtyQuarantine, 0) > 0 ? 'quarantine' : 'ok';
      }
    }

    let linkedGcv: OpsGcvDto | null = null;
    let gcvMovesCount = 0;
    const nowIso = new Date().toISOString();
    if (opi.autoIssueGcv && opi.gcvContractorName && autoGcvLines.length > 0) {
      const gcvNo = opi.gcvNoRequested?.trim() || allocateNext(store, ctx.projectCode, 'gcv');
      const gcvId = uuidv7();
      const gcvLines: OpsGcvLineDto[] = autoGcvLines.map((gl, idx) => ({
        id: uuidv7(),
        gcvVoucherId: gcvId,
        lineNo: idx + 1,
        lotId: gl.lotId,
        qty: gl.qty,
        qualityBucket: 'good',
        remarks: gl.remarks,
      }));
      const gcvDetail: OpsGcvDetailDto = {
        id: gcvId,
        projectId: ctx.projectId,
        gcvNo,
        gcvDate: opi.opiDate,
        contractorId: null,
        contractorName: opi.gcvContractorName,
        opiRecordId: opi.id,
        receiverName: null,
        status: 'posted',
        postedAt: nowIso,
        reversalReason: null,
        remarks: `Auto-issued during ${opi.opiNo}`,
        createdAt: nowIso,
        updatedAt: nowIso,
        lines: gcvLines,
      };
      const gMoves = appendValidatedDemoMoves(
        store,
        ctx,
        autoGcvLines.flatMap((gl) => [
          {
            lot_id: gl.lotId,
            move_type: 'gcv_to_contractor',
            owner_bucket: 'org' as const,
            quality_bucket: 'good' as const,
            qty_delta: roundTo(dec(gl.qty).negated(), QTY_SCALE),
            ref_doc_type: 'gcv',
            ref_doc_no: gcvNo,
            ref_doc_id: gcvId,
            party_name: opi.gcvContractorName,
          },
          {
            lot_id: gl.lotId,
            move_type: 'gcv_to_contractor',
            owner_bucket: 'contractor' as const,
            quality_bucket: 'good' as const,
            qty_delta: gl.qty,
            ref_doc_type: 'gcv',
            ref_doc_no: gcvNo,
            ref_doc_id: gcvId,
            party_name: opi.gcvContractorName,
          },
        ]),
      );
      store.gcvs.unshift(gcvDetail);
      opi.linkedGcvId = gcvId;
      gcvMovesCount = gMoves.length;
      const { lines: _l, ...h } = gcvDetail;
      linkedGcv = h;
    }

    opi.status = 'posted';
    opi.postedAt = nowIso;
    opi.updatedAt = nowIso;
    saveOpsDb(db);
    return {
      idempotent: false,
      opi,
      linked_gcv: linkedGcv,
      stock_moves_created: opiCreated.length + gcvMovesCount,
    };
  },

  async reverseOpi(ctx: DemoOpsContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.reverse');
    const { db, store } = getStore(ctx);
    const opi = store.opis.find((o) => o.id === id);
    if (!opi) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (opi.status === 'cancelled') return { idempotent: true, opi, reversals_created: 0 };
    let revCount = 0;
    if (opi.status === 'posted') {
      if (opi.linkedGcvId) {
        const gcv = store.gcvs.find((g) => g.id === opi.linkedGcvId);
        if (gcv && gcv.status === 'posted') {
          revCount += reverseDemoMoves(store, ctx, 'gcv', gcv.id, gcv.gcvNo, reason);
          gcv.status = 'cancelled';
          gcv.reversalReason = reason ?? null;
        }
      }
      revCount += reverseDemoMoves(store, ctx, 'opi', opi.id, opi.opiNo, reason);
    }
    opi.status = 'cancelled';
    opi.reversalReason = reason ?? null;
    opi.updatedAt = new Date().toISOString();
    saveOpsDb(db);
    return { idempotent: false, opi, reversals_created: revCount };
  },

  // --- GCV ---
  async listGcvs(ctx: DemoOpsContext): Promise<{ items: OpsGcvDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return {
      items: store.gcvs
        .map(({ lines: _l, ...h }) => h)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  },

  async getGcv(ctx: DemoOpsContext, id: string): Promise<OpsGcvDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const gcv = store.gcvs.find((g) => g.id === id);
    if (!gcv) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    return gcv;
  },

  async createGcv(ctx: DemoOpsContext, input: CreateGcvInput): Promise<OpsGcvDetailDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const gcvNo = input.gcv_no?.trim() || allocateNext(store, ctx.projectCode, 'gcv');
    if (store.gcvs.some((g) => normalizeCode(g.gcvNo) === normalizeCode(gcvNo))) {
      throw new ApiClientError(409, 'DUPLICATE_DOCUMENT_NO', 'Duplicate document number');
    }
    const id = uuidv7();
    const nowIso = new Date().toISOString();
    const gcv: OpsGcvDetailDto = {
      id,
      projectId: ctx.projectId,
      gcvNo,
      gcvDate: input.gcv_date,
      contractorId: input.contractor_id ?? null,
      contractorName: input.contractor_name,
      opiRecordId: input.opi_record_id ?? null,
      receiverName: input.receiver_name ?? null,
      status: 'draft',
      postedAt: null,
      reversalReason: null,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
      lines: input.lines.map((l, idx) => ({
        id: uuidv7(),
        gcvVoucherId: id,
        lineNo: idx + 1,
        lotId: l.lot_id,
        qty: l.qty,
        qualityBucket: l.quality_bucket,
        remarks: l.remarks ?? null,
      })),
    };
    store.gcvs.unshift(gcv);
    saveOpsDb(db);
    return gcv;
  },

  async postGcv(ctx: DemoOpsContext, id: string) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const gcv = store.gcvs.find((g) => g.id === id);
    if (!gcv) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (gcv.status === 'posted') return { idempotent: true, gcv, stock_moves_created: 0 };
    if (gcv.status === 'cancelled')
      throw new ApiClientError(409, 'DOCUMENT_CANCELLED', 'Cancelled');

    const createdMoves = appendValidatedDemoMoves(
      store,
      ctx,
      gcv.lines.flatMap((l) => [
        {
          lot_id: l.lotId,
          move_type: 'gcv_to_contractor',
          owner_bucket: 'org' as const,
          quality_bucket: l.qualityBucket,
          qty_delta: roundTo(dec(l.qty).negated(), QTY_SCALE),
          ref_doc_type: 'gcv',
          ref_doc_no: gcv.gcvNo,
          ref_doc_id: gcv.id,
          party_name: gcv.contractorName,
          note: l.remarks ?? gcv.remarks,
        },
        {
          lot_id: l.lotId,
          move_type: 'gcv_to_contractor',
          owner_bucket: 'contractor' as const,
          quality_bucket: l.qualityBucket,
          qty_delta: l.qty,
          ref_doc_type: 'gcv',
          ref_doc_no: gcv.gcvNo,
          ref_doc_id: gcv.id,
          party_name: gcv.contractorName,
          note: l.remarks ?? gcv.remarks,
        },
      ]),
    );
    const nowIso = new Date().toISOString();
    for (const l of gcv.lines) {
      const lot = store.lots.find((x) => x.id === l.lotId);
      if (lot) {
        lot.gcvNo = gcv.gcvNo;
        lot.contractorName = gcv.contractorName;
      }
    }
    gcv.status = 'posted';
    gcv.postedAt = nowIso;
    gcv.updatedAt = nowIso;
    saveOpsDb(db);
    return { idempotent: false, gcv, stock_moves_created: createdMoves.length };
  },

  async reverseGcv(ctx: DemoOpsContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.reverse');
    const { db, store } = getStore(ctx);
    const gcv = store.gcvs.find((g) => g.id === id);
    if (!gcv) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (gcv.status === 'cancelled') return { idempotent: true, gcv, reversals_created: 0 };
    const revCount =
      gcv.status === 'posted' ? reverseDemoMoves(store, ctx, 'gcv', gcv.id, gcv.gcvNo, reason) : 0;
    gcv.status = 'cancelled';
    gcv.reversalReason = reason ?? null;
    gcv.updatedAt = new Date().toISOString();
    saveOpsDb(db);
    return { idempotent: false, gcv, reversals_created: revCount };
  },

  // --- MIV ---
  async listMivs(ctx: DemoOpsContext): Promise<{ items: OpsMivDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return {
      items: store.mivs
        .map(({ lines: _l, issues: _i, ...h }) => h)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  },

  async getMiv(ctx: DemoOpsContext, id: string): Promise<OpsMivDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const miv = store.mivs.find((m) => m.id === id);
    if (!miv) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    return {
      ...miv,
      lines: miv.lines.map((l) => ({
        ...l,
        lot_balances: getLotBalancesFromStore(store, l.lotId),
      })),
    };
  },

  async createMiv(ctx: DemoOpsContext, input: CreateMivRequestInput): Promise<OpsMivDetailDto> {
    ensurePermission(ctx, 'document.draft');
    if (input.issue_immediately) {
      ensurePermission(ctx, 'document.post');
    }
    const { db, store } = getStore(ctx);
    const mivNo = input.miv_no?.trim() || allocateNext(store, ctx.projectCode, 'miv');
    if (store.mivs.some((m) => normalizeCode(m.mivNo) === normalizeCode(mivNo))) {
      throw new ApiClientError(409, 'DUPLICATE_DOCUMENT_NO', 'Duplicate document number');
    }
    const id = uuidv7();
    const nowIso = new Date().toISOString();
    const reqLines: OpsMivRequestLineDto[] = input.lines.map((l, idx) => ({
      id: uuidv7(),
      mivRequestId: id,
      lineNo: idx + 1,
      lotId: l.lot_id,
      requestedQty: l.requested_qty,
      issuedQty: '0.000',
      sourceOwnerBucket: l.source_owner_bucket,
      sourceQualityBucket: l.source_quality_bucket,
      remarks: l.remarks ?? null,
    }));
    const miv: OpsMivDetailDto = {
      id,
      projectId: ctx.projectId,
      mivNo,
      requestDate: input.request_date,
      contractorId: input.contractor_id ?? null,
      contractorName: input.contractor_name ?? null,
      requesterName: input.requester_name,
      unitCode: input.unit_code ?? null,
      systemName: input.system_name ?? null,
      issuanceMode: input.issuance_mode,
      status: input.status,
      cancelReason: null,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
      lines: reqLines,
      issues: [],
      stock_moves_created: 0,
    };

    if (input.issue_immediately) {
      const iss = postMivIssueInStore(store, ctx, miv, {
        issue_date: input.issue_date ?? input.request_date,
        receiver_name: input.receiver_name ?? input.requester_name,
        remarks: input.remarks,
        spare_override_reason: input.spare_override_reason,
        allow_quarantine_override: input.allow_quarantine_override,
        quarantine_override_reason: input.quarantine_override_reason,
        lines: reqLines.map((rl) => ({
          miv_request_line_id: rl.id,
          issued_qty: rl.requestedQty,
        })),
      });
      miv.stock_moves_created = iss.stock_moves_created;
    }

    store.mivs.unshift(miv);
    saveOpsDb(db);
    return miv;
  },

  async createMivIssue(ctx: DemoOpsContext, id: string, input: CreateMivIssueInput) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const miv = store.mivs.find((m) => m.id === id);
    if (!miv) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    const res = postMivIssueInStore(store, ctx, miv, input);
    saveOpsDb(db);
    return res;
  },

  async cancelMiv(ctx: DemoOpsContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const miv = store.mivs.find((m) => m.id === id);
    if (!miv) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (miv.status === 'cancelled') {
      return { idempotent: true, miv_request: miv, reversals_created: 0 };
    }
    const postedIssues = miv.issues.filter((i) => i.status === 'posted');
    let revCount = 0;
    if (postedIssues.length > 0) {
      if (!canReverseDocument(ctx.role, ctx.permissionOverrides)) {
        throw new ApiClientError(403, 'FORBIDDEN_PERMISSION', 'Reverse permission required');
      }
      for (const iss of [...postedIssues].reverse()) {
        revCount += reverseDemoMoves(store, ctx, 'miv_issue', iss.id, iss.issueNo, reason);
        iss.status = 'reversed';
      }
      for (const rl of miv.lines) rl.issuedQty = '0.000';
    }
    miv.status = 'cancelled';
    miv.cancelReason = reason ?? null;
    miv.updatedAt = new Date().toISOString();
    saveOpsDb(db);
    return { idempotent: false, miv_request: miv, reversals_created: revCount };
  },

  // --- SMR ---
  async listSmrs(ctx: DemoOpsContext): Promise<{ items: OpsSmrDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return {
      items: store.smrs
        .map(({ lines: _l, ...h }) => h)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  },

  async getSmr(ctx: DemoOpsContext, id: string): Promise<OpsSmrDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const smr = store.smrs.find((s) => s.id === id);
    if (!smr) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    return smr;
  },

  async createSmr(ctx: DemoOpsContext, input: CreateSmrInput): Promise<OpsSmrDetailDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const smrNo = input.smr_no?.trim() || allocateNext(store, ctx.projectCode, 'smr');
    if (store.smrs.some((s) => normalizeCode(s.smrNo) === normalizeCode(smrNo))) {
      throw new ApiClientError(409, 'DUPLICATE_DOCUMENT_NO', 'Duplicate document number');
    }
    const id = uuidv7();
    const nowIso = new Date().toISOString();
    const lines: OpsSmrLineDto[] = input.lines.map((l, idx) => ({
      id: uuidv7(),
      smrReturnId: id,
      lineNo: idx + 1,
      lotId: l.lot_id,
      qtyReturned: l.qty_returned,
      conditionGrade: l.condition_grade,
      returnReason: l.return_reason ?? null,
      remarks: l.remarks ?? null,
    }));
    const smr: OpsSmrDetailDto = {
      id,
      projectId: ctx.projectId,
      smrNo,
      returnDate: input.return_date,
      contractorId: input.contractor_id ?? null,
      contractorName: input.contractor_name ?? null,
      targetOwnerBucket: input.target_owner_bucket,
      releaseNoteNo: input.release_note_no ?? null,
      status: 'draft',
      postedAt: null,
      reversalReason: null,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
      lines,
    };
    store.smrs.unshift(smr);
    saveOpsDb(db);
    return smr;
  },

  async postSmr(ctx: DemoOpsContext, id: string) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const smr = store.smrs.find((s) => s.id === id);
    if (!smr) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (smr.status === 'posted') return { idempotent: true, smr, stock_moves_created: 0 };
    if (smr.status === 'cancelled')
      throw new ApiClientError(409, 'DOCUMENT_CANCELLED', 'Cancelled');

    const createdMoves = appendValidatedDemoMoves(
      store,
      ctx,
      smr.lines.flatMap((l) => {
        const mapped = smrConditionToQualityBucket(l.conditionGrade);
        return [
          {
            lot_id: l.lotId,
            move_type: mapped.move_type,
            owner_bucket: 'site_installed' as const,
            quality_bucket: 'good' as const,
            qty_delta: roundTo(dec(l.qtyReturned).negated(), QTY_SCALE),
            ref_doc_type: 'smr',
            ref_doc_no: smr.smrNo,
            ref_doc_id: smr.id,
            party_name: smr.contractorName,
            note: l.returnReason ?? l.remarks,
          },
          {
            lot_id: l.lotId,
            move_type: mapped.move_type,
            owner_bucket: smr.targetOwnerBucket,
            quality_bucket: mapped.quality_bucket,
            qty_delta: l.qtyReturned,
            ref_doc_type: 'smr',
            ref_doc_no: smr.smrNo,
            ref_doc_id: smr.id,
            party_name: smr.contractorName,
            note: l.returnReason ?? l.remarks,
          },
        ];
      }),
    );
    const nowIso = new Date().toISOString();
    for (const l of smr.lines) {
      const lot = store.lots.find((x) => x.id === l.lotId);
      if (lot) lot.smrNoRaw = smr.smrNo;
    }
    smr.status = 'posted';
    smr.postedAt = nowIso;
    smr.updatedAt = nowIso;
    saveOpsDb(db);
    return { idempotent: false, smr, stock_moves_created: createdMoves.length };
  },

  async reverseSmr(ctx: DemoOpsContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.reverse');
    const { db, store } = getStore(ctx);
    const smr = store.smrs.find((s) => s.id === id);
    if (!smr) throw new ApiClientError(404, 'NOT_FOUND', 'Not found');
    if (smr.status === 'cancelled') return { idempotent: true, smr, reversals_created: 0 };
    const revCount =
      smr.status === 'posted' ? reverseDemoMoves(store, ctx, 'smr', smr.id, smr.smrNo, reason) : 0;
    smr.status = 'cancelled';
    smr.reversalReason = reason ?? null;
    smr.updatedAt = new Date().toISOString();
    saveOpsDb(db);
    return { idempotent: false, smr, reversals_created: revCount };
  },

  // --- BMR ---
  async calculateBmr(ctx: DemoOpsContext, filters: BmrFilterQuery): Promise<OpsBmrCalculationDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return computeBmrForStore(store, filters);
  },

  async listBmrs(ctx: DemoOpsContext): Promise<{ items: OpsBmrReportDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return { items: [...store.bmrs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
  },

  async createBmr(ctx: DemoOpsContext, input: CreateBmrReportInput): Promise<OpsBmrReportDto> {
    ensurePermission(ctx, 'document.draft');
    if (input.finalize) ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const calc = computeBmrForStore(store, {
      unit_code: input.unit_code ?? null,
      contractor_name: input.contractor_name ?? null,
      supplier_name: input.supplier_name ?? null,
      lot_id: input.lot_id,
    });
    const bmrNo = input.bmr_no?.trim() || allocateNext(store, ctx.projectCode, 'bmr');
    const nowIso = new Date().toISOString();
    const row: OpsBmrReportDto = {
      id: uuidv7(),
      projectId: ctx.projectId,
      bmrNo,
      reportDate: input.report_date,
      title: input.title ?? null,
      filterJson: calc.filters as unknown as Record<string, unknown>,
      summaryJson: calc.summary,
      linesJson: calc.lines,
      status: input.finalize ? 'finalized' : 'draft',
      finalizedAt: input.finalize ? nowIso : null,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
    };
    store.bmrs.unshift(row);
    saveOpsDb(db);
    return row;
  },

  // --- Lot Ledger ---
  async getLotLedger(ctx: DemoOpsContext, lotId: string): Promise<OpsLotLedgerDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const lot = store.lots.find((l) => l.id === lotId);
    if (!lot) throw new ApiClientError(404, 'LOT_NOT_FOUND', 'Lot not found');
    const balances = getLotBalancesFromStore(store, lotId);
    const moves = store.moves
      .filter((m) => m.lot_id === lotId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(({ project_id: _p, lot_id: _l, ...m }) => m);
    return { lot, balances, moves };
  },
};

// Bridge helpers used exclusively by demoControl.ts so Phase 4 mutates the same lot ledger.
export function demoOpsGetProjectSnapshot(ctx: DemoOpsContext): {
  lots: OpsLotSummaryDto[];
  opis: OpsOpiDetailDto[];
  balancesByLotId: Record<string, OpsLotBucketBalancesDto>;
} {
  const { store } = getStore(ctx);
  const balancesByLotId: Record<string, OpsLotBucketBalancesDto> = {};
  for (const lot of store.lots) {
    balancesByLotId[lot.id] = getLotBalancesFromStore(store, lot.id);
  }
  return { lots: store.lots, opis: store.opis, balancesByLotId };
}

export function demoOpsApplyExternalMoves(
  ctx: DemoOpsContext,
  moves: ReadonlyArray<{
    lot_id: string;
    move_type: string;
    owner_bucket: OwnerBucket;
    quality_bucket: QualityBucket;
    qty_delta: string;
    ref_doc_type: string;
    ref_doc_no: string;
    ref_doc_id: string;
    party_name?: string | null;
    location_code?: string | null;
    note?: string | null;
  }>,
  conflictCode = 'INSUFFICIENT_STOCK',
): number {
  const { db, store } = getStore(ctx);
  const created = appendValidatedDemoMoves(store, ctx, moves, conflictCode);
  saveOpsDb(db);
  return created.length;
}

export function demoOpsReverseExternalMoves(
  ctx: DemoOpsContext,
  refDocType: string,
  refDocId: string,
  refDocNo: string,
  reason?: string | null,
): number {
  const { db, store } = getStore(ctx);
  const count = reverseDemoMoves(store, ctx, refDocType, refDocId, refDocNo, reason);
  saveOpsDb(db);
  return count;
}

export function demoOpsUpdateLotMeta(
  ctx: DemoOpsContext,
  lotId: string,
  patch: { locationCode?: string | null; storageClass?: MapnaStorageClass | null },
): void {
  const { db, store } = getStore(ctx);
  const lot = store.lots.find((l) => l.id === lotId);
  if (!lot) return;
  if (patch.locationCode !== undefined) lot.locationCode = patch.locationCode;
  if (patch.storageClass !== undefined) lot.storageClass = patch.storageClass;
  saveOpsDb(db);
}
