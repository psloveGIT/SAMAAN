import type { EntityAlias, ImportEntityAliasType, ImportMappingProfile } from '@samaan/shared';
import { CheckCircle2, Layers, Plus, ShieldAlert, Tags } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  CodePill,
  FormField,
  GlassCard,
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { applyDigitScript, formatProfileDescription, formatProfileName } from './importHelpers';

export interface ProfilesAliasesTabProps {
  canStage: boolean;
  profiles: readonly ImportMappingProfile[];
  aliases: readonly EntityAlias[];
  onChanged: () => Promise<void>;
}

const ALIAS_TYPES: readonly ImportEntityAliasType[] = [
  'unit',
  'party',
  'uom',
  'system',
  'subsystem',
  'status',
  'location',
  'storage_class',
];

export function ProfilesAliasesTab({
  canStage,
  profiles,
  aliases,
  onChanged,
}: ProfilesAliasesTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { num, effectiveDigits } = useFormat();
  const isFa = prefs.language === 'fa';

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [aliasType, setAliasType] = useState<ImportEntityAliasType>('unit');
  const [aliasSource, setAliasSource] = useState('');
  const [aliasCanonical, setAliasCanonical] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingAlias, setSavingAlias] = useState(false);
  const [noticeKey, setNoticeKey] = useState<string | null>(null);
  const [aliasNoticeKey, setAliasNoticeKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [aliasErrorMsg, setAliasErrorMsg] = useState<string | null>(null);

  if (!canStage) {
    return (
      <GlassCard halo className="flex items-start gap-2.5 p-6 text-xs text-muted">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
        <p>{t('imports.wizard.noStagePermission')}</p>
      </GlassCard>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNoticeKey(null);
    setErrorMsg(null);
    if (!name.trim()) {
      setNameError(t('common.requiredField'));
      return;
    }
    setNameError(null);
    setSaving(true);
    try {
      await samaanApi.importSaveProfile({
        name: name.trim(),
        description: description.trim() || null,
        is_default: isDefault,
        sheet_aliases: {},
        column_mappings: {},
        header_row_hints: {},
        aliases: [],
      });
      setName('');
      setDescription('');
      setIsDefault(false);
      setNoticeKey('imports.profiles.savedToast');
      await onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAlias = async (e: FormEvent) => {
    e.preventDefault();
    setAliasNoticeKey(null);
    setAliasErrorMsg(null);
    if (!aliasSource.trim() || !aliasCanonical.trim()) {
      setAliasErrorMsg(t('imports.profiles.aliasRequiredError'));
      return;
    }
    const targetProfile = profiles.find((p) => p.is_default) ?? profiles[0];
    setSavingAlias(true);
    try {
      await samaanApi.importSaveProfile({
        name: targetProfile?.name ?? 'MAPNA MD1 Standard',
        description: targetProfile?.description ?? null,
        is_default: targetProfile?.is_default ?? true,
        sheet_aliases: targetProfile?.sheet_aliases ?? {},
        column_mappings: targetProfile?.column_mappings ?? {},
        header_row_hints: targetProfile?.header_row_hints ?? {},
        aliases: [
          {
            alias_type: aliasType,
            source_value: aliasSource.trim(),
            canonical_value: aliasCanonical.trim(),
          },
        ],
      });
      setAliasSource('');
      setAliasCanonical('');
      setAliasNoticeKey('imports.profiles.aliasSavedToast');
      await onChanged();
    } catch (err) {
      setAliasErrorMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingAlias(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <GlassCard halo className="flex flex-col gap-3 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg">
              {t('imports.profiles.profilesTitle')} ({num(profiles.length)})
            </h3>
          </div>
          {profiles.length === 0 ? (
            <p className="text-xs text-muted">{t('common.emptyList')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {profiles.map((p) => {
                const desc = formatProfileDescription(p, t);
                return (
                  <li
                    key={p.id}
                    className="surface-inset flex flex-col gap-1 rounded-xl p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-fg">
                        {formatProfileName(p, t, isFa, effectiveDigits)}
                      </span>
                      {p.is_default ? (
                        <StatusBadge
                          tone="success"
                          showDot={false}
                          label={t('imports.profiles.defaultBadge')}
                        />
                      ) : null}
                    </div>
                    {desc ? <p className="text-muted">{desc}</p> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </GlassCard>

        <GlassCard className="flex flex-col gap-3 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Tags className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg">
              {t('imports.profiles.aliasesTitle')} ({num(aliases.length)})
            </h3>
          </div>
          {aliases.length === 0 ? (
            <p className="text-xs text-muted">{t('common.emptyList')}</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {aliases.map((a) => (
                <li
                  key={a.id}
                  className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                >
                  <StatusBadge
                    tone="neutral"
                    showDot={false}
                    label={t(`imports.profiles.aliasTypes.${a.alias_type}`)}
                  />
                  <span dir="ltr" className="inline-flex items-center gap-1.5">
                    <span className="font-medium text-muted">{a.source_value}</span>
                    <span className="text-muted" aria-hidden="true">
                      →
                    </span>
                    <CodePill code={a.canonical_value} tone="accent" />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </GlassCard>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <GlassCard halo className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg">{t('imports.profiles.newProfileTitle')}</h3>
          </div>
          <form noValidate onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
            <FormField
              label={t('imports.profiles.nameLabel')}
              htmlFor="prof-name-input"
              required
              error={nameError ?? undefined}
            >
              <TextInput
                id="prof-name-input"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                placeholder={t('imports.profiles.namePlaceholder')}
              />
            </FormField>

            <FormField label={t('imports.profiles.descLabel')} htmlFor="prof-desc-input">
              <TextInput
                id="prof-desc-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('imports.profiles.descPlaceholder')}
              />
            </FormField>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-fg">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="samaan-checkbox"
              />
              <span>{t('imports.profiles.defaultLabel')}</span>
            </label>

            {errorMsg ? (
              <p role="alert" className="text-xs font-semibold text-danger">
                {errorMsg}
              </p>
            ) : null}
            {noticeKey ? (
              <p
                role="status"
                className="flex items-center gap-1.5 text-xs font-semibold text-success"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t(noticeKey)}</span>
              </p>
            ) : null}

            <div className="flex justify-end pt-1">
              <AppButton type="submit" variant="primary" size="md" disabled={saving}>
                {saving ? t('imports.profiles.saving') : t('imports.profiles.saveBtn')}
              </AppButton>
            </div>
          </form>
        </GlassCard>

        <GlassCard halo className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Tags className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg">{t('imports.profiles.newAliasTitle')}</h3>
          </div>
          <form noValidate onSubmit={(e) => void handleAddAlias(e)} className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FormField label={t('imports.profiles.aliasTypeLabel')} htmlFor="alias-type-select">
                <select
                  id="alias-type-select"
                  value={aliasType}
                  onChange={(e) => setAliasType(e.target.value as ImportEntityAliasType)}
                  className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-2.5 py-1.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {ALIAS_TYPES.map((at) => (
                    <option key={at} value={at}>
                      {t(`imports.profiles.aliasTypes.${at}`)}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label={t('imports.profiles.aliasSourceLabel')} htmlFor="alias-src-input">
                <TextInput
                  id="alias-src-input"
                  dir={aliasSource ? 'auto' : isFa ? 'rtl' : 'ltr'}
                  value={aliasSource}
                  onChange={(e) => {
                    setAliasSource(e.target.value);
                    if (aliasErrorMsg) setAliasErrorMsg(null);
                  }}
                  placeholder={
                    isFa
                      ? applyDigitScript(
                          t('imports.profiles.aliasSourcePlaceholder'),
                          effectiveDigits,
                        )
                      : t('imports.profiles.aliasSourcePlaceholder')
                  }
                />
              </FormField>
              <FormField
                label={t('imports.profiles.aliasCanonicalLabel')}
                htmlFor="alias-can-input"
              >
                <TextInput
                  id="alias-can-input"
                  dir={aliasCanonical ? 'ltr' : isFa ? 'rtl' : 'ltr'}
                  className={aliasCanonical ? 'text-left' : undefined}
                  value={aliasCanonical}
                  onChange={(e) => {
                    setAliasCanonical(e.target.value);
                    if (aliasErrorMsg) setAliasErrorMsg(null);
                  }}
                  placeholder={t('imports.profiles.aliasCanonicalPlaceholder')}
                />
              </FormField>
            </div>

            {aliasErrorMsg ? (
              <p role="alert" className="text-xs font-semibold text-danger">
                {aliasErrorMsg}
              </p>
            ) : null}
            {aliasNoticeKey ? (
              <p
                role="status"
                className="flex items-center gap-1.5 text-xs font-semibold text-success"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t(aliasNoticeKey)}</span>
              </p>
            ) : null}

            <div className="flex justify-end pt-1">
              <AppButton
                type="submit"
                variant="primary"
                size="md"
                data-testid="add-alias-btn"
                disabled={savingAlias}
              >
                {savingAlias ? t('imports.profiles.saving') : t('imports.profiles.addAliasBtn')}
              </AppButton>
            </div>
          </form>
        </GlassCard>
      </div>
    </div>
  );
}
