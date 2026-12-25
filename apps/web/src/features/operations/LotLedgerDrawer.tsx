import { compareDec, dec, STORAGE_CLASS_LABELS } from '@samaan/shared';
import { AlertTriangle, Clock, Package } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppDrawer,
  CodePill,
  GlassCard,
  GlassSkeleton,
  KpiCard,
  StatusBadge,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type { OpsLotLedgerDto } from '../../lib/apiTypes';
import { localizeDemoText, localizeUom } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { formatOpsError, opsMoveTone } from './opsHelpers';

export interface LotLedgerDrawerProps {
  lotId: string | null;
  onClose: () => void;
}

export function LotLedgerDrawer({ lotId, onClose }: LotLedgerDrawerProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { qty, date, dateTimeTehran } = useFormat();
  const lang = prefs.language;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<OpsLotLedgerDto | null>(null);

  useEffect(() => {
    if (!lotId) {
      setData(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    samaanApi
      .opsGetLotLedger(lotId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(formatOpsError(err, t, qty));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lotId, qty, t]);

  const lot = data?.lot ?? null;
  const bal = data?.balances ?? null;
  const uomText = localizeUom(lot?.uom, lang);
  const uomSuffix = uomText ? ` ${uomText}` : '';

  return (
    <AppDrawer
      open={lotId !== null}
      onClose={onClose}
      widthClass="max-w-xl"
      title={t('ops.ledger.title')}
      subtitle={t('ops.ledger.subtitle')}
      testId="lot-ledger-drawer"
      footer={
        <AppButton variant="secondary" size="md" onClick={onClose}>
          {t('common.close')}
        </AppButton>
      }
    >
      {loading ? (
        <GlassSkeleton lines={8} />
      ) : error ? (
        <GlassCard variant="inset" className="flex items-center gap-2 p-4 text-sm text-danger">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </GlassCard>
      ) : lot && bal ? (
        <div className="flex flex-col gap-4">
          <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Package className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                <p className="truncate text-sm font-bold text-fg">
                  {lang === 'fa'
                    ? lot.descriptionFa || localizeDemoText(lot.descriptionEn, lang) || '-'
                    : lot.descriptionEn || lot.descriptionFa || '-'}
                </p>
              </div>
              {lot.isSparePart ? (
                <span data-testid="ledger-spare-badge">
                  <StatusBadge tone="warning" showDot={false} label={t('ops.arrival.spareBadge')} />
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {lot.packingListNo ? <CodePill code={lot.packingListNo} tone="accent" /> : null}
              {lot.packageNo ? <CodePill code={lot.packageNo} /> : null}
              {lot.tagKks ? <CodePill code={lot.tagKks} /> : null}
              {lot.locationCode ? <CodePill code={lot.locationCode} /> : null}
              {lot.storageClass ? (
                <StatusBadge
                  tone="info"
                  showDot={false}
                  label={
                    lang === 'fa'
                      ? STORAGE_CLASS_LABELS[lot.storageClass].shortFa
                      : STORAGE_CLASS_LABELS[lot.storageClass].shortEn
                  }
                />
              ) : null}
            </div>

            {(lot.heatBatchNo || lot.expiryDate || lot.drumNo || lot.cableStartM !== null) && (
              <div className="grid grid-cols-2 gap-2 border-t border-line pt-2 text-xs">
                {lot.heatBatchNo ? (
                  <div>
                    <span className="text-muted">{t('ops.ledger.heatBatch')}: </span>
                    <CodePill code={lot.heatBatchNo} />
                  </div>
                ) : null}
                {lot.expiryDate ? (
                  <div>
                    <span className="text-muted">{t('ops.ledger.expiryDate')}: </span>
                    <span className="font-semibold tabular-nums text-fg">
                      <bdi dir="ltr">{date(lot.expiryDate).text}</bdi>
                    </span>
                  </div>
                ) : null}
                {lot.drumNo ? (
                  <div>
                    <span className="text-muted">{t('ops.ledger.drumNo')}: </span>
                    <CodePill code={lot.drumNo} />
                  </div>
                ) : null}
                {lot.cableStartM !== null && lot.cableEndM !== null ? (
                  <div>
                    <span className="text-muted">{t('ops.ledger.cableRange')}: </span>
                    <span className="font-semibold tabular-nums text-fg">
                      <bdi dir="ltr">
                        {qty(lot.cableStartM)} – {qty(lot.cableEndM)}
                      </bdi>
                    </span>
                  </div>
                ) : null}
              </div>
            )}
          </GlassCard>

          <div className="flex flex-col gap-2">
            <h4 className="text-xs font-bold text-fg">{t('ops.ledger.bucketsTitle')}</h4>
            <div className="grid grid-cols-2 gap-2">
              <KpiCard
                size="compact"
                label={t('ops.ledger.orgUnopened')}
                value={`${qty(bal.unopened_org)}${uomSuffix}`}
                valueTone={compareDec(bal.unopened_org, 0) > 0 ? 'warning' : 'muted'}
                testId="ledger-bal-org-unopened"
              />
              <KpiCard
                size="compact"
                label={t('ops.ledger.orgGood')}
                value={`${qty(bal.good_org)}${uomSuffix}`}
                valueTone={compareDec(bal.good_org, 0) > 0 ? 'success' : 'muted'}
                testId="ledger-bal-org-good"
              />
              <KpiCard
                size="compact"
                label={t('ops.ledger.orgQuarantine')}
                value={`${qty(bal.quarantine_org)}${uomSuffix}`}
                valueTone={compareDec(bal.quarantine_org, 0) > 0 ? 'danger' : 'muted'}
                testId="ledger-bal-org-quarantine"
              />
              <KpiCard
                size="compact"
                label={t('ops.ledger.contractorUnopened')}
                value={`${qty(bal.unopened_contractor)}${uomSuffix}`}
                valueTone={compareDec(bal.unopened_contractor, 0) > 0 ? 'warning' : 'muted'}
              />
              <KpiCard
                size="compact"
                label={t('ops.ledger.contractorGood')}
                value={`${qty(bal.good_contractor)}${uomSuffix}`}
                valueTone={compareDec(bal.good_contractor, 0) > 0 ? 'info' : 'muted'}
                testId="ledger-bal-contractor-good"
              />
              <KpiCard
                size="compact"
                label={t('ops.ledger.contractorQuarantine')}
                value={`${qty(bal.quarantine_contractor)}${uomSuffix}`}
                valueTone={compareDec(bal.quarantine_contractor, 0) > 0 ? 'danger' : 'muted'}
              />
              <KpiCard
                size="compact"
                label={t('ops.ledger.siteInstalled')}
                value={`${qty(bal.site_installed)}${uomSuffix}`}
                className="col-span-2"
                testId="ledger-bal-site-installed"
              />
              <KpiCard
                size="compact"
                highlight
                valueTone="accent"
                label={t('ops.ledger.totalOnHand')}
                value={`${qty(bal.total_on_hand)}${uomSuffix}`}
                className="col-span-2"
                testId="ledger-bal-total-on-hand"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <h4 className="text-xs font-bold text-fg">{t('ops.ledger.timelineTitle')}</h4>
            {!data || data.moves.length === 0 ? (
              <p className="text-xs text-muted">{t('ops.ledger.emptyMoves')}</p>
            ) : (
              <ul className="flex flex-col gap-2" data-testid="ledger-moves-list">
                {data.moves.map((m) => {
                  const isNeg = dec(m.qty_delta).isNegative();
                  const deltaFormatted = `${isNeg ? '−' : '+'}${qty(dec(m.qty_delta).abs().toFixed())}`;
                  const ownerLabel = t(`ops.ownerBuckets.${m.owner_bucket}`, {
                    defaultValue: m.owner_bucket,
                  });
                  const qualLabel = t(`ops.qualityBuckets.${m.quality_bucket}`, {
                    defaultValue: m.quality_bucket,
                  });
                  const moveLabel = t(`ops.moveTypes.${m.move_type}`, {
                    defaultValue: m.move_type,
                  });
                  return (
                    <li
                      key={m.id}
                      className="surface-inset flex flex-col gap-1.5 rounded-xl p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusBadge tone={opsMoveTone(m.move_type)} label={moveLabel} />
                        <span
                          className={`text-sm font-extrabold tabular-nums ${
                            isNeg ? 'text-danger' : 'text-success'
                          }`}
                        >
                          <bdi dir="ltr">{deltaFormatted}</bdi>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-muted">
                        <span>
                          {ownerLabel} · {qualLabel}
                        </span>
                        {m.ref_doc_no ? <CodePill code={m.ref_doc_no} tone="accent" /> : null}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{dateTimeTehran(m.created_at).jalaliDateTime}</span>
                        </span>
                        {m.note ? (
                          <span className="truncate">{localizeDemoText(m.note, lang)}</span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </AppDrawer>
  );
}
