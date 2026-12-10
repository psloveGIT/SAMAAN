import { z } from 'zod';

const NonEmptyStringSchema = z.string().trim().min(1);

export const AiStandardRouteSchema = z.object({
  model: NonEmptyStringSchema,
  fallback: NonEmptyStringSchema,
  maxTokens: z.number().int().positive(),
  temperature: z.number().min(0).max(2),
});

export const AiProseWriterRouteSchema = AiStandardRouteSchema.extend({
  proseOnly: z.literal(true),
});

export const AiReasoningRouteSchema = z
  .object({
    model: NonEmptyStringSchema,
    fallback: NonEmptyStringSchema,
    maxTokens: z.number().int().min(4096),
  })
  .strict();

export const AiSttRouteSchema = z.object({
  model: NonEmptyStringSchema,
  language: z.literal('fa'),
});

export const AiTtsRouteSchema = z.object({
  model: NonEmptyStringSchema,
  voice: NonEmptyStringSchema,
});

export const AiEmbeddingRouteSchema = z.object({
  model: NonEmptyStringSchema,
  dimensions: z.number().int().positive(),
});

const REASONING_MODEL_IDS = new Set(['deepseek-reasoner', 'gapgpt-deepseek-v4.1-flash']);

export const SamaanAiLockedConfigSchema = z
  .object({
    provider: z.literal('gapgpt'),
    baseUrl: z.string().url(),
    iranFallbackBaseUrl: z.string().url(),
    routes: z.object({
      copilot_default: AiStandardRouteSchema,
      health_check_and_json: AiStandardRouteSchema,
      formal_qa_writer: AiProseWriterRouteSchema,
      iran_backup_and_light: AiStandardRouteSchema,
      deep_mto_reasoning: AiReasoningRouteSchema,
      vision_routine: AiStandardRouteSchema,
      vision_heavy_ocr: AiStandardRouteSchema,
      stt_voice: AiSttRouteSchema,
      tts_briefing: AiTtsRouteSchema,
      semantic_embedding: AiEmbeddingRouteSchema,
    }),
    bannedModels: z.array(NonEmptyStringSchema).min(1),
    deterministicOnly: z.array(NonEmptyStringSchema).min(1),
  })
  .superRefine((cfg, ctx) => {
    const banned = new Set(cfg.bannedModels);

    for (const [routeKey, route] of Object.entries(cfg.routes)) {
      if (banned.has(route.model)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['routes', routeKey, 'model'],
          message: `Banned AI model "${route.model}" cannot be assigned to route "${routeKey}".`,
        });
      }

      if ('fallback' in route && banned.has(route.fallback)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['routes', routeKey, 'fallback'],
          message: `Banned AI fallback "${route.fallback}" cannot be assigned to route "${routeKey}".`,
        });
      }

      const usesReasoningModel =
        REASONING_MODEL_IDS.has(route.model) ||
        ('fallback' in route && REASONING_MODEL_IDS.has(route.fallback));
      if (usesReasoningModel && 'maxTokens' in route && route.maxTokens < 2500) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['routes', routeKey, 'maxTokens'],
          message: `Reasoning route "${routeKey}" requires maxTokens >= 2500.`,
        });
      }
    }

    if (cfg.routes.health_check_and_json.model === 'claude-haiku-5-5') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['routes', 'health_check_and_json', 'model'],
        message: 'claude-haiku-5-5 is prose-only and must never be used for health_check_and_json.',
      });
    }
  });

export const SAMAAN_AI_LOCKED_CONFIG = {
  provider: 'gapgpt',
  baseUrl: 'https://api.gapgpt.app/v1',
  iranFallbackBaseUrl: 'https://api.gapgpt.ir/v1',
  routes: {
    copilot_default: {
      model: 'gpt-6-luna',
      fallback: 'gapgpt-gemma-26b-a4b',
      maxTokens: 1500,
      temperature: 0.1,
    },
    health_check_and_json: {
      model: 'gpt-6-luna',
      fallback: 'gapgpt-gemma-26b-a4b',
      maxTokens: 1000,
      temperature: 0,
    },
    formal_qa_writer: {
      model: 'claude-haiku-5-5',
      fallback: 'gpt-6-luna',
      maxTokens: 1500,
      temperature: 0.2,
      proseOnly: true,
    },
    iran_backup_and_light: {
      model: 'gapgpt-gemma-26b-a4b',
      fallback: 'gapgpt-deepseek-v4.1-flash',
      maxTokens: 2500,
      temperature: 0.1,
    },
    deep_mto_reasoning: {
      model: 'deepseek-reasoner',
      fallback: 'gpt-6-luna',
      maxTokens: 4096,
    },
    vision_routine: {
      model: 'gemini-2.5-flash',
      fallback: 'gemini-3.8-flash',
      maxTokens: 2500,
      temperature: 0.1,
    },
    vision_heavy_ocr: {
      model: 'gemini-3.8-flash',
      fallback: 'gemini-2.5-flash',
      maxTokens: 3000,
      temperature: 0.1,
    },
    stt_voice: {
      model: 'gapgpt/whisper-1',
      language: 'fa',
    },
    tts_briefing: {
      model: 'gemini-3.8-flash-tts',
      voice: 'alloy',
    },
    semantic_embedding: {
      model: 'gemini-embedding-2',
      dimensions: 3072,
    },
  },
  bannedModels: ['gpt-5-nano', 'typesafe/jev-1.14', 'qwen3-coder', 'deepseek-v4-flash-vision-exp'],
  deterministicOnly: [
    'gland_tables',
    'pipe_dn_inch',
    'copper_weight',
    'inventory_ledger',
    'mto_balance_math',
  ],
} as const;

export type SamaanAiLockedConfig = typeof SAMAAN_AI_LOCKED_CONFIG;
export type SamaanAiRouteKey = keyof SamaanAiLockedConfig['routes'];
export type SamaanAiBannedModel = SamaanAiLockedConfig['bannedModels'][number];
export type SamaanAiDeterministicDomain = SamaanAiLockedConfig['deterministicOnly'][number];
