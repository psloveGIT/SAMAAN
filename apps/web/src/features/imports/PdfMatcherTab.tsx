import {
  LEGACY_PDF_DOC_TYPES,
  type LegacyPdfAttachment,
  type LegacyPdfDocType,
  type LegacyPdfFileInput,
  type LegacyPdfMatchCandidate,
} from '@samaan/shared';
import { CheckCircle2, FileSearch, FolderOpen, Link2, Sparkles, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppFilterPills,
  CodePill,
  GlassCard,
  GlassSkeleton,
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import { extractLocalPdfText } from '../../lib/pdfTextExtractor';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { formatBytes } from './importHelpers';

export interface PdfMatcherTabProps {
  canStage: boolean;
}

interface PdfCandidateRow extends LegacyPdfMatchCandidate {
  _rowKey: string;
}

function toCandidateRows(list: readonly LegacyPdfMatchCandidate[]): PdfCandidateRow[] {
  return list.map((c, idx) => ({
    ...c,
    _rowKey: `${c.filename}::${c.packet_index ?? idx + 1}::${c.matched_doc_type}::${c.matched_doc_no ?? 'none'}::${idx}`,
  }));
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
  const { prefs } = usePreferences();
  const { num, pct, effectiveDigits } = useFormat();
  const isFa = prefs.language === 'fa';
  const inputRef = useRef<HTMLInputElement>(null);

  const [candidates, setCandidates] = useState<PdfCandidateRow[]>([]);
  const [savedLinks, setSavedLinks] = useState<LegacyPdfAttachment[]>([]);
  const [filter, setFilter] = useState<'all' | 'matched' | 'unmatched'>('all');
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [scanningPdfs, setScanningPdfs] = useState(false);
  const [matching, setMatching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [linksSaved, setLinksSaved] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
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

  const runMatch = async (files: ReadonlyArray<LegacyPdfFileInput>) => {
    setMatching(true);
    setLinksSaved(false);
    setErrorMsg(null);
    setNoticeKey(null);
    try {
      const res = await samaanApi.importMatchPdfFiles([...files]);
      setCandidates(toCandidateRows(res.candidates));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Match failed');
    } finally {
      setMatching(false);
    }
  };

  const handleLocalFilePick = async (files: readonly File[]) => {
    setScanningPdfs(true);
    setLinksSaved(false);
    setErrorMsg(null);
    setNoticeKey(null);
    try {
      const payload: LegacyPdfFileInput[] = [];
      for (const file of files) {
        const extracted = await extractLocalPdfText(file, 3).catch(() => ({
          extractedText: '',
          hasTextLayer: false,
          pagesScanned: 0,
        }));
        payload.push({
          filename: file.name,
          file_size_bytes: file.size,
          ...(extracted.extractedText ? { extracted_text: extracted.extractedText } : {}),
          has_text_layer: extracted.hasTextLayer,
          pages_scanned: extracted.pagesScanned,
        });
      }
      await runMatch(payload);
    } finally {
      setScanningPdfs(false);
    }
  };

  const handleManualOverride = (
    rowKey: string,
    patch: { matched_doc_type?: LegacyPdfDocType; matched_doc_no?: string },
  ) => {
    setLinksSaved(false);
    setCandidates((prev) =>
      prev.map((item) => {
        if (item._rowKey !== rowKey) return item;
        const nextDocType = patch.matched_doc_type ?? item.matched_doc_type;
        const rawDocNo =
          patch.matched_doc_no !== undefined ? patch.matched_doc_no : (item.matched_doc_no ?? '');
        const trimmedDocNo = rawDocNo.trim();
        const hasDocNo = trimmedDocNo.length > 0;
        return {
          ...item,
          matched_doc_type: nextDocType,
          matched_doc_no: hasDocNo ? rawDocNo : null,
          status: hasDocNo ? 'matched' : 'unmatched',
          match_source: hasDocNo || patch.matched_doc_type ? 'manual' : 'none',
          confidence: hasDocNo ? 100 : 0,
          matched_label: hasDocNo
            ? `${nextDocType.toUpperCase()} ${trimmedDocNo}`
            : item.matched_label,
        };
      }),
    );
  };

  const handleSave = async () => {
    const matched = candidates
      .filter((c) => c.status === 'matched')
      .map(({ _rowKey: _, ...rest }) => ({
        ...rest,
        matched_doc_no: rest.matched_doc_no?.trim() || null,
      }));
    if (matched.length === 0) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await samaanApi.importSavePdfLinks(matched);
      setSavedLinks(res.links);
      setLinksSaved(true);
      setNoticeKey('imports.pdf.savedToast');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLink = async (link: LegacyPdfAttachment) => {
    setDeletingId(link.id);
    setErrorMsg(null);
    try {
      const res = await samaanApi.importDeletePdfLink(link.id);
      setSavedLinks(res.links);
      if (candidates.some((c) => c.filename === link.filename && c.status === 'matched')) {
        setLinksSaved(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingId(null);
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
                  const picked = Array.from(list);
                  e.currentTarget.value = '';
                  void handleLocalFilePick(picked);
                }}
              />
              <AppButton
                variant="primary"
                size="sm"
                data-testid="pdf-select-files-btn"
                disabled={scanningPdfs || matching}
                icon={<FolderOpen className="h-4 w-4" aria-hidden="true" />}
                onClick={() => inputRef.current?.click()}
              >
                {scanningPdfs ? t('imports.pdf.scanning') : t('imports.pdf.selectPdfsBtn')}
              </AppButton>
              <AppButton
                variant="secondary"
                size="sm"
                data-testid="pdf-simulate-btn"
                disabled={scanningPdfs || matching}
                icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void runMatch(SAMPLE_PDF_FILES)}
              >
                {scanningPdfs
                  ? t('imports.pdf.scanning')
                  : matching
                    ? t('imports.pdf.matching')
                    : t('imports.pdf.simulateBtn')}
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
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <AppFilterPills
                ariaLabel={t('imports.pdf.title')}
                value={filter}
                onChange={setFilter}
                items={[
                  { key: 'all', label: t('imports.pdf.filterAll'), badge: num(candidates.length) },
                  {
                    key: 'matched',
                    label: t('imports.pdf.filterMatched'),
                    badge: num(matchedCount),
                  },
                  {
                    key: 'unmatched',
                    label: t('imports.pdf.filterUnmatched'),
                    badge: num(candidates.length - matchedCount),
                  },
                ]}
              />
              {canStage && matchedCount > 0 ? (
                <AppButton
                  variant={linksSaved ? 'secondary' : 'primary'}
                  size="sm"
                  data-testid="pdf-save-links-btn"
                  disabled={saving || linksSaved}
                  icon={
                    linksSaved ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Link2 className="h-4 w-4" aria-hidden="true" />
                    )
                  }
                  onClick={() => void handleSave()}
                >
                  {saving
                    ? t('imports.pdf.saving')
                    : linksSaved
                      ? t('imports.pdf.savedLinksBtn')
                      : `${t('imports.pdf.saveLinksBtn')} (${num(matchedCount)})`}
                </AppButton>
              ) : null}
            </div>

            <div className="flex flex-col gap-2" data-testid="pdf-candidates-list">
              {visibleCandidates.map((c) => (
                <div
                  key={c._rowKey}
                  data-testid={`pdf-candidate-${c.status}`}
                  className="surface-inset flex flex-col gap-2 rounded-xl px-3.5 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <CodePill code={c.filename} />
                        <span className="tabular-nums text-[11px] text-muted">
                          {formatBytes(c.file_size_bytes, isFa, effectiveDigits)}
                        </span>
                        {c.packet_total && c.packet_total > 1 ? (
                          <StatusBadge
                            tone="info"
                            showDot={false}
                            label={t('imports.pdf.packetBadge', {
                              index: num(c.packet_index ?? 1),
                              total: num(c.packet_total),
                            })}
                          />
                        ) : null}
                        {c.is_image_scan ? (
                          <span data-testid="pdf-image-scan-badge" className="inline-flex">
                            <StatusBadge
                              tone="warning"
                              showDot={false}
                              label={t('imports.pdf.imageScanBadge')}
                            />
                          </span>
                        ) : null}
                      </div>
                      {c.matched_label ? (
                        <p className="truncate text-muted">{c.matched_label}</p>
                      ) : null}
                      {c.detected_form_codes && c.detected_form_codes.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1">
                          {c.detected_form_codes.map((fc) => (
                            <CodePill key={fc} code={fc} />
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge
                        tone={c.status === 'matched' ? 'info' : 'neutral'}
                        showDot={false}
                        label={t(`imports.pdf.docTypes.${c.matched_doc_type}`)}
                      />
                      {c.match_source && c.match_source !== 'none' ? (
                        <StatusBadge
                          tone="neutral"
                          showDot={false}
                          label={t(`imports.pdf.sources.${c.match_source}`)}
                        />
                      ) : null}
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
                  {canStage ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
                      <select
                        aria-label={t('imports.pdf.docTypeCol')}
                        data-testid={`pdf-override-type-${c.filename}`}
                        value={c.matched_doc_type}
                        onChange={(e) =>
                          handleManualOverride(c._rowKey, {
                            matched_doc_type: e.target.value as LegacyPdfDocType,
                          })
                        }
                        className="surface-inset h-8 rounded-xl px-2.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        {LEGACY_PDF_DOC_TYPES.map((dt) => (
                          <option key={dt} value={dt}>
                            {t(`imports.pdf.docTypes.${dt}`)}
                          </option>
                        ))}
                      </select>
                      <TextInput
                        aria-label={t('imports.pdf.matchedDocCol')}
                        data-testid={`pdf-override-docno-${c.filename}`}
                        value={c.matched_doc_no ?? ''}
                        placeholder={t('imports.pdf.manualDocNoPlaceholder')}
                        onChange={(e) =>
                          handleManualOverride(c._rowKey, {
                            matched_doc_no: e.target.value,
                          })
                        }
                        className="h-8 min-w-[180px] flex-1 sm:max-w-xs"
                        dir="ltr"
                      />
                    </div>
                  ) : null}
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
          <p className="py-4 text-center text-xs text-muted">{t('imports.pdf.noSavedLinks')}</p>
        ) : (
          <div className="flex flex-col gap-2" data-testid="pdf-saved-links-list">
            {savedLinks.map((link) => (
              <div
                key={link.id}
                className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <CodePill code={link.filename} />
                  <StatusBadge
                    tone="info"
                    showDot={false}
                    label={t(`imports.pdf.docTypes.${link.matched_doc_type}`)}
                  />
                  {link.matched_doc_no ? (
                    <CodePill code={link.matched_doc_no} tone="accent" />
                  ) : null}
                  {link.is_image_scan ? (
                    <StatusBadge
                      tone="warning"
                      showDot={false}
                      label={t('imports.pdf.imageScanBadge')}
                    />
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <StatusBadge
                    tone={link.status === 'linked' ? 'success' : 'neutral'}
                    label={
                      link.status === 'linked'
                        ? t('imports.pdf.linkedBadge')
                        : t('imports.pdf.unmatchedBadge')
                    }
                  />
                  {canStage ? (
                    <AppButton
                      variant="ghost"
                      size="xs"
                      className="text-muted hover:text-danger"
                      data-testid={`pdf-delete-link-${link.filename}`}
                      disabled={deletingId === link.id}
                      icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => void handleDeleteLink(link)}
                    >
                      {t('common.delete')}
                    </AppButton>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
