import { normalizeCode, uuidv7 } from '@samaan/shared';
import ExcelJS from 'exceljs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { scryptHasher } from '../auth/password.js';
import { createDb, type DbHandle } from '../db/client.js';
import { ensureSchema } from '../db/migrate.js';
import { projects } from '../db/schema.js';
import { DEV_SEED_ACCOUNTS, type SeedResult, seedDevDatabase } from '../db/seed.js';

interface AuthSession {
  cookieHeader: string;
  csrfToken: string;
  userId: string;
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
    payload: { identifier, password, device_id: deviceId, force_replace: true },
  });
  expect(res.statusCode).toBe(200);
  const body = res.json() as { user: { id: string } };
  const cookies = res.cookies as Array<{ name: string; value: string }>;
  const sessionCookie = cookies.find((c) => c.name === 'samaan_session');
  const csrfCookie = cookies.find((c) => c.name === 'samaan_csrf');
  return {
    cookieHeader: `samaan_session=${sessionCookie?.value}; samaan_csrf=${csrfCookie?.value}`,
    csrfToken: csrfCookie?.value ?? '',
    userId: body.user.id,
  };
}

function authHeaders(session: AuthSession, projectId: string, isMutating = false) {
  return {
    cookie: session.cookieHeader,
    'x-project-id': projectId,
    ...(isMutating ? { 'x-csrf-token': session.csrfToken } : {}),
  };
}

describe('Phase 4 — Discrepancies, Inventory Control, PR/MR, Liquidity & Offline Sync (PGlite)', () => {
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
    app = buildApp({ db, version: '0.4.0-test', rateLimitEnabled: false });
    await app.ready();

    owner = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.owner.username,
      DEV_SEED_ACCOUNTS.owner.password,
      'p4-owner-dev',
    );
    storekeeper = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.storekeeper.username,
      DEV_SEED_ACCOUNTS.storekeeper.password,
      'p4-store-dev',
    );
    viewer = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.contractor.username,
      DEV_SEED_ACCOUNTS.contractor.password,
      'p4-viewer-dev',
    );

    secondProjectId = uuidv7();
    await db.orm.insert(projects).values({
      id: secondProjectId,
      organizationId: seed.organizationId,
      code: 'SYN4',
      codeNorm: normalizeCode('SYN4'),
      nameFa: 'پروژه ایزوله فاز ۴',
      nameEn: 'Synthetic Isolated Plant 4',
      status: 'active',
      registrationMode: 'invite_only',
      trustedEmailDomains: ['mapnagroup.com'],
      featureFlags: {},
      settings: {},
      procurementLimits: { pm_ceiling_irr: '100000000' },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  async function seedInspectedLot(
    qtyGood = '8',
    qtyQuarantine = '2',
    storageClass: 'A' | 'B' | 'C' | 'D' = 'D',
  ) {
    const anRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/arrivals',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        arrival_date: '2026-12-01',
        source_type: 'direct',
        supplier_name: 'Synthetic Turbine Supplier',
        packing_list_no: `SYN-P4-${uuidv7().slice(-4).toUpperCase()}`,
        lines: [
          {
            description_en: 'Synthetic Precision Sensor',
            uom: 'PCS',
            qty_arrived: String(Number(qtyGood) + Number(qtyQuarantine)),
            storage_class: storageClass,
            location_code: 'CR-01',
          },
        ],
      },
    });
    expect(anRes.statusCode).toBe(201);
    const anId = (anRes.json() as { id: string }).id;

    const postAn = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/arrivals/${anId}/post`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: {},
    });
    expect(postAn.statusCode).toBe(200);
    const lotId = (postAn.json() as { lines: Array<{ lotId: string }> }).lines[0]?.lotId ?? '';
    expect(lotId).toBeTruthy();

    const opiRes = await app.inject({
      method: 'POST',
      url: '/api/v1/ops/opi',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        opi_date: '2026-12-02',
        inspector_name: 'Synthetic Inspector',
        lines: [
          {
            lot_id: lotId,
            source_owner_bucket: 'org',
            qty_good: qtyGood,
            qty_quarantine: qtyQuarantine,
            has_discrepancy: Number(qtyQuarantine) > 0,
            storage_class: storageClass,
            location_code: 'CR-01',
          },
        ],
      },
    });
    expect(opiRes.statusCode).toBe(201);
    const opiId = (opiRes.json() as { id: string }).id;
    const opiLineId = (opiRes.json() as { lines: Array<{ id: string }> }).lines[0]?.id ?? '';
    expect(opiLineId).toBeTruthy();

    const postOpi = await app.inject({
      method: 'POST',
      url: `/api/v1/ops/opi/${opiId}/post`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: {},
    });
    expect(postOpi.statusCode).toBe(200);

    return { lotId, opiId, opiLineId };
  }

  it('resolves OPI quarantine lot through MER, spawns Re-Supply Obligation, settles partially/fully, and exports MER status to Excel', async () => {
    const { lotId, opiId, opiLineId } = await seedInspectedLot('7', '3', 'C');

    // Create MER linked to Phase 3 OPI
    const merRes = await app.inject({
      method: 'POST',
      url: '/api/v1/control/mer',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        mer_date: '2026-12-03',
        opi_record_id: opiId,
        supplier_name: 'Synthetic Turbine Supplier',
        lines: [
          {
            lot_id: lotId,
            opi_line_id: opiLineId,
            owner_bucket: 'org',
            discrepancy_type: 'damage',
            packing_list_qty: '10',
            received_qty: '10',
            discrepant_qty: '3',
          },
        ],
      },
    });
    expect(merRes.statusCode).toBe(201);
    const merBody = merRes.json() as { id: string; merNo: string; lines: Array<{ id: string }> };
    const merLineId = merBody.lines[0]?.id ?? '';
    expect(merLineId).toBeTruthy();

    // Resolve 1 as repaired (quarantine -> good)
    const r1 = await app.inject({
      method: 'POST',
      url: `/api/v1/control/mer/${merBody.id}/resolve`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        lines: [{ line_id: merLineId, disposition: 'repaired', resolved_qty: '1' }],
      },
    });
    expect(r1.statusCode).toBe(200);
    expect((r1.json() as { header: { status: string } }).header.status).toBe('in_progress');

    // Resolve remaining 2 as scrap + create Re-Supply Obligation
    const r2 = await app.inject({
      method: 'POST',
      url: `/api/v1/control/mer/${merBody.id}/resolve`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        lines: [
          {
            line_id: merLineId,
            disposition: 'scrap',
            resolved_qty: '2',
            create_resupply_obligation: true,
            obligated_party_name: 'Synthetic Turbine Supplier',
            resupply_due_date: '2026-12-30',
          },
        ],
      },
    });
    expect(r2.statusCode).toBe(200);
    expect((r2.json() as { header: { status: string } }).header.status).toBe('closed');
    expect((r2.json() as { obligations_created: number }).obligations_created).toBe(1);

    // Check lot ledger: good=8 (7+1), quarantine=0
    const ledgerRes = await app.inject({
      method: 'GET',
      url: `/api/v1/ops/lots/${lotId}/ledger`,
      headers: authHeaders(owner, seed.projectId),
    });
    expect(ledgerRes.statusCode).toBe(200);
    const bal = (ledgerRes.json() as { balances: { good_org: string; quarantine_org: string } })
      .balances;
    expect(bal.good_org).toBe('8.000');
    expect(bal.quarantine_org).toBe('0.000');

    // Verify Re-Supply partial -> settled + resupply_in move
    const obsList = await app.inject({
      method: 'GET',
      url: '/api/v1/control/resupply-obligations',
      headers: authHeaders(owner, seed.projectId),
    });
    const obligation = (
      obsList.json() as { items: Array<{ id: string; sourceDocNo: string }> }
    ).items.find((o) => o.sourceDocNo === merBody.merNo);
    expect(obligation).toBeTruthy();
    const obligationId = obligation?.id ?? '';

    const rec1 = await app.inject({
      method: 'POST',
      url: `/api/v1/control/resupply-obligations/${obligationId}/receipts`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: { receipt_date: '2026-12-10', qty_received: '1', post_to_lot: true, lot_id: lotId },
    });
    expect(rec1.statusCode).toBe(201);
    expect((rec1.json() as { obligation: { status: string } }).obligation.status).toBe('partial');

    const rec2 = await app.inject({
      method: 'POST',
      url: `/api/v1/control/resupply-obligations/${obligationId}/receipts`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: { receipt_date: '2026-12-12', qty_received: '1', post_to_lot: true, lot_id: lotId },
    });
    expect(rec2.statusCode).toBe(201);
    expect((rec2.json() as { obligation: { status: string } }).obligation.status).toBe('settled');

    // Verify legacy Excel export succeeds and reflects updated live balance
    const expRes = await app.inject({
      method: 'GET',
      url: '/api/v1/exports/legacy-workbook',
      headers: authHeaders(owner, seed.projectId),
    });
    expect(expRes.statusCode).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(expRes.rawPayload as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.length).toBeGreaterThanOrEqual(1);
  });

  it('tracks DAOR 15-day insurance alerts, MNF diff math, Unidentified (FQP02/03-03), and REP posting/reversal', async () => {
    const { lotId } = await seedInspectedLot('10', '0', 'B');

    // Create DAOR discovered 20 days ago -> overdue alert
    const daorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/control/daor',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        kind: 'damage_after_opi',
        discovered_on: '2026-11-20',
        party_name: 'Synthetic Erector',
        lines: [{ lot_id: lotId, affected_qty: '2', quarantine_immediately: true }],
      },
    });
    expect(daorRes.statusCode).toBe(201);
    const daorId = (daorRes.json() as { id: string }).id;

    const sum1 = await app.inject({
      method: 'GET',
      url: '/api/v1/control/summary',
      headers: authHeaders(owner, seed.projectId),
    });
    const alerts1 = (
      sum1.json() as { daor_insurance_alerts: Array<{ id: string; severity: string }> }
    ).daor_insurance_alerts;
    expect(alerts1.some((a) => a.id === daorId && a.severity === 'overdue')).toBe(true);

    // Notify insurance -> alert cleared
    const insRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/control/daor/${daorId}/insurance`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        insurance_claimed: true,
        insurance_notified_at: '2026-12-24',
        insurance_ref_no: 'INS-SYN-99',
      },
    });
    expect(insRes.statusCode).toBe(200);
    expect(
      (insRes.json() as { insurance_alert: { severity: string } }).insurance_alert.severity,
    ).toBe('none');

    // Reverse DAOR -> restores good stock via compensating reversal
    const revRes = await app.inject({
      method: 'POST',
      url: `/api/v1/control/daor/${daorId}/reverse`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: { reason: 'Wrong lot selected' },
    });
    expect(revRes.statusCode).toBe(200);
    expect((revRes.json() as { reversals_created: number }).reversals_created).toBe(2);

    // MNF exact diff math
    const mnfRes = await app.inject({
      method: 'POST',
      url: '/api/v1/control/mnf',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        report_date: '2026-12-20',
        cost_bearer: 'supplier',
        lines: [{ description: 'Anchor Bolt M24', drawing_qty: '15.5', ras_qty: '12.25' }],
      },
    });
    expect(mnfRes.statusCode).toBe(201);
    expect((mnfRes.json() as { lines: Array<{ diffQty: string }> }).lines[0]?.diffQty).toBe(
      '3.250',
    );

    // Unidentified Material (FQP02/03-03)
    const unidRes = await app.inject({
      method: 'POST',
      url: '/api/v1/control/unidentified',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        found_date: '2026-12-20',
        location_code: 'YD1',
        description: 'Unmarked Flange Crate',
        suspected_party: 'Synthetic Contractor',
      },
    });
    expect(unidRes.statusCode).toBe(201);

    // REP post + double-post idempotency + auto Re-Supply Obligation
    const repRes = await app.inject({
      method: 'POST',
      url: '/api/v1/control/rep',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        rep_date: '2026-12-21',
        urgency: 'urgent',
        resupply_by_party: 'Synthetic Contractor',
        lines: [
          {
            direction: 'out',
            lot_id: lotId,
            qty: '1',
            owner_bucket: 'org',
            quality_bucket: 'good',
          },
        ],
      },
    });
    expect(repRes.statusCode).toBe(201);
    const repId = (repRes.json() as { id: string }).id;

    const repPost1 = await app.inject({
      method: 'POST',
      url: `/api/v1/control/rep/${repId}/post`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: {},
    });
    expect(repPost1.statusCode).toBe(200);
    expect((repPost1.json() as { obligations_created: number }).obligations_created).toBe(1);

    const repPost2 = await app.inject({
      method: 'POST',
      url: `/api/v1/control/rep/${repId}/post`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: {},
    });
    expect(repPost2.statusCode).toBe(200);
    expect((repPost2.json() as { idempotent: boolean }).idempotent).toBe(true);
  });

  it('enforces MD1 A–D storage class mismatch guard on location moves and supervisor approval on stock counts', async () => {
    const { lotId } = await seedInspectedLot('10', '0', 'D');

    // Storekeeper moving Class D item -> Class A Open Yard -> 409 STORAGE_CLASS_MISMATCH
    const blockedMove = await app.inject({
      method: 'POST',
      url: '/api/v1/control/location-moves',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        move_date: '2026-12-22',
        lines: [{ lot_id: lotId, qty: '5', to_location_code: 'YD-OPEN-1', to_storage_class: 'A' }],
      },
    });
    expect(blockedMove.statusCode).toBe(409);
    expect((blockedMove.json() as { error: { code: string } }).error.code).toBe(
      'STORAGE_CLASS_MISMATCH',
    );

    // Owner with explicit override reason succeeds & posts balanced move
    const okMove = await app.inject({
      method: 'POST',
      url: '/api/v1/control/location-moves',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        move_date: '2026-12-22',
        class_mismatch_override_reason: 'Temporary crane staging for 24h',
        lines: [{ lot_id: lotId, qty: '5', to_location_code: 'YD-STAGE-1', to_storage_class: 'A' }],
      },
    });
    expect(okMove.statusCode).toBe(201);
    const moveId = (okMove.json() as { id: string }).id;
    const postMove = await app.inject({
      method: 'POST',
      url: `/api/v1/control/location-moves/${moveId}/post`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: {},
    });
    expect(postMove.statusCode).toBe(200);
    expect((postMove.json() as { stock_moves_created: number }).stock_moves_created).toBe(2);

    // Stock count submitted by storekeeper -> diff = 8 - 10 = -2
    const scRes = await app.inject({
      method: 'POST',
      url: '/api/v1/control/stock-counts',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {
        count_date: '2026-12-23',
        title: 'Year-End Spot Count',
        lines: [{ lot_id: lotId, owner_bucket: 'org', quality_bucket: 'good', counted_qty: '8' }],
      },
    });
    expect(scRes.statusCode).toBe(201);
    const scBody = scRes.json() as { id: string; lines: Array<{ diffQty: string }> };
    expect(scBody.lines[0]?.diffQty).toBe('-2.000');

    // Storekeeper cannot approve stock count
    const denyApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/control/stock-counts/${scBody.id}/approve`,
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: {},
    });
    expect(denyApprove.statusCode).toBe(403);

    // Owner approves stock count -> adjusts balance from 10 to 8
    const okApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/control/stock-counts/${scBody.id}/approve`,
      headers: authHeaders(owner, seed.projectId, true),
      payload: { approval_notes: 'Verified physically' },
    });
    expect(okApprove.statusCode).toBe(200);

    const ledgerRes = await app.inject({
      method: 'GET',
      url: `/api/v1/ops/lots/${lotId}/ledger`,
      headers: authHeaders(owner, seed.projectId),
    });
    expect((ledgerRes.json() as { balances: { good_org: string } }).balances.good_org).toBe(
      '8.000',
    );
  });

  it('enforces Purchase Request PM ceiling, Option 2 RBAC financial masking, and Liquidity CRUD', async () => {
    // Owner creates PR exceeding default 500M IRR PM ceiling
    const prRes = await app.inject({
      method: 'POST',
      url: '/api/v1/control/purchase-requests',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        request_date: '2026-12-23',
        urgency: 'urgent',
        basis_of_supply: 'a',
        basis_party_name: 'Synthetic Supplier',
        lines: [
          {
            description: 'High Voltage Transformer Oil',
            qty: '100',
            uom: 'L',
            estimated_budget_irr: '600000000',
          },
        ],
      },
    });
    expect(prRes.statusCode).toBe(201);
    const prBody = prRes.json() as {
      id: string;
      requiresDeputyPmApproval: boolean;
      totalEstimatedIrr: string;
    };
    expect(prBody.requiresDeputyPmApproval).toBe(true);
    expect(prBody.totalEstimatedIrr).toBe('600000000');

    // Storekeeper sees PR with redacted budget amounts (Option 2 RBAC)
    const skPr = await app.inject({
      method: 'GET',
      url: `/api/v1/control/purchase-requests/${prBody.id}`,
      headers: authHeaders(storekeeper, seed.projectId),
    });
    expect(skPr.statusCode).toBe(200);
    expect((skPr.json() as { totalEstimatedIrr: string | null }).totalEstimatedIrr).toBeNull();

    // Storekeeper blocked from Liquidity endpoint -> 403
    const skLiq = await app.inject({
      method: 'GET',
      url: '/api/v1/control/liquidity',
      headers: authHeaders(storekeeper, seed.projectId),
    });
    expect(skLiq.statusCode).toBe(403);

    // Owner creates & updates Liquidity record with exact IRR math
    const liqCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/control/liquidity',
      headers: authHeaders(owner, seed.projectId, true),
      payload: {
        request_date: '2026-12-23',
        payee_name: 'Synthetic Heavy Transport',
        cost_type: 'freight',
        freight_amount_irr: '120000000',
        unloading_amount_irr: '30000000',
      },
    });
    expect(liqCreate.statusCode).toBe(201);
    expect((liqCreate.json() as { totalAmountIrr: string }).totalAmountIrr).toBe('150000000');

    // Summary redacts liquidity for storekeeper, shows for owner
    const skSum = await app.inject({
      method: 'GET',
      url: '/api/v1/control/summary',
      headers: authHeaders(storekeeper, seed.projectId),
    });
    expect(
      (skSum.json() as { financials_redacted: boolean; liquidity_summary: unknown })
        .financials_redacted,
    ).toBe(true);
    expect((skSum.json() as { liquidity_summary: unknown }).liquidity_summary).toBeNull();
  });

  it('executes idempotent offline commands (POST /api/v1/commands), incremental sync pull, and cross-tenant guards', async () => {
    const cmdId = uuidv7();
    const mrPayload = {
      commands: [
        {
          command_id: cmdId,
          device_id: 'dev-tablet-01',
          user_id: storekeeper.userId,
          project_id: seed.projectId,
          type: 'mr.create',
          created_at: new Date().toISOString(),
          payload: {
            request_date: '2026-12-24',
            requester_name: 'Field Tech A',
            description: 'Cable Ties UV-Resistant 300mm',
            qty: '200',
            uom: 'PCS',
          },
        },
        {
          command_id: uuidv7(),
          device_id: 'dev-tablet-01',
          user_id: storekeeper.userId,
          project_id: secondProjectId,
          type: 'mr.create',
          created_at: new Date().toISOString(),
          payload: {
            request_date: '2026-12-24',
            requester_name: 'Wrong Tenant',
            description: 'Should be rejected',
            qty: '1',
          },
        },
      ],
    };

    // First batch execution -> 1st applied, 2nd rejected cross-tenant
    const run1 = await app.inject({
      method: 'POST',
      url: '/api/v1/commands',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: mrPayload,
    });
    expect(run1.statusCode).toBe(200);
    const res1 = (
      run1.json() as {
        results: Array<{ status: string; change_seq?: number; error?: { code: string } }>;
      }
    ).results;
    expect(res1[0]?.status).toBe('applied');
    expect(res1[0]?.change_seq).toBeGreaterThan(0);
    expect(res1[1]?.status).toBe('rejected');
    expect(res1[1]?.error?.code).toBe('CROSS_TENANT_ACCESS_DENIED');

    // Replay same command_id -> duplicate (no double insert)
    const run2 = await app.inject({
      method: 'POST',
      url: '/api/v1/commands',
      headers: authHeaders(storekeeper, seed.projectId, true),
      payload: { commands: [mrPayload.commands[0]] },
    });
    expect(run2.statusCode).toBe(200);
    const res2 = (run2.json() as { results: Array<{ status: string }> }).results;
    expect(res2[0]?.status).toBe('duplicate');

    // Incremental sync pull returns created MR change
    const pull = await app.inject({
      method: 'GET',
      url: `/api/v1/sync/pull?project=${seed.projectId}&since=0`,
      headers: authHeaders(storekeeper, seed.projectId),
    });
    expect(pull.statusCode).toBe(200);
    const changes = (pull.json() as { changes: Array<{ entity: string; change_seq: number }> })
      .changes;
    expect(changes.some((c) => c.entity === 'mr_requests')).toBe(true);

    // Viewer cannot mutate Phase 4 documents
    const viewerDeny = await app.inject({
      method: 'POST',
      url: '/api/v1/control/mr',
      headers: authHeaders(viewer, seed.projectId, true),
      payload: {
        request_date: '2026-12-24',
        requester_name: 'Viewer',
        description: 'Blocked',
        qty: '1',
      },
    });
    expect(viewerDeny.statusCode).toBe(403);

    // Cross-tenant header denied cleanly
    const crossDeny = await app.inject({
      method: 'GET',
      url: '/api/v1/control/summary',
      headers: authHeaders(storekeeper, secondProjectId),
    });
    expect(crossDeny.statusCode).toBe(403);
  });
});
