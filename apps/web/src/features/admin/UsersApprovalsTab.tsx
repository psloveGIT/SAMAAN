import { type Role, toLatinDigits, toPersianDigits } from '@samaan/shared';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Copy,
  KeyRound,
  Settings2,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppDrawer,
  AppFilterPills,
  AppModal,
  CodePill,
  DataTable,
  type DataTableColumn,
  FormField,
  GlassCard,
  StatusBadge,
  type StatusTone,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import { type AdminProjectDto, type AdminUserDto, ApiClientError } from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { getLocalizedUserName, useAuth } from '../auth/AuthProvider';

const ASSIGNABLE_ROLES: readonly Exclude<Role, 'owner'>[] = [
  'supply_manager',
  'supervisor',
  'specialist',
  'storekeeper',
  'worker',
  'viewer',
] as const;

const USER_STATUS_TONES: Record<string, StatusTone> = {
  active: 'success',
  pending_approval: 'pending',
  pending_verification: 'warning',
  rejected: 'danger',
  suspended: 'neutral',
};

export interface UsersApprovalsTabProps {
  onPendingCountChange: (count: number) => void;
}

export function UsersApprovalsTab({ onPendingCountChange }: UsersApprovalsTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { num, frac, mobile, effectiveDigits } = useFormat();
  const { refreshPendingUsersCount } = useAuth();
  const lang = prefs.language;

  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [projects, setProjects] = useState<AdminProjectDto[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Approve Modal state
  const [approveTarget, setApproveTarget] = useState<AdminUserDto | null>(null);
  const [approveProjectId, setApproveProjectId] = useState('');
  const [approveRole, setApproveRole] = useState<Exclude<Role, 'owner'>>('specialist');
  const [approveMaxSessionsInput, setApproveMaxSessionsInput] = useState('1');
  const [approveError, setApproveError] = useState<string | null>(null);

  // Reject Modal state
  const [rejectTarget, setRejectTarget] = useState<AdminUserDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);

  // Edit Drawer state
  const [editTarget, setEditTarget] = useState<AdminUserDto | null>(null);
  const [editMaxSessionsInput, setEditMaxSessionsInput] = useState('1');
  const [editProjectId, setEditProjectId] = useState('');
  const [editRole, setEditRole] = useState<Exclude<Role, 'owner'>>('storekeeper');
  const [issuedResetCode, setIssuedResetCode] = useState<string | null>(null);
  const [copiedReset, setCopiedReset] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [uRes, pRes] = await Promise.all([
      samaanApi.adminListUsers(),
      samaanApi.adminListProjects(),
    ]);
    setUsers(uRes.users);
    setProjects(pRes.projects);
    const pendingCount = uRes.users.filter((u) => u.status === 'pending_approval').length;
    onPendingCountChange(pendingCount);
    void refreshPendingUsersCount();
    if (pRes.projects[0]) {
      setApproveProjectId((prev) => prev || pRes.projects[0]?.id || '');
      setEditProjectId((prev) => prev || pRes.projects[0]?.id || '');
    }
  }, [onPendingCountChange, refreshPendingUsersCount]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const pendingCount = useMemo(
    () => users.filter((u) => u.status === 'pending_approval').length,
    [users],
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.full_name_fa.toLowerCase().includes(q) ||
        (u.full_name_en ?? '').toLowerCase().includes(q) ||
        u.mobile.includes(q) ||
        (u.email ?? '').toLowerCase().includes(q)
      );
    });
  }, [search, statusFilter, users]);

  const openApproveModal = useCallback(
    (u: AdminUserDto) => {
      setApproveTarget(u);
      setApproveError(null);
      const pendingMembership = u.memberships[0];
      setApproveProjectId(pendingMembership?.project_id ?? projects[0]?.id ?? '');
      const initialRole =
        pendingMembership && pendingMembership.role !== 'owner'
          ? pendingMembership.role
          : 'specialist';
      setApproveRole(initialRole);
      setApproveMaxSessionsInput(String(u.max_active_sessions || 1));
    },
    [projects],
  );

  const handleConfirmApprove = async () => {
    if (!approveTarget || !approveProjectId) return;
    setApproveError(null);
    const parsedMax = Math.max(
      1,
      Math.min(
        10,
        Number.parseInt(toLatinDigits(approveMaxSessionsInput).replace(/\D/g, ''), 10) || 1,
      ),
    );
    try {
      await samaanApi.adminApproveUser(approveTarget.id, {
        project_assignments: [{ project_id: approveProjectId, role: approveRole }],
        allow_multi_session: parsedMax > 1,
        max_active_sessions: parsedMax,
      });
      setApproveTarget(null);
      await loadData();
    } catch (err) {
      setApproveError(
        err instanceof ApiClientError && lang === 'fa'
          ? err.message
          : t('admin.orgs.errors.generic'),
      );
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    setRejectError(null);
    if (!rejectReason.trim()) {
      setRejectError(t('common.requiredField'));
      return;
    }
    try {
      await samaanApi.adminRejectUser(rejectTarget.id, rejectReason.trim());
      setRejectTarget(null);
      setRejectReason('');
      await loadData();
    } catch (err) {
      setRejectError(
        err instanceof ApiClientError && lang === 'fa'
          ? err.message
          : t('admin.orgs.errors.generic'),
      );
    }
  };

  const openEditDrawer = useCallback(
    (u: AdminUserDto) => {
      setEditTarget(u);
      setEditError(null);
      setEditMaxSessionsInput(String(u.max_active_sessions || 1));
      setEditProjectId(u.memberships[0]?.project_id ?? projects[0]?.id ?? '');
      setEditRole(
        u.memberships[0] && u.memberships[0].role !== 'owner'
          ? u.memberships[0].role
          : 'storekeeper',
      );
      setIssuedResetCode(null);
      setCopiedReset(false);
    },
    [projects],
  );

  const handleSaveSessionPolicy = async () => {
    if (!editTarget) return;
    setEditError(null);
    const parsedMax = Math.max(
      1,
      Math.min(
        10,
        Number.parseInt(toLatinDigits(editMaxSessionsInput).replace(/\D/g, ''), 10) || 1,
      ),
    );
    try {
      await samaanApi.adminUpdateSessionPolicy(editTarget.id, {
        allow_multi_session: parsedMax > 1,
        max_active_sessions: parsedMax,
      });
      await loadData();
    } catch (err) {
      setEditError(
        err instanceof ApiClientError && lang === 'fa'
          ? err.message
          : t('admin.orgs.errors.generic'),
      );
    }
  };

  const handleUpsertMembership = async () => {
    if (!editTarget || !editProjectId) return;
    setEditError(null);
    try {
      await samaanApi.adminUpsertMembership(editTarget.id, {
        project_id: editProjectId,
        role: editRole,
      });
      await loadData();
    } catch (err) {
      setEditError(
        err instanceof ApiClientError && lang === 'fa'
          ? err.message
          : t('admin.orgs.errors.generic'),
      );
    }
  };

  const handleIssueResetCode = async () => {
    if (!editTarget) return;
    setEditError(null);
    try {
      const res = await samaanApi.adminIssueResetCode(editTarget.id);
      setIssuedResetCode(res.reset_code);
    } catch (err) {
      setEditError(
        err instanceof ApiClientError && lang === 'fa'
          ? err.message
          : t('admin.orgs.errors.generic'),
      );
    }
  };

  const handleToggleDeactivate = async () => {
    if (!editTarget) return;
    setEditError(null);
    try {
      if (editTarget.status === 'suspended') {
        await samaanApi.adminReactivateUser(editTarget.id);
      } else {
        await samaanApi.adminDeactivateUser(editTarget.id, 'Admin panel action');
      }
      setEditTarget(null);
      await loadData();
    } catch (err) {
      setEditError(
        err instanceof ApiClientError && lang === 'fa'
          ? err.message
          : t('admin.orgs.errors.generic'),
      );
    }
  };

  const filterPills = [
    { key: 'all', label: t('admin.users.filterAll') },
    { key: 'pending_approval', label: t('admin.users.filterPending'), badge: pendingCount },
    { key: 'active', label: t('admin.users.filterActive') },
    { key: 'rejected', label: t('admin.users.filterRejected') },
    { key: 'suspended', label: t('admin.users.filterSuspended') },
  ] as const;

  const columns: readonly DataTableColumn<AdminUserDto>[] = useMemo(
    () => [
      {
        key: 'name',
        header: t('admin.users.colName'),
        frozen: true,
        widthPx: 188,
        sensitive: true,
        cell: (u) => {
          const full = getLocalizedUserName(u, lang);
          const parenMatch = /^(.+?)\s*(\([^)]+\))$/.exec(full);
          const primaryName = parenMatch?.[1]?.trim() ?? full;
          const suffixNote = parenMatch?.[2] ?? null;
          return (
            <div className="flex min-w-0 items-center gap-1.5">
              <div className="flex min-w-0 flex-col leading-snug">
                <span className="break-words text-xs font-bold text-fg">{primaryName}</span>
                {suffixNote ? (
                  <span className="break-words text-[11px] font-medium text-muted">
                    {' '}
                    {suffixNote}
                  </span>
                ) : null}
              </div>
              {u.trusted_email_badge ? (
                <span title={t('auth.mapnaTrustedBadge')} className="shrink-0 text-warning">
                  <Award className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              ) : null}
            </div>
          );
        },
        exportValue: (u) => getLocalizedUserName(u, lang),
      },
      {
        key: 'contact',
        header: t('admin.users.colContact'),
        widthPx: 224,
        sensitive: true,
        cell: (u) => (
          <div className="flex flex-col gap-0.5 overflow-hidden">
            <span dir="ltr" className="w-fit font-sans text-xs font-semibold tabular-nums text-fg">
              {mobile(u.mobile)}
            </span>
            {u.email ? (
              <span dir="ltr" className="truncate text-[11px] text-muted">
                {u.email}
              </span>
            ) : null}
          </div>
        ),
        exportValue: (u) => `${u.mobile} ${u.email ?? ''}`,
      },
      {
        key: 'status',
        header: t('admin.users.colStatus'),
        widthPx: 112,
        cell: (u) => (
          <StatusBadge
            tone={USER_STATUS_TONES[u.status] ?? 'neutral'}
            label={t(`admin.users.statusLabels.${u.status}`)}
          />
        ),
        exportValue: (u) => u.status,
      },
      {
        key: 'projects',
        header: t('admin.users.colProjects'),
        widthPx: 160,
        cell: (u) => (
          <div className="flex flex-wrap items-center gap-1">
            {u.memberships.map((m) => (
              <span
                key={m.id}
                title={t(`roles.${m.role}`)}
                className="surface-inset inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-fg"
              >
                <CodePill code={m.project_code} className="px-1 py-0 text-[10px]" />
                <span>{t(`rolesShort.${m.role}`, { defaultValue: t(`roles.${m.role}`) })}</span>
              </span>
            ))}
          </div>
        ),
        exportValue: (u) => u.memberships.map((m) => `${m.project_code}:${m.role}`).join(', '),
      },
      {
        key: 'sessions',
        header: t('admin.users.colSessions'),
        widthPx: 76,
        align: 'center',
        cell: (u) => (
          <span className="whitespace-nowrap font-sans text-xs font-semibold tabular-nums text-fg">
            {frac(u.active_session_count, u.max_active_sessions)}
          </span>
        ),
        exportValue: (u) => `${u.active_session_count}/${u.max_active_sessions}`,
      },
      {
        key: 'actions',
        header: t('admin.users.colActions'),
        widthPx: 204,
        align: 'end',
        cell: (u) => (
          <div className="flex items-center justify-end gap-1.5">
            {u.status === 'pending_approval' ? (
              <>
                <AppButton
                  variant="primary"
                  size="sm"
                  className="shrink-0 whitespace-nowrap"
                  data-testid={`approve-user-btn-${u.id}`}
                  onClick={() => openApproveModal(u)}
                  icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t('admin.users.approveShort')}
                </AppButton>
                <AppButton
                  variant="danger"
                  size="sm"
                  className="shrink-0 whitespace-nowrap"
                  data-testid={`reject-user-btn-${u.id}`}
                  onClick={() => setRejectTarget(u)}
                  icon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t('admin.users.rejectShort')}
                </AppButton>
              </>
            ) : (
              <AppButton
                variant="secondary"
                size="sm"
                className="shrink-0 whitespace-nowrap"
                data-testid={`manage-user-btn-${u.id}`}
                onClick={() => openEditDrawer(u)}
                icon={<Settings2 className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {t('admin.users.manageBtn')}
              </AppButton>
            )}
          </div>
        ),
      },
    ],
    [frac, lang, mobile, openApproveModal, openEditDrawer, t],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="admin-users-tab">
      {/* Filter Pills + Search */}
      <GlassCard className="flex flex-wrap items-center justify-between gap-3 p-3">
        <AppFilterPills
          ariaLabel={t('admin.tabs.users')}
          value={statusFilter}
          onChange={setStatusFilter}
          items={filterPills.map((pill) => ({
            key: pill.key,
            label: pill.label,
            badge: 'badge' in pill && pill.badge > 0 ? num(pill.badge) : undefined,
            testId: `user-filter-${pill.key}`,
          }))}
        />
        <div className="w-full sm:w-64">
          <TextInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('admin.users.searchPlaceholder')}
          />
        </div>
      </GlassCard>

      <DataTable
        rows={filteredUsers}
        getRowId={(row) => row.id}
        columns={columns}
        title={t('admin.tabs.users')}
        heightClass="max-h-[420px]"
        emptyMessage={t('admin.users.emptyMessage')}
      />

      {/* Approve User Modal */}
      <AppModal
        open={approveTarget !== null}
        onClose={() => setApproveTarget(null)}
        title={t('admin.users.approveModalTitle')}
        subtitle={
          approveTarget
            ? getLocalizedUserName(approveTarget, lang)
            : t('admin.users.approveModalSubtitle')
        }
        size="md"
        testId="approve-user-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setApproveTarget(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              size="md"
              data-testid="confirm-approve-user-btn"
              onClick={() => void handleConfirmApprove()}
              icon={<UserCheck className="h-4 w-4" aria-hidden="true" />}
            >
              {t('admin.users.approveBtn')}
            </AppButton>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          {approveError ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{approveError}</span>
            </div>
          ) : null}
          <FormField label={t('auth.projectLabel')} htmlFor="approve-project-select">
            <select
              id="approve-project-select"
              data-testid="approve-project-select"
              value={approveProjectId}
              onChange={(e) => setApproveProjectId(e.target.value)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id} className="bg-surface text-fg">
                  {lang === 'fa' ? p.name_fa : p.name_en}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label={t('auth.requestedRoleLabel')} htmlFor="approve-role-select">
            <select
              id="approve-role-select"
              data-testid="approve-role-select"
              value={approveRole}
              onChange={(e) => setApproveRole(e.target.value as Exclude<Role, 'owner'>)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
            >
              {ASSIGNABLE_ROLES.map((r) => (
                <option key={r} value={r} className="bg-surface text-fg">
                  {t(`roles.${r}`)}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label={t('admin.users.sessionLimitLabel')} htmlFor="approve-max-sessions">
            <TextInput
              id="approve-max-sessions"
              data-testid="approve-max-sessions"
              dir="ltr"
              className="text-left tabular-nums"
              type="text"
              inputMode="numeric"
              value={
                effectiveDigits === 'fa'
                  ? toPersianDigits(approveMaxSessionsInput)
                  : approveMaxSessionsInput
              }
              onChange={(e) => {
                const clean = toLatinDigits(e.target.value).replace(/\D/g, '').slice(0, 2);
                setApproveMaxSessionsInput(clean);
              }}
              onBlur={() => {
                const clamped = Math.max(
                  1,
                  Math.min(10, Number.parseInt(approveMaxSessionsInput, 10) || 1),
                );
                setApproveMaxSessionsInput(String(clamped));
              }}
            />
          </FormField>
        </div>
      </AppModal>

      {/* Reject User Modal */}
      <AppModal
        open={rejectTarget !== null}
        onClose={() => setRejectTarget(null)}
        title={t('admin.users.rejectModalTitle')}
        subtitle={rejectTarget ? getLocalizedUserName(rejectTarget, lang) : undefined}
        size="md"
        testId="reject-user-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setRejectTarget(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="danger"
              size="md"
              disabled={!rejectReason.trim()}
              onClick={() => void handleConfirmReject()}
            >
              {t('admin.users.rejectBtn')}
            </AppButton>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {rejectError ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{rejectError}</span>
            </div>
          ) : null}
          <FormField
            label={t('admin.users.rejectReasonLabel')}
            htmlFor="reject-reason-input"
            required
          >
            <TextInput
              id="reject-reason-input"
              value={rejectReason}
              onChange={(e) => {
                setRejectReason(e.target.value);
                if (rejectError) setRejectError(null);
              }}
              placeholder={t('admin.users.rejectReasonPlaceholder')}
            />
          </FormField>
        </div>
      </AppModal>

      {/* Edit User Drawer (Memberships, Session Policy, Reset Code, Soft-Deactivate) */}
      <AppDrawer
        open={editTarget !== null}
        onClose={() => setEditTarget(null)}
        title={t('admin.users.editDrawerTitle')}
        subtitle={editTarget ? getLocalizedUserName(editTarget, lang) : undefined}
        testId="edit-user-drawer"
      >
        {editTarget ? (
          <div className="flex flex-col gap-5">
            {editError ? (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{editError}</span>
              </div>
            ) : null}
            {/* Session Policy */}
            <GlassCard variant="inset" className="flex flex-col gap-3 p-3.5">
              <FormField label={t('admin.users.sessionLimitLabel')} htmlFor="edit-max-sessions">
                <TextInput
                  id="edit-max-sessions"
                  data-testid="edit-max-sessions"
                  dir="ltr"
                  className="text-left tabular-nums"
                  type="text"
                  inputMode="numeric"
                  value={
                    effectiveDigits === 'fa'
                      ? toPersianDigits(editMaxSessionsInput)
                      : editMaxSessionsInput
                  }
                  onChange={(e) => {
                    const clean = toLatinDigits(e.target.value).replace(/\D/g, '').slice(0, 2);
                    setEditMaxSessionsInput(clean);
                  }}
                  onBlur={() => {
                    const clamped = Math.max(
                      1,
                      Math.min(10, Number.parseInt(editMaxSessionsInput, 10) || 1),
                    );
                    setEditMaxSessionsInput(String(clamped));
                  }}
                />
              </FormField>
              <AppButton variant="primary" size="sm" onClick={() => void handleSaveSessionPolicy()}>
                {t('admin.users.saveSessionPolicy')}
              </AppButton>
            </GlassCard>

            {/* Assign Project Membership */}
            {!editTarget.is_owner ? (
              <GlassCard variant="inset" className="flex flex-col gap-3 p-3.5">
                <h4 className="text-xs font-bold text-fg">{t('admin.users.assignProjectTitle')}</h4>
                <select
                  value={editProjectId}
                  onChange={(e) => setEditProjectId(e.target.value)}
                  className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id} className="bg-surface text-fg">
                      {lang === 'fa' ? p.name_fa : p.name_en}
                    </option>
                  ))}
                </select>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as Exclude<Role, 'owner'>)}
                  className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
                >
                  {ASSIGNABLE_ROLES.map((r) => (
                    <option key={r} value={r} className="bg-surface text-fg">
                      {t(`roles.${r}`)}
                    </option>
                  ))}
                </select>
                <AppButton
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleUpsertMembership()}
                >
                  {t('admin.users.assignProjectBtn')}
                </AppButton>
              </GlassCard>
            ) : null}

            {/* 8-Char Admin Reset Code */}
            <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3.5">
              <h4 className="text-xs font-bold text-fg">{t('admin.users.resetCodeTitle')}</h4>
              <AppButton
                variant="secondary"
                size="sm"
                onClick={() => void handleIssueResetCode()}
                icon={<KeyRound className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {t('admin.users.issueResetCode')}
              </AppButton>
              {issuedResetCode ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-accent/40 p-2.5">
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted">
                      {t('admin.users.resetCodeIssuedHint')}
                    </span>
                    <CodePill code={issuedResetCode} tone="accent" />
                  </div>
                  <AppButton
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      void navigator.clipboard?.writeText(issuedResetCode);
                      setCopiedReset(true);
                    }}
                    icon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    {copiedReset ? t('common.copied') : t('common.copyExcel')}
                  </AppButton>
                </div>
              ) : null}
            </GlassCard>

            {/* Soft-Deactivate / Reactivate */}
            {!editTarget.is_owner ? (
              <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3.5">
                <h4 className="text-xs font-bold text-fg">{t('admin.users.deactivateTitle')}</h4>
                <p className="text-xs leading-relaxed text-muted">
                  {t('admin.users.deactivateHint')}
                </p>
                <AppButton
                  variant={editTarget.status === 'suspended' ? 'primary' : 'danger'}
                  size="sm"
                  onClick={() => void handleToggleDeactivate()}
                  icon={<UserX className="h-4 w-4" aria-hidden="true" />}
                >
                  {editTarget.status === 'suspended'
                    ? t('admin.users.reactivateBtn')
                    : t('admin.users.deactivateBtn')}
                </AppButton>
              </GlassCard>
            ) : null}
          </div>
        ) : null}
      </AppDrawer>
    </div>
  );
}
