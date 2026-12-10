import { toPersianDigits } from '@samaan/shared';
import { Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../preferences/PreferencesProvider';

export interface Time24PickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  minuteStep?: number;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}

const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));

/**
 * 24-Hour Time Selector built strictly with `<select>` elements (NEVER native `<input type="time">`),
 * designed with balanced dual-segment spacing so it fills form widths cleanly with zero dead void.
 */
export function Time24Picker({
  id,
  value,
  onChange,
  minuteStep = 5,
  disabled = false,
  compact = false,
  className = '',
}: Time24PickerProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const useFaDigits = prefs.language === 'fa' && prefs.digits === 'fa';

  const parts = /^(\d{2}):(\d{2})$/.exec(value);
  const currentHour = parts?.[1] ?? '08';
  const currentMin = parts?.[2] ?? '00';

  const step = Math.max(1, Math.min(30, minuteStep));
  const minutes: string[] = [];
  for (let m = 0; m < 60; m += step) {
    minutes.push(String(m).padStart(2, '0'));
  }
  if (!minutes.includes(currentMin)) {
    minutes.push(currentMin);
    minutes.sort();
  }

  const formatOpt = (val: string) => (useFaDigits ? toPersianDigits(val) : val);

  return (
    <div
      dir="ltr"
      className={`surface-inset flex min-h-[var(--control-h)] items-center gap-2 rounded-xl px-3 py-1 text-sm text-fg ${compact ? 'inline-flex w-auto' : 'w-full'} ${className}`.trim()}
    >
      <Clock className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      <div className="flex flex-1 items-center justify-center gap-2">
        <select
          id={id}
          aria-label={t('timePicker.hour')}
          disabled={disabled}
          value={currentHour}
          onChange={(event) => onChange(`${event.target.value}:${currentMin}`)}
          className="w-[62px] cursor-pointer rounded-lg bg-transparent px-1.5 py-1 text-center font-sans text-sm font-semibold tabular-nums text-fg hover:bg-[rgb(var(--halo-1-rgb)/0.12)] focus-visible:outline-2 focus-visible:outline-accent"
        >
          {HOURS.map((h) => (
            <option key={h} value={h} className="bg-surface text-fg">
              {formatOpt(h)}
            </option>
          ))}
        </select>
        <span className="shrink-0 text-sm font-bold text-muted" aria-hidden="true">
          :
        </span>
        <select
          aria-label={t('timePicker.minute')}
          disabled={disabled}
          value={currentMin}
          onChange={(event) => onChange(`${currentHour}:${event.target.value}`)}
          className="w-[62px] cursor-pointer rounded-lg bg-transparent px-1.5 py-1 text-center font-sans text-sm font-semibold tabular-nums text-fg hover:bg-[rgb(var(--halo-1-rgb)/0.12)] focus-visible:outline-2 focus-visible:outline-accent"
        >
          {minutes.map((m) => (
            <option key={m} value={m} className="bg-surface text-fg">
              {formatOpt(m)}
            </option>
          ))}
        </select>
      </div>
      {!compact ? <span className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
    </div>
  );
}
