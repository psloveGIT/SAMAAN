import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  callZaiChat,
  callZaiVision,
  DEFAULT_ZAI_BASE_URL,
  DEFAULT_ZAI_CHAT_MODEL,
  DEFAULT_ZAI_FALLBACK_CHAT_MODELS,
  DEFAULT_ZAI_TIMEOUT_MS,
  DEFAULT_ZAI_VISION_MODEL,
  extractJsonFromZaiText,
  getZaiConfig,
  getZaiPublicStatus,
  isZaiOverloadBody,
  MAX_TOOL_CALL_ITERATIONS,
  parseFallbackChatModels,
  runZaiToolLoop,
  sanitizeZaiError,
  testZaiConnection,
  validateZaiBaseUrl,
  ZaiServiceError,
} from './zaiService.ts';

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('Z.AI config defaults, URL validation, fallback parsing, and zero API key leakage', () => {
  const unconfigured = getZaiConfig({});
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.baseUrl, DEFAULT_ZAI_BASE_URL);
  assert.equal(unconfigured.chatModel, DEFAULT_ZAI_CHAT_MODEL);
  assert.equal(unconfigured.visionModel, DEFAULT_ZAI_VISION_MODEL);
  assert.deepEqual(unconfigured.fallbackChatModels, [...DEFAULT_ZAI_FALLBACK_CHAT_MODELS]);

  const pub = getZaiPublicStatus({
    ZAI_API_KEY: 'super-secret-zai-key-12345',
    ZAI_BASE_URL: 'https://api.z.ai/api/paas/v4/',
  });
  assert.equal(pub.configured, true);
  assert.equal(pub.mode, 'zai');
  assert.equal(pub.baseUrl, 'https://api.z.ai/api/paas/v4');
  assert.equal('apiKey' in (pub as unknown as Record<string, unknown>), false);
  assert.equal(JSON.stringify(pub).includes('super-secret'), false);

  assert.equal(validateZaiBaseUrl('ftp://invalid.example.com').invalid, true);
  assert.equal(validateZaiBaseUrl('javascript:alert(1)').invalid, true);
  assert.equal(validateZaiBaseUrl('https://proxy.example.ir/v4///').url, 'https://proxy.example.ir/v4');

  assert.deepEqual(parseFallbackChatModels('glm-4.7-flash, glm-4.5-flash, glm-4.7-flash'), [
    'glm-4.7-flash',
    'glm-4.5-flash',
  ]);
  assert.deepEqual(parseFallbackChatModels('none'), []);
});

test('callZaiChat sends POST /chat/completions with thinking: { type: "disabled" }', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> = {};

  const fakeFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    const headers = (init?.headers || {}) as Record<string, string>;
    capturedAuth = headers.Authorization || '';
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return mockJsonResponse({
      model: 'glm-4.6v-flash',
      choices: [{ finish_reason: 'stop', message: { content: 'سلام انبار' } }],
      usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
    });
  };

  const result = await callZaiChat({
    messages: [{ role: 'user', content: 'سلام' }],
    env: { ZAI_API_KEY: 'test-key-xyz' },
    fetchImpl: fakeFetch,
  });

  assert.equal(capturedUrl, 'https://api.z.ai/api/paas/v4/chat/completions');
  assert.equal(capturedAuth, 'Bearer test-key-xyz');
  assert.equal(capturedBody.model, 'glm-4.6v-flash');
  assert.deepEqual(capturedBody.thinking, { type: 'disabled' });
  assert.equal(result.content, 'سلام انبار');
  assert.equal(result.usage?.totalTokens, 16);
});

test('extractJsonFromZaiText safely strips markdown fences and surrounding prose', () => {
  const fenced = 'حتماً! خروجی ساختاریافته به شرح زیر است:\n```json\n{"packingListNo":"PL-88","qty":12}\n```\nامیدوارم مفید باشد.';
  const parsed1 = extractJsonFromZaiText<{ packingListNo: string; qty: number }>(fenced);
  assert.equal(parsed1.packingListNo, 'PL-88');
  assert.equal(parsed1.qty, 12);

  const proseOnly = 'Here is the extracted result: {"supplier":"Mapna","items":[{"no":1}]} done.';
  const parsed2 = extractJsonFromZaiText<{ supplier: string; items: Array<{ no: number }> }>(proseOnly);
  assert.equal(parsed2.supplier, 'Mapna');
  assert.equal(parsed2.items[0].no, 1);

  assert.throws(
    () => extractJsonFromZaiText('No JSON object anywhere here'),
    (err: unknown) => err instanceof ZaiServiceError && err.code === 'ZAI_MALFORMED_JSON',
  );
});

test('callZaiChat retries 429 / code 1305 with backoff and rotates through ZAI_FALLBACK_CHAT_MODELS', async () => {
  const attemptedModels: string[] = [];

  const fakeFetch: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body || '{}')) as { model: string };
    attemptedModels.push(body.model);

    // Primary model fails with Z.AI overload code 1305 on initial + 2 retries
    if (body.model === 'glm-4.6v-flash') {
      return mockJsonResponse(
        { error: { code: '1305', message: 'Server overloaded' } },
        429,
      );
    }
    // First fallback returns 503
    if (body.model === 'glm-4.7-flash') {
      return new Response('<html><body>503 Service Unavailable</body></html>', { status: 503 });
    }
    // Second fallback succeeds
    if (body.model === 'glm-4.5-flash') {
      return mockJsonResponse({
        model: 'glm-4.5-flash',
        choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
      });
    }
    return mockJsonResponse({ error: { message: 'unexpected' } }, 500);
  };

  const result = await callZaiChat({
    messages: [{ role: 'user', content: 'test' }],
    retryDelaysMs: [1, 1],
    env: {
      ZAI_API_KEY: 'test-key',
      ZAI_CHAT_MODEL: 'glm-4.6v-flash',
      ZAI_FALLBACK_CHAT_MODELS: 'glm-4.7-flash,glm-4.5-flash',
    },
    fetchImpl: fakeFetch,
  });

  assert.equal(result.model, 'glm-4.5-flash');
  assert.equal(result.content, '{"ok":true}');
  // 3 tries on glm-4.6v-flash (1 initial + 2 retries), 1 on glm-4.7-flash (503 rotates immediately), 1 on glm-4.5-flash
  assert.deepEqual(attemptedModels, [
    'glm-4.6v-flash',
    'glm-4.6v-flash',
    'glm-4.6v-flash',
    'glm-4.7-flash',
    'glm-4.5-flash',
  ]);
});

test('callZaiChat fails fast on 401 Unauthorized without retrying or rotating models', async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = async () => {
    calls += 1;
    return mockJsonResponse({ error: { code: '401', message: 'Invalid API key' } }, 401);
  };

  await assert.rejects(
    () =>
      callZaiChat({
        messages: [{ role: 'user', content: 'hi' }],
        retryDelaysMs: [1, 1],
        env: { ZAI_API_KEY: 'bad-key' },
        fetchImpl: fakeFetch,
      }),
    (err: unknown) => err instanceof ZaiServiceError && err.status === 401 && err.code === 'ZAI_UNAUTHORIZED',
  );
  assert.equal(calls, 1);
});

test('runZaiToolLoop executes tool calls and enforces MAX_TOOL_CALL_ITERATIONS (4) cap', async () => {
  let callCount = 0;
  const executedTools: string[] = [];

  const fakeFetch: typeof fetch = async (_input, init) => {
    callCount += 1;
    const body = JSON.parse(String(init?.body || '{}')) as { tools?: unknown[] };
    // Always demand tool calls until the final step (where tools must be omitted)
    if (body.tools && body.tools.length > 0) {
      return mockJsonResponse({
        model: 'glm-4.6v-flash',
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              content: '',
              tool_calls: [
                {
                  id: `tc_${callCount}`,
                  type: 'function',
                  function: { name: 'get_warehouse_summary', arguments: '{}' },
                },
              ],
            },
          },
        ],
      });
    }
    return mockJsonResponse({
      model: 'glm-4.6v-flash',
      choices: [{ finish_reason: 'stop', message: { content: 'گزارش نهایی انبار آماده شد.' } }],
    });
  };

  const res = await runZaiToolLoop({
    messages: [{ role: 'user', content: 'خلاصه انبار؟' }],
    tools: [
      {
        type: 'function',
        function: {
          name: 'get_warehouse_summary',
          description: 'Summary',
          parameters: { type: 'object', properties: {} },
        },
      },
    ],
    executeTool: (name) => {
      executedTools.push(name);
      return { totalGeneral: 120 };
    },
    maxIterations: 10, // should still be clamped to MAX_TOOL_CALL_ITERATIONS = 4
    env: { ZAI_API_KEY: 'test-key' },
    fetchImpl: fakeFetch,
  });

  assert.equal(res.iterations, MAX_TOOL_CALL_ITERATIONS);
  assert.equal(callCount, MAX_TOOL_CALL_ITERATIONS);
  assert.equal(executedTools.length, MAX_TOOL_CALL_ITERATIONS - 1);
  assert.equal(res.answer, 'گزارش نهایی انبار آماده شد.');
});

test('callZaiVision sends multi-image data URLs with thinking disabled and does not rotate to text-only models', async () => {
  const modelsSeen: string[] = [];
  let imagePartsCount = 0;
  let thinkingFlag: unknown;

  const fakeFetch: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body || '{}')) as {
      model: string;
      thinking?: unknown;
      messages: Array<{ content: Array<{ type: string; image_url?: { url: string } }> }>;
    };
    modelsSeen.push(body.model);
    thinkingFlag = body.thinking;
    const userMsg = body.messages[body.messages.length - 1];
    imagePartsCount = userMsg.content.filter((p) => p.type === 'image_url').length;
    return mockJsonResponse({
      model: body.model,
      choices: [{ finish_reason: 'stop', message: { content: '{"packages":[]}' } }],
    });
  };

  const res = await callZaiVision({
    prompt: 'Extract packing list',
    images: [
      { mimeType: 'image/jpeg', base64Data: Buffer.from('img1').toString('base64') },
      { mimeType: 'image/jpeg', base64Data: Buffer.from('img2').toString('base64') },
    ],
    env: {
      ZAI_API_KEY: 'test-key',
      ZAI_VISION_MODEL: 'glm-4.6v-flash',
      ZAI_FALLBACK_CHAT_MODELS: 'glm-4.7-flash,glm-4.5-flash',
    },
    fetchImpl: fakeFetch,
  });

  assert.deepEqual(modelsSeen, ['glm-4.6v-flash']);
  assert.deepEqual(thinkingFlag, { type: 'disabled' });
  assert.equal(imagePartsCount, 2);
  assert.equal(res.content, '{"packages":[]}');
});

test('testZaiConnection runs a real POST /chat/completions probe (max_tokens: 15, thinking disabled) and sanitizes errors', async () => {
  // 1. Unconfigured
  const unconf = await testZaiConnection({ env: {} });
  assert.equal(unconf.ok, false);
  assert.equal(unconf.code, 'ZAI_NOT_CONFIGURED');
  assert.ok(unconf.messageFa.includes('ZAI_API_KEY'));

  // 2. Live success probe
  let probeUrl = '';
  let probeMethod = '';
  let probeBody: Record<string, unknown> = {};
  const okProbe = await testZaiConnection({
    env: { ZAI_API_KEY: 'live-test-key' },
    fetchImpl: async (input, init) => {
      probeUrl = String(input);
      probeMethod = String(init?.method || '');
      probeBody = JSON.parse(String(init?.body || '{}'));
      return mockJsonResponse({
        model: 'glm-4.6v-flash',
        choices: [{ message: { content: 'OK' } }],
      });
    },
  });
  assert.equal(okProbe.ok, true);
  assert.equal(probeUrl, 'https://api.z.ai/api/paas/v4/chat/completions');
  assert.equal(probeMethod, 'POST');
  assert.equal(probeBody.max_tokens, 15);
  assert.deepEqual(probeBody.thinking, { type: 'disabled' });
  assert.equal(okProbe.testedModel, 'glm-4.6v-flash');
  assert.equal(okProbe.replySnippet, 'OK');
  assert.ok(okProbe.latencyMs >= 1);

  // 3. HTML WAF error sanitization (never leaks raw HTML)
  const htmlErr = sanitizeZaiError(502, '<!DOCTYPE html><html><head><title>Blocked</title></head><body>WAF</body></html>');
  assert.equal(htmlErr.code, 'ZAI_UPSTREAM_UNAVAILABLE');
  assert.equal(htmlErr.messageFa.includes('<html'), false);

  // 4. Z.AI code 1305 detection
  const overloadRaw = JSON.stringify({ error: { code: '1305', message: 'Concurrency limit' } });
  assert.equal(isZaiOverloadBody(overloadRaw), true);
  const overloadErr = sanitizeZaiError(429, overloadRaw);
  assert.equal(overloadErr.code, 'ZAI_OVERLOADED_1305');
  assert.equal(overloadErr.isRateLimit, true);
  assert.ok(overloadErr.messageFa.includes('1305'));
});

test('callZaiChat trims ZAI_API_KEY before Authorization header and retries once on HTTP 400 without thinking and with higher max_tokens', async () => {
  const sentPayloads: Array<Record<string, unknown>> = [];
  const authHeaders: string[] = [];

  const fakeFetch: typeof fetch = async (_input, init) => {
    const headers = (init?.headers || {}) as Record<string, string>;
    authHeaders.push(headers.Authorization || '');
    const parsed = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    sentPayloads.push(parsed);

    if (sentPayloads.length === 1) {
      return mockJsonResponse(
        { error: { code: '1210', message: 'Invalid parameter: thinking is not supported' } },
        400,
      );
    }
    return mockJsonResponse({
      model: 'glm-4.6v-flash',
      choices: [{ finish_reason: 'stop', message: { content: 'recovered-after-400' } }],
    });
  };

  const result = await callZaiChat({
    messages: [{ role: 'user', content: 'hello' }],
    maxTokens: 512,
    env: { ZAI_API_KEY: '  \n trimmed-secret-key \t ' },
    fetchImpl: fakeFetch,
  });

  assert.equal(result.content, 'recovered-after-400');
  assert.equal(sentPayloads.length, 2);
  assert.deepEqual(authHeaders, ['Bearer trimmed-secret-key', 'Bearer trimmed-secret-key']);
  assert.deepEqual(sentPayloads[0].thinking, { type: 'disabled' });
  assert.equal(sentPayloads[0].max_tokens, 512);
  assert.equal('thinking' in sentPayloads[1], false);
  assert.ok(Number(sentPayloads[1].max_tokens) > 512);

  // If the retry ALSO returns 400, it must fail cleanly after 2 total calls (no infinite loop)
  let double400Calls = 0;
  await assert.rejects(
    () =>
      callZaiChat({
        messages: [{ role: 'user', content: 'bad' }],
        allowFallbackModels: false,
        env: { ZAI_API_KEY: 'trimmed-secret-key' },
        fetchImpl: async () => {
          double400Calls += 1;
          return mockJsonResponse({ error: { message: 'Still invalid' } }, 400);
        },
      }),
    (err: unknown) => err instanceof ZaiServiceError && err.status === 400,
  );
  assert.equal(double400Calls, 2);
});

test('testZaiConnection retries once on HTTP 400 without thinking and with higher max_tokens', async () => {
  const probePayloads: Array<Record<string, unknown>> = [];

  const res = await testZaiConnection({
    env: { ZAI_API_KEY: '  probe-key-123  ' },
    fetchImpl: async (_input, init) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      assert.equal(headers.Authorization, 'Bearer probe-key-123');
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      probePayloads.push(body);
      if (probePayloads.length === 1) {
        return mockJsonResponse({ error: { message: 'Unknown field thinking' } }, 400);
      }
      return mockJsonResponse({
        model: 'glm-4.6v-flash',
        choices: [{ message: { content: 'OK' } }],
      });
    },
  });

  assert.equal(res.ok, true);
  assert.equal(probePayloads.length, 2);
  assert.deepEqual(probePayloads[0].thinking, { type: 'disabled' });
  assert.equal(probePayloads[0].max_tokens, 15);
  assert.equal('thinking' in probePayloads[1], false);
  assert.ok(Number(probePayloads[1].max_tokens) > 15);
});

test('Z.AI client enforces explicit 45s default timeout and aborts stalled upstream fetches cleanly', async () => {
  assert.equal(DEFAULT_ZAI_TIMEOUT_MS, 45000);

  let receivedSignal: AbortSignal | null | undefined;
  const stallingFetch: typeof fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      receivedSignal = init?.signal;
      init?.signal?.addEventListener('abort', () => {
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
      });
    });

  await assert.rejects(
    () =>
      callZaiChat({
        messages: [{ role: 'user', content: 'stall' }],
        timeoutMs: 30,
        allowFallbackModels: false,
        retryDelaysMs: [],
        env: { ZAI_API_KEY: 'test-key' },
        fetchImpl: stallingFetch,
      }),
    (err: unknown) =>
      err instanceof ZaiServiceError &&
      err.status === 504 &&
      err.code === 'ZAI_TIMEOUT' &&
      err.transient === true,
  );
  assert.ok(receivedSignal);
  assert.equal(receivedSignal?.aborted, true);
});

test('server.ts protects /api/admin/ai/* with SUPERUSER RBAC and has zero voice-to-fields route', () => {
  const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.match(serverSource, /app\.get\('\/api\/admin\/ai\/status',\s*requireSuperuser/);
  assert.match(serverSource, /app\.post\('\/api\/admin\/ai\/test',\s*requireSuperuser/);
  assert.equal(serverSource.includes('/api/ai/voice-to-fields'), false);
  assert.equal(serverSource.includes('mistralService'), false);
});
