import test from 'node:test';
import assert from 'node:assert/strict';
import type { NextFunction, Response } from 'express';
import {
  callMistralChat,
  callMistralOcr,
  callMistralVision,
  DEFAULT_MISTRAL_AUDIO_MODEL,
  DEFAULT_MISTRAL_BASE_URL,
  DEFAULT_MISTRAL_CHAT_MODEL,
  DEFAULT_MISTRAL_VISION_MODEL,
  extractJsonFromMistralText,
  getMistralConfig,
  getMistralPublicStatus,
  MAX_TOOL_CALL_ITERATIONS,
  MistralServiceError,
  resolveAudioUploadMeta,
  runMistralToolLoop,
  sanitizeMistralError,
  testMistralConnection,
  transcribeAudioWithMistral,
  validateMistralBaseUrl,
  type MistralToolDefinition,
} from './mistralService.ts';
import { requireSuperuser, type AuthedRequest } from './auth.ts';

test('getMistralConfig reads defaults, trims values, validates HTTP/HTTPS base URL, and never leaks API key in public status', () => {
  const defaultCfg = getMistralConfig({});
  assert.equal(defaultCfg.configured, false);
  assert.equal(defaultCfg.baseUrl, DEFAULT_MISTRAL_BASE_URL);
  assert.equal(defaultCfg.baseUrlInvalid, false);
  assert.equal(defaultCfg.chatModel, DEFAULT_MISTRAL_CHAT_MODEL);
  assert.equal(defaultCfg.visionModel, DEFAULT_MISTRAL_VISION_MODEL);
  assert.equal(defaultCfg.audioModel, DEFAULT_MISTRAL_AUDIO_MODEL);

  const customEnv = {
    MISTRAL_API_KEY: '  secret-mistral-token-123  ',
    MISTRAL_BASE_URL: 'https://proxy.example.ir/mistral///',
    MISTRAL_CHAT_MODEL: 'mistral-small-latest',
    MISTRAL_VISION_MODEL: 'pixtral-12b-2409',
    MISTRAL_AUDIO_MODEL: 'voxtral-mini-latest',
  };
  const customCfg = getMistralConfig(customEnv);
  assert.equal(customCfg.configured, true);
  assert.equal(customCfg.apiKey, 'secret-mistral-token-123');
  assert.equal(customCfg.baseUrl, 'https://proxy.example.ir/mistral');
  assert.equal(customCfg.baseUrlInvalid, false);

  const pubStatus = getMistralPublicStatus(customEnv);
  assert.equal(pubStatus.configured, true);
  assert.equal(pubStatus.mode, 'mistral');
  assert.equal('apiKey' in pubStatus, false);
  assert.equal(JSON.stringify(pubStatus).includes('secret-mistral-token-123'), false);

  // Reject unsafe non-http(s) protocols cleanly
  const badProto = validateMistralBaseUrl('file:///etc/passwd');
  assert.equal(badProto.invalid, true);
  assert.equal(badProto.url, DEFAULT_MISTRAL_BASE_URL);

  const badJs = validateMistralBaseUrl('javascript:alert(1)');
  assert.equal(badJs.invalid, true);
  assert.equal(badJs.url, DEFAULT_MISTRAL_BASE_URL);
});

test('callMistralChat returns AI_KEY_REQUIRED when MISTRAL_API_KEY is unset and constructs valid REST payload when configured', async () => {
  await assert.rejects(
    () =>
      callMistralChat({
        messages: [{ role: 'user', content: 'Hello' }],
        env: {},
      }),
    (err: unknown) => {
      assert.ok(err instanceof MistralServiceError);
      assert.equal(err.code, 'AI_KEY_REQUIRED');
      assert.equal(err.status, 503);
      return true;
    },
  );

  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> = {};

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    const headers = init?.headers as Record<string, string>;
    capturedAuth = headers.Authorization || '';
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(
      JSON.stringify({
        model: 'mistral-large-latest',
        choices: [
          {
            finish_reason: 'stop',
            message: { content: '{"ok":true,"count":42}' },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const result = await callMistralChat({
    messages: [{ role: 'user', content: 'Return json' }],
    responseFormat: 'json_object',
    temperature: 0.1,
    env: { MISTRAL_API_KEY: 'test-key-99', MISTRAL_BASE_URL: 'https://mistral-proxy.local' },
    fetchImpl: mockFetch,
  });

  assert.equal(capturedUrl, 'https://mistral-proxy.local/v1/chat/completions');
  assert.equal(capturedAuth, 'Bearer test-key-99');
  assert.deepEqual(capturedBody.response_format, { type: 'json_object' });
  assert.equal(result.content, '{"ok":true,"count":42}');
  assert.deepEqual(extractJsonFromMistralText(result.content), { ok: true, count: 42 });
});

test('sanitizeMistralError converts HTML 403/401/429/502 payloads into clean Persian messages without leaking raw HTML', () => {
  const html403 =
    '<!DOCTYPE html><html><head><title>403 Forbidden</title></head><body><h1>Error 403</h1><p>Forbidden by edge proxy Bearer secret_token</p></body></html>';
  const err403 = sanitizeMistralError(403, html403);
  assert.equal(err403.status, 403);
  assert.equal(err403.code, 'MISTRAL_FORBIDDEN');
  assert.equal(err403.messageFa.includes('<html'), false);
  assert.equal(err403.messageFa.includes('<!DOCTYPE'), false);
  assert.equal(err403.messageFa.includes('secret_token'), false);
  assert.match(err403.messageFa, /۴۰۳/);

  const err401 = sanitizeMistralError(401, '{"message":"Unauthorized"}');
  assert.equal(err401.code, 'MISTRAL_UNAUTHORIZED');
  assert.equal(err401.transient, false);

  const err429 = sanitizeMistralError(429, '{"message":"Rate limit exceeded"}');
  assert.equal(err429.code, 'MISTRAL_RATE_LIMITED');
  assert.equal(err429.transient, true);

  const err503 = sanitizeMistralError(503, '<html><body>503 Service Unavailable</body></html>');
  assert.equal(err503.code, 'MISTRAL_UPSTREAM_ERROR');
  assert.equal(err503.transient, true);
  assert.equal(err503.messageFa.includes('<body'), false);
});

test('runMistralToolLoop executes warehouse tools and strictly caps iterations at MAX_TOOL_CALL_ITERATIONS (4)', async () => {
  const tools: MistralToolDefinition[] = [
    {
      type: 'function',
      function: {
        name: 'get_warehouse_overview',
        description: 'Get live KPIs',
        parameters: { type: 'object', properties: {} },
      },
    },
  ];

  // Infinite tool-call mock: keeps returning tool_calls whenever tools are offered,
  // and returns final synthesis text only when tools are omitted on the final pass.
  let fetchCalls = 0;
  let toolExecutions = 0;
  const loopingFetch: typeof fetch = async (_input, init) => {
    fetchCalls += 1;
    const body = JSON.parse(String(init?.body || '{}')) as { tools?: unknown[] };
    if (Array.isArray(body.tools) && body.tools.length > 0) {
      return new Response(
        JSON.stringify({
          model: 'mistral-large-latest',
          choices: [
            {
              finish_reason: 'tool_calls',
              message: {
                content: '',
                tool_calls: [
                  {
                    id: `call_${fetchCalls}`,
                    type: 'function',
                    function: {
                      name: 'get_warehouse_overview',
                      arguments: '{}',
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        model: 'mistral-large-latest',
        choices: [
          {
            finish_reason: 'stop',
            message: { content: 'خلاصه نهایی: ۱۰۰ قلم در انبار موجود است.' },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  // Even if caller passes maxIterations: 99, it MUST be clamped to 4
  const loopRes = await runMistralToolLoop({
    messages: [{ role: 'user', content: 'آمار کل انبار را بگو' }],
    tools,
    maxIterations: 99,
    executeTool: () => {
      toolExecutions += 1;
      return { totalItems: 100 };
    },
    env: { MISTRAL_API_KEY: 'loop-test-key' },
    fetchImpl: loopingFetch,
  });

  assert.equal(MAX_TOOL_CALL_ITERATIONS, 4);
  assert.equal(loopRes.iterations, 4);
  assert.equal(toolExecutions, 4);
  assert.equal(fetchCalls, 5); // 4 tool rounds + 1 final tool-free synthesis turn
  assert.deepEqual(loopRes.toolsUsed, ['get_warehouse_overview']);
  assert.equal(loopRes.answer, 'خلاصه نهایی: ۱۰۰ قلم در انبار موجود است.');
});

test('Vision, Audio Transcription (iPhone Safari mp4 + desktop webm/wav), OCR, and Connection Test helpers format requests properly', async () => {
  // Audio MIME/extension resolution across mobile Safari & desktop browsers
  assert.deepEqual(resolveAudioUploadMeta('audio/mp4'), {
    mimeType: 'audio/mp4',
    filename: 'recording.m4a',
    ext: 'm4a',
  });
  assert.deepEqual(resolveAudioUploadMeta('audio/webm;codecs=opus'), {
    mimeType: 'audio/webm',
    filename: 'recording.webm',
    ext: 'webm',
  });
  assert.deepEqual(resolveAudioUploadMeta('audio/wav'), {
    mimeType: 'audio/wav',
    filename: 'recording.wav',
    ext: 'wav',
  });
  assert.deepEqual(resolveAudioUploadMeta('audio/mpeg'), {
    mimeType: 'audio/mpeg',
    filename: 'recording.mp3',
    ext: 'mp3',
  });

  // Vision helper sends pixtral-large-latest + image_url
  let visionPayload: Record<string, unknown> = {};
  const visionRes = await callMistralVision({
    prompt: 'Extract table',
    images: [{ mimeType: 'image/png', base64Data: 'iVBORw0KGgo=' }],
    responseFormat: 'json_object',
    env: { MISTRAL_API_KEY: 'vision-key' },
    fetchImpl: async (_url, init) => {
      visionPayload = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          model: 'pixtral-large-latest',
          choices: [{ finish_reason: 'stop', message: { content: '{"items":[]}' } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });
  assert.equal(visionPayload.model, DEFAULT_MISTRAL_VISION_MODEL);
  assert.equal(visionRes.content, '{"items":[]}');

  // Audio transcription sends multipart FormData to /v1/audio/transcriptions
  let audioEndpoint = '';
  const audioRes = await transcribeAudioWithMistral({
    audioBuffer: Buffer.from('fake-mp4-audio'),
    mimeType: 'audio/mp4',
    language: 'fa',
    env: { MISTRAL_API_KEY: 'audio-key' },
    fetchImpl: async (url, init) => {
      audioEndpoint = String(url);
      assert.ok(init?.body instanceof FormData);
      assert.equal(init.body.get('model'), DEFAULT_MISTRAL_AUDIO_MODEL);
      assert.equal(init.body.get('language'), 'fa');
      return new Response(JSON.stringify({ text: 'شماره پکینگ صد و بیست', model: 'voxtral-mini-latest' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(audioEndpoint, `${DEFAULT_MISTRAL_BASE_URL}/v1/audio/transcriptions`);
  assert.equal(audioRes.text, 'شماره پکینگ صد و بیست');
  assert.equal(audioRes.filename, 'recording.m4a');

  // OCR helper sends /v1/ocr with document_url for PDF
  let ocrBody: Record<string, unknown> = {};
  const ocrRes = await callMistralOcr({
    mimeType: 'application/pdf',
    base64Data: 'JVBERi0xLjQ=',
    env: { MISTRAL_API_KEY: 'ocr-key' },
    fetchImpl: async (_url, init) => {
      ocrBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          model: 'mistral-ocr-latest',
          pages: [{ index: 0, markdown: '| Item | Qty |\n|---|---|\n| Valve | 4 |' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });
  assert.equal((ocrBody.document as { type?: string }).type, 'document_url');
  assert.match(ocrRes.fullMarkdown, /Valve/);

  // Connection test returns local_fallback cleanly when unconfigured
  const unconfiguredProbe = await testMistralConnection({ env: {} });
  assert.equal(unconfiguredProbe.ok, false);
  assert.equal(unconfiguredProbe.configured, false);
  assert.equal(unconfiguredProbe.mode, 'local_fallback');
  assert.equal(unconfiguredProbe.code, 'AI_KEY_REQUIRED');

  // Connection test returns latency & model count when configured & reachable
  const liveProbe = await testMistralConnection({
    env: { MISTRAL_API_KEY: 'live-key' },
    fetchImpl: async () =>
      new Response(JSON.stringify({ data: [{ id: 'mistral-large-latest' }, { id: 'pixtral-large-latest' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });
  assert.equal(liveProbe.ok, true);
  assert.equal(liveProbe.availableModelsCount, 2);
  assert.ok(liveProbe.latencyMs >= 1);
});

test('requireSuperuser RBAC guard blocks unauthenticated (401) and non-SUPERUSER (403) callers on /api/admin/ai/* endpoints', () => {
  const invokeGuard = (req: Partial<AuthedRequest>) => {
    let statusCode = 200;
    let body: unknown = null;
    let nextCalled = false;
    const res = {
      status(code: number) {
        statusCode = code;
        return res;
      },
      json(payload: unknown) {
        body = payload;
        return res;
      },
    } as unknown as Response;
    const next: NextFunction = () => {
      nextCalled = true;
    };
    requireSuperuser(
      { headers: { 'x-samaan-lang': 'fa' }, ...req } as AuthedRequest,
      res,
      next,
    );
    return { statusCode, body, nextCalled };
  };

  // Unauthenticated caller -> 401
  const anon = invokeGuard({});
  assert.equal(anon.nextCalled, false);
  assert.equal(anon.statusCode, 401);

  // Regular USER caller -> 403
  const regularUser = invokeGuard({
    user: { id: 'u-1', role: 'USER', status: 'APPROVED' } as AuthedRequest['user'],
    currentUser: { id: 'u-1', role: 'operator' } as AuthedRequest['currentUser'],
  });
  assert.equal(regularUser.nextCalled, false);
  assert.equal(regularUser.statusCode, 403);

  // Authenticated SUPERUSER caller -> allowed
  const superUser = invokeGuard({
    user: { id: 'su-1', role: 'SUPERUSER', status: 'APPROVED' } as AuthedRequest['user'],
    currentUser: { id: 'su-1', role: 'admin' } as AuthedRequest['currentUser'],
  });
  assert.equal(superUser.nextCalled, true);
  assert.equal(superUser.statusCode, 200);
});
