import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiRequest, ApiError } from '../lib/api.ts';
import { formatDisplayNumber } from '../shared/jalali.ts';
import { MarkdownMessage } from './MarkdownMessage.tsx';

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
}

interface WarehouseAiMetrics {
  generalRows: number;
  detailedRows: number;
  transitRows: number;
  uniquePackings: number;
  grossWeightTons: number;
  netWeightTons: number;
  shortageItemsCount: number;
  shortageQtySum: number;
  damagedItemsCount: number;
  openMerCount: number;
  openRepCount: number;
  opiPendingCount: number;
  expiringChemicalsCount: number;
  transitArrivedPackingsCount: number;
  transitShippingPackingsCount: number;
  transitInspectionPackingsCount: number;
}

interface WarehouseAnalysis {
  summary: string;
  riskLevel: 'low' | 'medium' | 'high';
  priorityActions: string[];
  followUpSuggestions: string[];
}

type AiEngineMode = 'mistral' | 'local';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  retryPrompt?: string;
}

export const AiAssistantDrawer: React.FC<AiAssistantDrawerProps> = ({ open, onClose }) => {
  const { prefs, notify } = useApp();
  const isFa = prefs.language === 'fa';

  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<WarehouseAnalysis | null>(null);
  const [metrics, setMetrics] = useState<WarehouseAiMetrics | null>(null);
  const [analysisNotice, setAnalysisNotice] = useState<string | null>(null);
  const [activeEngine, setActiveEngine] = useState<AiEngineMode | null>(null);
  const [activeModel, setActiveModel] = useState<string>('');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  if (!open) return null;

  const fmt = (val: number) => formatDisplayNumber(val, prefs.language);

  const extractMetricsFromError = (err: ApiError): WarehouseAiMetrics | null => {
    if (err.payload && typeof err.payload === 'object' && 'metrics' in err.payload) {
      return (err.payload as { metrics?: WarehouseAiMetrics }).metrics || null;
    }
    return null;
  };

  const handleAnalyzeWarehouse = async () => {
    setAnalyzing(true);
    setAnalysisNotice(null);
    try {
      const res = await apiRequest<{
        analysis: WarehouseAnalysis;
        metrics: WarehouseAiMetrics;
        engine?: AiEngineMode;
        model?: string;
      }>('/api/ai/analyze-warehouse', {
        method: 'POST',
        body: JSON.stringify({ lang: prefs.language }),
      });
      setAnalysis(res.analysis);
      setMetrics(res.metrics);
      if (res.engine === 'mistral' || res.engine === 'local') {
        setActiveEngine(res.engine);
      }
      if (res.model) {
        setActiveModel(res.model);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        const m = extractMetricsFromError(err);
        if (m) setMetrics(m);
        setAnalysisNotice(err.message);
      } else {
        setAnalysisNotice(
          isFa ? 'خطای غیرمنتظره در اجرای تحلیل هوشمند انبار.' : 'Unexpected error while running warehouse analysis.',
        );
        notify('error', isFa ? 'خطا در اجرای تحلیل هوشمند' : 'AI analysis failed');
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSendQuestion = async (rawQuestion?: string, retryErrorId?: string) => {
    const text = (rawQuestion ?? prompt).trim();
    if (!text || sending) return;

    const nextHistory = [
      ...messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-10)
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          text: m.text,
        })),
    ];

    if (retryErrorId) {
      setMessages((prev) => prev.filter((m) => m.id !== retryErrorId));
    } else {
      const userMsg: ChatMessage = {
        id: `${Date.now()}-u`,
        role: 'user',
        text,
      };
      setMessages((prev) => [...prev, userMsg]);
      if (!rawQuestion) setPrompt('');
    }
    setSending(true);

    try {
      const res = await apiRequest<{
        answer: string;
        metrics?: WarehouseAiMetrics;
        engine?: AiEngineMode;
        model?: string;
      }>('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({
          prompt: text,
          lang: prefs.language,
          history: nextHistory,
        }),
      });
      if (res.metrics) setMetrics(res.metrics);
      if (res.engine === 'mistral' || res.engine === 'local') {
        setActiveEngine(res.engine);
      }
      if (res.model) {
        setActiveModel(res.model);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-a`,
          role: 'assistant',
          text: res.answer || (isFa ? 'پاسخی دریافت نشد.' : 'No response received.'),
        },
      ]);
    } catch (err) {
      if (err instanceof ApiError) {
        const m = extractMetricsFromError(err);
        if (m) setMetrics(m);
        setMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-e`,
            role: 'error',
            text: err.message,
            retryPrompt: text,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-e`,
            role: 'error',
            text: isFa ? 'خطای غیرمنتظره در ارتباط با سرویس هوش مصنوعی.' : 'Unexpected AI service error.',
            retryPrompt: text,
          },
        ]);
      }
    } finally {
      setSending(false);
    }
  };

  const quickPrompts = isFa
    ? [
        {
          label: 'وضعیت کسری و مغایرت‌ها',
          prompt: 'وضعیت اقلام دارای کسری، آسیب‌دیدگی، MER و REP باز را خلاصه کن و مهم‌ترین موارد را لیست کن.',
        },
        {
          label: 'مواد شیمیایی رو به انقضا',
          prompt: 'کدام مواد شیمیایی در آستانه انقضا (زیر ۳۰ روز) هستند و چه اقدامی لازم است؟',
        },
        {
          label: 'تفکیک موجودی جزایر',
          prompt: 'تفکیک تعداد ردیف‌ها و موجودی کارفرما و پیمانکار را بر اساس جزیره نشان بده.',
        },
        {
          label: 'گزارش وزن و پکینگ‌ها',
          prompt: 'خلاصه تعداد پکینگ‌ها، ردیف‌های ثبتی، محموله‌های در راه و وزن خالص/ناخالص کل انبار را گزارش بده.',
        },
      ]
    : [
        {
          label: 'Shortages & Discrepancies',
          prompt: 'Summarize active shortages, damaged items, and open MER/REP priorities with top items.',
        },
        {
          label: 'Expiring Chemicals',
          prompt: 'Which chemicals are expiring within 30 days and what actions are recommended?',
        },
        {
          label: 'Stock by Island',
          prompt: 'Show the breakdown of item rows and main vs contractor stock counts by island.',
        },
        {
          label: 'Weight & Packing Totals',
          prompt: 'Provide an overview of unique packing lists, in-transit shipments, and total net/gross tonnage.',
        },
      ];

  const riskBadgeStyle =
    analysis?.riskLevel === 'high'
      ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger)] border-[var(--status-danger)]/40'
      : analysis?.riskLevel === 'medium'
        ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning)]/40'
        : 'bg-[var(--status-success-bg)] text-[var(--status-success)] border-[var(--status-success)]/40';

  const riskLabel =
    analysis?.riskLevel === 'high'
      ? isFa ? 'ریسک بالا' : 'High Risk'
      : analysis?.riskLevel === 'medium'
        ? isFa ? 'ریسک متوسط' : 'Medium Risk'
        : isFa ? 'ریسک پایین / پایدار' : 'Low Risk';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex justify-end print:hidden"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={isFa ? 'دستیار هوشمند سمان' : 'SAMAAN AI Assistant'}
    >
      <div
        className="w-full max-w-2xl h-full bg-[var(--bg-surface)] border-s border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)] truncate">
                  {isFa ? 'دستیار و تحلیل‌گر هوشمند انبار' : 'Warehouse AI Assistant & Analyst'}
                </h2>
                {activeEngine && (
                  <span
                    data-testid="ai-engine-badge"
                    title={activeModel || undefined}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold shrink-0 ${
                      activeEngine === 'mistral'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {activeEngine === 'mistral'
                      ? 'Mistral AI'
                      : isFa
                        ? 'موتور محلی'
                        : 'Local Engine'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {isFa
                  ? 'پرسش‌وپاسخ دقیق با جستجوی زنده در موجودی، سایزها، پکینگ‌ها و اسناد انبار'
                  : 'Natural-language Q&A with live search across inventory, sizes, packings & documents'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                disabled={sending}
                title={isFa ? 'شروع گفت‌وگوی جدید' : 'Start new conversation'}
                className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isFa ? 'گفت‌وگوی جدید' : 'New Chat'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={isFa ? 'بستن دستیار هوشمند' : 'Close AI Assistant'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {/* Executive Analysis Section */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                <ShieldAlert className="w-4 h-4 text-[var(--accent-primary)]" />
                <span>{isFa ? 'تحلیل وضعیت و ریسک انبار' : 'Executive Risk Briefing'}</span>
              </div>
              <button
                type="button"
                onClick={handleAnalyzeWarehouse}
                disabled={analyzing}
                className="h-8 px-3 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--accent-contrast)] text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                {analyzing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>
                  {analyzing
                    ? isFa ? 'در حال تحلیل...' : 'Analyzing...'
                    : isFa ? 'تحلیل هوشمند وضعیت انبار' : 'Run Risk Analysis'}
                </span>
              </button>
            </div>

            {activeEngine === 'local' && (
              <div
                data-testid="ai-local-mode-notice"
                className="rounded-lg border border-[var(--status-warning)]/35 bg-[var(--status-warning-bg)] px-3 py-2 text-[11px] text-[var(--status-warning)] flex items-start gap-2"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {isFa
                    ? 'دستیار اکنون با «موتور محلی» مستقیم روی پایگاه داده پاسخ می‌دهد. برای فعال‌سازی تحلیل زبانی زنده Mistral AI، متغیر MISTRAL_API_KEY را در تنظیمات سرور ثبت کنید.'
                    : 'Assistant is currently answering via the Local Deterministic Engine directly from the live database. Configure MISTRAL_API_KEY on the server to enable live Mistral AI reasoning.'}
                </span>
              </div>
            )}

            {analysisNotice && (
              <div className="rounded-lg border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger)] flex flex-wrap items-center justify-between gap-2">
                <span>{analysisNotice}</span>
                <button
                  type="button"
                  onClick={() => void handleAnalyzeWarehouse()}
                  disabled={analyzing}
                  className="px-2.5 py-1 rounded-md border border-[var(--status-danger)]/40 hover:bg-[var(--status-danger)]/10 text-[11px] font-semibold flex items-center gap-1 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{isFa ? 'تلاش مجدد' : 'Retry'}</span>
                </button>
              </div>
            )}

            {metrics && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                  <div className="text-[var(--text-muted)]">{isFa ? 'پکینگ یکتا' : 'Packings'}</div>
                  <div className="font-bold text-sm tabular-nums mt-0.5">{fmt(metrics.uniquePackings)}</div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                  <div className="text-[var(--text-muted)]">{isFa ? 'اقلام کسری' : 'Shortages'}</div>
                  <div className="font-bold text-sm tabular-nums text-[var(--status-danger)] mt-0.5">
                    {fmt(metrics.shortageItemsCount)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                  <div className="text-[var(--text-muted)]">{isFa ? 'MER / REP باز' : 'Open MER/REP'}</div>
                  <div className="font-bold text-sm tabular-nums text-[var(--status-warning)] mt-0.5">
                    {fmt(metrics.openMerCount)} / {fmt(metrics.openRepCount)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                  <div className="text-[var(--text-muted)]">{isFa ? 'وزن خالص (تن)' : 'Net (t)'}</div>
                  <div className="font-bold text-sm tabular-nums mt-0.5">{fmt(metrics.netWeightTons)}</div>
                </div>
              </div>
            )}

            {analysis && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2.5 py-1 rounded-md border text-[11px] font-bold ${riskBadgeStyle}`}>
                    {riskLabel}
                  </span>
                </div>
                <p className="text-xs leading-6 text-[var(--text-primary)] whitespace-pre-wrap">
                  {analysis.summary}
                </p>

                {analysis.priorityActions?.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-[var(--text-secondary)]">
                      {isFa ? 'اقدامات اولویت‌دار پیشنهادی:' : 'Priority Actions:'}
                    </div>
                    <ul className="space-y-1">
                      {analysis.priorityActions.map((act, i) => (
                        <li key={i} className="text-xs text-[var(--text-primary)] flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0 mt-1" />
                          <span>{act}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {analysis.followUpSuggestions?.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-[var(--text-secondary)]">
                      {isFa ? 'پرسش‌های پیگیری پیشنهادی:' : 'Suggested Follow-ups:'}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.followUpSuggestions.map((sug, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => handleSendQuestion(sug)}
                          className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] text-[11px] text-start transition-colors"
                        >
                          {sug}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Quick Questions */}
          <section className="space-y-2">
            <div className="text-[11px] font-bold text-[var(--text-muted)]">
              {isFa ? 'پرسش‌های سریع انبار:' : 'Quick Warehouse Prompts:'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {quickPrompts.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  disabled={sending}
                  onClick={() => handleSendQuestion(qp.prompt)}
                  className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] hover:border-[var(--accent-primary)]/50 text-xs font-medium text-start text-[var(--text-primary)] transition-colors disabled:opacity-50"
                >
                  {qp.label}
                </button>
              ))}
            </div>
          </section>

          {/* Chat Conversation */}
          <section className="space-y-2.5">
            {messages.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] px-4 py-6 text-center space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  {isFa
                    ? 'هر پرسشی درباره موجودی کالا، سایز، محل نگهداری، پکینگ لیست، کسری یا اسناد انبار دارید بپرسید.'
                    : 'Ask any question about item stock, sizes, storage locations, packing lists, shortages, or documents.'}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]" dir="auto">
                  {isFa
                    ? 'مثال: «موجودی Pipe 8" چقدر است و در کدام انبار نگهداری می‌شود؟» یا «وضعیت پکینگ PL-100 چیست؟»'
                    : 'Example: "How much Pipe 8\\" do we have in stock and where is it stored?" or "Status of packing PL-100"'}
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl px-3.5 py-2.5 text-xs leading-6 flex items-start gap-2.5 ${
                    m.role === 'user'
                      ? 'bg-[var(--accent-soft)] border border-[var(--accent-primary)]/25 text-[var(--text-primary)]'
                      : m.role === 'error'
                        ? 'bg-[var(--status-danger-bg)] border border-[var(--status-danger)]/35 text-[var(--status-danger)]'
                        : 'bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]'
                  }`}
                >
                  {m.role === 'user' ? (
                    <UserIcon className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-1" />
                  ) : m.role === 'error' ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-1" />
                  ) : (
                    <Bot className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-1" />
                  )}
                  {m.role === 'assistant' ? (
                    <MarkdownMessage text={m.text} />
                  ) : m.role === 'error' ? (
                    <div className="flex-1 min-w-0 space-y-2">
                      <div dir="auto" className="whitespace-pre-wrap break-words">
                        {m.text}
                      </div>
                      {m.retryPrompt && (
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => void handleSendQuestion(m.retryPrompt, m.id)}
                          className="px-2.5 py-1 rounded-md border border-[var(--status-danger)]/40 hover:bg-[var(--status-danger)]/10 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>{isFa ? 'تلاش مجدد' : 'Retry'}</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div dir="auto" className="whitespace-pre-wrap break-words flex-1 min-w-0">
                      {m.text}
                    </div>
                  )}
                </div>
              ))
            )}
            {sending && (
              <div className="rounded-xl px-3.5 py-2.5 text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-muted)] flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
                <span>{isFa ? 'در حال جستجو و تحلیل داده‌های زنده انبار...' : 'Querying and analyzing live warehouse data...'}</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </section>
        </div>

        {/* Input Footer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendQuestion();
          }}
          className="p-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              isFa
                ? 'مثلاً: موجودی Pipe 8" چقدر است و در کدام انبار است؟'
                : 'e.g. How much Pipe 8" is in stock and where is it stored?'
            }
            className="flex-1 h-10 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="submit"
            disabled={sending || !prompt.trim()}
            aria-label={isFa ? 'ارسال پرسش' : 'Send question'}
            className="h-10 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-contrast)] text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isFa ? 'ارسال' : 'Send'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
