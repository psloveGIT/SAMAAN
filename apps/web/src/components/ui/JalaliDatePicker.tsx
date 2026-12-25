import {
  formatJalali,
  isoToGregorianDisplay,
  isoToJalali,
  JALALI_MONTHS_EN,
  JALALI_MONTHS_FA,
  jalaliMonthLength,
  jalaliToIso,
  parseJalaliInput,
  tehranToday,
  toPersianDigits,
} from '@samaan/shared';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppButton } from './AppButton';

export interface JalaliDatePickerProps {
  id?: string;
  value: string;
  onChange: (isoDate: string) => void;
  allowEmpty?: boolean;
  placeholder?: string;
  testId?: string;
  className?: string;
}

interface CalendarCell {
  id: string;
  day: number | null;
  iso: string | null;
}

function getJalaliMonthFirstWeekdaySat0(jy: number, jm: number): number {
  const iso = jalaliToIso(jy, jm, 1);
  const [gy = 2026, gm = 1, gd = 1] = iso.split('-').map((p) => Number.parseInt(p, 10));
  const utcDay = new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay();
  return (utcDay + 1) % 7;
}

export function JalaliDatePicker({
  id,
  value,
  onChange,
  allowEmpty = false,
  placeholder,
  testId,
  className = '',
}: JalaliDatePickerProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const isFa = prefs.language === 'fa';
  const effectiveDigits: 'fa' | 'latin' = isFa ? prefs.digits : 'latin';

  const hasValidDate = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const safeIso = hasValidDate ? value : tehranToday();
  const selectedParts = isoToJalali(safeIso);
  const formattedDisplay =
    allowEmpty && !hasValidDate
      ? ''
      : formatJalali(safeIso, {
          digits: effectiveDigits,
          style: 'numeric',
          lang: prefs.language,
        });

  const [inputText, setInputText] = useState(formattedDisplay);
  const [parseError, setParseError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selectedParts.jy);
  const [viewMonth, setViewMonth] = useState(selectedParts.jm);

  useEffect(() => {
    setInputText(formattedDisplay);
    setParseError(null);
    const parts = isoToJalali(safeIso);
    setViewYear(parts.jy);
    setViewMonth(parts.jm);
  }, [formattedDisplay, safeIso]);

  const handleBlur = () => {
    if (allowEmpty && inputText.trim() === '') {
      setParseError(null);
      if (value !== '') onChange('');
      return;
    }
    const parsed = parseJalaliInput(inputText);
    if (!parsed.ok) {
      setParseError(t('datePicker.invalidDate'));
      return;
    }
    setParseError(null);
    onChange(parsed.iso);
  };

  const stepMonth = (delta: number) => {
    let nextM = viewMonth + delta;
    let nextY = viewYear;
    if (nextM > 12) {
      nextM = 1;
      nextY += 1;
    } else if (nextM < 1) {
      nextM = 12;
      nextY -= 1;
    }
    setViewYear(nextY);
    setViewMonth(nextM);
  };

  const leadingPads = getJalaliMonthFirstWeekdaySat0(viewYear, viewMonth);
  const daysCount = jalaliMonthLength(viewYear, viewMonth);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < leadingPads; i += 1) {
    cells.push({ id: `pad-${viewYear}-${viewMonth}-${i}`, day: null, iso: null });
  }
  for (let d = 1; d <= daysCount; d += 1) {
    const iso = jalaliToIso(viewYear, viewMonth, d);
    cells.push({ id: `day-${iso}`, day: d, iso });
  }

  const monthNames = isFa ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const weekDays = t('datePicker.weekDaysShort', { returnObjects: true }) as string[];
  const formatNum = (n: number) =>
    effectiveDigits === 'fa' ? toPersianDigits(String(n)) : String(n);

  const gregorianText = isoToGregorianDisplay(safeIso);
  const gregorianLocalized =
    effectiveDigits === 'fa' ? toPersianDigits(gregorianText) : gregorianText;
  const todayIso = tehranToday();
  const alignClass = isFa ? 'text-right' : 'text-left';

  return (
    <div className={`relative ${className}`.trim()}>
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          data-testid={testId}
          type="text"
          dir="ltr"
          value={inputText}
          placeholder={placeholder}
          title={
            allowEmpty && !hasValidDate
              ? undefined
              : `${t('datePicker.gregorianTooltip')}: ${gregorianLocalized}`
          }
          onChange={(event) => {
            setInputText(event.target.value);
            setParseError(null);
          }}
          onBlur={handleBlur}
          className={`surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm tabular-nums text-fg transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-accent ${alignClass}`}
        />
        <AppButton
          variant="secondary"
          size="md"
          onClick={() => setOpen((prev) => !prev)}
          aria-label={t('datePicker.openCalendar')}
          aria-expanded={open}
          icon={<Calendar className="h-4 w-4" aria-hidden="true" />}
        />
      </div>

      {prefs.dualDate && (!allowEmpty || hasValidDate) ? (
        <p
          data-testid="datepicker-gregorian-badge"
          className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-muted"
        >
          <span>{`${t('datePicker.gregorianLabel')}:`}</span>
          <bdi dir="ltr" className="font-semibold tabular-nums text-fg">
            {gregorianLocalized}
          </bdi>
        </p>
      ) : null}

      {parseError ? (
        <p className="mt-1 text-xs font-medium text-danger" role="alert">
          {parseError}
        </p>
      ) : null}

      {open ? (
        <div className="surface-inset absolute start-0 top-full z-30 mt-2 w-72 rounded-2xl p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between gap-2">
            <AppButton
              variant="ghost"
              size="sm"
              onClick={() => stepMonth(-1)}
              aria-label={t('datePicker.prevMonth')}
              icon={
                isFa ? (
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                )
              }
            />
            <span className="text-sm font-bold text-fg">
              {monthNames[viewMonth - 1]} {formatNum(viewYear)}
            </span>
            <AppButton
              variant="ghost"
              size="sm"
              onClick={() => stepMonth(1)}
              aria-label={t('datePicker.nextMonth')}
              icon={
                isFa ? (
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                )
              }
            />
          </div>

          <div className="mb-1 grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted">
            {weekDays.map((wd) => (
              <span key={`wd-${wd}`} className="py-1">
                {wd}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell) => {
              if (!cell.day || !cell.iso) {
                return <span key={cell.id} className="h-8" />;
              }
              const isSelected = cell.iso === safeIso;
              const isToday = cell.iso === todayIso;
              const targetIso = cell.iso;

              return (
                <button
                  key={cell.id}
                  type="button"
                  title={isoToGregorianDisplay(targetIso)}
                  onClick={() => {
                    onChange(targetIso);
                    setOpen(false);
                  }}
                  className={`flex h-8 w-full cursor-pointer items-center justify-center rounded-lg text-xs font-medium transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-accent ${
                    isSelected
                      ? 'bg-accent text-on-accent font-bold'
                      : isToday
                        ? 'border border-accent text-fg font-bold'
                        : 'text-fg hover:bg-[rgb(var(--halo-1-rgb)/0.16)]'
                  }`}
                >
                  {formatNum(cell.day)}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2 text-xs text-muted">
            <span dir="ltr">{gregorianText}</span>
            <AppButton
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange(todayIso);
                setOpen(false);
              }}
            >
              {t('common.today')}
            </AppButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
