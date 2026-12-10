import { describe, expect, it } from 'vitest';
import { FEATURE_MODULES, isModuleEnabled, resolveFeatureFlags } from './featureFlags.js';

describe('zero-coupling feature-flag module registry', () => {
  it('marks every non-core module as safely removable', () => {
    for (const mod of FEATURE_MODULES) {
      if (mod.tier === 'core') {
        expect(mod.canRemoveSafely).toBe(false);
      } else {
        expect(mod.canRemoveSafely).toBe(true);
      }
    }
  });

  it('prevents core modules from being disabled via overrides', () => {
    const flags = resolveFeatureFlags('simple', { 'core.miv': false, 'core.inventory': false });
    expect(isModuleEnabled(flags, 'core.miv')).toBe(true);
    expect(isModuleEnabled(flags, 'core.inventory')).toBe(true);
    expect(isModuleEnabled(flags, 'plugins.guard_pre_entry')).toBe(false);
  });

  it('enables standard NK plugins and keeps qr_on_forms + experimental OFF by default in full preset', () => {
    const standard = resolveFeatureFlags('standard');
    expect(isModuleEnabled(standard, 'plugins.guard_pre_entry')).toBe(true);
    expect(isModuleEnabled(standard, 'labels.thermal')).toBe(true);
    expect(isModuleEnabled(standard, 'experimental.ai_copilot')).toBe(false);

    const fullDefault = resolveFeatureFlags('full');
    expect(isModuleEnabled(fullDefault, 'workspace.checklist')).toBe(true);
    expect(isModuleEnabled(fullDefault, 'forms.qr_on_forms')).toBe(false);
    expect(isModuleEnabled(fullDefault, 'experimental.weather')).toBe(false);

    const fullExp = resolveFeatureFlags('full', {}, { includeExperimental: true });
    expect(isModuleEnabled(fullExp, 'experimental.weather')).toBe(true);
  });

  it('cascades dependency disablement cleanly', () => {
    const flags = resolveFeatureFlags('full', { 'workspace.hub': false });
    expect(isModuleEnabled(flags, 'workspace.hub')).toBe(false);
    expect(isModuleEnabled(flags, 'workspace.checklist')).toBe(false);
    expect(isModuleEnabled(flags, 'workspace.shifts')).toBe(false);
  });
});
