import type { HTMLAttributes, ReactNode } from 'react';

export interface GlassCardProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
  variant?: 'glass' | 'inset';
  halo?: boolean;
  as?: 'div' | 'section' | 'article';
  className?: string;
}

export function GlassCard({
  children,
  variant = 'glass',
  halo = false,
  as: Tag = 'div',
  className = '',
  ...rest
}: GlassCardProps) {
  const baseClass =
    variant === 'glass'
      ? `glass rounded-2xl ${halo ? 'halo-top' : ''}`
      : `surface-inset rounded-xl ${halo ? 'halo-top' : ''}`;

  return (
    <Tag className={`${baseClass} ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  );
}
