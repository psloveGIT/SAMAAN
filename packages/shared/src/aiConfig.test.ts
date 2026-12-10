import { describe, expect, it } from 'vitest';
import { SAMAAN_AI_LOCKED_CONFIG, SamaanAiLockedConfigSchema } from './aiConfig.js';

describe('SAMAAN_AI_LOCKED_CONFIG (Direct-Iran GapGPT Contract)', () => {
  it('passes strict Zod validation cleanly', () => {
    const parsed = SamaanAiLockedConfigSchema.parse(SAMAAN_AI_LOCKED_CONFIG);
    expect(parsed.provider).toBe('gapgpt');
    expect(parsed.baseUrl).toBe('https://api.gapgpt.app/v1');
    expect(parsed.iranFallbackBaseUrl).toBe('https://api.gapgpt.ir/v1');
    expect(parsed.deterministicOnly).toEqual([
      'gland_tables',
      'pipe_dn_inch',
      'copper_weight',
      'inventory_ledger',
      'mto_balance_math',
    ]);
  });

  it('never assigns any banned model to an active route model or fallback', () => {
    const banned = new Set<string>(SAMAAN_AI_LOCKED_CONFIG.bannedModels);
    expect(banned).toEqual(
      new Set(['gpt-5-nano', 'typesafe/jev-1.14', 'qwen3-coder', 'deepseek-v4-flash-vision-exp']),
    );

    for (const route of Object.values(SAMAAN_AI_LOCKED_CONFIG.routes)) {
      expect(banned.has(route.model)).toBe(false);
      if ('fallback' in route) {
        expect(banned.has(route.fallback)).toBe(false);
      }
    }

    const tampered = {
      ...SAMAAN_AI_LOCKED_CONFIG,
      routes: {
        ...SAMAAN_AI_LOCKED_CONFIG.routes,
        copilot_default: {
          ...SAMAAN_AI_LOCKED_CONFIG.routes.copilot_default,
          model: 'gpt-5-nano',
        },
      },
    };
    expect(SamaanAiLockedConfigSchema.safeParse(tampered).success).toBe(false);
  });

  it('keeps claude-haiku-5-5 prose-only and never assigns it to health_check_and_json', () => {
    expect(SAMAAN_AI_LOCKED_CONFIG.routes.health_check_and_json.model).not.toBe('claude-haiku-5-5');
    expect(SAMAAN_AI_LOCKED_CONFIG.routes.formal_qa_writer.model).toBe('claude-haiku-5-5');
    expect(SAMAAN_AI_LOCKED_CONFIG.routes.formal_qa_writer.proseOnly).toBe(true);
  });

  it('enforces maxTokens >= 2500 on all reasoning routes and 4096 without temperature override on deep_mto_reasoning', () => {
    const reasoningModels = new Set(['deepseek-reasoner', 'gapgpt-deepseek-v4.1-flash']);

    for (const route of Object.values(SAMAAN_AI_LOCKED_CONFIG.routes)) {
      const usesReasoning =
        reasoningModels.has(route.model) ||
        ('fallback' in route && reasoningModels.has(route.fallback));
      if (usesReasoning) {
        expect('maxTokens' in route && route.maxTokens).toBeGreaterThanOrEqual(2500);
      }
    }

    expect(SAMAAN_AI_LOCKED_CONFIG.routes.deep_mto_reasoning.model).toBe('deepseek-reasoner');
    expect(SAMAAN_AI_LOCKED_CONFIG.routes.deep_mto_reasoning.maxTokens).toBe(4096);
    expect('temperature' in SAMAAN_AI_LOCKED_CONFIG.routes.deep_mto_reasoning).toBe(false);
  });
});
