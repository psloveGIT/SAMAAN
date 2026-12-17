import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type AppButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type AppButtonSize = 'xs' | 'sm' | 'md' | 'touch';

export interface AppButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  type?: 'button' | 'submit' | 'reset';
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  icon?: ReactNode;
  children?: ReactNode;
}

const VARIANT_CLASSES: Record<AppButtonVariant, string> = {
  primary: 'bg-accent text-on-accent border border-transparent hover:opacity-92 shadow-sm',
  secondary: 'surface-inset text-fg hover:bg-[rgb(var(--halo-1-rgb)/0.14)]',
  ghost: 'bg-transparent text-fg border border-transparent hover:bg-[rgb(var(--halo-1-rgb)/0.12)]',
  danger:
    'bg-[rgb(var(--status-danger-rgb)/0.14)] text-danger border border-[rgb(var(--status-danger-rgb)/0.4)] hover:bg-[rgb(var(--status-danger-rgb)/0.22)]',
};

const SIZE_CLASSES: Record<AppButtonSize, string> = {
  xs: 'min-h-7 px-2.5 py-0.5 text-xs gap-1 rounded-xl whitespace-nowrap',
  sm: 'min-h-8 px-3 py-1 text-xs gap-1.5 rounded-xl whitespace-nowrap',
  md: 'min-h-[var(--control-h)] px-3.5 py-1.5 text-sm gap-2 rounded-xl',
  touch: 'min-h-[44px] min-w-[44px] px-4 py-2 text-sm gap-2 rounded-xl',
};

export function AppButton({
  type = 'button',
  variant = 'secondary',
  size = 'md',
  icon,
  children,
  className = '',
  disabled,
  ...rest
}: AppButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex items-center justify-center font-medium transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...rest}
    >
      {icon ? <span className="shrink-0 inline-flex items-center">{icon}</span> : null}
      {children ? <span>{children}</span> : null}
    </button>
  );
}
