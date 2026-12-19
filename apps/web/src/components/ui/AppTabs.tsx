import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { GlassCard } from './GlassCard';

export type AppTabsVariant = 'primary' | 'sub';

export interface AppTabItem<T extends string = string> {
  key: T;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
  disabled?: boolean;
  testId?: string;
  title?: string;
}

export interface AppTabsProps<T extends string = string> {
  items: readonly AppTabItem<T>[];
  value: T;
  onChange: (key: T) => void;
  ariaLabel: string;
  variant?: AppTabsVariant;
  className?: string;
}

/**
 * Computes physical left/right horizontal overflow using child rects so
 * fade edges behave identically in Chromium, Edge, Firefox, and Safari RTL/LTR.
 */
export function useHorizontalScrollFade(
  ref: RefObject<HTMLElement | null>,
  depsKey: string,
): CSSProperties | undefined {
  const [fade, setFade] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  useEffect(() => {
    const el = ref.current;
    if (!el || depsKey.length < 0) return undefined;

    const update = () => {
      if (el.scrollWidth <= el.clientWidth + 2) {
        setFade((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
        return;
      }
      const cRect = el.getBoundingClientRect();
      const children = Array.from(el.children);
      if (children.length === 0) return;
      let minLeft = Number.POSITIVE_INFINITY;
      let maxRight = Number.NEGATIVE_INFINITY;
      for (const ch of children) {
        const r = ch.getBoundingClientRect();
        if (r.left < minLeft) minLeft = r.left;
        if (r.right > maxRight) maxRight = r.right;
      }
      const left = minLeft < cRect.left - 2;
      const right = maxRight > cRect.right + 2;
      setFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };

    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);

    return () => {
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      ro?.disconnect();
    };
  }, [depsKey, ref]);

  if (!fade.left && !fade.right) return undefined;

  const mask =
    fade.left && fade.right
      ? 'linear-gradient(to right, transparent 0, black 22px, black calc(100% - 22px), transparent 100%)'
      : fade.left
        ? 'linear-gradient(to right, transparent 0, black 22px, black 100%)'
        : 'linear-gradient(to right, black 0, black calc(100% - 22px), transparent 100%)';

  return { WebkitMaskImage: mask, maskImage: mask };
}

/**
 * Single uniform tabbed navigation primitive (`variant="primary"` for page tabs,
 * `variant="sub"` for secondary segmented/stepper controls).
 * Uses locked `rounded-xl` geometry and subtle scroll-edge fade masks on narrow viewports.
 */
export function AppTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = 'primary',
  className = '',
}: AppTabsProps<T>) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const depsKey = items.map((item) => `${item.key}:${item.label}:${item.badge ?? ''}`).join('|');
  const fadeStyle = useHorizontalScrollFade(scrollerRef, depsKey);

  const isPrimary = variant === 'primary';

  const tabButtons = items.map((item) => {
    const active = item.key === value;
    const activeClasses = isPrimary
      ? 'nav-item-active font-bold text-fg'
      : 'sub-tab-active font-bold text-accent';
    const inactiveClasses = isPrimary
      ? 'border-transparent text-muted hover:bg-[rgb(var(--halo-1-rgb)/0.12)] hover:text-fg'
      : 'border-transparent font-medium text-muted hover:bg-[rgb(var(--surface-rgb)/0.48)] hover:text-fg';

    return (
      <button
        key={item.key}
        type="button"
        role="tab"
        aria-selected={active}
        disabled={item.disabled}
        data-testid={item.testId}
        title={item.title}
        onClick={() => onChange(item.key)}
        className={`inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap rounded-xl border transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 ${
          isPrimary
            ? 'min-h-[38px] gap-2 px-3.5 py-1.5 text-xs font-bold'
            : 'min-h-[30px] gap-1.5 px-3 py-1 text-xs'
        } ${active ? activeClasses : inactiveClasses}`}
      >
        {item.icon ? <span className="inline-flex shrink-0 items-center">{item.icon}</span> : null}
        <span className="[font-variant-numeric:proportional-nums]">{item.label}</span>
        {item.badge !== undefined && item.badge !== '' ? (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-lg bg-[rgb(var(--status-warning-rgb)/0.2)] px-1.5 text-[10px] font-extrabold tabular-nums text-warning">
            {item.badge}
          </span>
        ) : null}
      </button>
    );
  });

  if (isPrimary) {
    return (
      <GlassCard variant="glass" className={`p-1.5 sm:p-2 ${className}`.trim()}>
        <div
          ref={scrollerRef}
          role="tablist"
          aria-label={ariaLabel}
          style={fadeStyle}
          className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto sm:flex-wrap sm:gap-2"
        >
          {tabButtons}
        </div>
      </GlassCard>
    );
  }

  return (
    <div
      className={`rounded-xl border border-line/60 bg-[rgb(var(--inset-rgb)/0.48)] px-1.5 py-1 ${className}`.trim()}
    >
      <div
        ref={scrollerRef}
        role="tablist"
        aria-label={ariaLabel}
        style={fadeStyle}
        className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto sm:flex-wrap sm:gap-1.5"
      >
        {tabButtons}
      </div>
    </div>
  );
}
