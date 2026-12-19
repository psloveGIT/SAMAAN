export interface CodePillProps {
  code: string;
  tone?: 'default' | 'accent';
  sensitive?: boolean;
  className?: string;
}

/**
 * Strictly renders pure Latin technical codes (`MIV-0342-NK`, `NK`, `W1-B4`, `10MBA10AA001`, `Ctrl+K`)
 * inside an isolated LTR `<bdi>` with bundled JetBrains Mono Variable (`.font-code`).
 * When `sensitive` is true, blurs ONLY the inner text while keeping the pill frame 100% crisp.
 */
export function CodePill({
  code,
  tone = 'default',
  sensitive = false,
  className = '',
}: CodePillProps) {
  const toneClass =
    tone === 'accent'
      ? 'bg-[rgb(var(--halo-1-rgb)/0.16)] border-[rgb(var(--halo-1-rgb)/0.45)] text-fg'
      : 'surface-inset text-fg';

  return (
    <bdi
      dir="ltr"
      title={code}
      className={`samaan-code-pill font-code inline-flex max-w-full shrink-0 items-center overflow-hidden whitespace-nowrap rounded-lg border px-2 py-0.5 text-xs font-medium tracking-tight ${toneClass} ${className}`.trim()}
    >
      <span
        data-sensitive={sensitive ? 'true' : undefined}
        className={`truncate ${sensitive ? 'privacy-sensitive' : ''}`.trim()}
      >
        {code}
      </span>
    </bdi>
  );
}
