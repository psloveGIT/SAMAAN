import {
  CreateLocationInputSchema,
  CreatePartyInputSchema,
  CreateUnitInputSchema,
  CreateWarehouseInputSchema,
  canViewFinancials,
  FeatureFlagsSchema,
  getEffectivePermissions,
  type ModuleKey,
  mapnaToTuga,
  normalizeCode,
  ProjectPermissionOverridesSchema,
  resolveFeatureFlags,
  SwitchProjectInputSchema,
  tugaToMapna,
  UpdateLocationInputSchema,
  UpdatePartyInputSchema,
  UpdateUnitInputSchema,
  UpdateWarehouseInputSchema,
  UuidSchema,
  uuidv7,
} from '@samaan/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { extractRequestMeta, recordAuthAudit } from '../auth/audit.js';
import {
  getAuthContext,
  getProjectContext,
  type SecurityGuards,
  sendApiError,
} from '../auth/context.js';
import type { DbHandle } from '../db/client.js';
import {
  locations,
  organizations,
  parties,
  projects,
  sessions,
  units,
  warehouses,
} from '../db/schema.js';

export interface TenancyRoutesDeps {
  db: DbHandle;
  guards: SecurityGuards;
}

export function registerTenancyRoutes(app: FastifyInstance, deps: TenancyRoutesDeps): void {
  const { db, guards } = deps;

  async function buildContextPayload(
    userId: string,
    projectId: string,
    role: ReturnType<typeof getProjectContext>['role'],
    permissions: ReturnType<typeof getProjectContext>['permissions'],
    activeProjectIds: string[],
  ) {
    const [proj] = await db.orm
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
      .limit(1);

    if (!proj) {
      return null;
    }

    const [org] = await db.orm
      .select()
      .from(organizations)
      .where(eq(organizations.id, proj.organizationId))
      .limit(1);

    const [projectUnits, projectWarehouses, projectLocations, projectParties] = await Promise.all([
      db.orm
        .select()
        .from(units)
        .where(and(eq(units.projectId, projectId), isNull(units.deletedAt)))
        .orderBy(asc(units.sortOrder), asc(units.code)),
      db.orm
        .select()
        .from(warehouses)
        .where(and(eq(warehouses.projectId, projectId), isNull(warehouses.deletedAt)))
        .orderBy(asc(warehouses.code)),
      db.orm
        .select()
        .from(locations)
        .where(and(eq(locations.projectId, projectId), isNull(locations.deletedAt)))
        .orderBy(asc(locations.code)),
      db.orm
        .select()
        .from(parties)
        .where(and(eq(parties.projectId, projectId), isNull(parties.deletedAt)))
        .orderBy(asc(parties.shortCode)),
    ]);

    const accessibleProjects =
      activeProjectIds.length > 0
        ? await db.orm
            .select({
              id: projects.id,
              code: projects.code,
              name_fa: projects.nameFa,
              name_en: projects.nameEn,
              status: projects.status,
              organization_id: organizations.id,
              organization_code: organizations.code,
              organization_name_fa: organizations.nameFa,
              organization_name_en: organizations.nameEn,
            })
            .from(projects)
            .innerJoin(organizations, eq(projects.organizationId, organizations.id))
            .where(and(inArray(projects.id, activeProjectIds), isNull(projects.deletedAt)))
        : [];

    const resolvedFlags = resolveFeatureFlags(
      'standard',
      proj.featureFlags as Partial<Record<ModuleKey, boolean>>,
    );

    return {
      user_id: userId,
      organization: org
        ? {
            id: org.id,
            code: org.code,
            name_fa: org.nameFa,
            name_en: org.nameEn,
          }
        : null,
      project: {
        id: proj.id,
        organization_id: proj.organizationId,
        code: proj.code,
        name_fa: proj.nameFa,
        name_en: proj.nameEn,
        status: proj.status,
        registration_mode: proj.registrationMode,
        trusted_email_domains: proj.trustedEmailDomains,
        feature_flags: resolvedFlags,
        settings: proj.settings,
      },
      role,
      permissions,
      can_view_financials: canViewFinancials(role),
      units: projectUnits.map((u) => ({
        id: u.id,
        code: u.code,
        name_fa: u.nameFa,
        name_en: u.nameEn,
        sort_order: u.sortOrder,
      })),
      warehouses: projectWarehouses.map((w) => ({
        id: w.id,
        code: w.code,
        name_fa: w.nameFa,
        name_en: w.nameEn,
        type: w.type,
      })),
      locations: projectLocations.map((l) => ({
        id: l.id,
        warehouse_id: l.warehouseId,
        parent_id: l.parentId,
        code: l.code,
        level_label: l.levelLabel,
        storage_class_mapna: l.storageClassMapna,
        storage_class_tuga: l.storageClassTuga,
        capacity_notes: l.capacityNotes,
        active: l.active,
      })),
      parties: projectParties.map((p) => ({
        id: p.id,
        name_fa: p.nameFa,
        name_en: p.nameEn,
        short_code: p.shortCode,
        roles: p.roles,
      })),
      accessible_projects: accessibleProjects,
    };
  }

  // 1. Active tenancy context (validates x-project-id or active session project against memberships!)
  app.get(
    '/api/v1/tenancy/context',
    { preHandler: guards.requireProjectAccess() },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const accessibleIds = auth.memberships.map((m) => m.projectId);

      const payload = await buildContextPayload(
        auth.user.id,
        projCtx.project.id,
        projCtx.role,
        projCtx.permissions,
        accessibleIds,
      );

      if (!payload) {
        return sendApiError(reply, 404, 'PROJECT_NOT_FOUND', 'پروژه فعال یافت نشد.');
      }

      return reply.status(200).send(payload);
    },
  );

  // 2. Switch active session project (strictly verifies active membership!)
  app.post(
    '/api/v1/tenancy/switch-project',
    { preHandler: guards.requireAuth({ allowPending: false }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const parsed = SwitchProjectInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'شناسه پروژه نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const targetProjectId = parsed.data.project_id;
      const membership = auth.memberships.find((m) => m.projectId === targetProjectId);
      if (!membership) {
        await recordAuthAudit(db, {
          eventType: 'cross_tenant_denied',
          actorUserId: auth.user.id,
          projectId: targetProjectId,
          sessionId: auth.session.id,
          deviceId: auth.session.deviceId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          success: false,
          reason: 'switch_project_no_membership',
        });
        return sendApiError(
          reply,
          403,
          'CROSS_TENANT_ACCESS_DENIED',
          'شما عضویت فعال در پروژه انتخاب‌شده ندارید.',
        );
      }

      const [proj] = await db.orm
        .select()
        .from(projects)
        .where(and(eq(projects.id, targetProjectId), isNull(projects.deletedAt)))
        .limit(1);

      if (!proj) {
        return sendApiError(reply, 404, 'PROJECT_NOT_FOUND', 'پروژه مورد نظر یافت نشد.');
      }

      await db.orm
        .update(sessions)
        .set({ activeProjectId: targetProjectId })
        .where(eq(sessions.id, auth.session.id));

      await recordAuthAudit(db, {
        eventType: 'project_switched',
        actorUserId: auth.user.id,
        projectId: targetProjectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        metadata: {
          previous_project_id: auth.session.activeProjectId,
          next_project_id: targetProjectId,
        },
      });

      const role = membership.role as ReturnType<typeof getProjectContext>['role'];
      const rawOverrides = proj.settings.permission_overrides;
      const parsedOverrides =
        rawOverrides && typeof rawOverrides === 'object'
          ? ProjectPermissionOverridesSchema.safeParse(rawOverrides)
          : null;
      const overrides = parsedOverrides?.success ? parsedOverrides.data : undefined;
      const accessibleIds = auth.memberships.map((m) => m.projectId);
      const payload = await buildContextPayload(
        auth.user.id,
        targetProjectId,
        role,
        getEffectivePermissions(role, overrides),
        accessibleIds,
      );

      return reply.status(200).send({
        switched: true,
        active_project_id: targetProjectId,
        context: payload,
      });
    },
  );

  // 3. Tenant-isolated Sync Pull probe (enforces active user + project membership)
  app.get(
    '/api/v1/sync/pull',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const query = request.query as { since?: string };
      const since = Number.parseInt(query.since ?? '0', 10);

      return reply.status(200).send({
        project_id: projCtx.project.id,
        cursor:
          Number.isFinite(since) && since >= 0
            ? Math.max(since, projCtx.project.changeSeq)
            : projCtx.project.changeSeq,
        has_more: false,
        changes: [],
      });
    },
  );

  // 4. Project-scoped Units CRUD (dynamic units — GAS1, GAS2, STEAM1, STEAM2, STG, HRSG, Common, Substation...)
  app.get(
    '/api/v1/projects/:projectId/units',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const rows = await db.orm
        .select()
        .from(units)
        .where(and(eq(units.projectId, projCtx.project.id), isNull(units.deletedAt)))
        .orderBy(asc(units.sortOrder), asc(units.code));

      return reply.status(200).send({
        units: rows.map((u) => ({
          id: u.id,
          project_id: u.projectId,
          code: u.code,
          name_fa: u.nameFa,
          name_en: u.nameEn,
          sort_order: u.sortOrder,
        })),
      });
    },
  );

  app.post(
    '/api/v1/projects/:projectId/units',
    { preHandler: guards.requireProjectAccess({ permission: 'master_data.manage' }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreateUnitInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات واحد نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const cleanCode = parsed.data.code.trim().toUpperCase();
      const codeNorm = normalizeCode(cleanCode);
      const [existing] = await db.orm
        .select()
        .from(units)
        .where(and(eq(units.projectId, projCtx.project.id), eq(units.codeNorm, codeNorm)))
        .limit(1);

      if (existing && !existing.deletedAt) {
        return sendApiError(
          reply,
          409,
          'UNIT_CODE_EXISTS',
          `کد واحد «${cleanCode}» قبلاً در این پروژه ثبت شده است.`,
        );
      }

      const now = new Date();
      const [created] = existing
        ? await db.orm
            .update(units)
            .set({
              code: cleanCode,
              nameFa: parsed.data.name_fa.trim(),
              nameEn: parsed.data.name_en.trim() || cleanCode,
              sortOrder: parsed.data.sort_order,
              deletedAt: null,
              updatedAt: now,
              updatedBy: auth.user.id,
              version: existing.version + 1,
            })
            .where(eq(units.id, existing.id))
            .returning()
        : await db.orm
            .insert(units)
            .values({
              id: uuidv7(),
              projectId: projCtx.project.id,
              code: cleanCode,
              codeNorm,
              nameFa: parsed.data.name_fa.trim(),
              nameEn: parsed.data.name_en.trim() || cleanCode,
              sortOrder: parsed.data.sort_order,
              createdAt: now,
              createdBy: auth.user.id,
              updatedAt: now,
              updatedBy: auth.user.id,
            })
            .returning();

      return reply.status(201).send({ unit: created, reactivated: Boolean(existing) });
    },
  );

  app.patch(
    '/api/v1/projects/:projectId/units/:unitId',
    { preHandler: guards.requireProjectAccess({ permission: 'master_data.manage' }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const { unitId } = request.params as { unitId: string };
      if (!UuidSchema.safeParse(unitId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه واحد نامعتبر است.');
      }
      const parsed = UpdateUnitInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات ویرایش واحد نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [existing] = await db.orm
        .select()
        .from(units)
        .where(
          and(
            eq(units.id, unitId),
            eq(units.projectId, projCtx.project.id),
            isNull(units.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'UNIT_NOT_FOUND', 'واحد مورد نظر یافت نشد.');
      }

      const now = new Date();
      const [updated] = await db.orm
        .update(units)
        .set({
          code: parsed.data.code ?? existing.code,
          codeNorm: parsed.data.code ? normalizeCode(parsed.data.code) : existing.codeNorm,
          nameFa: parsed.data.name_fa ?? existing.nameFa,
          nameEn: parsed.data.name_en ?? existing.nameEn,
          sortOrder: parsed.data.sort_order ?? existing.sortOrder,
          updatedAt: now,
          updatedBy: auth.user.id,
          version: existing.version + 1,
        })
        .where(eq(units.id, existing.id))
        .returning();

      return reply.status(200).send({ unit: updated });
    },
  );

  // 5. Project-scoped Parties CRUD
  app.get(
    '/api/v1/projects/:projectId/parties',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const rows = await db.orm
        .select()
        .from(parties)
        .where(and(eq(parties.projectId, projCtx.project.id), isNull(parties.deletedAt)))
        .orderBy(asc(parties.shortCode));

      return reply.status(200).send({ parties: rows });
    },
  );

  app.post(
    '/api/v1/projects/:projectId/parties',
    { preHandler: guards.requireProjectAccess({ permission: 'master_data.manage' }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreatePartyInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات طرف حساب نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const shortCodeNorm = normalizeCode(parsed.data.short_code);
      const [dup] = await db.orm
        .select({ id: parties.id })
        .from(parties)
        .where(
          and(eq(parties.projectId, projCtx.project.id), eq(parties.shortCodeNorm, shortCodeNorm)),
        )
        .limit(1);

      if (dup) {
        return sendApiError(reply, 409, 'DUPLICATE_PARTY_CODE', 'کد اختصاری طرف حساب تکراری است.');
      }

      const now = new Date();
      const [created] = await db.orm
        .insert(parties)
        .values({
          id: uuidv7(),
          projectId: projCtx.project.id,
          nameFa: parsed.data.name_fa,
          nameEn: parsed.data.name_en,
          shortCode: parsed.data.short_code,
          shortCodeNorm,
          roles: parsed.data.roles,
          createdAt: now,
          createdBy: auth.user.id,
          updatedAt: now,
          updatedBy: auth.user.id,
        })
        .returning();

      return reply.status(201).send({ party: created });
    },
  );

  app.patch(
    '/api/v1/projects/:projectId/parties/:partyId',
    { preHandler: guards.requireProjectAccess({ permission: 'master_data.manage' }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const { partyId } = request.params as { partyId: string };
      if (!UuidSchema.safeParse(partyId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه طرف حساب نامعتبر است.');
      }
      const parsed = UpdatePartyInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات ویرایش طرف حساب نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [existing] = await db.orm
        .select()
        .from(parties)
        .where(
          and(
            eq(parties.id, partyId),
            eq(parties.projectId, projCtx.project.id),
            isNull(parties.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'PARTY_NOT_FOUND', 'طرف حساب یافت نشد.');
      }

      const now = new Date();
      const [updated] = await db.orm
        .update(parties)
        .set({
          nameFa: parsed.data.name_fa ?? existing.nameFa,
          nameEn: parsed.data.name_en ?? existing.nameEn,
          shortCode: parsed.data.short_code ?? existing.shortCode,
          shortCodeNorm: parsed.data.short_code
            ? normalizeCode(parsed.data.short_code)
            : existing.shortCodeNorm,
          roles: parsed.data.roles ?? existing.roles,
          updatedAt: now,
          updatedBy: auth.user.id,
          version: existing.version + 1,
        })
        .where(eq(parties.id, existing.id))
        .returning();

      return reply.status(200).send({ party: updated });
    },
  );

  // 6. Project-scoped Warehouses & Locations (with MAPNA <-> TUGA dual storage classes)
  app.get(
    '/api/v1/projects/:projectId/warehouses',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const rows = await db.orm
        .select()
        .from(warehouses)
        .where(and(eq(warehouses.projectId, projCtx.project.id), isNull(warehouses.deletedAt)))
        .orderBy(asc(warehouses.code));

      return reply.status(200).send({ warehouses: rows });
    },
  );

  app.post(
    '/api/v1/projects/:projectId/warehouses',
    { preHandler: guards.requireProjectAccess({ permission: 'master_data.manage' }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreateWarehouseInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات انبار نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const cleanCode = parsed.data.code.trim().toUpperCase();
      const codeNorm = normalizeCode(cleanCode);
      const [existing] = await db.orm
        .select()
        .from(warehouses)
        .where(and(eq(warehouses.projectId, projCtx.project.id), eq(warehouses.codeNorm, codeNorm)))
        .limit(1);

      if (existing && !existing.deletedAt) {
        return sendApiError(
          reply,
          409,
          'WAREHOUSE_CODE_EXISTS',
          `کد زون / انبار «${cleanCode}» قبلاً در این پروژه ثبت شده است.`,
        );
      }

      const now = new Date();
      const [created] = existing
        ? await db.orm
            .update(warehouses)
            .set({
              code: cleanCode,
              nameFa: parsed.data.name_fa.trim(),
              nameEn: parsed.data.name_en.trim() || cleanCode,
              type: parsed.data.type,
              deletedAt: null,
              updatedAt: now,
              updatedBy: auth.user.id,
              version: existing.version + 1,
            })
            .where(eq(warehouses.id, existing.id))
            .returning()
        : await db.orm
            .insert(warehouses)
            .values({
              id: uuidv7(),
              projectId: projCtx.project.id,
              code: cleanCode,
              codeNorm,
              nameFa: parsed.data.name_fa.trim(),
              nameEn: parsed.data.name_en.trim() || cleanCode,
              type: parsed.data.type,
              createdAt: now,
              createdBy: auth.user.id,
              updatedAt: now,
              updatedBy: auth.user.id,
            })
            .returning();

      return reply.status(201).send({ warehouse: created, reactivated: Boolean(existing) });
    },
  );

  app.patch(
    '/api/v1/projects/:projectId/warehouses/:warehouseId',
    { preHandler: guards.requireProjectAccess({ permission: 'master_data.manage' }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const { warehouseId } = request.params as { warehouseId: string };
      if (!UuidSchema.safeParse(warehouseId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه انبار نامعتبر است.');
      }
      const parsed = UpdateWarehouseInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات ویرایش انبار نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [existing] = await db.orm
        .select()
        .from(warehouses)
        .where(
          and(
            eq(warehouses.id, warehouseId),
            eq(warehouses.projectId, projCtx.project.id),
            isNull(warehouses.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'WAREHOUSE_NOT_FOUND', 'انبار یافت نشد.');
      }

      const now = new Date();
      const [updated] = await db.orm
        .update(warehouses)
        .set({
          code: parsed.data.code ?? existing.code,
          codeNorm: parsed.data.code ? normalizeCode(parsed.data.code) : existing.codeNorm,
          nameFa: parsed.data.name_fa ?? existing.nameFa,
          nameEn: parsed.data.name_en ?? existing.nameEn,
          type: parsed.data.type ?? existing.type,
          updatedAt: now,
          updatedBy: auth.user.id,
          version: existing.version + 1,
        })
        .where(eq(warehouses.id, existing.id))
        .returning();

      return reply.status(200).send({ warehouse: updated });
    },
  );

  app.get(
    '/api/v1/projects/:projectId/locations',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const rows = await db.orm
        .select()
        .from(locations)
        .where(and(eq(locations.projectId, projCtx.project.id), isNull(locations.deletedAt)))
        .orderBy(asc(locations.code));

      return reply.status(200).send({ locations: rows });
    },
  );

  app.post(
    '/api/v1/projects/:projectId/locations',
    { preHandler: guards.requireProjectAccess({ permission: 'master_data.manage' }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreateLocationInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات لوکیشن نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [wh] = await db.orm
        .select({ id: warehouses.id })
        .from(warehouses)
        .where(
          and(
            eq(warehouses.id, parsed.data.warehouse_id),
            eq(warehouses.projectId, projCtx.project.id),
            isNull(warehouses.deletedAt),
          ),
        )
        .limit(1);

      if (!wh) {
        return sendApiError(
          reply,
          404,
          'WAREHOUSE_NOT_FOUND',
          'انبار انتخاب‌شده در این پروژه یافت نشد.',
        );
      }

      const cleanCode = parsed.data.code.trim().toUpperCase();
      const codeNorm = normalizeCode(cleanCode);
      const [existing] = await db.orm
        .select()
        .from(locations)
        .where(and(eq(locations.projectId, projCtx.project.id), eq(locations.codeNorm, codeNorm)))
        .limit(1);

      if (existing && !existing.deletedAt) {
        return sendApiError(
          reply,
          409,
          'LOCATION_CODE_EXISTS',
          `کد لوکیشن «${cleanCode}» قبلاً در این پروژه ثبت شده است.`,
        );
      }

      const now = new Date();
      const [created] = existing
        ? await db.orm
            .update(locations)
            .set({
              warehouseId: parsed.data.warehouse_id,
              parentId: parsed.data.parent_id ?? null,
              code: cleanCode,
              levelLabel: parsed.data.level_label ?? null,
              storageClassMapna: parsed.data.storage_class_mapna,
              storageClassTuga: parsed.data.storage_class_tuga,
              capacityNotes: parsed.data.capacity_notes ?? null,
              active: parsed.data.active,
              deletedAt: null,
              updatedAt: now,
              updatedBy: auth.user.id,
              version: existing.version + 1,
            })
            .where(eq(locations.id, existing.id))
            .returning()
        : await db.orm
            .insert(locations)
            .values({
              id: uuidv7(),
              projectId: projCtx.project.id,
              warehouseId: parsed.data.warehouse_id,
              parentId: parsed.data.parent_id ?? null,
              code: cleanCode,
              codeNorm,
              levelLabel: parsed.data.level_label ?? null,
              storageClassMapna: parsed.data.storage_class_mapna,
              storageClassTuga: parsed.data.storage_class_tuga,
              capacityNotes: parsed.data.capacity_notes ?? null,
              active: parsed.data.active,
              createdAt: now,
              createdBy: auth.user.id,
              updatedAt: now,
              updatedBy: auth.user.id,
            })
            .returning();

      return reply.status(201).send({ location: created, reactivated: Boolean(existing) });
    },
  );

  app.patch(
    '/api/v1/projects/:projectId/locations/:locationId',
    { preHandler: guards.requireProjectAccess({ permission: 'master_data.manage' }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const { locationId } = request.params as { locationId: string };
      if (!UuidSchema.safeParse(locationId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه لوکیشن نامعتبر است.');
      }
      const parsed = UpdateLocationInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات ویرایش لوکیشن نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [existing] = await db.orm
        .select()
        .from(locations)
        .where(
          and(
            eq(locations.id, locationId),
            eq(locations.projectId, projCtx.project.id),
            isNull(locations.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'LOCATION_NOT_FOUND', 'لوکیشن یافت نشد.');
      }

      const nextMapna =
        parsed.data.storage_class_mapna ??
        (parsed.data.storage_class_tuga
          ? tugaToMapna(parsed.data.storage_class_tuga)
          : existing.storageClassMapna);
      const nextTuga =
        parsed.data.storage_class_tuga ??
        (parsed.data.storage_class_mapna
          ? mapnaToTuga(parsed.data.storage_class_mapna)
          : existing.storageClassTuga);

      const now = new Date();
      const [updated] = await db.orm
        .update(locations)
        .set({
          warehouseId: parsed.data.warehouse_id ?? existing.warehouseId,
          parentId: parsed.data.parent_id !== undefined ? parsed.data.parent_id : existing.parentId,
          code: parsed.data.code ?? existing.code,
          codeNorm: parsed.data.code ? normalizeCode(parsed.data.code) : existing.codeNorm,
          levelLabel:
            parsed.data.level_label !== undefined ? parsed.data.level_label : existing.levelLabel,
          storageClassMapna: nextMapna,
          storageClassTuga: nextTuga,
          capacityNotes:
            parsed.data.capacity_notes !== undefined
              ? parsed.data.capacity_notes
              : existing.capacityNotes,
          active: parsed.data.active ?? existing.active,
          updatedAt: now,
          updatedBy: auth.user.id,
          version: existing.version + 1,
        })
        .where(eq(locations.id, existing.id))
        .returning();

      return reply.status(200).send({ location: updated });
    },
  );

  // 7. Project Feature Flags (GET any project member; PATCH strictly Owner-only)
  app.get(
    '/api/v1/projects/:projectId/feature-flags',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      return reply.status(200).send({
        project_id: projCtx.project.id,
        feature_flags: resolveFeatureFlags(
          'standard',
          projCtx.project.featureFlags as Partial<Record<ModuleKey, boolean>>,
        ),
      });
    },
  );

  app.patch(
    '/api/v1/projects/:projectId/feature-flags',
    {
      preHandler: [
        guards.requireAuth({ allowPending: false }),
        guards.requireOwner(),
        guards.requireProjectAccess({ permission: 'project.admin', allowArchivedMutation: true }),
      ],
    },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = FeatureFlagsSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'پرچم‌های ماژول نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const merged = {
        ...projCtx.project.featureFlags,
        ...parsed.data,
      };
      const resolved = resolveFeatureFlags(
        'standard',
        merged as Partial<Record<ModuleKey, boolean>>,
      );
      const now = new Date();

      await db.orm
        .update(projects)
        .set({
          featureFlags: resolved,
          updatedAt: now,
          updatedBy: auth.user.id,
          version: projCtx.project.version + 1,
        })
        .where(eq(projects.id, projCtx.project.id));

      return reply.status(200).send({
        project_id: projCtx.project.id,
        feature_flags: resolved,
      });
    },
  );
}
