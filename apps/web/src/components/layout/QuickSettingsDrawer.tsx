import { type Density, type ThemeChoice, toPersianDigits } from '@samaan/shared';
import { Copy, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PowerCubeLogo } from '../../brand/PowerCubeLogo';
import type { CubeVisualKey } from '../../brand/powerCube';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppButton, AppDrawer, Time24Picker } from '../ui';

export interface QuickSettingsDrawerProps {
  open: boolean;
  onClose: () => void;
}

interface ThemeOptionSpec {
  choice: ThemeChoice;
  cubeKey: CubeVisualKey;
  canvasColor: string;
  haloColor: string;
}

const THEME_OPTIONS: readonly ThemeOptionSpec[] = [
  {
    choice: 'auto',
    cubeKey: 'white-blue',
    canvasColor: '#F4F8FC',
    haloColor: '#0EA5E9',
  },
  {
    choice: 'white-blue',
    cubeKey: 'white-blue',
    canvasColor: '#F4F8FC',
    haloColor: '#38BDF8',
  },
  {
    choice: 'navy-gold',
    cubeKey: 'navy-gold',
    canvasColor: '#081020',
    haloColor: '#F59E0B',
  },
  {
    choice: 'black-silver',
    cubeKey: 'black-silver',
    canvasColor: '#060709',
    haloColor: '#E2E8F0',
  },
  {
    choice: 'green-orange',
    cubeKey: 'green-orange',
    canvasColor: '#071411',
    haloColor: '#F97316',
  },
] as const;

interface ToggleRowProps {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  testId?: string;
}

function ToggleRow({
  id,
  label,
  hint,
  checked,
  disabled = false,
  onChange,
  testId,
}: ToggleRowProps) {
  return (
    <label
      htmlFor={id}
      className={`surface-inset flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      }`}
    >
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-fg">{label}</span>
        {hint ? (
          <span className="mt-0.5 block text-xs leading-relaxed text-muted">{hint}</span>
        ) : null}
      </span>
      <input
        id={id}
        type="checkbox"
        data-testid={testId}
        disabled={disabled}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="samaan-checkbox"
      />
    </label>
  );
}

export function QuickSettingsDrawer({ open, onClose }: QuickSettingsDrawerProps) {
  const { t } = useTranslation();
  const { prefs, resolvedTheme, setPrefs, resetPrefs, exportJson } = usePreferences();
  const { pct, effectiveDigits } = useFormat();
  const [exported, setExported] = useState(false);

  const formatScheduleTime = (hhmm: string) =>
    effectiveDigits === 'fa' ? toPersianDigits(hhmm) : hhmm;

  const stepFontScale = (delta: number) => {
    const next = Math.round(Math.max(0.85, Math.min(1.3, prefs.fontScale + delta)) * 100) / 100;
    setPrefs({ fontScale: next });
  };

  const handleExport = async () => {
    try {
      await navigator.clipboard.writeText(exportJson());
      setExported(true);
      window.setTimeout(() => setExported(false), 2000);
    } catch {
      // Clipboard may be restricted
    }
  };

  const densities: readonly { key: Density; label: string }[] = [
    { key: 'compact', label: t('settingsDrawer.densityCompact') },
    { key: 'standard', label: t('settingsDrawer.densityStandard') },
    { key: 'touch', label: t('settingsDrawer.densityTouch') },
  ];

  const glassControlsDisabled = prefs.sunlight;

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      title={t('settingsDrawer.title')}
      subtitle={t('settingsDrawer.subtitle')}
      widthClass="max-w-md"
      testId="quick-settings-drawer"
      footer={
        <>
          <AppButton variant="secondary" size="md" onClick={resetPrefs}>
            {t('common.reset')}
          </AppButton>
          <AppButton
            variant="secondary"
            size="md"
            onClick={() => void handleExport()}
            icon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {exported ? t('common.exported') : t('common.exportJson')}
          </AppButton>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {/* 1. 4 Equal-Halo Official Liquid Glass Themes */}
        <section className="flex flex-col gap-2">
          <h4 className="text-xs font-bold text-muted">{t('settingsDrawer.paletteSection')}</h4>
          <div className="grid grid-cols-1 gap-2">
            {THEME_OPTIONS.map((opt) => {
              const selected = prefs.theme === opt.choice;
              return (
                <button
                  key={opt.choice}
                  type="button"
                  data-testid={`theme-option-${opt.choice}`}
                  aria-pressed={selected}
                  onClick={() => setPrefs({ theme: opt.choice, sunlight: false })}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-start transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-accent ${
                    selected
                      ? 'nav-item-active text-fg'
                      : 'surface-inset text-fg hover:bg-[rgb(var(--halo-1-rgb)/0.1)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <PowerCubeLogo
                      theme={resolvedTheme}
                      forceKey={opt.cubeKey}
                      size={28}
                      title={t(`themes.${opt.choice}.name`)}
                      className="shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold leading-snug text-fg">
                        {t(`themes.${opt.choice}.name`)}
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                        {t(`themes.${opt.choice}.desc`)}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
                    <span
                      className="h-4 w-4 rounded-full border border-line"
                      style={{ backgroundColor: opt.canvasColor }}
                    />
                    <span
                      className="h-4 w-4 rounded-full border border-line"
                      style={{ backgroundColor: opt.haloColor }}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Liquid Glass Engine (auto-disabled cleanly when Outdoor Sunlight AAA is ON) */}
        <section className="flex flex-col gap-2.5">
          <h4 className="text-xs font-bold text-muted">{t('settingsDrawer.glassSection')}</h4>
          {glassControlsDisabled ? (
            <p className="surface-inset rounded-xl px-3 py-2 text-xs font-semibold leading-relaxed text-fg">
              {t('settingsDrawer.glassDisabledBySunlight')}
            </p>
          ) : null}

          <ToggleRow
            id="pref-glass-enabled"
            testId="glass-enabled-toggle"
            label={t('settingsDrawer.glassMode')}
            hint={t('settingsDrawer.glassModeHint')}
            checked={prefs.glassEnabled && !glassControlsDisabled}
            disabled={glassControlsDisabled}
            onChange={(checked) => setPrefs({ glassEnabled: checked })}
          />

          <div
            className={`surface-inset flex flex-col gap-2 rounded-xl px-3.5 py-2.5 ${
              glassControlsDisabled || !prefs.glassEnabled ? 'opacity-50' : ''
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold text-fg">
              <label htmlFor="pref-glass-intensity">{t('settingsDrawer.glassIntensity')}</label>
              <span className="font-sans text-sm font-semibold tabular-nums">
                {pct(prefs.glassIntensity)}
              </span>
            </div>
            <input
              id="pref-glass-intensity"
              type="range"
              data-testid="glass-intensity-slider"
              min={0}
              max={100}
              step={5}
              disabled={!prefs.glassEnabled || glassControlsDisabled}
              value={prefs.glassIntensity}
              onChange={(event) =>
                setPrefs({ glassIntensity: Number.parseInt(event.target.value, 10) })
              }
              className="w-full cursor-pointer accent-[rgb(var(--accent-rgb))] disabled:cursor-not-allowed"
            />
          </div>
        </section>

        {/* 3. Field & Eye Comfort Overlays */}
        <section className="flex flex-col gap-2.5">
          <h4 className="text-xs font-bold text-muted">{t('settingsDrawer.fieldSection')}</h4>

          <ToggleRow
            id="pref-sunlight"
            testId="sunlight-mode-toggle"
            label={t('settingsDrawer.sunlightMode')}
            hint={t('settingsDrawer.sunlightHint')}
            checked={prefs.sunlight}
            onChange={(checked) => setPrefs({ sunlight: checked })}
          />

          <ToggleRow
            id="pref-eyecare"
            testId="eyecare-mode-toggle"
            label={t('settingsDrawer.eyeCareMode')}
            checked={prefs.eyeCare.enabled}
            onChange={(checked) => setPrefs({ eyeCare: { enabled: checked } })}
          />

          {prefs.eyeCare.enabled ? (
            <div className="surface-inset flex flex-col gap-3 rounded-xl p-3.5">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-fg">
                  <label htmlFor="pref-eyecare-intensity">
                    {t('settingsDrawer.eyeCareIntensity')}
                  </label>
                  <span className="font-sans text-sm font-semibold tabular-nums">
                    {pct(prefs.eyeCare.intensity)}
                  </span>
                </div>
                <input
                  id="pref-eyecare-intensity"
                  type="range"
                  min={0}
                  max={70}
                  step={5}
                  value={prefs.eyeCare.intensity}
                  onChange={(event) =>
                    setPrefs({
                      eyeCare: { intensity: Number.parseInt(event.target.value, 10) },
                    })
                  }
                  className="w-full cursor-pointer accent-[rgb(var(--accent-rgb))]"
                />
              </div>

              <label
                htmlFor="pref-eyecare-schedule"
                className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg"
              >
                <span className="leading-relaxed">
                  {t('settingsDrawer.eyeCareSchedule')}{' '}
                  <span className="font-normal text-muted">
                    {t('settingsDrawer.eyeCareScheduleWindow', {
                      start: formatScheduleTime(prefs.eyeCare.start),
                      end: formatScheduleTime(prefs.eyeCare.end),
                    })}
                  </span>
                </span>
                <input
                  id="pref-eyecare-schedule"
                  type="checkbox"
                  checked={prefs.eyeCare.scheduleEnabled}
                  onChange={(event) =>
                    setPrefs({ eyeCare: { scheduleEnabled: event.target.checked } })
                  }
                  className="samaan-checkbox"
                />
              </label>

              {prefs.eyeCare.scheduleEnabled ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-muted">
                      {t('settingsDrawer.eyeCareFrom')}
                    </span>
                    <Time24Picker
                      value={prefs.eyeCare.start}
                      minuteStep={15}
                      onChange={(start) => setPrefs({ eyeCare: { start } })}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-muted">
                      {t('settingsDrawer.eyeCareTo')}
                    </span>
                    <Time24Picker
                      value={prefs.eyeCare.end}
                      minuteStep={15}
                      onChange={(end) => setPrefs({ eyeCare: { end } })}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <ToggleRow
            id="pref-privacy"
            label={t('settingsDrawer.privacyMode')}
            checked={prefs.privacyBlur}
            onChange={(checked) => setPrefs({ privacyBlur: checked })}
          />
        </section>

        {/* 4. Density & Font Scaler */}
        <section className="flex flex-col gap-2.5">
          <h4 className="text-xs font-bold text-muted">{t('settingsDrawer.densitySection')}</h4>
          <div className="grid grid-cols-3 gap-2">
            {densities.map((d) => (
              <AppButton
                key={d.key}
                data-testid={`density-option-${d.key}`}
                variant={prefs.density === d.key ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setPrefs({ density: d.key })}
              >
                {d.label}
              </AppButton>
            ))}
          </div>

          <div className="surface-inset flex items-center justify-between gap-3 rounded-xl px-3.5 py-2">
            <span className="text-xs font-semibold text-fg">{t('settingsDrawer.fontScale')}</span>
            <div dir="ltr" data-testid="font-scale-stepper" className="flex items-center gap-2">
              <AppButton
                variant="secondary"
                size="sm"
                onClick={() => stepFontScale(-0.05)}
                disabled={prefs.fontScale <= 0.85}
                aria-label="A-"
                icon={<Minus className="h-3.5 w-3.5" aria-hidden="true" />}
              />
              <span className="min-w-12 text-center font-sans text-sm font-semibold tabular-nums text-fg">
                {pct(Math.round(prefs.fontScale * 100))}
              </span>
              <AppButton
                variant="secondary"
                size="sm"
                onClick={() => stepFontScale(0.05)}
                disabled={prefs.fontScale >= 1.3}
                aria-label="A+"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              />
            </div>
          </div>
        </section>

        {/* 5. Number & Date Format */}
        <section className="flex flex-col gap-2.5">
          <h4 className="text-xs font-bold text-muted">{t('settingsDrawer.digitsSection')}</h4>
          {prefs.language === 'fa' ? (
            <div className="grid grid-cols-2 gap-2">
              <AppButton
                variant={prefs.digits === 'fa' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setPrefs({ digits: 'fa' })}
              >
                {t('settingsDrawer.digitsFa')}
              </AppButton>
              <AppButton
                variant={prefs.digits === 'latin' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setPrefs({ digits: 'latin' })}
              >
                {t('settingsDrawer.digitsLatin')}
              </AppButton>
            </div>
          ) : null}

          <ToggleRow
            id="pref-dual-date"
            label={t('settingsDrawer.dualDate')}
            checked={prefs.dualDate}
            onChange={(checked) => setPrefs({ dualDate: checked })}
          />
        </section>

        {/* 6. Table Display */}
        <section className="flex flex-col gap-2.5">
          <h4 className="text-xs font-bold text-muted">{t('settingsDrawer.tableSection')}</h4>
          <ToggleRow
            id="pref-gridlines"
            label={t('settingsDrawer.tableGridlines')}
            checked={prefs.tableGridlines}
            onChange={(checked) => setPrefs({ tableGridlines: checked })}
          />
          <ToggleRow
            id="pref-zebra"
            label={t('settingsDrawer.zebraRows')}
            checked={prefs.zebra}
            onChange={(checked) => setPrefs({ zebra: checked })}
          />
        </section>
      </div>
    </AppDrawer>
  );
}
