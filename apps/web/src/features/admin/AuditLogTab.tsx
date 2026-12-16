import type { AuthEventType } from '@samaan/shared';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  DataTable,
  type DataTableColumn,
  GlassCard,
  StatusBadge,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type { AuditLogDto } from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';

const FILTER_EVENTS: readonly (AuthEventType | 'all')[] = [
  'all',
  'login_success',
  'login_failed',
  'login_session_limit_blocked',
  'register_submitted',
  'otp_verified',
  'user_approved',
  'user_deactivated',
  'cross_tenant_denied',
  'pin_verified',
] as const;

export function AuditLogTab() {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { dateTimeTehran } = useFormat();
  const lang = prefs.language;

  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [eventFilter, setEventFilter] = useState<AuthEventType | 'all'>('all');

  const loadLogs = useCallback(async () => {
    const res = await samaanApi.adminListAuditLogs({ event_type: eventFilter });
    setLogs(res.logs);
  }, [eventFilter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const formatEventLabel = useCallback(
    (eventType: AuthEventType): string =>
      t(`admin.audit.events.${eventType}`, { defaultValue: eventType }),
    [t],
  );

  const columns: readonly DataTableColumn<AuditLogDto>[] = useMemo(
    () => [
      {
        key: 'time',
        header: t('admin.audit.colTime'),
        frozen: true,
        widthPx: prefs.dualDate ? 245 : 178,
        cell: (row) => {
          const dt = dateTimeTehran(row.created_at);
          return (
            <span
              dir="ltr"
              title={dt.gregorianDateTime}
              data-testid="audit-timestamp-cell"
              className="whitespace-nowrap font-sans text-xs font-semibold tabular-nums text-fg"
            >
              {dt.fullText}
            </span>
          );
        },
        exportValue: (row) => dateTimeTehran(row.created_at).jalaliDateTime,
      },
      {
        key: 'event',
        header: t('admin.audit.colEvent'),
        widthPx: 205,
        cell: (row) => (
          <span
            title={row.event_type}
            data-event-type={row.event_type}
            className="surface-inset inline-flex max-w-full items-center truncate rounded-lg px-2.5 py-0.5 text-xs font-semibold text-fg"
          >
            {formatEventLabel(row.event_type)}
          </span>
        ),
        exportValue: (row) => formatEventLabel(row.event_type),
      },
      {
        key: 'result',
        header: t('admin.audit.colResult'),
        widthPx: 130,
        cell: (row) => (
          <StatusBadge
            tone={row.success ? 'success' : 'danger'}
            label={row.success ? t('admin.audit.resultSuccess') : t('admin.audit.resultFailed')}
          />
        ),
        exportValue: (row) => (row.success ? 'success' : 'failed'),
      },
      {
        key: 'actor',
        header: t('admin.audit.colActor'),
        widthPx: 210,
        sensitive: true,
        cell: (row) => {
          const actor =
            lang === 'fa' ? (row.actor_display_fa ?? 'سامانه') : (row.actor_display_en ?? 'System');
          const target = lang === 'fa' ? row.target_display_fa : row.target_display_en;
          const display = target ? `${actor} → ${target}` : actor;
          return <span className="block truncate text-xs font-medium text-fg">{display}</span>;
        },
        exportValue: (row) => (lang === 'fa' ? row.actor_display_fa : row.actor_display_en) ?? '',
      },
      {
        key: 'device',
        header: t('admin.audit.colDevice'),
        widthPx: 185,
        sensitive: true,
        cell: (row) => {
          const raw =
            lang === 'fa'
              ? (row.device_display_fa ?? `مرورگر وب · ${row.ip_address ?? '127.0.0.1'}`)
              : (row.device_display_en ?? `Web Browser · ${row.ip_address ?? '127.0.0.1'}`);
          const [labelPart, ipPart] = raw.split(' · ');
          if (!ipPart) {
            return <span className="block truncate text-xs font-medium text-muted">{raw}</span>;
          }
          return (
            <span className="inline-flex max-w-full items-center gap-1 truncate text-xs font-medium text-muted">
              <span className="truncate">{labelPart}</span>
              <span aria-hidden="true">·</span>
              <bdi dir="ltr" className="shrink-0 font-sans tabular-nums">
                {ipPart}
              </bdi>
            </span>
          );
        },
        exportValue: (row) => (lang === 'fa' ? row.device_display_fa : row.device_display_en) ?? '',
      },
    ],
    [dateTimeTehran, formatEventLabel, lang, prefs.dualDate, t],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="admin-audit-tab">
      <GlassCard className="p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_EVENTS.map((ev) => (
            <AppButton
              key={ev}
              variant={eventFilter === ev ? 'primary' : 'secondary'}
              size="xs"
              data-testid={`audit-filter-${ev}`}
              title={ev === 'all' ? undefined : ev}
              onClick={() => setEventFilter(ev)}
            >
              {ev === 'all' ? t('admin.audit.filterAll') : formatEventLabel(ev)}
            </AppButton>
          ))}
        </div>
      </GlassCard>

      <DataTable
        rows={logs}
        getRowId={(r) => r.id}
        columns={columns}
        title={t('admin.audit.title')}
        subtitle={t('admin.audit.subtitle')}
        heightClass="h-[420px]"
        emptyMessage={t('admin.audit.emptyMessage')}
        headerActions={
          <AppButton
            variant="secondary"
            size="sm"
            data-testid="audit-refresh-button"
            onClick={() => void loadLogs()}
            icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {t('common.refresh')}
          </AppButton>
        }
      />
    </div>
  );
}
