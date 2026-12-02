import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Edit3, Loader2, Lock, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiRequest, ApiError } from '../lib/api.ts';
import { formatDisplayNumber } from '../shared/jalali.ts';
import { DEFAULT_TRANSIT_STATUSES } from '../shared/normalizers.ts';
import type { CategoryGroupKey, CategoryStore } from '../shared/types.ts';
import { SearchInputWithClear } from './SearchInputWithClear.tsx';
import { TablePaginationBar, useClientPagination } from './TablePaginationBar.tsx';

interface CategoriesPayload {
  categories: CategoryStore;
  counts: Record<CategoryGroupKey, Record<string, number>>;
}

interface AtomicCategoryMutationResponse {
  ok?: boolean;
  categories?: CategoryStore;
  counts?: Record<CategoryGroupKey, Record<string, number>>;
  updatedCount?: number;
}

interface CategoryManagerViewProps {
  refreshSignal: number;
  onCategoriesUpdated: () => void;
}

export const CategoryManagerView: React.FC<CategoryManagerViewProps> = ({
  refreshSignal,
  onCategoriesUpdated,
}) => {
  const { prefs, t, user, notify } = useApp();
  const isFa = prefs.language === 'fa';
  const canEdit = user?.role === 'admin' || user?.role === 'operator';
  const isAdmin = user?.role === 'admin';

  const groups: { key: CategoryGroupKey; label: string }[] = [
    { key: 'island', label: t.categories.island },
    { key: 'system', label: t.categories.system },
    { key: 'subSystem', label: t.categories.subSystem },
    { key: 'unit', label: t.categories.unit },
    { key: 'supplier', label: t.categories.supplier },
    { key: 'dispatchLocation', label: t.categories.dispatchLocation },
    { key: 'origin', label: t.categories.origin },
    { key: 'storageLocation', label: t.categories.storageLocation },
    { key: 'carrierContractor', label: t.categories.carrierContractor },
    { key: 'countingUnit', label: t.categories.countingUnit },
    { key: 'packageType', label: t.categories.packageType },
    { key: 'generalDescription', label: t.categories.generalDescription },
    { key: 'stocktakeStatus', label: t.categories.stocktakeStatus },
    { key: 'transitStatus', label: t.categories.transitStatus },
    { key: 'receiver', label: t.categories.receiver },
    { key: 'merStatus', label: t.categories.merStatus },
    { key: 'repStatus', label: t.categories.repStatus },
    { key: 'balanceStatus', label: t.categories.balanceStatus },
    { key: 'chemicalType', label: t.categories.chemicalType },
  ];

  const [activeGroup, setActiveGroup] = useState<CategoryGroupKey>('island');
  const [filterText, setFilterText] = useState('');
  const [newValue, setNewValue] = useState('');
  const [data, setData] = useState<CategoriesPayload | null>(null);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [savingAction, setSavingAction] = useState<{
    kind: 'add' | 'rename' | 'delete';
    value?: string;
  } | null>(null);
  // Skip redundant refetch right after we already applied an atomic server mutation response
  const skipNextSignalFetchRef = useRef(false);

  const loadCategories = useCallback(async () => {
    try {
      const res = await apiRequest<CategoriesPayload>('/api/categories');
      setData(res);
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
    }
  }, [notify]);

  useEffect(() => {
    if (skipNextSignalFetchRef.current) {
      skipNextSignalFetchRef.current = false;
      return;
    }
    void loadCategories();
  }, [loadCategories, refreshSignal]);

  const applyServerPayload = useCallback(
    async (res: AtomicCategoryMutationResponse) => {
      if (res.categories && res.counts) {
        setData({ categories: res.categories, counts: res.counts });
        skipNextSignalFetchRef.current = true;
        onCategoriesUpdated();
      } else {
        onCategoriesUpdated();
        await loadCategories();
      }
    },
    [loadCategories, onCategoriesUpdated],
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newValue.trim();
    if (!trimmed || savingAction) return;
    setSavingAction({ kind: 'add', value: trimmed });
    try {
      const res = await apiRequest<AtomicCategoryMutationResponse>(`/api/categories/${activeGroup}`, {
        method: 'POST',
        body: JSON.stringify({ value: trimmed }),
      });
      setNewValue('');
      notify('success', isFa ? 'دسته‌بندی جدید اضافه شد.' : 'Category added.');
      await applyServerPayload(res);
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
      else if (err instanceof Error) notify('error', err.message);
    } finally {
      setSavingAction(null);
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = renameValue.trim();
    if (!renameTarget || !trimmed || savingAction) return;
    if (trimmed === renameTarget) {
      setRenameTarget(null);
      setRenameValue('');
      return;
    }
    // Never optimistically hide or mutate the category value before server confirmation.
    setSavingAction({ kind: 'rename', value: renameTarget });
    try {
      const res = await apiRequest<AtomicCategoryMutationResponse>('/api/categories/rename', {
        method: 'POST',
        body: JSON.stringify({
          group: activeGroup,
          oldValue: renameTarget,
          newValue: trimmed,
        }),
      });
      const updatedCount = res.updatedCount || 0;
      notify(
        'success',
        isFa
          ? `تغییر نام/ادغام انجام شد (${formatDisplayNumber(updatedCount, 'fa')} رکورد در جداول به‌روزرسانی شد).`
          : `Renamed/merged (${updatedCount} records updated across tables).`,
      );
      setRenameTarget(null);
      setRenameValue('');
      await applyServerPayload(res);
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
      else if (err instanceof Error) notify('error', err.message);
    } finally {
      setSavingAction(null);
    }
  };

  const handleDelete = async (val: string) => {
    if (savingAction) return;
    // Keep row visible with inline spinner until PostgreSQL transaction confirms deletion.
    setSavingAction({ kind: 'delete', value: val });
    try {
      const res = await apiRequest<AtomicCategoryMutationResponse>('/api/categories/delete', {
        method: 'POST',
        body: JSON.stringify({
          group: activeGroup,
          value: val,
        }),
      });
      const count = res?.updatedCount || 0;
      notify(
        'success',
        isFa
          ? count > 0
            ? `مقدار حذف شد و از ${formatDisplayNumber(count, 'fa')} رکورد در جداول پاک‌سازی گردید.`
            : 'مقدار حذف شد.'
          : count > 0
            ? `Removed and cleared from ${count} records across tables.`
            : 'Removed.',
      );
      await applyServerPayload(res);
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
      else if (err instanceof Error) notify('error', err.message);
    } finally {
      setSavingAction(null);
    }
  };

  const currentValues = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return (data?.categories[activeGroup] || []).filter((v) =>
      !q ? true : v.toLowerCase().includes(q),
    );
  }, [data, activeGroup, filterText]);

  const pagination = useClientPagination(currentValues, 25);

  useEffect(() => {
    pagination.setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroup, filterText]);

  const currentCounts = data?.counts[activeGroup] || {};
  const isProtectedTransitDefault = (val: string) =>
    activeGroup === 'transitStatus' && (DEFAULT_TRANSIT_STATUSES as readonly string[]).includes(val);
  const isBusy = Boolean(savingAction);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
      {/* Group Selector */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-1 h-fit lg:max-h-[78vh] lg:overflow-y-auto">
        {groups.map((g) => (
          <button
            key={g.key}
            type="button"
            disabled={isBusy}
            onClick={() => { setActiveGroup(g.key); setFilterText(''); }}
            className={`w-full px-3 py-2 rounded-lg text-start text-xs font-medium flex items-center justify-between transition-colors disabled:opacity-60 ${
              activeGroup === g.key
                ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            <span>{g.label}</span>
            <span className="tabular-nums text-[11px] opacity-80">
              {formatDisplayNumber((data?.categories[g.key] || []).length, prefs.language)}
            </span>
          </button>
        ))}
      </div>

      {/* Category Values Manager */}
      <div className="lg:col-span-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
        {activeGroup === 'transitStatus' && (
          <div className="rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] leading-relaxed">
            {isFa
              ? 'سه وضعیت پیش‌فرض «در دست ارسال»، «در دست بازرسی» و «رسیده» به‌عنوان دسته‌های اصلی بخش در راه ثابت هستند و هنگام ورود فایل یا ثبت پکینگ، وضعیت‌ها به‌صورت خودکار به یکی از این سه دسته تبدیل می‌شوند. در صورت نیاز می‌توانید وضعیت‌های سفارشی جدیدی نیز در اینجا اضافه کنید.'
              : 'The 3 default statuses ("در دست ارسال", "در دست بازرسی", "رسیده") are core categories for In-Transit shipments and incoming records normalize into them automatically. You can add additional custom statuses here.'}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <SearchInputWithClear
            value={filterText}
            onChange={setFilterText}
            placeholder={isFa ? 'فیلتر در مقادیر دسته‌بندی...' : 'Filter category values...'}
            className="flex-1 min-w-[200px]"
            inputClassName="text-xs"
          />

          {canEdit && (
            <form onSubmit={handleAdd} className="flex items-center gap-2">
              <input
                type="text"
                dir={!newValue ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                value={newValue}
                disabled={isBusy}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder={isFa ? 'نام مقدار جدید...' : 'New category value...'}
                className="h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isBusy || !newValue.trim()}
                className="h-9 px-3 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-medium flex items-center gap-1 disabled:opacity-60"
              >
                {savingAction?.kind === 'add' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>{t.controls.add}</span>
              </button>
            </form>
          )}
        </div>

        <div className="border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="divide-y divide-[var(--border-subtle)]">
            {pagination.pageItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">{t.controls.noData}</div>
            ) : (
              pagination.pageItems.map((val) => {
                const locked = isProtectedTransitDefault(val);
                const isRowRenaming = savingAction?.kind === 'rename' && savingAction.value === val;
                const isRowDeleting = savingAction?.kind === 'delete' && savingAction.value === val;
                const isRowSaving = isRowRenaming || isRowDeleting;
                return (
                  <div
                    key={val}
                    className={`px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[var(--bg-subtle)]/50 ${
                      isRowSaving ? 'bg-[var(--accent-soft)]/40' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-semibold break-words bidi-plaintext">{val}</span>
                      {locked && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[10px] text-[var(--text-muted)] shrink-0">
                          <Lock className="w-2.5 h-2.5" />
                          <span>{isFa ? 'پیش‌فرض سیستمی' : 'System Default'}</span>
                        </span>
                      )}
                      {(currentCounts[val] || 0) > 0 && (
                        <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                          ({formatDisplayNumber(currentCounts[val], prefs.language)} {isFa ? 'رکورد' : 'records'})
                        </span>
                      )}
                      {isRowSaving && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] font-medium shrink-0">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>
                            {isRowDeleting
                              ? isFa
                                ? 'در حال حذف از سرور...'
                                : 'Deleting on server...'
                              : isFa
                                ? 'در حال ذخیره در سرور...'
                                : 'Saving on server...'}
                          </span>
                        </span>
                      )}
                    </div>
                    {canEdit && !locked && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => { setRenameTarget(val); setRenameValue(val); }}
                          title={isFa ? 'تغییر نام یا ادغام' : 'Rename / Merge'}
                          aria-label={isFa ? `تغییر نام ${val}` : `Rename ${val}`}
                          className="p-1.5 rounded-md hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] disabled:opacity-50"
                        >
                          {isRowRenaming ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                          ) : (
                            <Edit3 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(val)}
                            title={isFa ? 'حذف از دسته‌بندی و جداول' : 'Delete from categories and tables'}
                            aria-label={isFa ? `حذف ${val}` : `Delete ${val}`}
                            className="p-1.5 rounded-md hover:bg-[var(--status-danger-bg)] text-[var(--status-danger)] disabled:opacity-50"
                          >
                            {isRowDeleting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {currentValues.length > 0 && (
            <TablePaginationBar
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              pageSize={pagination.pageSize}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
              lang={prefs.language}
            />
          )}
        </div>
      </div>

      {/* Rename / Merge Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {isFa ? 'تغییر نام / ادغام دسته‌بندی' : 'Rename or Merge Category'}
              </h3>
              <button
                type="button"
                disabled={savingAction?.kind === 'rename'}
                onClick={() => setRenameTarget(null)}
                className="disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isFa
                ? `تمامی رکوردهای دارای «${renameTarget}» در تمام جداول به‌صورت یکپارچه روی سرور به مقدار جدید منتقل می‌شوند.`
                : `All records using "${renameTarget}" across all tables will be atomically updated on the server to the new name.`}
            </p>
            <form onSubmit={handleRename} className="space-y-3">
              <input
                type="text"
                required
                disabled={savingAction?.kind === 'rename'}
                dir={!renameValue ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)] disabled:opacity-60"
              />
              {savingAction?.kind === 'rename' && (
                <div className="flex items-center gap-2 text-xs text-[var(--accent-primary)] bg-[var(--accent-soft)] rounded-lg px-3 py-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    {isFa
                      ? 'در حال اعمال تراکنش روی سرور... لطفاً تا تایید سرور صبر کنید.'
                      : 'Applying atomic transaction on server... Please wait for confirmation.'}
                  </span>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingAction?.kind === 'rename'}
                  onClick={() => setRenameTarget(null)}
                  className="h-9 px-4 rounded-lg border border-[var(--border-subtle)] text-xs disabled:opacity-50"
                >
                  {t.controls.cancel}
                </button>
                <button
                  type="submit"
                  disabled={savingAction?.kind === 'rename' || !renameValue.trim()}
                  className="h-9 px-5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {savingAction?.kind === 'rename' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {savingAction?.kind === 'rename'
                      ? isFa
                        ? 'در حال ذخیره...'
                        : 'Saving...'
                      : t.controls.save}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
