import { toLatinDigits, toPersianDigits } from '@samaan/shared';
import { CodePill } from '../../components/ui';
import { useFormat } from '../../lib/useFormat';
import { isPureLatinCode, parseIranPlateParts } from './importHelpers';

export interface PlateOrCodeProps {
  value: string | null | undefined;
  asPill?: boolean;
  showDash?: boolean;
  className?: string;
}

/**
 * Renders Iranian license plates (with strict RTL BiDi segment isolation and
 * active digit script) or pure Latin tracking codes (`CodePill` or LTR span)
 * so digits and letters never jump across adjacent Latin codes.
 */
export function PlateOrCode({
  value,
  asPill = false,
  showDash = false,
  className = '',
}: PlateOrCodeProps) {
  const { effectiveDigits } = useFormat();

  if (!value?.trim()) {
    return showDash ? <span className="text-muted">-</span> : null;
  }

  const plate = parseIranPlateParts(value);
  if (plate) {
    const fmt = (s: string) => (effectiveDigits === 'fa' ? toPersianDigits(s) : toLatinDigits(s));
    return (
      <span
        dir="rtl"
        className={`inline-flex items-center gap-1 whitespace-nowrap font-semibold tabular-nums text-fg ${className}`.trim()}
      >
        <bdi>{fmt(plate.d2)}</bdi>
        <span>{plate.letter}</span>
        <bdi>{fmt(plate.d3)}</bdi>
        <span aria-hidden="true">-</span>
        <span>ایران</span>
        <bdi>{fmt(plate.region)}</bdi>
      </span>
    );
  }

  if (isPureLatinCode(value)) {
    return asPill ? (
      <CodePill code={value} className={className} />
    ) : (
      <span dir="ltr" className={`inline-block whitespace-nowrap ${className}`.trim()}>
        {value}
      </span>
    );
  }

  return <span className={`inline-block ${className}`.trim()}>{value}</span>;
}
