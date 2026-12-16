export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'pending';

export interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  sensitive?: boolean;
  showDot?: boolean;
  className?: string;
}

const TONE_CLASSES: Record<StatusTone, { wrap: string; dot: string }> = {
  success: {
    wrap: 'bg-[rgb(var(--status-success-rgb)/0.14)] text-success border-[rgb(var(--status-success-rgb)/0.38)]',
    dot: 'bg-success',
  },
  warning: {
    wrap: 'bg-[rgb(var(--status-warning-rgb)/0.14)] text-warning border-[rgb(var(--status-warning-rgb)/0.38)]',
    dot: 'bg-warning',
  },
  danger: {
    wrap: 'bg-[rgb(var(--status-danger-rgb)/0.14)] text-danger border-[rgb(var(--status-danger-rgb)/0.38)]',
    dot: 'bg-danger',
  },
  info: {
    wrap: 'bg-[rgb(var(--status-info-rgb)/0.14)] text-info border-[rgb(var(--status-info-rgb)/0.38)]',
    dot: 'bg-info',
  },
  pending: {
    wrap: 'bg-[rgb(var(--halo-1-rgb)/0.14)] text-fg border-[rgb(var(--halo-1-rgb)/0.42)]',
    dot: 'bg-accent',
  },
  neutral: {
    wrap: 'surface-inset text-muted border-line',
    dot: 'bg-muted',
  },
};

export function StatusBadge({
  tone,
  label,
  sensitive = false,
  showDot = true,
  className = '',
}: StatusBadgeProps) {
  const styles = TONE_CLASSES[tone];
  return (
    <span
      className={`samaan-status-badge inline-flex items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles.wrap} ${className}`.trim()}
    >
      {showDot ? (
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${styles.dot}`} aria-hidden="true" />
      ) : null}
      <span
        data-sensitive={sensitive ? 'true' : undefined}
        className={sensitive ? 'privacy-sensitive' : undefined}
      >
        {label}
      </span>
    </span>
  );
}
