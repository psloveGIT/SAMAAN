import type { LegacyPdfAttachment, LegacyPdfMatchCandidate } from '@samaan/shared';
import { CheckCircle2, FileSearch, FolderOpen, Link2, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton, CodePill, GlassCard, GlassSkeleton, StatusBadge } from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import { useFormat } from '../../lib/useFormat';
import { formatBytes } from './importHelpers';

export interface PdfMatcherTabProps {
  canStage: boolean;
}

const SAMPLE_PDF_FILES = [
  { filename: 'MAP-NK-003.pdf', file_size_bytes: 124_500 },
  { filename: 'PS-NK-024.pdf', file_size_bytes: 286_400 },
  { filename: 'NK-NNC-0001-1.pdf', file_size_bytes: 98_200 },
  { filename: 'NNE-SMR-0005.pdf', file_size_bytes: 112_000 },
  { filename: 'UNMATCHED-SCAN-099.pdf', file_size_bytes: 64_000 },
] as const;

export function PdfMatcherTab({ canStage }: PdfMatcherTabProps) {
  const { t } = useTranslation();
  const { num, pct } = useFormat();
  const inputRef = useRef<HTMLInputElement>(null);

  const [candidates, setCandidates] = useState<LegacyPdfMatchCandidate[]>([]);
  const [savedLinks, setSavedLinks] = useState<LegacyPdfAttachment[]>([]);
  const [filter, setFilter] = useState<'all' | 'matched' | 'unmatched'>('all');
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [matching, setMatching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [noticeKey, setNoticeKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLinks = useCallback(async () => {
    setLoadingLinks(true);
    try {
      const res = await samaanApi.importListPdfLinks();
      setSavedLinks(res.links);
    } finally {
      setLoadingLinks(false);
    }
  }, []);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  const runMatch = async (files: ReadonlyArray<{ filename: string; file_size_bytes: number }>) => {
    setMatching(true);
    setErrorMsg(null);
    setNoticeKey(null);
    try {
      const res = await samaanApi.importMatchPdfFiles([...files]);
      setCandidates(res.candidates);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Match failed');
    } finally {
      setMatching(false);
    }
  };

  const handleSave = async () => {
    const matched = candidates.filter((c) => c.status === 'matched');
    if (matched.length === 0) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await samaanApi.importSavePdfLinks(matched);
      setSavedLinks(res.links);
      setNoticeKey('imports.pdf.savedToast');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const visibleCandidates = candidates.filter((c) => {
    if (filter === 'matched') return c.status === 'matched';
    if (filter === 'unmatched') return c.status === 'unmatched';
    return true;
  });

  const matchedCount = candidates.filter((c) => c.status === 'matched').length;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <GlassCard halo className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileSearch className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
              <h3 className="text-sm font-bold text-fg sm:text-base">{t('imports.pdf.title')}</h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">{t('imports.pdf.subtitle')}</p>
          </div>
          {canStage ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".pdf"
                className="sr-only"
                onChange={(e) => {
                  const list = e.target.files;
                  if (!list || list.length === 0) return;
                  const payload = Array.from(list).map((f) => ({
                    filename: f.name,
                    file_size_bytes: f.size,
                  }));
                  void runMatch(payload);
                }}
              />
              <AppButton
                variant="secondary"
                size="sm"
                icon={<FolderOpen className="h-4 w-4" aria-hidden="true" />}
                onClick={() => inputRef.current?.click()}
              >
                {t('imports.pdf.selectPdfsBtn')}
              </AppButton>
              <AppButton
                variant="primary"
                size="sm"
                data-testid="pdf-simulate-btn"
                disabled={matching}
                icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void runMatch(SAMPLE_PDF_FILES)}
              >
                {matching ? t('imports.pdf.matching') : t('imports.pdf.simulateBtn')}
              </AppButton>
            </div>
          ) : null}
        </div>

        {errorMsg ? (
          <p role="alert" className="text-xs font-semibold text-danger">
            {errorMsg}
          </p>
        ) : null}
        {noticeKey ? (
          <p role="status" className="flex items-center gap-1.5 text-xs font-semibold text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t(noticeKey)}</span>
          </p>
        ) : null}

        {candidates.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'matched', 'unmatched'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      filter === key
                        ? 'bg-accent text-on-accent'
                        : 'surface-inset text-fg hover:bg-[rgb(var(--halo-1-rgb)/0.14)]'
                    }`}
                  >
                    {t(
                      key === 'all'
                        ? 'imports.pdf.filterAll'
                        : key === 'matched'
                          ? 'imports.pdf.filterMatched'
                          : 'imports.pdf.filterUnmatched',
                    )}{' '}
                    (
                    {num(
                      key === 'all'
                        ? candidates.length
                        : key === 'matched'
                          ? matchedCount
                          : candidates.length - matchedCount,
                    )}
                    )
                  </button>
                ))}
              </div>
              {canStage && matchedCount > 0 ? (
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="pdf-save-links-btn"
                  disabled={saving}
                  icon={<Link2 className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleSave()}
                >
                  {saving
                    ? t('imports.pdf.saving')
                    : `${t('imports.pdf.saveLinksBtn')} (${num(matchedCount)})`}
                </AppButton>
              ) : null}
            </div>

            <div className="flex flex-col gap-2" data-testid="pdf-candidates-list">
              {visibleCandidates.map((c) => (
                <div
                  key={c.filename}
                  data-testid={`pdf-candidate-${c.status}`}
                  className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <CodePill code={c.filename} />
                      <span className="tabular-nums text-[11px] text-muted">
                        {formatBytes(c.file_size_bytes)}
                      </span>
                    </div>
                    {c.matched_label ? (
                      <p className="truncate text-muted">{c.matched_label}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge
                      tone={c.status === 'matched' ? 'info' : 'neutral'}
                      showDot={false}
                      label={t(`imports.pdf.docTypes.${c.matched_doc_type}`)}
                    />
                    {c.confidence > 0 ? (
                      <StatusBadge tone="success" showDot={false} label={pct(c.confidence)} />
                    ) : null}
                    <StatusBadge
                      tone={c.status === 'matched' ? 'success' : 'warning'}
                      label={
                        c.status === 'matched'
                          ? t('imports.pdf.matchedBadge')
                          : t('imports.pdf.unmatchedBadge')
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="py-4 text-center text-xs text-muted">{t('imports.pdf.noCandidates')}</p>
        )}
      </GlassCard>

      <GlassCard className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
        <h4 className="text-sm font-bold text-fg">
          {t('imports.pdf.savedSectionTitle')} ({num(savedLinks.length)})
        </h4>
        {loadingLinks ? (
          <GlassSkeleton lines={3} />
        ) : savedLinks.length === 0 ? (
          <p className="text-xs text-muted">{t('imports.pdf.noSavedLinks')}</p>
        ) : (
          <div className="flex flex-col gap-2" data-testid="pdf-saved-links-list">
            {savedLinks.map((link) => (
              <div
                key={link.id}
                className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <CodePill code={link.filename} />
                  {link.matched_doc_no ? (
                    <CodePill code={link.matched_doc_no} tone="accent" />
                  ) : null}
                </div>
                <StatusBadge
                  tone={link.status === 'linked' ? 'success' : 'neutral'}
                  label={
                    link.status === 'linked'
                      ? t('imports.pdf.linkedBadge')
                      : t('imports.pdf.unmatchedBadge')
                  }
                />
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
