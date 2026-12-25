import type { ReactNode } from 'react';
import { GlassCard } from './GlassCard';
import { StatusBadge, type StatusTone } from './StatusBadge';

export type KpiValueTone =
  | 'default'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'muted';

export interface KpiCardProps {
  label: string;
  value: ReactNode;
  valueTestId?: string;
  valueTone?: KpiValueTone;
  subtitle?: string;
  badge?: string;
  badgeTone?: StatusTone;
  icon?: ReactNode;
  sensitive?: boolean;
  size?: 'md' | 'compact';
  highlight?: boolean;
  className?: string;
  testId?: string;
}

const VALUE_TONE_CLASSES: Record<KpiValueTone, string> = {
  default: 'text-fg',
  accent: 'text-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
  muted: 'text-muted',
};

/**
 * Single uniform stat/KPI card primitive shared by Dashboard (`size="md"`)
 * and operational/import summaries & ledger balances (`size="compact"`).
 * Shares identical border, top-edge specular halo hairline, and tabular typography.
 */
export function KpiCard({
  label,
  value,
  valueTestId,
  valueTone = 'default',
  subtitle,
  badge,
  badgeTone = 'neutral',
  icon,
  sensitive = false,
  size = 'md',
  highlight = false,
  className = '',
  testId,
}: KpiCardProps) {
  if (size === 'compact') {
    return (
      <GlassCard
        variant="inset"
        halo
        data-testid={testId}
        className={`flex min-w-0 flex-col justify-between gap-1.5 overflow-hidden p-3 ${
          highlight ? 'border-[rgb(var(--halo-1-rgb)/0.52)] bg-[rgb(var(--halo-1-rgb)/0.1)]' : ''
        } ${className}`.trim()}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-start text-[11px] font-semibold leading-snug text-muted">{label}</p>
          {icon ? (
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--halo-1-rgb)/0.14)] text-accent">
              {icon}
            </span>
          ) : null}
        </div>
        <p
          data-testid={valueTestId}
          data-sensitive={sensitive ? 'true' : undefined}
          className={`text-start text-lg font-extrabold tracking-tight tabular-nums ${
            VALUE_TONE_CLASSES[valueTone]
          } ${sensitive ? 'privacy-sensitive' : ''}`.trim()}
        >
          {value}
        </p>
        {subtitle || badge ? (
          <div className="mt-0.5 flex items-center justify-between gap-1.5 border-t border-line/60 pt-1.5">
            <span className="truncate text-[10.5px] text-muted">{subtitle}</span>
            {badge ? (
              <StatusBadge
                tone={badgeTone}
                label={badge}
                sensitive={sensitive}
                showDot={false}
                className="shrink-0 tabular-nums"
              />
            ) : null}
          </div>
        ) : null}
      </GlassCard>
    );
  }

  return (
    <GlassCard
      halo
      data-testid={testId}
      className={`flex flex-col justify-between gap-3 p-[var(--density-card-pad)] ${className}`.trim()}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-start">
          <p className="text-start text-xs font-semibold text-muted">{label}</p>
          <p
            data-testid={valueTestId}
            data-sensitive={sensitive ? 'true' : undefined}
            className={`mt-1.5 text-start text-2xl font-extrabold tracking-tight tabular-nums ${
              VALUE_TONE_CLASSES[valueTone]
            } ${sensitive ? 'privacy-sensitive' : ''}`.trim()}
          >
            {value}
          </p>
        </div>
        {icon ? (
          <span className="surface-inset flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-accent">
            {icon}
          </span>
        ) : null}
      </div>
      {subtitle || badge ? (
        <div className="flex items-center justify-between gap-1.5 border-t border-line pt-2.5">
          <span className="text-[11px] leading-snug text-muted">{subtitle}</span>
          {badge ? (
            <StatusBadge
              tone={badgeTone}
              label={badge}
              sensitive={sensitive}
              showDot={false}
              className="shrink-0 tabular-nums"
            />
          ) : null}
        </div>
      ) : null}
    </GlassCard>
  );
}
