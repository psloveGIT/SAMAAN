import { normalizeCode, normalizeText, toLatinDigits } from '@samaan/shared';
import type { FocusEvent, InputHTMLAttributes, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../preferences/PreferencesProvider';

export interface FormFieldProps {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  hintSensitive?: boolean;
  error?: string;
  errorTestId?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function FormField({
  label,
  htmlFor,
  hint,
  hintSensitive = false,
  error,
  errorTestId,
  required = false,
  children,
  className = '',
}: FormFieldProps) {
  const { t } = useTranslation();

  return (
    <div className={`flex flex-col gap-1.5 ${className}`.trim()}>
      <label
        htmlFor={htmlFor}
        className="flex min-h-[20px] items-center gap-1.5 text-xs font-semibold leading-snug text-fg"
      >
        <span className="truncate">{label}</span>
        {required ? (
          <span className="text-danger" title={t('common.required')}>
            *
          </span>
        ) : null}
      </label>
      {children}
      {error ? (
        <p data-testid={errorTestId} className="text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p
          data-sensitive={hintSensitive ? 'true' : undefined}
          className={`text-xs leading-relaxed text-muted ${hintSensitive ? 'privacy-sensitive' : ''}`.trim()}
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export type NormalizeMode = 'none' | 'digits' | 'code' | 'text';

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  normalize?: NormalizeMode;
  onNormalizedChange?: (value: string) => void;
  sensitive?: boolean;
}

export function TextInput({
  normalize = 'none',
  onNormalizedChange,
  sensitive = false,
  onBlur,
  className = '',
  dir,
  ...rest
}: TextInputProps) {
  const { prefs } = usePreferences();

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (normalize !== 'none' && onNormalizedChange) {
      const raw = event.currentTarget.value;
      let next = raw;
      if (normalize === 'digits') {
        next = toLatinDigits(raw).trim();
      } else if (normalize === 'code') {
        next = normalizeCode(raw);
      } else if (normalize === 'text') {
        next = normalizeText(raw);
      }
      if (next !== raw) {
        onNormalizedChange(next);
      }
    }
    onBlur?.(event);
  };

  // Match sibling alignment cleanly across FA RTL and EN LTR unless caller specifies explicit text-align
  const hasExplicitAlign = /\b!?text-(left|right|center|start|end)\b/.test(className);
  const alignClass = hasExplicitAlign
    ? ''
    : dir === 'ltr'
      ? prefs.language === 'fa'
        ? 'text-right'
        : 'text-left'
      : 'text-start';

  return (
    <input
      dir={dir}
      data-sensitive={sensitive ? 'true' : undefined}
      onBlur={handleBlur}
      className={`surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg placeholder:text-muted/75 transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${alignClass} ${sensitive ? 'privacy-sensitive' : ''} ${className}`.trim()}
      {...rest}
    />
  );
}
