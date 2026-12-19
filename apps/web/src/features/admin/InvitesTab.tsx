import {
  SELF_REQUESTABLE_ROLES,
  type SelfRequestableRole,
  toLatinDigits,
  toPersianDigits,
} from '@samaan/shared';
import { AlertCircle, Ban, Copy, Plus } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppModal,
  CodePill,
  DataTable,
  type DataTableColumn,
  FormField,
  GlassCard,
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import { type AdminProjectDto, ApiClientError, type InviteListItemDto } from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';

function stripRedundantCodeSuffix(label: string, code: string): string {
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return label.replace(new RegExp(`\\s*\\(${escaped}\\)\\s*$`, 'i'), '').trim();
}

export function InvitesTab() {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { frac, dateTimeTehran, effectiveDigits } = useFormat();
  const lang = prefs.language;

  const [invites, setInvites] = useState<InviteListItemDto[]>([]);
  const [projects, setProjects] = useState<AdminProjectDto[]>([]);
  const [modalOpen, setModalOpen] = useState(false);

  const [projectId, setProjectId] = useState('');
  const [role, setRole] = useState<SelfRequestableRole>('storekeeper');
  const [maxUsesInput, setMaxUsesInput] = useState('1');
  const [expiresHoursInput, setExpiresHoursInput] = useState('72');
  const [autoApprove, setAutoApprove] = useState(false);
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadData = useCallback(async () => {
    const [invRes, pRes] = await Promise.all([
      samaanApi.adminListInvites(),
      samaanApi.adminListProjects(),
    ]);
    setInvites(invRes.invites);
    setProjects(pRes.projects);
    if (pRes.projects[0]) {
      setProjectId((prev) => prev || pRes.projects[0]?.id || '');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openModal = () => {
    setFormError(null);
    setMaxUsesInput('1');
    setExpiresHoursInput('72');
    setModalOpen(true);
  };

  const handleCreateInvite = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!projectId) {
      setFormError(t('admin.invites.validationProjectRequired'));
      return;
    }

    const parsedMaxUses = Number.parseInt(toLatinDigits(maxUsesInput).replace(/\D/g, ''), 10);
    if (!Number.isFinite(parsedMaxUses) || parsedMaxUses < 1 || parsedMaxUses > 100) {
      setFormError(t('admin.invites.validationMaxUsesRange'));
      return;
    }

    const parsedExpires = Number.parseInt(toLatinDigits(expiresHoursInput).replace(/\D/g, ''), 10);
    if (!Number.isFinite(parsedExpires) || parsedExpires < 1 || parsedExpires > 720) {
      setFormError(t('admin.invites.validationExpiresRange'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await samaanApi.adminCreateInvite({
        project_id: projectId,
        role,
        max_uses: parsedMaxUses,
        expires_in_hours: parsedExpires,
        auto_approve: autoApprove,
        note: note.trim() || undefined,
      });
      setGeneratedCode(res.code);
      setCopied(false);
      setModalOpen(false);
      setNote('');
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError && lang === 'fa'
          ? err.message
          : t('admin.orgs.errors.generic'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = useCallback(
    async (id: string) => {
      await samaanApi.adminRevokeInvite(id);
      await loadData();
    },
    [loadData],
  );

  const displayedMaxUses = effectiveDigits === 'fa' ? toPersianDigits(maxUsesInput) : maxUsesInput;
  const displayedExpiresHours =
    effectiveDigits === 'fa' ? toPersianDigits(expiresHoursInput) : expiresHoursInput;

  const columns: readonly DataTableColumn<InviteListItemDto>[] = useMemo(
    () => [
      {
        key: 'prefix',
        header: t('admin.invites.colPrefix'),
        frozen: true,
        widthPx: 148,
        cell: (row) => <CodePill code={`${row.code_prefix}…`} tone="accent" />,
        exportValue: (row) => row.code_prefix,
      },
      {
        key: 'project',
        header: t('admin.invites.colProject'),
        widthPx: 144,
        cell: (row) => (
          <span className="block truncate text-xs font-semibold text-fg">
            {stripRedundantCodeSuffix(
              lang === 'fa' ? row.project_name_fa : row.project_name_en || row.project_code,
              row.project_code,
            )}
          </span>
        ),
        exportValue: (row) => row.project_code,
      },
      {
        key: 'role',
        header: t('admin.invites.colRole'),
        widthPx: 114,
        cell: (row) => <StatusBadge tone="info" label={t(`roles.${row.role}`)} />,
        exportValue: (row) => row.role,
      },
      {
        key: 'usage',
        header: t('admin.invites.colUsage'),
        widthPx: 74,
        align: 'center',
        cell: (row) => (
          <span
            data-testid={`invite-usage-${row.id}`}
            className="whitespace-nowrap font-sans text-xs font-semibold tabular-nums text-fg"
          >
            {frac(row.uses, row.max_uses)}
          </span>
        ),
        exportValue: (row) => `${row.uses}/${row.max_uses}`,
      },
      {
        key: 'expires',
        header: t('admin.invites.colExpires'),
        widthPx: 168,
        cell: (row) => {
          const dt = dateTimeTehran(row.expires_at);
          const gregorianDateOnly = dt.gregorianDateTime.split(' · ')[0] ?? '';
          return (
            <div
              data-testid={`invite-expires-${row.id}`}
              className="flex flex-col items-start leading-tight font-sans tabular-nums"
            >
              <span className="whitespace-nowrap text-xs font-semibold text-fg">
                <bdi dir="ltr">{dt.jalaliDateTime}</bdi>
              </span>
              {prefs.dualDate ? (
                <span className="whitespace-nowrap text-[11px] text-muted">
                  <bdi dir="ltr">{gregorianDateOnly}</bdi>
                </span>
              ) : null}
            </div>
          );
        },
        exportValue: (row) => dateTimeTehran(row.expires_at).jalaliDateTime,
      },
      {
        key: 'status',
        header: t('admin.invites.colStatus'),
        widthPx: 92,
        cell: (row) => {
          if (row.revoked_at) {
            return <StatusBadge tone="danger" label={t('admin.invites.statusRevoked')} />;
          }
          if (row.uses >= row.max_uses) {
            return <StatusBadge tone="neutral" label={t('admin.invites.statusExhausted')} />;
          }
          return <StatusBadge tone="success" label={t('admin.invites.statusActive')} />;
        },
      },
      {
        key: 'actions',
        header: t('admin.invites.colActions'),
        widthPx: 148,
        align: 'end',
        cell: (row) =>
          !row.revoked_at ? (
            <AppButton
              variant="danger"
              size="xs"
              className="whitespace-nowrap"
              onClick={() => void handleRevoke(row.id)}
              icon={<Ban className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('admin.invites.revokeBtn')}
            </AppButton>
          ) : null,
      },
    ],
    [dateTimeTehran, frac, handleRevoke, lang, prefs.dualDate, t],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="admin-invites-tab">
      {generatedCode ? (
        <GlassCard halo className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-bold text-success">
              {t('admin.invites.generatedTitle')}
            </span>
            <CodePill code={generatedCode} tone="accent" />
          </div>
          <AppButton
            variant="primary"
            size="sm"
            onClick={() => {
              void navigator.clipboard?.writeText(generatedCode);
              setCopied(true);
            }}
            icon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {copied ? t('common.copied') : t('admin.invites.copyCode')}
          </AppButton>
        </GlassCard>
      ) : null}

      <DataTable
        rows={invites}
        getRowId={(r) => r.id}
        columns={columns}
        title={t('admin.invites.title')}
        subtitle={t('admin.invites.subtitle')}
        heightClass="max-h-[380px]"
        emptyMessage={t('admin.invites.emptyMessage')}
        headerActions={
          <AppButton
            variant="primary"
            size="sm"
            data-testid="create-invite-btn"
            onClick={openModal}
            icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {t('admin.invites.newInviteBtn')}
          </AppButton>
        }
      />

      <AppModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('admin.invites.newInviteBtn')}
        size="md"
        testId="create-invite-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              type="submit"
              form="create-invite-form"
              variant="primary"
              size="md"
              disabled={submitting}
              data-testid="create-invite-submit"
            >
              {t('common.confirm')}
            </AppButton>
          </>
        }
      >
        <form
          id="create-invite-form"
          noValidate
          onSubmit={(e) => void handleCreateInvite(e)}
          className="flex flex-col gap-3"
        >
          {formError ? (
            <div
              role="alert"
              data-testid="invite-modal-error"
              className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2.5 text-xs font-semibold text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          ) : null}

          <FormField label={t('auth.projectLabel')} htmlFor="invite-project">
            <select
              id="invite-project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id} className="bg-surface text-fg">
                  {stripRedundantCodeSuffix(lang === 'fa' ? p.name_fa : p.name_en, p.code)} (
                  {p.code})
                </option>
              ))}
            </select>
          </FormField>

          <FormField label={t('auth.requestedRoleLabel')} htmlFor="invite-role">
            <select
              id="invite-role"
              value={role}
              onChange={(e) => setRole(e.target.value as SelfRequestableRole)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
            >
              {SELF_REQUESTABLE_ROLES.map((r) => (
                <option key={r} value={r} className="bg-surface text-fg">
                  {t(`roles.${r}`)}
                </option>
              ))}
            </select>
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label={t('admin.invites.maxUses')} htmlFor="invite-max-uses">
              <TextInput
                id="invite-max-uses"
                data-testid="invite-max-uses"
                dir="ltr"
                type="text"
                inputMode="numeric"
                value={displayedMaxUses}
                onChange={(e) => {
                  const clean = toLatinDigits(e.target.value).replace(/\D/g, '');
                  setMaxUsesInput(clean);
                  if (formError) setFormError(null);
                }}
              />
            </FormField>
            <FormField label={t('admin.invites.expiresHours')} htmlFor="invite-exp-hours">
              <TextInput
                id="invite-exp-hours"
                data-testid="invite-exp-hours"
                dir="ltr"
                type="text"
                inputMode="numeric"
                value={displayedExpiresHours}
                onChange={(e) => {
                  const clean = toLatinDigits(e.target.value).replace(/\D/g, '');
                  setExpiresHoursInput(clean);
                  if (formError) setFormError(null);
                }}
              />
            </FormField>
          </div>

          <FormField label={t('admin.invites.note')} htmlFor="invite-note">
            <TextInput id="invite-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </FormField>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-fg">
            <input
              type="checkbox"
              checked={autoApprove}
              onChange={(e) => setAutoApprove(e.target.checked)}
              className="samaan-checkbox"
            />
            <span>{t('admin.invites.autoApprove')}</span>
          </label>
        </form>
      </AppModal>
    </div>
  );
}
