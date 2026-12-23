import { normalizeCode, resolveFeatureFlags, uuidv7 } from '@samaan/shared';
import { and, eq } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { scryptHasher } from '../auth/password.js';
import { createDb, type DbHandle } from '../db/client.js';
import { ensureSchema } from '../db/migrate.js';
import { auditLog, inTransitRecords, projects, stockMoves } from '../db/schema.js';
import { DEV_SEED_ACCOUNTS, type SeedResult, seedDevDatabase } from '../db/seed.js';

interface AuthSession {
  cookieHeader: string;
  csrfToken: string;
}

async function loginAs(
  app: FastifyInstance,
  identifier: string,
  password: string,
  deviceId: string,
): Promise<AuthSession> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: {
      identifier,
      password,
      device_id: deviceId,
      force_replace: true,
    },
  });
  expect(res.statusCode).toBe(200);
  const cookies = res.cookies as Array<{ name: string; value: string }>;
  const sessionCookie = cookies.find((c) => c.name === 'samaan_session');
  const csrfCookie = cookies.find((c) => c.name === 'samaan_csrf');
  return {
    cookieHeader: `samaan_session=${sessionCookie?.value}; samaan_csrf=${csrfCookie?.value}`,
    csrfToken: csrfCookie?.value ?? '',
  };
}

function authHeaders(session: AuthSession, projectId: string, isMutating = false) {
  return {
    cookie: session.cookieHeader,
    'x-project-id': projectId,
    ...(isMutating ? { 'x-csrf-token': session.csrfToken } : {}),
  };
}

describe('Phase 3 live warehouse operations API (PGlite)', () => {
  let db: DbHandle;
  let app: FastifyInstance;
  let seed: SeedResult;
  let owner: AuthSession;
  let storekeeper: AuthSession;
  let viewer: AuthSession;
  let secondProjectId: string;

  beforeAll(async () => {
    db = await createDb({ driver: 'pglite', pgliteDataDir: ':memory:' });
    await ensureSchema(db);
    seed = await seedDevDatabase(db, scryptHasher);
    app = buildApp({ db, version: '0.3.0-test', rateLimitEnabled: false });
    await app.ready();

    owner = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.owner.username,
      DEV_SEED_ACCOUNTS.owner.password,
      'ops-test-owner-dev',
    );
    storekeeper = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.storekeeper.username,
      DEV_SEED_ACCOUNTS.storekeeper.password,
      'ops-test-store-dev',
    );
    viewer = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.contractor.username,
      DEV_SEED_ACCOUNTS.contractor.password,
      'ops-test-viewer-dev',
    );

    // Create a second isolated synthetic project for cross-tenant tests
    secondProjectId = uuidv7();
    await db.orm.insert(projects).values({
      id: secondProjectId,
      organizationId: seed.organizationId,
      code: 'SYN2',
      codeNorm: normalizeCode('SYN2'),
      nameFa: 'پروژه دوم آزمایشی',
      nameEn: 'Synthetic Plant 2',
      status: 'active',
      featureFlags: resolveFeatureFlags('standard'),
      settings: {},
      procurementLimits: {},
    });
  });

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('runs the full site lifecycle end-to-end and syncs live balances into Excel export', async () => {
    // Seed a synthetic in_transit record
    const transitId = uuidv7();
    await db.orm.insert(inTransitRecords).values({
      id: transitId,
      projectId: seed.projectId,
      releaseNo: 'REL-SYN-100',
      releaseNoNorm: normalizeCode('REL-SYN-100'),
      supplierName: 'Synthetic Turbine Supplier',
      description: 'Cable Drum Control Set',
      unitCode: 'GAS1',
      status: 'IN_TRANSIT',
      legacyRowHash: 'syn-transit-lifecycle-1',
      customFields: {},
      createdBy: seed.ownerUserId,
    });

    // 1. Guard Pre-Entry create -> verify -> convert-to-an
    const preRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/guard-pre-entries',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        permit_date: '2026-12-10',
        in_transit_record_id: transitId,
        supplier_name: 'Synthetic Turbine Supplier',
        carrier_name: 'Synthetic Logistics Co',
        vehicle_plate: '12ب345-ایران62',
        driver_name: 'Synthetic Driver',
        bill_of_lading_no: 'WB-SYN-001',
        package_count_declared: 1,
        gross_weight_declared_kg: '250.5',
      },
    });
    expect(preRes.statusCode).toBe(201);
    const preBody = preRes.json() as { id: string; permitNo: string; status: string };
    expect(preBody.permitNo).toMatch(/^GPE-NK-/);

    const verifyPreRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/ops/guard-pre-entries/${preBody.id}`,
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: { status: 'verified' },
    });
    expect(verifyPreRes.statusCode).toBe(200);
    expect((verifyPreRes.json() as { status: string }).status).toBe('verified');

    const convertRes = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/guard-pre-entries/${preBody.id}/convert-to-an`,
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        unit_code: 'GAS1',
        unloading_place: 'W1-A1',
        packing_list_no: 'PL-SYN-100',
        release_no: 'REL-SYN-100',
        lines: [
          {
            package_no: 'PKG-100',
            item_no: '001',
            tag_kks: '10MBA10AA001',
            description_en: 'Synthetic Control Cable Drum',
            uom: 'M',
            qty_packing_list: '10',
            qty_arrived: '10',
            storage_class: 'C',
            location_code: 'W1-A1',
          },
        ],
      },
    });
    expect(convertRes.statusCode).toBe(201);
    const anId = (convertRes.json() as { arrival: { id: string } }).arrival.id;

    // 2. Post AN (qty 10 -> org/unopened) and confirm in_transit_record marked ARRIVED
    const postAnRes = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/arrivals/${anId}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    expect(postAnRes.statusCode).toBe(200);
    const postAnBody = postAnRes.json() as {
      idempotent: boolean;
      stock_moves_created: number;
      lines: Array<{ lotId: string }>;
    };
    expect(postAnBody.idempotent).toBe(false);
    expect(postAnBody.stock_moves_created).toBe(1);
    const lotId = postAnBody.lines[0]?.lotId as string;
    expect(lotId).toBeTruthy();

    const [updatedTransit] = await db.orm
      .select({ status: inTransitRecords.status })
      .from(inTransitRecords)
      .where(eq(inTransitRecords.id, transitId))
      .limit(1);
    expect(updatedTransit?.status).toBe('ARRIVED');

    // 3. OPI Inspection (8 good, 2 quarantine + lot attributes)
    const opiDraftRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/opi',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        opi_date: '2026-12-11',
        arrival_notice_id: anId,
        inspector_name: 'Synthetic QC Inspector',
        lines: [
          {
            lot_id: lotId,
            qty_good: '8',
            qty_quarantine: '2',
            heat_batch_no: 'HB-SYN-01',
            expiry_date: '2028-12-31',
            drum_no: 'DR-01',
            cable_start_m: '0',
            cable_end_m: '10',
            storage_class: 'C',
            location_code: 'W1-A1',
            discrepancy_notes: '2m outer jacket damaged on transit',
          },
        ],
      },
    });
    expect(opiDraftRes.statusCode).toBe(201);
    const opiId = (opiDraftRes.json() as { id: string }).id;

    const opiPostRes = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/opi/${opiId}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    expect(opiPostRes.statusCode).toBe(200);
    expect((opiPostRes.json() as { stock_moves_created: number }).stock_moves_created).toBe(4);

    // 4. GCV (6 moved org/good -> contractor/good)
    const gcvDraftRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/gcv',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        gcv_date: '2026-12-12',
        contractor_name: 'Synthetic Erection Contractor',
        opi_record_id: opiId,
        lines: [{ lot_id: lotId, qty: '6', quality_bucket: 'good' }],
      },
    });
    expect(gcvDraftRes.statusCode).toBe(201);
    const gcvId = (gcvDraftRes.json() as { id: string }).id;

    const gcvPostRes = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/gcv/${gcvId}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    expect(gcvPostRes.statusCode).toBe(200);

    // 5. Partial MIV request (qty 6 from contractor/good) -> Issue #1 (3) -> Issue #2 (3)
    const mivRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/miv',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        request_date: '2026-12-13',
        contractor_name: 'Synthetic Erection Contractor',
        requester_name: 'Site Engineer A',
        unit_code: 'GAS1',
        issuance_mode: 'partial',
        lines: [
          {
            lot_id: lotId,
            requested_qty: '6',
            source_owner_bucket: 'contractor',
            source_quality_bucket: 'good',
          },
        ],
      },
    });
    expect(mivRes.statusCode).toBe(201);
    const mivBody = mivRes.json() as { id: string; lines: Array<{ id: string }> };
    const mivReqLineId = mivBody.lines[0]?.id as string;

    const iss1 = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/miv/${mivBody.id}/issues`,
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        issue_date: '2026-12-13',
        receiver_name: 'Foreman 1',
        lines: [{ miv_request_line_id: mivReqLineId, issued_qty: '3' }],
      },
    });
    expect(iss1.statusCode).toBe(201);
    expect((iss1.json() as { miv_request: { status: string } }).miv_request.status).toBe(
      'partially_issued',
    );

    const iss2 = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/miv/${mivBody.id}/issues`,
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        issue_date: '2026-12-14',
        receiver_name: 'Foreman 2',
        lines: [{ miv_request_line_id: mivReqLineId, issued_qty: '3' }],
      },
    });
    expect(iss2.statusCode).toBe(201);
    expect((iss2.json() as { miv_request: { status: string } }).miv_request.status).toBe(
      'fully_issued',
    );

    // 6. Over-issue attempt (1 from contractor/good) -> 409 INSUFFICIENT_STOCK
    const overMivRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/miv',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        request_date: '2026-12-15',
        contractor_name: 'Synthetic Erection Contractor',
        requester_name: 'Site Engineer B',
        issuance_mode: 'full',
        issue_immediately: true,
        receiver_name: 'Foreman 3',
        lines: [
          {
            lot_id: lotId,
            requested_qty: '1',
            source_owner_bucket: 'contractor',
            source_quality_bucket: 'good',
          },
        ],
      },
    });
    expect(overMivRes.statusCode).toBe(409);
    const overErr = overMivRes.json() as {
      error: { code: string; details: { available: string; requested: string } };
    };
    expect(overErr.error.code).toBe('INSUFFICIENT_STOCK');
    expect(overErr.error.details.available).toBe('0.000');
    expect(overErr.error.details.requested).toBe('1.000');

    // 7. SMR Return (2 good from site_installed -> contractor/good)
    const smrDraftRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/smr',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        return_date: '2026-12-15',
        contractor_name: 'Synthetic Erection Contractor',
        target_owner_bucket: 'contractor',
        lines: [
          {
            lot_id: lotId,
            qty_returned: '2',
            condition_grade: 'good',
            return_reason: 'Excess cut length',
          },
        ],
      },
    });
    expect(smrDraftRes.statusCode).toBe(201);
    const smrId = (smrDraftRes.json() as { id: string }).id;

    const smrPostRes = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/smr/${smrId}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    expect(smrPostRes.statusCode).toBe(200);

    // 8. Re-issue 1 from returned contractor/good succeeds!
    const reissueRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/miv',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        request_date: '2026-12-16',
        contractor_name: 'Synthetic Erection Contractor',
        requester_name: 'Site Engineer B',
        issuance_mode: 'full',
        issue_immediately: true,
        receiver_name: 'Foreman 3',
        lines: [
          {
            lot_id: lotId,
            requested_qty: '1',
            source_owner_bucket: 'contractor',
            source_quality_bucket: 'good',
          },
        ],
      },
    });
    expect(reissueRes.statusCode).toBe(201);

    // 9. BMR Calculation + Finalize snapshot
    const bmrCalcRes = await app.inject({
      method: 'GET',
      url: `/api/v1/ops/bmr/calculate?lot_id=${lotId}`,
      headers: authHeaders(storekeeper, seed.projectId),
    });
    expect(bmrCalcRes.statusCode).toBe(200);
    const bmrCalc = bmrCalcRes.json() as { summary: Record<string, string> };
    expect(bmrCalc.summary).toMatchObject({
      received: '10.000',
      org_good: '2.000',
      org_quarantine: '2.000',
      org_balance: '4.000',
      contractor_good: '1.000',
      contractor_balance: '1.000',
      quarantine_balance: '2.000',
      site_issued: '7.000',
      smr_returned: '2.000',
      net_consumed: '5.000',
    });

    const bmrSaveRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/bmr',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        report_date: '2026-12-16',
        title: 'Synthetic Lifecycle BMR',
        lot_id: lotId,
        finalize: true,
      },
    });
    expect(bmrSaveRes.statusCode).toBe(201);
    expect((bmrSaveRes.json() as { status: string }).status).toBe('finalized');

    // 10. Lot Ledger Timeline
    const ledgerRes = await app.inject({
      method: 'GET',
      url: `/api/v1/ops/lots/${lotId}/ledger`,
      headers: authHeaders(viewer, seed.projectId),
    });
    expect(ledgerRes.statusCode).toBe(200);
    const ledgerBody = ledgerRes.json() as {
      balances: Record<string, string>;
      moves: unknown[];
    };
    expect(ledgerBody.balances).toMatchObject({
      unopened_org: '0.000',
      good_org: '2.000',
      quarantine_org: '2.000',
      good_contractor: '1.000',
      site_installed: '5.000',
      total_on_hand: '5.000',
    });
    expect(ledgerBody.moves.length).toBeGreaterThanOrEqual(13);

    // 11. Legacy Excel Export reflects live Phase 3 balances in AI (org=4) & AM (contractor=1)
    const expRes = await app.inject({
      method: 'GET',
      url: '/api/v1/exports/legacy-workbook?sheets=detail',
      headers: authHeaders(owner, seed.projectId),
    });
    expect(expRes.statusCode).toBe(200);
    const outWb = new ExcelJS.Workbook();
    await outWb.xlsx.load(expRes.rawPayload as unknown as ArrayBuffer);
    const outDetail = outWb.getWorksheet('دیتیل');
    expect(outDetail).toBeDefined();
    let foundRow: ExcelJS.Row | undefined;
    outDetail?.eachRow((row, rowNumber) => {
      if (rowNumber >= 3 && String(row.getCell(5).value ?? '') === 'PL-SYN-100') {
        foundRow = row;
      }
    });
    expect(foundRow).toBeDefined();
    expect(foundRow?.getCell(35).value).toBe(4); // AI = موجودی مپنا (org good 2 + quarantine 2)
    expect(foundRow?.getCell(39).value).toBe(1); // AM = موجودی پیمانکار (contractor good 1)
  });

  it('supports direct org MIV, pre-OPI GCV, and inline auto_issue_gcv during OPI', async () => {
    // Direct 1-shot MIV from org/good without GCV
    const an1 = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/arrivals',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        arrival_date: '2026-12-10',
        source_type: 'hand_carry',
        is_hand_carry: true,
        supplier_name: 'Synthetic Valve Corp',
        lines: [{ description_en: 'Direct Valve', uom: 'PCS', qty_arrived: '5' }],
      },
    });
    const an1Id = (an1.json() as { id: string }).id;
    const postAn1 = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/arrivals/${an1Id}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    const lot1 = (postAn1.json() as { lines: Array<{ lotId: string }> }).lines[0]?.lotId as string;

    // Auto-issue GCV during OPI (5 good, 3 auto-GCV to contractor -> org keeps 2, contractor gets 3)
    const opiAuto = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/opi',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        opi_date: '2026-12-11',
        arrival_notice_id: an1Id,
        auto_issue_gcv: true,
        gcv_contractor_name: 'Auto GCV Contractor',
        lines: [{ lot_id: lot1, qty_good: '5', qty_quarantine: '0', gcv_qty: '3' }],
      },
    });
    expect(opiAuto.statusCode).toBe(201);
    const opiAutoId = (opiAuto.json() as { id: string }).id;
    const opiAutoPost = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/opi/${opiAutoId}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    expect(opiAutoPost.statusCode).toBe(200);
    expect((opiAutoPost.json() as { linked_gcv: { id: string } | null }).linked_gcv).toBeTruthy();

    // Direct 1-shot MIV from org/good (qty 2)
    const orgMiv = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/miv',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        request_date: '2026-12-12',
        requester_name: 'Maintenance Lead',
        issuance_mode: 'full',
        issue_immediately: true,
        receiver_name: 'Tech 1',
        lines: [
          {
            lot_id: lot1,
            requested_qty: '2',
            source_owner_bucket: 'org',
            source_quality_bucket: 'good',
          },
        ],
      },
    });
    expect(orgMiv.statusCode).toBe(201);
    expect((orgMiv.json() as { status: string }).status).toBe('fully_issued');

    // Pre-OPI GCV (transfer unopened org -> unopened contractor BEFORE OPI)
    const an2 = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/arrivals',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        arrival_date: '2026-12-10',
        source_type: 'direct',
        lines: [{ description_en: 'Pre-OPI Flange', uom: 'PCS', qty_arrived: '4' }],
      },
    });
    const postAn2 = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/arrivals/${(an2.json() as { id: string }).id}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    const lot2 = (postAn2.json() as { lines: Array<{ lotId: string }> }).lines[0]?.lotId as string;

    const preGcv = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/gcv',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        gcv_date: '2026-12-11',
        contractor_name: 'Pre-OPI Contractor',
        lines: [{ lot_id: lot2, qty: '4', quality_bucket: 'unopened' }],
      },
    });
    const preGcvPost = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/gcv/${(preGcv.json() as { id: string }).id}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    expect(preGcvPost.statusCode).toBe(200);

    const postPreOpi = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/opi',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        opi_date: '2026-12-12',
        lines: [
          {
            lot_id: lot2,
            source_owner_bucket: 'contractor',
            qty_good: '4',
            qty_quarantine: '0',
          },
        ],
      },
    });
    const opiPrePost = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/opi/${(postPreOpi.json() as { id: string }).id}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    expect(opiPrePost.statusCode).toBe(200);
    const l2Ledger = await app.inject({
      method: 'GET',
      url: `/api/v1/ops/lots/${lot2}/ledger`,
      headers: authHeaders(storekeeper, seed.projectId),
    });
    expect(
      (l2Ledger.json() as { balances: { good_contractor: string } }).balances.good_contractor,
    ).toBe('4.000');
  });

  it('enforces spare-part ring-fence protection and logs owner overrides in audit_log', async () => {
    const an = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/arrivals',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        arrival_date: '2026-12-10',
        source_type: 'direct',
        lines: [
          {
            description_en: '5-Yr Turbine Blade Spare',
            uom: 'PCS',
            qty_arrived: '2',
            is_spare_part: true,
          },
        ],
      },
    });
    const postAn = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/arrivals/${(an.json() as { id: string }).id}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    const spareLotId = (postAn.json() as { lines: Array<{ lotId: string }> }).lines[0]
      ?.lotId as string;

    const opi = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/opi',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        opi_date: '2026-12-10',
        lines: [{ lot_id: spareLotId, qty_good: '2', qty_quarantine: '0' }],
      },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/ops/opi/${(opi.json() as { id: string }).id}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });

    // Storekeeper blocked even with reason
    const storeAttempt = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/miv',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        request_date: '2026-12-11',
        requester_name: 'Eng',
        issue_immediately: true,
        receiver_name: 'Tech',
        spare_override_reason: 'Trying without authority',
        lines: [{ lot_id: spareLotId, requested_qty: '1', source_owner_bucket: 'org' }],
      },
    });
    expect(storeAttempt.statusCode).toBe(409);
    expect((storeAttempt.json() as { error: { code: string } }).error.code).toBe(
      'SPARE_PART_RINGFENCED',
    );

    // Owner blocked without reason
    const ownerNoReason = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/miv',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        request_date: '2026-12-11',
        requester_name: 'Eng',
        issue_immediately: true,
        receiver_name: 'Tech',
        lines: [{ lot_id: spareLotId, requested_qty: '1', source_owner_bucket: 'org' }],
      },
    });
    expect(ownerNoReason.statusCode).toBe(409);
    expect((ownerNoReason.json() as { error: { code: string } }).error.code).toBe(
      'SPARE_PART_RINGFENCED',
    );

    // Owner WITH explicit reason succeeds + writes audit_log
    const ownerOverride = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/miv',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        request_date: '2026-12-11',
        requester_name: 'Plant Director',
        issue_immediately: true,
        receiver_name: 'Chief Tech',
        spare_override_reason: 'Approved emergency unit outage replacement',
        lines: [{ lot_id: spareLotId, requested_qty: '1', source_owner_bucket: 'org' }],
      },
    });
    expect(ownerOverride.statusCode).toBe(201);

    const audits = await db.orm
      .select()
      .from(auditLog)
      .where(
        and(eq(auditLog.projectId, seed.projectId), eq(auditLog.action, 'miv_spare_part_override')),
      );
    expect(audits.length).toBeGreaterThanOrEqual(1);
  });

  it('tracks temporary entries partial/full temp_exit, overdue counts, and guard feature flag', async () => {
    const tempRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/temporary-entries',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        entry_date: '2025-01-10',
        return_due_date: '2025-01-20', // overdue
        party_name: 'Synthetic Welding Contractor',
        lines: [
          { description: 'Welding Machine', uom: 'SET', qty_in: '2' },
          { description: 'Torque Wrench', uom: 'PCS', qty_in: '1' },
        ],
      },
    });
    expect(tempRes.statusCode).toBe(201);
    const tempBody = tempRes.json() as { id: string; lines: Array<{ id: string }> };
    const line1 = tempBody.lines[0]?.id as string;
    const line2 = tempBody.lines[1]?.id as string;

    // Summary reports overdue temporary entry
    const sumRes = await app.inject({
      method: 'GET',
      url: '/api/v1/ops/summary',
      headers: authHeaders(viewer, seed.projectId),
    });
    expect(sumRes.statusCode).toBe(200);
    expect(
      (sumRes.json() as { overdue_temp_entries: number }).overdue_temp_entries,
    ).toBeGreaterThanOrEqual(1);

    // Partial exit -> partially_returned
    const partExit = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/temporary-entries/${tempBody.id}/exit`,
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        exit_date: '2026-12-12',
        receiver_name: 'Contractor Rep',
        lines: [{ line_id: line1, qty_exit: '1' }],
      },
    });
    expect(partExit.statusCode).toBe(200);
    expect((partExit.json() as { status: string }).status).toBe('partially_returned');

    // Over-exit blocked
    const overExit = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/temporary-entries/${tempBody.id}/exit`,
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        exit_date: '2026-12-12',
        lines: [{ line_id: line1, qty_exit: '5' }],
      },
    });
    expect(overExit.statusCode).toBe(409);
    expect((overExit.json() as { error: { code: string } }).error.code).toBe(
      'TEMP_EXIT_EXCEEDS_OPEN_QTY',
    );

    // Remaining exit -> closed
    const fullExit = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/temporary-entries/${tempBody.id}/exit`,
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        exit_date: '2026-12-13',
        lines: [
          { line_id: line1, qty_exit: '1' },
          { line_id: line2, qty_exit: '1' },
        ],
      },
    });
    expect(fullExit.statusCode).toBe(200);
    expect((fullExit.json() as { status: string }).status).toBe('closed');

    // Disabling plugins.guard_pre_entry blocks guard-pre-entries with 403 MODULE_DISABLED
    const [proj] = await db.orm
      .select({ featureFlags: projects.featureFlags })
      .from(projects)
      .where(eq(projects.id, seed.projectId))
      .limit(1);
    const originalFlags = proj?.featureFlags ?? {};
    await db.orm
      .update(projects)
      .set({ featureFlags: { ...originalFlags, 'plugins.guard_pre_entry': false } })
      .where(eq(projects.id, seed.projectId));
    try {
      const blockedRes = await app.inject({
        method: 'GET',
        url: '/api/v1/ops/guard-pre-entries',
        headers: authHeaders(owner, seed.projectId),
      });
      expect(blockedRes.statusCode).toBe(403);
      expect((blockedRes.json() as { error: { code: string } }).error.code).toBe('MODULE_DISABLED');
    } finally {
      await db.orm
        .update(projects)
        .set({ featureFlags: originalFlags })
        .where(eq(projects.id, seed.projectId));
    }
  });

  it('guarantees idempotent posting and append-only compensating reversals', async () => {
    const an = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/arrivals',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        arrival_date: '2026-12-10',
        source_type: 'direct',
        lines: [{ description_en: 'Idempotent Gasket', uom: 'PCS', qty_arrived: '10' }],
      },
    });
    const anId = (an.json() as { id: string }).id;
    const post1 = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/arrivals/${anId}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    const lotId = (post1.json() as { lines: Array<{ lotId: string }> }).lines[0]?.lotId as string;
    const movesAfter1 = await db.orm.select().from(stockMoves).where(eq(stockMoves.lotId, lotId));

    // Double post -> idempotent, zero duplicate moves
    const post2 = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/arrivals/${anId}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });
    expect((post2.json() as { idempotent: boolean }).idempotent).toBe(true);
    const movesAfter2 = await db.orm.select().from(stockMoves).where(eq(stockMoves.lotId, lotId));
    expect(movesAfter2).toHaveLength(movesAfter1.length);

    // GCV -> reverse cleanly appends compensating moves (never deletes originals)
    const gcv = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/gcv',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        gcv_date: '2026-12-11',
        contractor_name: 'Reversal Contractor',
        lines: [{ lot_id: lotId, qty: '4', quality_bucket: 'unopened' }],
      },
    });
    const gcvId = (gcv.json() as { id: string }).id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/ops/gcv/${gcvId}/post`,
      headers: authHeaders(storekeeper, seed.projectId, true),
    });

    // Storekeeper cannot reverse
    const storeRev = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/gcv/${gcvId}/reverse`,
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: { reason: 'Unauthorized attempt' },
    });
    expect(storeRev.statusCode).toBe(403);

    // AN cannot be reversed while GCV holds unopened stock
    const blockedAnRev = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/arrivals/${anId}/reverse`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: { reason: 'Too early' },
    });
    expect(blockedAnRev.statusCode).toBe(409);
    expect((blockedAnRev.json() as { error: { code: string } }).error.code).toBe(
      'CANNOT_REVERSE_CONSUMED_DOWNSTREAM',
    );

    // Owner reverses GCV -> appends compensating rows
    const ownerRev = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/gcv/${gcvId}/reverse`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: { reason: 'Wrong contractor' },
    });
    expect(ownerRev.statusCode).toBe(200);
    expect((ownerRev.json() as { reversals_created: number }).reversals_created).toBe(2);

    const finalMoves = await db.orm.select().from(stockMoves).where(eq(stockMoves.lotId, lotId));
    expect(finalMoves.length).toBe(5); // 1 arrival + 2 gcv + 2 reversal (nothing deleted!)
    expect(finalMoves.some((m) => m.moveType === 'reversal')).toBe(true);
  });

  it('enforces multi-tenant isolation and RBAC guards across projects and roles', async () => {
    // Cross-tenant denied on second project
    const crossTenantRes = await app.inject({
      method: 'GET',
      url: '/api/v1/ops/summary',
      headers: authHeaders(storekeeper, secondProjectId),
    });
    expect(crossTenantRes.statusCode).toBe(403);
    expect((crossTenantRes.json() as { error: { code: string } }).error.code).toBe(
      'CROSS_TENANT_ACCESS_DENIED',
    );

    // Viewer can read summary but cannot mutate
    const viewerGet = await app.inject({
      method: 'GET',
      url: '/api/v1/ops/summary',
      headers: authHeaders(viewer, seed.projectId),
    });
    expect(viewerGet.statusCode).toBe(200);

    const viewerPostAn = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/arrivals',
      headers: authHeaders(viewer, seed.projectId, true),
      payload: {
        arrival_date: '2026-12-10',
        source_type: 'direct',
        lines: [{ description_en: 'Blocked', uom: 'PCS', qty_arrived: '1' }],
      },
    });
    expect(viewerPostAn.statusCode).toBe(403);

    const viewerPostGcv = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/gcv',
      headers: authHeaders(viewer, seed.projectId, true),
      payload: {
        gcv_date: '2026-12-10',
        contractor_name: 'Blocked',
        lines: [{ lot_id: uuidv7(), qty: '1' }],
      },
    });
    expect(viewerPostGcv.statusCode).toBe(403);

    // Storekeeper financials remain strictly redacted (Option 2 RBAC preserved)
    const storeLiq = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/records?sheet=freight_liquidity',
      headers: authHeaders(storekeeper, seed.projectId),
    });
    expect(storeLiq.statusCode).toBe(200);
    expect((storeLiq.json() as { financials_redacted: boolean }).financials_redacted).toBe(true);
  });
});
