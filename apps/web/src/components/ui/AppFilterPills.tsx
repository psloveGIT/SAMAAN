import { useRef } from 'react';
import { useHorizontalScrollFade } from './AppTabs';

export interface AppFilterPillItem<T extends string = string> {
  key: T;
  label: string;
  badge?: string | number;
  testId?: string;
  title?: string;
}

export interface AppFilterPillsProps<T extends string = string> {
  items: readonly AppFilterPillItem<T>[];
  value: T;
  onChange: (key: T) => void;
  ariaLabel?: string;
  wrap?: boolean;
  className?: string;
}

/**
 * Single uniform filter bar primitive used across Admin Users, Audit Log,
 * Legacy Import Review, Records Sheet Switcher, and Bulk PDF Matcher.
 * Locked `rounded-xl` geometry with unified subtle theme-accent active state.
 */
export function AppFilterPills<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  wrap = true,
  className = '',
}: AppFilterPillsProps<T>) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const depsKey = items.map((item) => `${item.key}:${item.label}:${item.badge ?? ''}`).join('|');
  const fadeStyle = useHorizontalScrollFade(scrollerRef, wrap ? '' : depsKey);

  return (
    <fieldset aria-label={ariaLabel} className={`m-0 min-w-0 border-0 p-0 ${className}`.trim()}>
      <div
        ref={scrollerRef}
        style={wrap ? undefined : fadeStyle}
        className={`flex min-w-0 items-center gap-1.5 ${
          wrap ? 'flex-wrap' : 'no-scrollbar flex-nowrap overflow-x-auto sm:flex-wrap'
        }`}
      >
        {items.map((item) => {
          const active = item.key === value;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              data-testid={item.testId}
              title={item.title}
              onClick={() => onChange(item.key)}
              className={`inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1 text-xs transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                active
                  ? 'nav-item-active font-bold text-fg'
                  : 'surface-inset font-semibold text-muted hover:bg-[rgb(var(--halo-1-rgb)/0.14)] hover:text-fg'
              }`}
            >
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge !== '' ? (
                <span
                  className={`inline-flex h-5 min-w-5 items-center justify-center rounded-lg px-1.5 text-[10.5px] font-extrabold tabular-nums ${
                    active
                      ? 'bg-[rgb(var(--halo-1-rgb)/0.24)] text-fg'
                      : 'bg-[rgb(var(--status-warning-rgb)/0.2)] text-warning'
                  }`}
                >
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
