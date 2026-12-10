import type { ReactNode } from 'react';

export interface GlassCardProps {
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
}: GlassCardProps) {
  const baseClass =
    variant === 'glass'
      ? `glass rounded-2xl ${halo ? 'halo-top' : ''}`
      : 'surface-inset rounded-xl';

  return <Tag className={`${baseClass} ${className}`.trim()}>{children}</Tag>;
}
