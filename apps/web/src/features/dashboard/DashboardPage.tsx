import {
  matchesSearch,
  normalizeIranMobile,
  STORAGE_CLASS_LABELS,
  toLatinDigits,
  toPersianDigits,
} from '@samaan/shared';
import { Boxes, ClipboardList, Eye, PackageCheck, Truck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppDrawer,
  AppModal,
  CodePill,
  DataTable,
  type DataTableColumn,
  FormField,
  GlassCard,
  GlassSkeleton,
  JalaliDatePicker,
  SectionHeader,
  StatusBadge,
  type StatusTone,
  TextInput,
  Time24Picker,
} from '../../components/ui';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { useAuth } from '../auth/AuthProvider';
import { buildDemoDocuments, type DemoDocStatus, type DemoDocumentRow } from './demoData';

function stripRedundantCodeSuffix(label: string, code: string): string {
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return label.replace(new RegExp(`\\s*\\(${escaped}\\)\\s*$`, 'i'), '').trim();
}

export interface DashboardPageProps {
  searchQuery: string;
}

const STATUS_TONE_MAP: Record<DemoDocStatus, StatusTone> = {
  posted: 'success',
  partial: 'info',
  pending: 'pending',
  quarantine: 'danger',
  draft: 'neutral',
};

const MODAL_CHECKLIST_ITEMS = Array.from({ length: 14 }, (_, idx) => ({
  id: `modal-check-${idx + 1}`,
  number: idx + 1,
}));

export function DashboardPage({ searchQuery }: DashboardPageProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { tenancy } = useAuth();
  const { num, qty, date, pct, frac, effectiveDigits } = useFormat();
  const lang = prefs.language;

  const activeProjectCode = tenancy?.project.code.toUpperCase() ?? 'NK';
  const activeProjectRawName = tenancy?.project
    ? lang === 'fa'
      ? tenancy.project.name_fa
      : tenancy.project.name_en
    : t('app.plantShortName');
  const activeProjectCleanName = stripRedundantCodeSuffix(activeProjectRawName, activeProjectCode);
  const isNekaPreviewProject = activeProjectCode === 'NK';

  const allRows = useMemo(
    () => (isNekaPreviewProject ? buildDemoDocuments(200) : []),
    [isNekaPreviewProject],
  );
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return allRows;
    return allRows.filter(
      (row) =>
        matchesSearch(row.code, q) ||
        matchesSearch(row.kks, q) ||
        matchesSearch(row.material.fa, q) ||
        matchesSearch(row.material.en, q) ||
        matchesSearch(row.locationCode, q) ||
        matchesSearch(row.party.fa, q) ||
        matchesSearch(row.party.en, q),
    );
  }, [allRows, searchQuery]);

  const [selectedDoc, setSelectedDoc] = useState<DemoDocumentRow | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  // Interactive Playground states
  const [sampleCode, setSampleCode] = useState('MIV-0342-NK');
  const [sampleMobile, setSampleMobile] = useState('09123456789');
  const [sampleDate, setSampleDate] = useState('2026-12-08');
  const [sampleTime, setSampleTime] = useState('14:30');

  const normalizedMobile = normalizeIranMobile(sampleMobile);
  const displayedMobileInput =
    effectiveDigits === 'fa' ? toPersianDigits(sampleMobile) : sampleMobile;
  const formattedMobilePreview = normalizedMobile
    ? effectiveDigits === 'fa'
      ? toPersianDigits(normalizedMobile)
      : normalizedMobile
    : null;

  const columns: readonly DataTableColumn<DemoDocumentRow>[] = useMemo(
    () => [
      {
        key: 'code',
        header: t('dashboard.table.colCode'),
        frozen: true,
        widthPx: 148,
        cell: (row) => <CodePill code={row.code} tone="accent" sensitive />,
        exportValue: (row) => row.code,
      },
      {
        key: 'kind',
        header: t('dashboard.table.colType'),
        widthPx: 192,
        cell: (row) => (
          <span className="block truncate whitespace-nowrap text-xs font-medium text-muted">
            {t(`dashboard.docTypes.${row.kind}`)}
          </span>
        ),
        exportValue: (row) => t(`dashboard.docTypes.${row.kind}`),
      },
      {
        key: 'material',
        header: t('dashboard.table.colMaterial'),
        sensitive: true,
        widthPx: 264,
        cell: (row) => <p className="truncate text-sm font-medium text-fg">{row.material[lang]}</p>,
        exportValue: (row) => row.material[lang],
      },
      {
        key: 'unit',
        header: t('dashboard.table.colUnit'),
        widthPx: 112,
        cell: (row) => <CodePill code={row.unitCode} />,
        exportValue: (row) => row.unitCode,
      },
      {
        key: 'location',
        header: t('dashboard.table.colLocation'),
        widthPx: 172,
        cell: (row) => (
          <div className="flex items-center gap-1.5">
            <CodePill code={row.locationCode} />
            {lang === 'fa' ? (
              <span className="surface-inset inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold text-fg">
                {STORAGE_CLASS_LABELS[row.storageClass].shortFa}
              </span>
            ) : (
              <CodePill code={STORAGE_CLASS_LABELS[row.storageClass].shortEn} />
            )}
          </div>
        ),
        exportValue: (row) => `${row.locationCode} (MAPNA ${row.storageClass})`,
      },
      {
        key: 'date',
        header: prefs.dualDate ? t('dashboard.table.colDateDual') : t('dashboard.table.colDate'),
        widthPx: prefs.dualDate ? 236 : 132,
        cell: (row) => {
          const d = date(row.dateIso);
          return (
            <span
              dir="ltr"
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium tabular-nums text-fg"
              title={d.gregorianLocalized}
            >
              <span>{d.jalali}</span>
              {prefs.dualDate ? <span className="text-muted">({d.gregorianLocalized})</span> : null}
            </span>
          );
        },
        exportValue: (row) => date(row.dateIso).jalali,
      },
      {
        key: 'qty',
        header: t('dashboard.table.colQty'),
        align: 'end',
        sensitive: true,
        widthPx: 138,
        cell: (row) =>
          row.issuedParts ? (
            <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-fg">
              {frac(row.issuedParts.done, row.issuedParts.total)}
            </span>
          ) : (
            <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-fg">
              {qty(row.qty, 3)}
            </span>
          ),
        exportValue: (row) => row.qty,
      },
      {
        key: 'party',
        header: t('dashboard.table.colParty'),
        sensitive: true,
        widthPx: 184,
        cell: (row) => (
          <span className="block truncate whitespace-nowrap text-xs text-fg">
            {row.party[lang]}
          </span>
        ),
        exportValue: (row) => row.party[lang],
      },
      {
        key: 'status',
        header: t('dashboard.table.colStatus'),
        widthPx: 152,
        cell: (row) => (
          <StatusBadge
            tone={STATUS_TONE_MAP[row.status]}
            label={t(`dashboard.docStatus.${row.status}`)}
          />
        ),
        exportValue: (row) => t(`dashboard.docStatus.${row.status}`),
      },
      {
        key: 'action',
        header: t('dashboard.table.colAction'),
        align: 'center',
        widthPx: 118,
        cell: (row) => (
          <AppButton
            variant="secondary"
            size={prefs.density === 'compact' ? 'xs' : 'sm'}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setSelectedDoc(row)}
          >
            {t('common.open')}
          </AppButton>
        ),
        exportValue: () => '',
      },
    ],
    [date, frac, lang, prefs.density, prefs.dualDate, qty, t],
  );

  const kpis = isNekaPreviewProject
    ? [
        {
          id: 'kpi-stock',
          title: t('dashboard.kpis.inStock'),
          value: num(14820),
          badge: pct(94),
          sub: t('dashboard.kpis.inStockSub'),
          icon: Boxes,
          tone: 'info' as const,
        },
        {
          id: 'kpi-transit',
          title: t('dashboard.kpis.inTransit'),
          value: num(18),
          badge: frac(11, 18),
          sub: t('dashboard.kpis.inTransitSub'),
          icon: Truck,
          tone: 'warning' as const,
        },
        {
          id: 'kpi-opi',
          title: t('dashboard.kpis.openOpi'),
          value: num(12),
          badge: frac(9, 12),
          sub: t('dashboard.kpis.openOpiSub'),
          icon: PackageCheck,
          tone: 'success' as const,
        },
        {
          id: 'kpi-miv',
          title: t('dashboard.kpis.openMiv'),
          value: num(27),
          badge: pct(73),
          sub: t('dashboard.kpis.openMivSub'),
          icon: ClipboardList,
          tone: 'pending' as const,
        },
      ]
    : [
        {
          id: 'kpi-stock',
          title: t('dashboard.kpis.inStock'),
          value: num(0),
          badge: pct(0),
          sub: t('dashboard.emptyKpiSub'),
          icon: Boxes,
          tone: 'neutral' as const,
        },
        {
          id: 'kpi-transit',
          title: t('dashboard.kpis.inTransit'),
          value: num(0),
          badge: frac(0, 0),
          sub: t('dashboard.emptyKpiSub'),
          icon: Truck,
          tone: 'neutral' as const,
        },
        {
          id: 'kpi-opi',
          title: t('dashboard.kpis.openOpi'),
          value: num(0),
          badge: frac(0, 0),
          sub: t('dashboard.emptyKpiSub'),
          icon: PackageCheck,
          tone: 'neutral' as const,
        },
        {
          id: 'kpi-miv',
          title: t('dashboard.kpis.openMiv'),
          value: num(0),
          badge: pct(0),
          sub: t('dashboard.emptyKpiSub'),
          icon: ClipboardList,
          tone: 'neutral' as const,
        },
      ];

  const selectedDateFormatted = selectedDoc ? date(selectedDoc.dateIso) : null;
  const dashboardTitle = t('dashboard.titleForProject', { project: activeProjectCleanName });
  const dashboardSubtitle = isNekaPreviewProject
    ? t('dashboard.subtitle')
    : t('dashboard.emptyProjectSubtitle');

  return (
    <div className="flex flex-col gap-[var(--density-gap)]" data-testid="dashboard-page">
      <SectionHeader title={dashboardTitle} subtitle={dashboardSubtitle} />

      {/* 4 Compact Equal-Halo KPI Glass Cards (Responsive padding & Privacy-Protected KPI values) */}
      <section className="grid grid-cols-1 gap-[var(--density-gap)] sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <GlassCard
              key={kpi.id}
              halo
              className="flex flex-col justify-between gap-3 p-[var(--density-card-pad)]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted">{kpi.title}</p>
                  <p
                    data-sensitive="true"
                    className="privacy-sensitive mt-1.5 text-2xl font-extrabold tracking-tight tabular-nums text-fg"
                  >
                    {kpi.value}
                  </p>
                </div>
                <span className="surface-inset flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-accent">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5 border-t border-line pt-2.5">
                <span className="text-[11px] leading-snug text-muted">{kpi.sub}</span>
                <StatusBadge
                  tone={kpi.tone}
                  label={kpi.badge}
                  sensitive
                  showDot={false}
                  className="shrink-0 tabular-nums"
                />
              </div>
            </GlassCard>
          );
        })}
      </section>

      {/* Virtualized Operational Ledger Table */}
      <DataTable
        rows={filteredRows}
        getRowId={(row) => row.id}
        columns={columns}
        title={t('dashboard.table.title')}
        subtitle={t('dashboard.table.subtitle')}
        emptyMessage={t('dashboard.emptyProjectDocs', {
          project: activeProjectCleanName,
          code: activeProjectCode,
        })}
      />

      {/* Shared UI Primitives Interactive Playground (Aligned 4-column input baseline) */}
      <GlassCard as="section" halo className="flex flex-col gap-4 p-[var(--density-card-pad)]">
        <SectionHeader
          title={t('dashboard.playground.title')}
          subtitle={t('dashboard.playground.subtitle')}
          actions={
            <AppButton
              variant="secondary"
              size="sm"
              data-testid="open-demo-modal"
              onClick={() => setModalOpen(true)}
            >
              {t('dashboard.openDemoModal')}
            </AppButton>
          }
        />

        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
          <FormField
            label={t('dashboard.playground.codeLabel')}
            htmlFor="playground-code"
            hint={t('dashboard.playground.codeHint')}
          >
            <TextInput
              id="playground-code"
              dir="ltr"
              sensitive
              normalize="code"
              value={sampleCode}
              onChange={(event) => setSampleCode(event.target.value)}
              onNormalizedChange={setSampleCode}
            />
          </FormField>

          <FormField
            label={t('dashboard.playground.mobileLabel')}
            htmlFor="playground-mobile"
            hintSensitive={Boolean(formattedMobilePreview)}
            hint={
              formattedMobilePreview ? (
                <>
                  {t('dashboard.playground.mobileValid')}:{' '}
                  <bdi dir="ltr" className="font-semibold tabular-nums text-fg">
                    {formattedMobilePreview}
                  </bdi>
                </>
              ) : (
                t('dashboard.playground.mobileHint')
              )
            }
            error={
              sampleMobile.length > 0 && !normalizedMobile
                ? t('dashboard.playground.mobileInvalid')
                : undefined
            }
          >
            <TextInput
              id="playground-mobile"
              dir="ltr"
              sensitive
              value={displayedMobileInput}
              onChange={(event) => setSampleMobile(toLatinDigits(event.target.value))}
              onBlur={() => {
                const norm = normalizeIranMobile(sampleMobile);
                if (norm) setSampleMobile(norm);
              }}
            />
          </FormField>

          <FormField
            label={t('dashboard.playground.dateLabel')}
            htmlFor="playground-date"
            hint={prefs.dualDate ? undefined : t('dashboard.playground.dateHint')}
          >
            <JalaliDatePicker id="playground-date" value={sampleDate} onChange={setSampleDate} />
          </FormField>

          <FormField
            label={t('dashboard.playground.timeLabel')}
            htmlFor="playground-time"
            hint={t('dashboard.playground.timeHint')}
          >
            <Time24Picker id="playground-time" value={sampleTime} onChange={setSampleTime} />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-line pt-4 lg:grid-cols-2">
          <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3.5">
            <p className="text-xs font-bold text-muted">{t('dashboard.playground.badgesTitle')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code="MIV-0342-NK" tone="accent" sensitive />
              <CodePill code="10MBA10AT001" sensitive />
              <CodePill code="W1-B4" sensitive />
              <StatusBadge tone="success" label={t('dashboard.docStatus.posted')} />
              <StatusBadge
                tone="warning"
                showDot={false}
                label={lang === 'fa' ? `از ${num(11)} تا ${num(17)}` : `${num(11)} – ${num(17)}`}
              />
              <StatusBadge tone="info" showDot={false} label={frac(3, 5)} sensitive />
              <StatusBadge tone="danger" label={t('dashboard.docStatus.quarantine')} />
            </div>
          </GlassCard>

          <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3.5">
            <p className="text-xs font-bold text-muted">
              {t('dashboard.playground.skeletonTitle')}
            </p>
            <GlassSkeleton lines={3} />
          </GlassCard>
        </div>
      </GlassCard>

      {/* Slide-Over Document Inspection Drawer */}
      <AppDrawer
        open={selectedDoc !== null}
        onClose={() => setSelectedDoc(null)}
        title={t('dashboard.drawer.title')}
        subtitle={selectedDoc ? t(`dashboard.docTypes.${selectedDoc.kind}`) : undefined}
        testId="doc-detail-drawer"
        footer={
          <AppButton variant="primary" size="md" onClick={() => setSelectedDoc(null)}>
            {t('common.close')}
          </AppButton>
        }
      >
        {selectedDoc && selectedDateFormatted ? (
          <dl className="flex flex-col gap-3 text-sm">
            <GlassCard variant="inset" className="flex items-center justify-between p-3">
              <dt className="text-xs font-semibold text-muted">{t('dashboard.drawer.code')}</dt>
              <dd>
                <CodePill code={selectedDoc.code} tone="accent" sensitive />
              </dd>
            </GlassCard>

            <GlassCard variant="inset" className="flex flex-col gap-1 p-3">
              <dt className="text-xs font-semibold text-muted">{t('dashboard.drawer.material')}</dt>
              <dd data-sensitive="true" className="privacy-sensitive font-semibold text-fg">
                {selectedDoc.material[lang]}
              </dd>
            </GlassCard>

            <div className="grid grid-cols-2 gap-2.5">
              <GlassCard variant="inset" className="flex flex-col gap-1 p-3">
                <dt className="text-xs font-semibold text-muted">{t('dashboard.drawer.kks')}</dt>
                <dd>
                  <CodePill code={selectedDoc.kks} />
                </dd>
              </GlassCard>

              <GlassCard variant="inset" className="flex flex-col gap-1 p-3">
                <dt className="text-xs font-semibold text-muted">
                  {t('dashboard.drawer.lotInfo')}
                </dt>
                <dd>
                  <CodePill code={selectedDoc.lotBatch} />
                </dd>
              </GlassCard>
            </div>

            <GlassCard variant="inset" className="flex flex-col gap-1.5 p-3">
              <dt className="text-xs font-semibold text-muted">
                {t('dashboard.drawer.storageClass')}
              </dt>
              <dd className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-fg">
                <span>{STORAGE_CLASS_LABELS[selectedDoc.storageClass][lang]}</span>
                <CodePill code={`MAPNA ${selectedDoc.storageClass}`} tone="accent" />
              </dd>
            </GlassCard>

            <div className="grid grid-cols-2 gap-2.5">
              <GlassCard variant="inset" className="flex flex-col gap-1 p-3">
                <dt className="text-xs font-semibold text-muted">
                  {t('dashboard.drawer.dateJalali')}
                </dt>
                <dd className="font-semibold tabular-nums text-fg">
                  <bdi dir="ltr">{selectedDateFormatted.jalali}</bdi>
                </dd>
              </GlassCard>
              <GlassCard variant="inset" className="flex flex-col gap-1 p-3">
                <dt className="text-xs font-semibold text-muted">
                  {t('dashboard.drawer.dateGregorian')}
                </dt>
                <dd
                  data-testid="drawer-gregorian-date"
                  className="font-semibold tabular-nums text-fg"
                >
                  <bdi dir="ltr">{selectedDateFormatted.gregorianLocalized}</bdi>
                </dd>
              </GlassCard>
            </div>

            <GlassCard variant="inset" className="flex flex-col gap-1 p-3">
              <dt className="text-xs font-semibold text-muted">{t('dashboard.drawer.party')}</dt>
              <dd data-sensitive="true" className="privacy-sensitive font-semibold text-fg">
                {selectedDoc.party[lang]}
              </dd>
            </GlassCard>

            <GlassCard variant="inset" className="flex flex-col gap-1 p-3">
              <dt className="text-xs font-semibold text-muted">{t('dashboard.drawer.remarks')}</dt>
              <dd className="text-xs leading-relaxed text-muted">
                {t('dashboard.drawer.sampleRemark')}
              </dd>
            </GlassCard>
          </dl>
        ) : null}
      </AppDrawer>

      {/* 3-Part Scrollable Modal Verification (Balanced secondary Cancel & primary Confirm) */}
      <AppModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('dashboard.modal.title')}
        subtitle={t('dashboard.modal.subtitle')}
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" size="md" onClick={() => setModalOpen(false)}>
              {t('common.confirm')}
            </AppButton>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-fg">{t('dashboard.modal.bodyIntro')}</p>
          {MODAL_CHECKLIST_ITEMS.map((item) => (
            <GlassCard key={item.id} variant="inset" className="p-3">
              <p className="text-sm font-bold text-fg">
                {t('dashboard.modal.itemTitle')} {num(item.number)}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {t('dashboard.modal.itemDesc')}
              </p>
            </GlassCard>
          ))}
        </div>
      </AppModal>
    </div>
  );
}
