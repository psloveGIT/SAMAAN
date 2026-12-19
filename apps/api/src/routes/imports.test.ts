import { parseLegacyWorkbook } from '@samaan/importer';
import { LEGACY_SHEET_NAMES, normalizeCode, uuidv7 } from '@samaan/shared';
import { eq } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { scryptHasher } from '../auth/password.js';
import { createDb, type DbHandle } from '../db/client.js';
import { ensureSchema } from '../db/migrate.js';
import {
  auditLog,
  entityAliases,
  freightLiquidityRecords,
  generalArrivals,
  importBatches,
  importIssues,
  importMappingProfiles,
  importStagingRows,
  inTransitRecords,
  legacyPdfAttachments,
  organizations,
  projectMemberships,
  projects,
  stockLotLegacyMivs,
  stockLots,
  stockMoves,
  users,
} from '../db/schema.js';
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
  expect(sessionCookie?.value).toBeTruthy();
  expect(csrfCookie?.value).toBeTruthy();
  return {
    cookieHeader: `samaan_session=${sessionCookie?.value}; samaan_csrf=${csrfCookie?.value}`,
    csrfToken: csrfCookie?.value ?? '',
  };
}

function buildMultipartBody(
  boundary: string,
  filename: string,
  fileBuffer: Buffer,
  fields?: Record<string, string>,
): Buffer {
  const chunks: Buffer[] = [];
  if (fields) {
    for (const [k, v] of Object.entries(fields)) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
          'utf8',
        ),
      );
    }
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`,
      'utf8',
    ),
  );
  chunks.push(fileBuffer);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
  return Buffer.concat(chunks);
}

async function createSyntheticApiWorkbook(opts?: {
  includeErrors?: boolean;
  addExtraTwoDetailRows?: boolean;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();

  const wsTransit = wb.addWorksheet('در راه');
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
  ]);
  wsTransit.addRow([
    1,
    'RN-SYN-100',
    '03.10.15',
    'SVA',
    'شهرک نمونه',
    'MPD- NK - 025',
    'PKG-01',
    'Control Valve',
    'Lube Oil',
    'Cooling',
    '2',
    'حمل نمونه',
    '12 ع 345 - ایران 62', // swapped with plate
    'WB-9000101',
    88_000_000,
    'In Transit',
  ]);

  const wsGeneral = wb.addWorksheet('جنرال');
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
    'HC-SYN-001',
    '',
    'Synthetic Vendor Alpha',
    'MPD-NK-025',
    2,
    'Box',
    1250.5,
    1100,
    1260,
    1800,
    1200,
    900,
    'SYN-STR-01',
    'INV-1',
    'ورود نمونه',
  ]);

  const wsDetail = wb.addWorksheet('دیتیل');
  wsDetail.addRow([
    'اطلاعات پایه',
    '',
    'تأمین و ورود',
    '',
    '',
    '',
    'مشخصات کالا',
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
    'MIV',
    '',
    '',
    'SMR',
    '',
    'فیلد سفارشی',
  ]);
  wsDetail.addRow([
    'ردیف',
    'واحد',
    'تأمین‌کننده',
    'شماره پکینگ لیست',
    'شماره نگله',
    'شماره آیتم',
    'شرح کالا (لاتین)',
    'تگ / KKS',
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
    'شماره',
    'مقدار',
    'شماره حواله',
    'تاریخ حواله',
    'مقدار حواله',
    'شماره برگشت',
    'مقدار برگشتی',
    '',
  ]);
  wsDetail.mergeCells('A1:B1');
  wsDetail.mergeCells('C1:F1');
  wsDetail.mergeCells('G1:H1');
  wsDetail.mergeCells('I1:J1');
  wsDetail.mergeCells('K1:N1');
  wsDetail.mergeCells('O1:Q1');
  wsDetail.mergeCells('R1:S1');
  wsDetail.mergeCells('T1:U1');
  wsDetail.mergeCells('V1:X1');
  wsDetail.mergeCells('Y1:Z1');
  wsDetail.mergeCells('AA1:AA2');

  // Row 3: 4 multi-line MIVs, OPI closed, full ledger split
  wsDetail.addRow([
    1,
    '2',
    'SVA',
    'MPD- NK - 025',
    'PKG-01',
    '001',
    'Globe Valve DN50',
    '10SYN10AA001',
    'W1-B4',
    'C',
    'PCs',
    10,
    10,
    1,
    'Close',
    'OPI-001',
    '02.12.25',
    '03.05.12', // date in MER status column -> warning
    '',
    'GCV-001',
    8,
    'MIV-01\nMIV-02\nMIV-03\nMIV-04',
    '03.01.10\n03.01.15\n03.02.01\n03.02.12',
    6,
    'SMR-01',
    1,
    'EXTRA-NK-1',
  ]);
  // Row 4: OPI open (unopened bucket)
  wsDetail.addRow([
    2,
    '1',
    'Synthetic Vendor Beta',
    'SYN-PL-002',
    'PKG-02',
    '001',
    'Check Valve DN80',
    '10SYN10AA002',
    'S/SS-01',
    'B',
    'PC',
    12,
    12,
    0,
    'Open',
    '',
    '',
    '',
    '',
    '',
    0,
    '',
    '',
    0,
    '',
    0,
    'EXTRA-NK-2',
  ]);

  if (opts?.includeErrors) {
    // Row 5: impossible date -> will be overridden during review
    wsDetail.addRow([
      3,
      '1',
      'Synthetic Vendor Beta',
      'SYN-PL-ERR1',
      'PKG-E1',
      '001',
      'Fixable Flange',
      '10SYNERR001',
      'W1-A1',
      'C',
      'Pcs',
      5,
      5,
      0,
      'Closed',
      'OPI-E1',
      '03.21.21',
      '',
      '',
      '',
      0,
      '',
      '',
      0,
      '',
      0,
      '',
    ]);
    // Row 6: delivered > received -> will be skipped during review
    wsDetail.addRow([
      4,
      '1',
      'Synthetic Vendor Beta',
      'SYN-PL-SKIP',
      'PKG-SK',
      '001',
      'Skipped Gasket',
      '10SYNSKIP01',
      'W1-A1',
      'A',
      'PCS',
      4,
      4,
      0,
      'Closed',
      'OPI-SK',
      '03.02.01',
      '',
      '',
      '',
      0,
      'MIV-SK',
      '03.02.02',
      9,
      '',
      0,
      '',
    ]);
  }

  if (opts?.addExtraTwoDetailRows) {
    wsDetail.addRow([
      5,
      'STEAM1',
      'Synthetic Vendor Gamma',
      'SYN-PL-NEW1',
      'PKG-N1',
      '001',
      'New Sensor A',
      '10SYNNEW001',
      'CR-01',
      'D',
      'PCS',
      3,
      3,
      0,
      'Closed',
      'OPI-N1',
      '03.05.01',
      '',
      '',
      '',
      0,
      '',
      '',
      0,
      '',
      0,
      '',
    ]);
    wsDetail.addRow([
      6,
      'COMMON',
      'Synthetic Vendor Gamma',
      'SYN-PL-NEW2',
      'PKG-N2',
      '001',
      'New Sensor B',
      '10SYNNEW002',
      'CR-01',
      'D',
      'SET',
      2,
      2,
      0,
      'Closed',
      'OPI-N2',
      '03.05.02',
      '',
      '',
      '',
      0,
      '',
      '',
      0,
      '',
      0,
      '',
    ]);
  }

  const wsLiq = wb.addWorksheet('نقدینگی حمل');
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
    'حمل نمونه',
    88_000_000,
    12_000_000,
    100_000_000,
    '03.10.29',
    'تسویه کامل نمونه',
  ]);

  const raw = await wb.xlsx.writeBuffer();
  return Buffer.from(raw);
}

describe('Phase 2 Legacy Import & Export API (PGlite integration)', () => {
  let db: DbHandle;
  let app: FastifyInstance;
  let seed: SeedResult;
  let secondProjectId: string;
  let ownerSession: AuthSession;
  let supervisorSession: AuthSession;
  let storekeeperSession: AuthSession;
  let viewerSession: AuthSession;

  beforeAll(async () => {
    db = await createDb({ driver: 'pglite', pgliteDataDir: ':memory:' });
    await ensureSchema(db);
    // Verify schema bootstrap is strictly idempotent
    await ensureSchema(db);
    seed = await seedDevDatabase(db);

    // Create a second isolated project (PB) that storekeeper/supervisor/viewer are NOT members of
    secondProjectId = uuidv7();
    await db.orm.insert(projects).values({
      id: secondProjectId,
      organizationId: seed.organizationId,
      code: 'PB',
      codeNorm: normalizeCode('PB'),
      nameFa: 'نیروگاه آزمایشی دوم',
      nameEn: 'Synthetic Plant B',
      status: 'active',
      registrationMode: 'invite_only',
      trustedEmailDomains: ['mapnagroup.com'],
      settings: {},
      featureFlags: {},
      procurementLimits: {},
    });

    // Create a supervisor user for NK (can stage/review & view financials, CANNOT commit)
    const supervisorId = uuidv7();
    const supHash = await scryptHasher.hash('SamaanSup#1405');
    await db.orm.insert(users).values({
      id: supervisorId,
      fullNameFa: 'امیر سرپرست (آزمایشی)',
      fullNameEn: 'Amir Supervisor (Demo)',
      mobile: '09120000099',
      email: 'supervisor.demo@mapnagroup.com',
      emailNorm: 'supervisor.demo@mapnagroup.com',
      username: 'supervisor.demo',
      usernameNorm: 'supervisor.demo',
      passwordHash: supHash,
      status: 'active',
      isOwner: false,
      allowMultiSession: true,
      maxActiveSessions: 5,
      trustedEmailBadge: true,
    });
    await db.orm.insert(projectMemberships).values({
      id: uuidv7(),
      userId: supervisorId,
      projectId: seed.projectId,
      role: 'supervisor',
      status: 'active',
    });

    app = buildApp({ db, version: '0.3.0-phase2-test', rateLimitEnabled: false });
    await app.ready();

    ownerSession = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.owner.username,
      DEV_SEED_ACCOUNTS.owner.password,
      'test-owner-dev',
    );
    supervisorSession = await loginAs(app, 'supervisor.demo', 'SamaanSup#1405', 'test-sup-dev');
    storekeeperSession = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.storekeeper.username,
      DEV_SEED_ACCOUNTS.storekeeper.password,
      'test-store-dev',
    );
    viewerSession = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.contractor.username,
      DEV_SEED_ACCOUNTS.contractor.password,
      'test-viewer-dev',
    );
  });

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('rejects CSRF-missing mutating calls, invalid extensions, spoofed binaries, and cross-tenant access', async () => {
    // Missing CSRF header -> 403
    const noCsrf = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-project-id': seed.projectId,
      },
      payload: {
        filename: 'test.xlsx',
        content_base64: Buffer.from('PK\x03\x04dummy-zip-payload-data').toString('base64'),
      },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json().error.code).toBe('CSRF_TOKEN_INVALID');

    // Unsupported extension -> 400
    const badExt = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: {
        filename: 'evil.exe',
        content_base64: Buffer.from('PK\x03\x04dummy-zip-payload-data').toString('base64'),
      },
    });
    expect(badExt.statusCode).toBe(400);
    expect(badExt.json().error.code).toBe('UNSUPPORTED_FILE_TYPE');

    // Spoofed non-ZIP bytes -> 400
    const badMagic = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: {
        filename: 'fake.xlsx',
        content_base64: Buffer.from('NOT_A_REAL_ZIP_ARCHIVE').toString('base64'),
      },
    });
    expect(badMagic.statusCode).toBe(400);
    expect(badMagic.json().error.code).toBe('INVALID_WORKBOOK_FILE');

    // Cross-tenant isolation -> 403 CROSS_TENANT_ACCESS_DENIED
    const crossTenant = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/batches',
      headers: {
        cookie: supervisorSession.cookieHeader,
        'x-project-id': secondProjectId,
      },
    });
    expect(crossTenant.statusCode).toBe(403);
    expect(crossTenant.json().error.code).toBe('CROSS_TENANT_ACCESS_DENIED');

    // Storekeeper cannot stage or commit
    const storeStage = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/batches',
      headers: {
        cookie: storekeeperSession.cookieHeader,
        'x-project-id': seed.projectId,
      },
    });
    expect(storeStage.statusCode).toBe(403);
  });

  it('manages mapping profiles & aliases and runs full stage -> review -> commit -> idempotent incremental upsert', async () => {
    // 0. Default MAPNA MD1 profile and default unit aliases (1 -> GAS1, 2 -> GAS2) are seeded
    const seededProf = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/profiles',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-project-id': seed.projectId,
      },
    });
    expect(seededProf.statusCode).toBe(200);
    expect(seededProf.json().profiles).toHaveLength(1);
    expect(seededProf.json().profiles[0].name).toBe('MAPNA MD1 Standard (20/32/52/8)');
    expect(seededProf.json().profiles[0].is_default).toBe(true);
    expect(seededProf.json().aliases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ alias_type: 'unit', source_value: '1', canonical_value: 'GAS1' }),
        expect.objectContaining({ alias_type: 'unit', source_value: '2', canonical_value: 'GAS2' }),
      ]),
    );

    // 1. Create custom mapping profile + alias SVA -> Synthetic Vendor Alpha
    const profRes = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/profiles',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: {
        name: 'Default Plant Profile',
        description: 'Synthetic test profile',
        is_default: true,
        aliases: [
          { alias_type: 'party', source_value: 'SVA', canonical_value: 'Synthetic Vendor Alpha' },
        ],
      },
    });
    expect(profRes.statusCode).toBe(201);
    expect(profRes.json().aliases_upserted).toBe(1);

    const listProf = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/profiles',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-project-id': seed.projectId,
      },
    });
    expect(listProf.statusCode).toBe(200);
    expect(listProf.json().profiles).toHaveLength(2);
    expect(listProf.json().aliases).toHaveLength(3);

    // 2. Stage workbook with errors via multipart/form-data as supervisor
    const wb1 = await createSyntheticApiWorkbook({ includeErrors: true });
    const boundary = '----SamaanTestBoundary12345';
    const mpBody = buildMultipartBody(boundary, 'neka-synthetic-v1.xlsx', wb1);

    const stageRes = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage',
      headers: {
        cookie: supervisorSession.cookieHeader,
        'x-csrf-token': supervisorSession.csrfToken,
        'x-project-id': seed.projectId,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: mpBody,
    });
    expect(stageRes.statusCode).toBe(201);
    const staged = stageRes.json();
    const batchId = staged.batch.id as string;
    expect(staged.batch.status).toBe('staged');
    expect(staged.summary.total_rows).toBe(1 + 1 + 4 + 1);
    expect(staged.summary.error_count).toBe(1); // impossible date (over-issuance is non-blocking warning)

    // 3. Supervisor CANNOT commit -> 403
    const supCommit = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${batchId}/commit`,
      headers: {
        cookie: supervisorSession.cookieHeader,
        'x-csrf-token': supervisorSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(supCommit.statusCode).toBe(403);

    // 4. Owner commit blocked while unresolved errors remain -> 409
    const blockedCommit = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${batchId}/commit`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(blockedCommit.statusCode).toBe(409);
    expect(blockedCommit.json().error.code).toBe('UNRESOLVED_IMPORT_ERRORS');

    // 5. Inspect rows & resolve issues
    const rowsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/imports/batches/${batchId}/rows?page_size=50`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-project-id': seed.projectId,
      },
    });
    expect(rowsRes.statusCode).toBe(200);
    const stagedRows = rowsRes.json().rows as Array<{
      id: string;
      sheet_type: string;
      issues: Array<{ id: string; rule_code: string; severity: string }>;
    }>;

    const allIssues = stagedRows.flatMap((r) => r.issues);
    const badDateIssue = allIssues.find((i) => i.rule_code === 'IMPOSSIBLE_DATE');
    const exceedsIssue = allIssues.find((i) => i.rule_code === 'DELIVERED_EXCEEDS_RECEIVED');
    const swapIssue = allIssues.find((i) => i.rule_code === 'SWAPPED_PLATE_WAYBILL');
    expect(badDateIssue).toBeTruthy();
    expect(exceedsIssue).toBeTruthy();
    expect(swapIssue).toBeTruthy();

    // Override bad date with valid Jalali date
    const fixDate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/imports/batches/${batchId}/issues/${badDateIssue?.id}`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { action: 'override', override_value: '1403/10/21', note: 'Fixed month typo' },
    });
    expect(fixDate.statusCode).toBe(200);
    expect(fixDate.json().row_status).toBe('valid');

    // Skip the delivered > received row
    const skipRow = await app.inject({
      method: 'PATCH',
      url: `/api/v1/imports/batches/${batchId}/issues/${exceedsIssue?.id}`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { action: 'skip', note: 'Pending contractor reconciliation' },
    });
    expect(skipRow.statusCode).toBe(200);
    expect(skipRow.json().row_status).toBe('skipped');

    // Accept swapped plate/waybill -> 1-click swap applied!
    const acceptSwap = await app.inject({
      method: 'PATCH',
      url: `/api/v1/imports/batches/${batchId}/issues/${swapIssue?.id}`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { action: 'accept' },
    });
    expect(acceptSwap.statusCode).toBe(200);

    // 6. Commit batch
    const commitRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${batchId}/commit`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(commitRes.statusCode).toBe(200);
    const commitBody = commitRes.json();
    expect(commitBody.already_committed).toBe(false);
    expect(commitBody.counts_by_sheet.in_transit.inserted).toBe(1);
    expect(commitBody.counts_by_sheet.general.inserted).toBe(1);
    expect(commitBody.counts_by_sheet.detail.inserted).toBe(3); // 4th was skipped
    expect(commitBody.counts_by_sheet.detail.skipped).toBe(1);
    expect(commitBody.counts_by_sheet.freight_liquidity.inserted).toBe(1);
    expect(commitBody.legacy_mivs_created).toBe(5); // 4 issues + 1 return
    expect(commitBody.stock_moves_created).toBe(6); // 4 (lot 1) + 1 (lot 2) + 1 (lot 3)

    // Verify swapped plate/waybill persisted cleanly
    const [transit] = await db.orm
      .select()
      .from(inTransitRecords)
      .where(eq(inTransitRecords.projectId, seed.projectId));
    expect(transit?.waybillNo).toBe('WB-9000101');
    expect(transit?.vehiclePlate).toBe('12 ع 345 - ایران 62');
    expect(transit?.supplierName).toBe('Synthetic Vendor Alpha');

    // Verify 4 legacy MIV issue entries flagged is_legacy_aggregated = true
    const mivRows = await db.orm
      .select()
      .from(stockLotLegacyMivs)
      .where(eq(stockLotLegacyMivs.projectId, seed.projectId));
    expect(mivRows.filter((m) => m.entryType === 'issue')).toHaveLength(4);
    expect(mivRows.filter((m) => m.entryType === 'issue').every((m) => m.isLegacyAggregated)).toBe(
      true,
    );

    // Verify immutable audit_log entry written
    const auditRows = await db.orm
      .select()
      .from(auditLog)
      .where(eq(auditLog.projectId, seed.projectId));
    expect(
      auditRows.some((a) => a.action === 'legacy_import_committed' && a.entityId === batchId),
    ).toBe(true);

    // 7. Re-calling commit on SAME batch -> idempotent no-op!
    const movesBefore = (await db.orm.select().from(stockMoves)).length;
    const recomRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${batchId}/commit`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(recomRes.statusCode).toBe(200);
    expect(recomRes.json().already_committed).toBe(true);
    expect((await db.orm.select().from(stockMoves)).length).toBe(movesBefore);

    // 8. Incremental upsert: re-import clean base workbook (base64 JSON) + 2 new Detail rows
    const wb2 = await createSyntheticApiWorkbook({
      includeErrors: false,
      addExtraTwoDetailRows: true,
    });
    const stage2 = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: {
        filename: 'neka-synthetic-v2.xlsx',
        content_base64: wb2.toString('base64'),
      },
    });
    expect(stage2.statusCode).toBe(201);
    const batch2Id = stage2.json().batch.id as string;

    const commit2 = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${batch2Id}/commit`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(commit2.statusCode).toBe(200);
    const c2 = commit2.json();
    // Base 2 detail rows MUST be unchanged; ONLY the 2 new rows inserted!
    expect(c2.counts_by_sheet.detail.inserted).toBe(2);
    expect(c2.counts_by_sheet.detail.unchanged).toBe(2);
    expect(c2.counts_by_sheet.detail.updated).toBe(0);
    expect(c2.counts_by_sheet.general.unchanged).toBe(1);
    expect(c2.counts_by_sheet.freight_liquidity.unchanged).toBe(1);
    // Total stock_lots = 3 (batch 1) + 2 (batch 2) = 5 (zero duplicates!)
    expect(
      (await db.orm.select().from(stockLots).where(eq(stockLots.projectId, seed.projectId))).length,
    ).toBe(5);
    expect(
      (
        await db.orm
          .select()
          .from(generalArrivals)
          .where(eq(generalArrivals.projectId, seed.projectId))
      ).length,
    ).toBe(1);
    expect(
      (
        await db.orm
          .select()
          .from(freightLiquidityRecords)
          .where(eq(freightLiquidityRecords.projectId, seed.projectId))
      ).length,
    ).toBe(1);
    // Only 2 new stock_moves appended (one per new lot)
    expect(c2.stock_moves_created).toBe(2);
    expect((await db.orm.select().from(stockMoves)).length).toBe(movesBefore + 2);
  });

  it('enforces RBAC Option 2 financial redaction in /records and /exports and passes round-trip verification', async () => {
    // Owner & Supervisor see raw freight & liquidity IRR amounts
    for (const sess of [ownerSession, supervisorSession]) {
      const liqRes = await app.inject({
        method: 'GET',
        url: '/api/v1/imports/records?sheet=freight_liquidity',
        headers: { cookie: sess.cookieHeader, 'x-project-id': seed.projectId },
      });
      expect(liqRes.statusCode).toBe(200);
      expect(liqRes.json().financials_redacted).toBe(false);
      expect(liqRes.json().records[0].total_amount_irr).toBe('100000000');

      const trRes = await app.inject({
        method: 'GET',
        url: '/api/v1/imports/records?sheet=in_transit',
        headers: { cookie: sess.cookieHeader, 'x-project-id': seed.projectId },
      });
      expect(trRes.statusCode).toBe(200);
      expect(trRes.json().records[0].freight_amount_irr).toBe('88000000');
    }

    // Storekeeper & Viewer get NULL for all monetary amounts in /records
    for (const sess of [storekeeperSession, viewerSession]) {
      const liqRes = await app.inject({
        method: 'GET',
        url: '/api/v1/imports/records?sheet=freight_liquidity',
        headers: { cookie: sess.cookieHeader, 'x-project-id': seed.projectId },
      });
      expect(liqRes.statusCode).toBe(200);
      expect(liqRes.json().financials_redacted).toBe(true);
      expect(liqRes.json().records[0].freight_amount_irr).toBeNull();
      expect(liqRes.json().records[0].unloading_amount_irr).toBeNull();
      expect(liqRes.json().records[0].total_amount_irr).toBeNull();
      expect(liqRes.json().records[0].remarks).toBeNull();

      const trRes = await app.inject({
        method: 'GET',
        url: '/api/v1/imports/records?sheet=in_transit',
        headers: { cookie: sess.cookieHeader, 'x-project-id': seed.projectId },
      });
      expect(trRes.statusCode).toBe(200);
      expect(trRes.json().records[0].freight_amount_irr).toBeNull();
    }

    // Detail records include derived append-only ledger balances & split MIVs
    const detailRes = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/records?sheet=detail&search=10SYN10AA001',
      headers: { cookie: storekeeperSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(detailRes.statusCode).toBe(200);
    const lot = detailRes.json().records[0];
    expect(lot.storage_class).toBe('C');
    expect(lot.custom_fields['فیلد سفارشی']).toBe('EXTRA-NK-1');
    expect(
      lot.legacy_mivs.filter((m: { entry_type: string }) => m.entry_type === 'issue'),
    ).toHaveLength(4);
    expect(lot.ledger_balances).toMatchObject({
      org_good: '1.000',
      org_quarantine: '1.000',
      contractor_good: '3.000',
      site_installed_good: '5.000',
      total: '10.000',
    });

    // Viewer cannot export workbook -> 403
    const viewerExport = await app.inject({
      method: 'GET',
      url: '/api/v1/exports/legacy-workbook',
      headers: { cookie: viewerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(viewerExport.statusCode).toBe(403);

    // Storekeeper CAN export, even attempting ?include_financials=true is strictly redacted server-side!
    const storeExport = await app.inject({
      method: 'GET',
      url: '/api/v1/exports/legacy-workbook?include_financials=true',
      headers: { cookie: storekeeperSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(storeExport.statusCode).toBe(200);
    expect(storeExport.headers['x-samaan-financials-included']).toBe('false');
    const storeWb = new ExcelJS.Workbook();
    await storeWb.xlsx.load(storeExport.rawPayload as unknown as ArrayBuffer);
    expect(storeWb.getWorksheet('در راه')?.getRow(3).getCell(20).value).toBeNull();
    expect(storeWb.getWorksheet('نقدینگی حمل')?.getRow(2).getCell(4).value).toBeNull();
    expect(storeWb.getWorksheet('نقدینگی حمل')?.getRow(2).getCell(6).value).toBeNull();
    expect(storeWb.getWorksheet('نقدینگی حمل')?.getRow(2).getCell(8).value).toBeNull();

    // Owner full export -> round-trip verification via ExcelJS & streaming parser
    const ownerExport = await app.inject({
      method: 'GET',
      url: '/api/v1/exports/legacy-workbook',
      headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(ownerExport.statusCode).toBe(200);
    expect(ownerExport.headers['x-samaan-financials-included']).toBe('true');
    expect(String(ownerExport.headers['content-disposition'])).toContain('SAMAAN-NK-legacy-');

    const ownerWb = new ExcelJS.Workbook();
    await ownerWb.xlsx.load(ownerExport.rawPayload as unknown as ArrayBuffer);
    expect(ownerWb.worksheets.map((w) => w.name)).toEqual([
      LEGACY_SHEET_NAMES.in_transit,
      LEGACY_SHEET_NAMES.general,
      LEGACY_SHEET_NAMES.detail,
      LEGACY_SHEET_NAMES.freight_liquidity,
    ]);
    for (const ws of ownerWb.worksheets) {
      expect(ws.views[0]?.rightToLeft).toBe(true);
    }
    expect(ownerWb.getWorksheet('در راه')?.getRow(3).getCell(2).value).toBe('در راه');
    expect(ownerWb.getWorksheet('دیتیل')?.getRow(1).cellCount).toBe(52);
    expect(typeof ownerWb.getWorksheet('دیتیل')?.getRow(3).getCell(13).value).toBe('number');
    expect(ownerWb.getWorksheet('دیتیل')?.getRow(3).getCell(13).numFmt).toBe('#,##0');
    expect(ownerWb.getWorksheet('دیتیل')?.getRow(3).getCell(35).value).toBe(2); // org_good=1 + org_quarantine=1
    expect(ownerWb.getWorksheet('دیتیل')?.getRow(3).getCell(39).value).toBe(3); // contractor_good=3
    expect(ownerWb.getWorksheet('نقدینگی حمل')?.getRow(2).getCell(6).value).toBe(100_000_000);

    const roundTripped = await parseLegacyWorkbook(ownerExport.rawPayload);
    expect(roundTripped.summary.error_count).toBe(0);
    expect(roundTripped.rows.filter((r) => r.sheet_type === 'in_transit')).toHaveLength(1);
    expect(roundTripped.rows.filter((r) => r.sheet_type === 'general')).toHaveLength(1);
    expect(roundTripped.rows.filter((r) => r.sheet_type === 'detail')).toHaveLength(5);
    expect(roundTripped.rows.filter((r) => r.sheet_type === 'freight_liquidity')).toHaveLength(1);

    // Per-project override grants storekeeper liquidity.view cleanly
    await db.orm
      .update(projects)
      .set({ settings: { permission_overrides: { storekeeper: { 'liquidity.view': true } } } })
      .where(eq(projects.id, seed.projectId));

    const overrideRes = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/records?sheet=freight_liquidity',
      headers: { cookie: storekeeperSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(overrideRes.statusCode).toBe(200);
    expect(overrideRes.json().financials_redacted).toBe(false);
    expect(overrideRes.json().records[0].total_amount_irr).toBe('100000000');

    // Reset override for subsequent tests
    await db.orm.update(projects).set({ settings: {} }).where(eq(projects.id, seed.projectId));
  });

  it('supports multi-file staging (4 separate sheets), stage-synthetic, general financial custom_fields redaction, and PDF auto-matcher', async () => {
    // 1. Multi-file base64 JSON upload (4 separate single-sheet workbooks into 1 unified batch)
    const makeSingleSheet = async (name: string, headers: string[], row: unknown[]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(name);
      ws.addRow(headers);
      ws.addRow(row);
      return Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
    };

    const mfRes = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: {
        files: [
          {
            filename: 'sheet-transit.xlsx',
            content_base64: await makeSingleSheet(
              'در راه',
              ['شماره پکینگ لیست', 'شماره نگله', 'شرح کالا', 'مبلغ'],
              ['MF-PL-01', 'PKG-M1', 'MultiFile Valve', 15_000_000],
            ),
          },
          {
            filename: 'sheet-general.xlsx',
            content_base64: await makeSingleSheet(
              'جنرال',
              ['شماره صورتجلسه ورود', 'شماره پکینگ لیست', 'مبلغ کرایه حمل'],
              ['AN-MF-01', 'MF-PL-01', 15_000_000],
            ),
          },
          {
            filename: 'sheet-detail.xlsx',
            content_base64: await makeSingleSheet(
              'دیتیل',
              ['شماره محموله', 'شماره نگله', 'شرح', 'واحد شمارش', 'مقدار پکینگ'],
              ['MF-PL-01', 'PKG-M1', 'MultiFile Gasket', 'PCs', 4],
            ),
          },
          {
            filename: 'sheet-liq.xlsx',
            content_base64: await makeSingleSheet(
              'نقدینگی حمل ',
              [
                'شماره درخواست',
                'تاریخ درحواست',
                'شماره محموله',
                'مبلغ حمل',
                'مبلغ تخلیه',
                'جمع کل',
              ],
              ['LIQ-SYN-099', '03.11.15', 'MF-PL-01', 12_000_000, 3_000_000, 15_000_000],
            ),
          },
        ],
      },
    });
    expect(mfRes.statusCode).toBe(201);
    const mfBody = mfRes.json();
    expect(mfBody.summary.sheets).toHaveLength(4);
    expect(mfBody.summary.total_rows).toBe(4);
    expect(mfBody.batch.filename).toContain('4 files:');

    // 2. 1-click stage-synthetic + commit
    const synStage = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage-synthetic',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: {},
    });
    expect(synStage.statusCode).toBe(201);
    const synBatchId = synStage.json().batch.id as string;
    expect(synStage.json().summary.sheets).toHaveLength(4);
    expect(synStage.json().summary.error_count).toBe(0);

    const synCommit = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${synBatchId}/commit`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(synCommit.statusCode).toBe(200);

    // 3. Verify general financial custom_field (`مبلغ کرایه حمل`) is redacted for storekeeper
    const genStore = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/records?sheet=general&search=MAP-NK-003',
      headers: { cookie: storekeeperSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(genStore.statusCode).toBe(200);
    expect(genStore.json().records[0].custom_fields['مبلغ کرایه حمل']).toBeNull();

    const genOwner = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/records?sheet=general&search=MAP-NK-003',
      headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(genOwner.statusCode).toBe(200);
    expect(genOwner.json().records[0].custom_fields['مبلغ کرایه حمل']).toBe('88000000');

    // Also verify redacted export hides general col X (24)
    const redExport = await app.inject({
      method: 'GET',
      url: '/api/v1/exports/legacy-workbook',
      headers: { cookie: storekeeperSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    const redWb = new ExcelJS.Workbook();
    await redWb.xlsx.load(redExport.rawPayload as unknown as ArrayBuffer);
    const redGenWs = redWb.getWorksheet('جنرال');
    for (let r = 3; r <= (redGenWs?.rowCount ?? 0); r += 1) {
      expect(redGenWs?.getRow(r).getCell(24).value).toBeNull();
    }

    // 4. Bulk PDF Auto-Matcher match + save + list
    const matchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/pdf-links/match',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: {
        files: [
          { filename: 'MAP-NK-003.pdf', file_size_bytes: 120_000 },
          { filename: 'PS-NK-024.pdf', file_size_bytes: 240_000 },
          { filename: 'NK-NNC-0001-1.pdf', file_size_bytes: 95_000 },
          { filename: 'NNE-SMR-0005.pdf', file_size_bytes: 80_000 },
          { filename: 'UNKNOWN-DOC-XYZ.pdf', file_size_bytes: 50_000 },
        ],
      },
    });
    expect(matchRes.statusCode).toBe(200);
    const candidates = matchRes.json().candidates as Array<{
      filename: string;
      matched_doc_type: string;
      confidence: number;
      status: string;
    }>;
    expect(candidates.find((c) => c.filename === 'MAP-NK-003.pdf')?.matched_doc_type).toBe('an');
    expect(candidates.find((c) => c.filename === 'PS-NK-024.pdf')?.matched_doc_type).toBe('opi');
    expect(candidates.find((c) => c.filename === 'NK-NNC-0001-1.pdf')?.matched_doc_type).toBe(
      'miv',
    );
    expect(candidates.find((c) => c.filename === 'NNE-SMR-0005.pdf')?.matched_doc_type).toBe('smr');
    expect(candidates.find((c) => c.filename === 'UNKNOWN-DOC-XYZ.pdf')?.status).toBe('unmatched');

    const saveRes = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/pdf-links',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { links: candidates.filter((c) => c.status === 'matched') },
    });
    expect(saveRes.statusCode).toBe(201);
    expect(saveRes.json().saved_count).toBe(4);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/pdf-links',
      headers: { cookie: storekeeperSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().links).toHaveLength(4);

    // 5. Delete a linked PDF attachment & verify 404 on unknown UUID
    const firstLinkId = listRes.json().links[0]?.id as string;
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/imports/pdf-links/${firstLinkId}`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().deleted_id).toBe(firstLinkId);
    expect(delRes.json().links).toHaveLength(3);

    const delMissing = await app.inject({
      method: 'DELETE',
      url: `/api/v1/imports/pdf-links/${uuidv7()}`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(delMissing.statusCode).toBe(404);
  });

  it('preserves multi-value dates across parse/DB/records/export, classifies replacement vs full-row duplicates, filters by issueCode/search, and bulk-resolves atomically', async () => {
    const wb = new ExcelJS.Workbook();

    const wsT = wb.addWorksheet('در راه');
    wsT.addRow([
      'ردیف',
      'شماره مجوز ترخیص',
      'تاریخ مجوز ترخیص',
      'تأمین‌کننده',
      'مبدأ ارسال',
      'شماره پکینگ لیست',
      'شماره نگله',
      'شرح کالا',
      'سیستم',
      'ساب سیستم',
      'واحد',
      'شرکت حمل',
      'شماره بارنامه',
      'شماره پلاک',
      'کرایه حمل (ریال)',
      'وضعیت',
    ]);
    wsT.addRow([
      1,
      'RN-API-SWAP',
      '03.04.05',
      'SVA',
      'شهرک نمونه',
      'MPD-API-001',
      'P-01',
      'Bypass Valve',
      'Lube Oil',
      'Cooling',
      '2',
      'حمل نمونه',
      '14 ب 228 - ایران 62',
      'WB-880011',
      45_000_000,
      'In Transit',
    ]);

    const wsG = wb.addWorksheet('جنرال');
    wsG.addRow(['تاریخ ورود', 'شماره پکینگ لیست', 'شماره نگله', 'شماره صورتجلسه ورود', 'ملاحظات']);
    wsG.addRow(['02.06.08 02.06.09', 'PL-API-MULTI', '1', 'AN-API-M1', 'پارت اول']);
    wsG.addRow(['02.06.10', 'PL-API-MULTI', '2', 'AN-API-M2', 'پارت دوم']);

    const wsD = wb.addWorksheet('دیتیل');
    wsD.addRow([
      'واحد',
      'تاریخ ورود',
      'شماره محموله',
      'شماره نگله',
      'شماره آیتم',
      'شرح',
      'مقدار پکینگ',
      'مقدار واقعی',
      'واحد شمارش',
    ]);
    // Baseline row with stacked multi-date
    wsD.addRow([
      'GAS2',
      '02.06.08\n02.06.09',
      'PK-API-REP',
      'P1',
      '1',
      'Control Gasket',
      10,
      10,
      'PCS',
    ]);
    // Replacement row sharing key with replacement marker in description
    wsD.addRow([
      'GAS2',
      '02.08.01',
      'PK-API-REP',
      'P1',
      '1',
      'Control Gasket - جایگزین کسری',
      2,
      2,
      'PCS',
    ]);
    // Exact full-row duplicates across all columns -> 1 warning
    wsD.addRow(['GAS1', '02.07.01', 'PK-API-DUP', 'P2', '1', 'Pressure Transmitter', 3, 3, 'PCS']);
    wsD.addRow(['GAS1', '02.07.01', 'PK-API-DUP', 'P2', '1', 'Pressure Transmitter', 3, 3, 'PCS']);
    // Blocking error row (impossible Jalali month 13) -> will be bulk-skipped
    wsD.addRow(['GAS1', '03.13.05', 'PK-API-ERR', 'P3', '1', 'Faulty Sensor', 1, 1, 'PCS']);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const boundary = '----SamaanMultiDateBoundary';
    const mpBody = buildMultipartBody(boundary, 'neka-multidate-synthetic.xlsx', buf);

    const stageRes = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: mpBody,
    });
    expect(stageRes.statusCode).toBe(201);
    const stagedBatchId = stageRes.json().batch.id as string;
    expect(stageRes.json().summary.error_count).toBe(1);

    // Filter rows by issueCode & normalized search
    const repRowsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/imports/batches/${stagedBatchId}/rows?issueCode=REPLACEMENT_ROW_DETECTED&page_size=20`,
      headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(repRowsRes.statusCode).toBe(200);
    expect(repRowsRes.json().rows).toHaveLength(1);
    expect(repRowsRes.json().rows[0].normalized_json.description_en).toContain('جایگزین');
    expect(repRowsRes.json().matching_open_warnings).toBe(0);
    expect(repRowsRes.json().matching_open_errors).toBe(0);
    expect(
      (repRowsRes.json().issue_codes as Array<{ rule_code: string }>).some(
        (c) => c.rule_code === 'MULTI_DATE_PRESERVED',
      ),
    ).toBe(true);

    const searchRowsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/imports/batches/${stagedBatchId}/rows?search=${encodeURIComponent('جایگزین')}&page_size=20`,
      headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(searchRowsRes.statusCode).toBe(200);
    expect(searchRowsRes.json().rows).toHaveLength(1);
    expect(searchRowsRes.json().matching_open_warnings).toBe(2);
    expect(searchRowsRes.json().matching_open_errors).toBe(1);

    // Bulk resolve security & validation checks
    const noCsrfRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${stagedBatchId}/issues/bulk-resolve`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-project-id': seed.projectId,
      },
      payload: { action: 'accept', severity: 'warning' },
    });
    expect(noCsrfRes.statusCode).toBe(403);

    const crossTenantRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${stagedBatchId}/issues/bulk-resolve`,
      headers: {
        cookie: storekeeperSession.cookieHeader,
        'x-csrf-token': storekeeperSession.csrfToken,
        'x-project-id': secondProjectId,
      },
      payload: { action: 'accept', severity: 'warning' },
    });
    expect(crossTenantRes.statusCode).toBe(403);

    const badAcceptErrorsRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${stagedBatchId}/issues/bulk-resolve`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { action: 'accept', severity: 'error' },
    });
    expect(badAcceptErrorsRes.statusCode).toBe(400);
    expect(badAcceptErrorsRes.json().error.code).toBe('CANNOT_BULK_ACCEPT_ERRORS');

    // Accept all open warnings (including auto-swap of SWAPPED_PLATE_WAYBILL & EXACT_FULL_ROW_DUPLICATE)
    const acceptWarnRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${stagedBatchId}/issues/bulk-resolve`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { action: 'accept', severity: 'warning' },
    });
    expect(acceptWarnRes.statusCode).toBe(200);
    expect(acceptWarnRes.json().resolved_count).toBeGreaterThanOrEqual(2);
    expect(acceptWarnRes.json().batch.warning_count).toBe(0);

    // Skip open error rows
    const skipErrRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${stagedBatchId}/issues/bulk-resolve`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { action: 'skip', severity: 'error' },
    });
    expect(skipErrRes.statusCode).toBe(200);
    expect(skipErrRes.json().resolved_count).toBe(1);
    expect(skipErrRes.json().batch.error_count).toBe(0);
    expect(skipErrRes.json().batch.status).toBe('reviewed');

    const auditEntries = await db.orm
      .select()
      .from(auditLog)
      .where(eq(auditLog.projectId, seed.projectId));
    expect(
      auditEntries.some(
        (a) => a.action === 'legacy_import_issues_bulk_resolved' && a.entityId === stagedBatchId,
      ),
    ).toBe(true);

    // Transactional commit preserves BOTH baseline multi-date lot AND replacement lot separately
    const commitRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${stagedBatchId}/commit`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(commitRes.statusCode).toBe(200);
    expect(commitRes.json().status).toBe('committed');

    const repLots = (
      await db.orm.select().from(stockLots).where(eq(stockLots.projectId, seed.projectId))
    ).filter((lot) => lot.packingListNo === 'PK-API-REP');
    expect(repLots).toHaveLength(2);
    expect(new Set(repLots.map((l) => l.legacyRowHash)).size).toBe(2);

    // Records endpoint returns _multi_dates for baseline row
    const recRes = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/records?sheet=detail&search=PK-API-REP',
      headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(recRes.statusCode).toBe(200);
    const baselineRec = (
      recRes.json().records as Array<{
        packing_list_no?: string;
        custom_fields?: { _multi_dates?: { arrival_date?: Array<{ jalali: string }> } };
      }>
    ).find((r) => Boolean(r.custom_fields?._multi_dates?.arrival_date));
    expect(baselineRec?.custom_fields?._multi_dates?.arrival_date?.map((d) => d.jalali)).toEqual([
      '1402/06/08',
      '1402/06/09',
    ]);

    // Exported workbook preserves stacked \n multi-dates with wrapText
    const expRes = await app.inject({
      method: 'GET',
      url: '/api/v1/exports/legacy-workbook',
      headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(expRes.statusCode).toBe(200);
    const expWb = new ExcelJS.Workbook();
    await expWb.xlsx.load(expRes.rawPayload as unknown as ArrayBuffer);
    const expDetWs = expWb.getWorksheet('دیتیل');
    let foundStackedMultiDate = false;
    for (let r = 3; r <= (expDetWs?.rowCount ?? 0); r += 1) {
      const cell = expDetWs?.getRow(r).getCell(2);
      if (cell?.value === '1402/06/08\n1402/06/09') {
        expect(cell.alignment?.wrapText).toBe(true);
        foundStackedMultiDate = true;
        break;
      }
    }
    expect(foundStackedMultiDate).toBe(true);
  });

  it('paginates GET /records accurately across 30+ lots, scopes stock_moves strictly to current page lotIds, and enforces owner-only project-data reset', async () => {
    const wb = new ExcelJS.Workbook();
    const wsD = wb.addWorksheet('دیتیل');
    wsD.addRow([
      'ردیف',
      'واحد',
      'شماره محموله',
      'شماره نگله',
      'شماره آیتم',
      'شرح',
      'شماره تگ',
      'واحد شمارش',
      'مقدار پکینگ',
      'مقدار واقعی',
      'وضعیت OPI',
    ]);
    for (let i = 1; i <= 30; i += 1) {
      const code = String(i).padStart(2, '0');
      wsD.addRow([
        i,
        'GAS1',
        `PK-PAGE-${code}`,
        `SYN-PKG-${code}`,
        '1',
        `Synthetic Paginated Item ${code}`,
        `SYN-TAG-PG-${code}`,
        'PCS',
        4,
        4,
        'Closed',
      ]);
    }
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const stageRes = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { filename: 'neka-paginated-30.xlsx', content_base64: buf.toString('base64') },
    });
    expect(stageRes.statusCode).toBe(201);
    const pagedBatchId = stageRes.json().batch.id as string;

    const commitRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${pagedBatchId}/commit`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(commitRes.statusCode).toBe(200);
    expect(commitRes.json().counts_by_sheet.detail.inserted).toBe(30);

    // Observe stock_moves query results during paginated GET /records?sheet=detail&page=2&page_size=5
    const observedMoveLotIds = new Set<string>();
    const origSelect = db.orm.select.bind(db.orm);
    const patchedSelect = ((fields?: unknown) => {
      const builder = (origSelect as (arg?: unknown) => unknown)(fields) as {
        from: (tbl: unknown) => unknown;
      };
      const isMoveAggQuery = Boolean(
        fields && typeof fields === 'object' && 'lotId' in fields && 'qtyDelta' in fields,
      );
      if (isMoveAggQuery) {
        const origFrom = builder.from.bind(builder);
        builder.from = (tbl: unknown) => {
          const chained = origFrom(tbl) as {
            where: (cond: unknown) => {
              groupBy: (...cols: unknown[]) => Promise<Array<{ lotId: string }>>;
            };
          };
          const origWhere = chained.where.bind(chained);
          chained.where = (cond: unknown) => {
            const grouped = origWhere(cond);
            const origGroupBy = grouped.groupBy.bind(grouped);
            grouped.groupBy = async (...cols: unknown[]) => {
              const rows = await origGroupBy(...cols);
              for (const row of rows) {
                if (row?.lotId) observedMoveLotIds.add(row.lotId);
              }
              return rows;
            };
            return grouped;
          };
          return chained;
        };
      }
      return builder;
    }) as typeof db.orm.select;

    db.orm.select = patchedSelect;
    let pageRes: Awaited<ReturnType<typeof app.inject>>;
    try {
      pageRes = await app.inject({
        method: 'GET',
        url: '/api/v1/imports/records?sheet=detail&page=2&page_size=5',
        headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
      });
    } finally {
      db.orm.select = origSelect;
    }

    expect(pageRes.statusCode).toBe(200);
    const pageBody = pageRes.json();
    expect(pageBody.total).toBeGreaterThanOrEqual(30);
    expect(pageBody.records).toHaveLength(5);
    const pageIds = new Set((pageBody.records as Array<{ id: string }>).map((r) => r.id));
    expect(observedMoveLotIds.size).toBe(5);
    for (const lid of observedMoveLotIds) {
      expect(pageIds.has(lid)).toBe(true);
    }

    const searchPaged = await app.inject({
      method: 'GET',
      url: '/api/v1/imports/records?sheet=detail&search=PK-PAGE-&page=1&page_size=5',
      headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(searchPaged.statusCode).toBe(200);
    expect(searchPaged.json().total).toBe(30);
    expect(searchPaged.json().records).toHaveLength(5);

    // Seed an isolated record inside secondProjectId to prove tenant B stays untouched by project-data reset
    await db.orm.insert(inTransitRecords).values({
      id: uuidv7(),
      projectId: secondProjectId,
      sourceRowNo: 1,
      releaseNo: 'PB-KEEP-01',
      releaseNoNorm: 'PBKEEP01',
      legacyRowHash: 'b'.repeat(64),
    });

    // Owner-only reset guards: missing CSRF (403) + non-owner (403 OWNER_REQUIRED)
    const resetNoCsrf = await app.inject({
      method: 'DELETE',
      url: '/api/v1/imports/project-data',
      headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(resetNoCsrf.statusCode).toBe(403);

    const resetSupervisor = await app.inject({
      method: 'DELETE',
      url: '/api/v1/imports/project-data',
      headers: {
        cookie: supervisorSession.cookieHeader,
        'x-csrf-token': supervisorSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(resetSupervisor.statusCode).toBe(403);
    expect(resetSupervisor.json().error.code).toBe('OWNER_REQUIRED');

    const resetStorekeeper = await app.inject({
      method: 'DELETE',
      url: '/api/v1/imports/project-data',
      headers: {
        cookie: storekeeperSession.cookieHeader,
        'x-csrf-token': storekeeperSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(resetStorekeeper.statusCode).toBe(403);

    // Owner clears ONLY active project Phase 2 data
    const resetOk = await app.inject({
      method: 'DELETE',
      url: '/api/v1/imports/project-data',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(resetOk.statusCode).toBe(200);
    const resetBody = resetOk.json();
    expect(resetBody.cleared).toBe(true);
    expect(resetBody.project_id).toBe(seed.projectId);
    expect(resetBody.deleted_counts.batches).toBeGreaterThan(0);
    expect(resetBody.deleted_counts.detail).toBeGreaterThanOrEqual(30);
    expect(resetBody.deleted_counts.stock_moves).toBeGreaterThan(0);

    // Active project Phase 2 tables are empty
    expect(
      await db.orm
        .select({ id: importBatches.id })
        .from(importBatches)
        .where(eq(importBatches.projectId, seed.projectId)),
    ).toHaveLength(0);
    expect(
      await db.orm
        .select({ id: importStagingRows.id })
        .from(importStagingRows)
        .where(eq(importStagingRows.projectId, seed.projectId)),
    ).toHaveLength(0);
    expect(
      await db.orm
        .select({ id: importIssues.id })
        .from(importIssues)
        .where(eq(importIssues.projectId, seed.projectId)),
    ).toHaveLength(0);
    expect(
      await db.orm
        .select({ id: inTransitRecords.id })
        .from(inTransitRecords)
        .where(eq(inTransitRecords.projectId, seed.projectId)),
    ).toHaveLength(0);
    expect(
      await db.orm
        .select({ id: generalArrivals.id })
        .from(generalArrivals)
        .where(eq(generalArrivals.projectId, seed.projectId)),
    ).toHaveLength(0);
    expect(
      await db.orm
        .select({ id: stockLots.id })
        .from(stockLots)
        .where(eq(stockLots.projectId, seed.projectId)),
    ).toHaveLength(0);
    expect(
      await db.orm
        .select({ id: stockLotLegacyMivs.id })
        .from(stockLotLegacyMivs)
        .where(eq(stockLotLegacyMivs.projectId, seed.projectId)),
    ).toHaveLength(0);
    expect(
      await db.orm
        .select({ id: stockMoves.id })
        .from(stockMoves)
        .where(eq(stockMoves.projectId, seed.projectId)),
    ).toHaveLength(0);
    expect(
      await db.orm
        .select({ id: freightLiquidityRecords.id })
        .from(freightLiquidityRecords)
        .where(eq(freightLiquidityRecords.projectId, seed.projectId)),
    ).toHaveLength(0);
    expect(
      await db.orm
        .select({ id: legacyPdfAttachments.id })
        .from(legacyPdfAttachments)
        .where(eq(legacyPdfAttachments.projectId, seed.projectId)),
    ).toHaveLength(0);

    // Core tenancy, users, mapping profiles, aliases, audit_log, and tenant B data remain untouched
    expect((await db.orm.select({ id: users.id }).from(users)).length).toBeGreaterThan(0);
    expect(
      (await db.orm.select({ id: organizations.id }).from(organizations)).length,
    ).toBeGreaterThan(0);
    expect(
      await db.orm
        .select({ id: importMappingProfiles.id })
        .from(importMappingProfiles)
        .where(eq(importMappingProfiles.projectId, seed.projectId)),
    ).not.toHaveLength(0);
    expect(
      await db.orm
        .select({ id: entityAliases.id })
        .from(entityAliases)
        .where(eq(entityAliases.projectId, seed.projectId)),
    ).not.toHaveLength(0);
    expect(
      await db.orm
        .select({ id: inTransitRecords.id })
        .from(inTransitRecords)
        .where(eq(inTransitRecords.projectId, secondProjectId)),
    ).toHaveLength(1);

    const postAudit = await db.orm
      .select()
      .from(auditLog)
      .where(eq(auditLog.projectId, seed.projectId));
    expect(
      postAudit.some(
        (a) => a.action === 'legacy_import_project_data_cleared' && a.entityId === seed.projectId,
      ),
    ).toBe(true);
  });

  it('supports 3-layer /pdf-match (MER/REP/BMR/GCV & packets), multi-target /pdf-links save, and page 2 staging rows pagination', async () => {
    const wb = new ExcelJS.Workbook();
    const wsD = wb.addWorksheet('دیتیل');
    wsD.addRow([
      'شماره محموله',
      'شماره نگله',
      'شماره آیتم',
      'شرح',
      'شماره REP',
      'شماره OPI',
      'شماره MER',
      'شماره رسید GCV-Rahkaran',
      'شماره بالانس متریال',
      'مقدار پکینگ',
      'مقدار واقعی',
    ]);
    for (let i = 1; i <= 5; i += 1) {
      wsD.addRow([
        `SYN-P3-PL-${i}`,
        `PKG-${i}`,
        `00${i}`,
        `Synthetic Valve ${i}`,
        `SYN-REP-50${i}`,
        `SYN-OPI-50${i}`,
        `SYN-MER-50${i}`,
        `SYN-GCV-50${i}`,
        `SYN-BMR-50${i}`,
        4,
        4,
      ]);
    }

    const stageRes = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/stage',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: {
        filename: 'synthetic-3layer-pdf.xlsx',
        content_base64: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64'),
      },
    });
    expect(stageRes.statusCode).toBe(201);
    const batchId = stageRes.json().batch.id as string;

    // Verify paginated GET /batches/:batchId/rows?page=2&page_size=2
    const rowsPage2 = await app.inject({
      method: 'GET',
      url: `/api/v1/imports/batches/${batchId}/rows?page=2&page_size=2`,
      headers: { cookie: ownerSession.cookieHeader, 'x-project-id': seed.projectId },
    });
    expect(rowsPage2.statusCode).toBe(200);
    const p2Body = rowsPage2.json();
    expect(p2Body.total).toBe(5);
    expect(p2Body.rows).toHaveLength(2);
    expect(p2Body.rows[0].source_row_no).toBeGreaterThan(2);

    const commitRes = await app.inject({
      method: 'POST',
      url: `/api/v1/imports/batches/${batchId}/commit`,
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
    });
    expect(commitRes.statusCode).toBe(200);

    // 3-layer PDF match on alias route /api/v1/imports/pdf-match
    const matchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/pdf-match',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: {
        files: [
          {
            filename: 'SYN-MER-501.pdf',
            file_size_bytes: 95_000,
            extracted_text:
              'Form FQP02/12-04 Exception Report SYN-MER-501 & SYN-BMR-501 & SYN-GCV-501',
            has_text_layer: true,
            pages_scanned: 2,
          },
          {
            filename: 'SYN-REP-502.pdf',
            file_size_bytes: 210_000,
            has_text_layer: false,
            pages_scanned: 1,
          },
        ],
      },
    });
    expect(matchRes.statusCode).toBe(200);
    const candidates = matchRes.json().candidates as Array<{
      filename: string;
      matched_doc_type: string;
      matched_doc_no: string | null;
      match_source?: string;
      is_image_scan?: boolean;
      packet_index?: number;
      packet_total?: number;
    }>;

    const packet = candidates.filter((c) => c.filename === 'SYN-MER-501.pdf');
    expect(packet).toHaveLength(3);
    expect(packet.map((p) => p.matched_doc_type)).toEqual(
      expect.arrayContaining(['mer', 'bmr', 'gcv']),
    );
    expect(packet.every((p) => p.packet_total === 3)).toBe(true);

    const scanRep = candidates.find((c) => c.filename === 'SYN-REP-502.pdf');
    expect(scanRep?.matched_doc_type).toBe('rep');
    expect(scanRep?.is_image_scan).toBe(true);

    // Save multi-target packet links + idempotent re-save
    const save1 = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/pdf-links',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { links: candidates },
    });
    expect(save1.statusCode).toBe(201);
    expect(save1.json().saved_count).toBe(4);
    expect(save1.json().links).toHaveLength(4);

    const save2 = await app.inject({
      method: 'POST',
      url: '/api/v1/imports/pdf-links',
      headers: {
        cookie: ownerSession.cookieHeader,
        'x-csrf-token': ownerSession.csrfToken,
        'x-project-id': seed.projectId,
      },
      payload: { links: candidates },
    });
    expect(save2.statusCode).toBe(201);
    expect(save2.json().links).toHaveLength(4);
  });
});
