export interface GlassSkeletonProps {
  lines?: number;
  className?: string;
}

const WIDTH_PATTERN = ['w-11/12', 'w-9/12', 'w-full', 'w-8/12', 'w-10/12'] as const;

export function GlassSkeleton({ lines = 3, className = '' }: GlassSkeletonProps) {
  const items = Array.from({ length: Math.max(1, lines) }, (_, idx) => ({
    id: `skeleton-line-${idx + 1}`,
    widthClass: WIDTH_PATTERN[idx % WIDTH_PATTERN.length] ?? 'w-full',
  }));

  return (
    <div className={`flex flex-col gap-2.5 ${className}`.trim()} aria-busy="true">
      {items.map((item) => (
        <div
          key={item.id}
          className={`h-3.5 animate-pulse rounded-lg bg-[rgb(var(--border-rgb)/0.26)] ${item.widthClass}`}
        />
      ))}
    </div>
  );
}
