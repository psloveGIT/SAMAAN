import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const ALLOWED_ACTIONS = [
  'check',
  'check:fix',
  'typecheck',
  'test',
  'build',
  'guard:privacy',
  'test:e2e',
];
const ALLOWED_ACTION_SET = new Set(ALLOWED_ACTIONS);

const MAX_STREAM_CHARS = 24_000;
const COMMAND_TIMEOUT_MS = 300_000;

function appendCapped(current, chunk) {
  const combined = `${current}${chunk}`;
  if (combined.length <= MAX_STREAM_CHARS) {
    return { text: combined, truncated: false };
  }
  return {
    text: combined.slice(combined.length - MAX_STREAM_CHARS),
    truncated: true,
  };
}

function runAllowlistedCheck(action) {
  return new Promise((resolvePromise) => {
    const startedAt = Date.now();
    const isWin = process.platform === 'win32';
    const command = isWin ? 'cmd.exe' : 'pnpm';
    const args = isWin ? ['/d', '/c', 'pnpm', action] : [action];

    let stdout = '';
    let stdoutTruncated = false;
    let stderr = '';
    let stderrTruncated = false;
    let timedOut = false;

    const child = spawn(command, args, {
      cwd: REPO_ROOT,
      shell: false,
      windowsHide: true,
      env: {
        ...process.env,
        FORCE_COLOR: '0',
      },
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, COMMAND_TIMEOUT_MS);

    child.stdout.on('data', (chunk) => {
      const next = appendCapped(stdout, chunk.toString('utf8'));
      stdout = next.text;
      if (next.truncated) {
        stdoutTruncated = true;
      }
    });

    child.stderr.on('data', (chunk) => {
      const next = appendCapped(stderr, chunk.toString('utf8'));
      stderr = next.text;
      if (next.truncated) {
        stderrTruncated = true;
      }
    });

    child.on('error', (error) => {
      clearTimeout(timer);
      resolvePromise({
        exitCode: 1,
        timedOut,
        durationMs: Date.now() - startedAt,
        stdout,
        stdoutTruncated,
        stderr: `${stderr}\nSpawn error: ${error.message}`.trim(),
        stderrTruncated,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({
        exitCode: typeof code === 'number' ? code : 1,
        timedOut,
        durationMs: Date.now() - startedAt,
        stdout,
        stdoutTruncated,
        stderr,
        stderrTruncated,
      });
    });
  });
}

const server = new Server(
  {
    name: 'samaan-checks',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'run_samaan_check',
      description:
        'Run an allowlisted SAMAAN verification script via cmd.exe /c pnpm <action> inside the repository root (safe alternative to blocked 64-bit PowerShell).',
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ALLOWED_ACTIONS,
            description: 'Exact allowlisted pnpm script to execute.',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: toolArgs } = request.params;

  if (name !== 'run_samaan_check') {
    return {
      isError: true,
      content: [{ type: 'text', text: `Unknown tool: ${name}` }],
    };
  }

  const action =
    toolArgs && typeof toolArgs === 'object' && 'action' in toolArgs ? toolArgs.action : undefined;

  if (typeof action !== 'string' || !ALLOWED_ACTION_SET.has(action)) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `Rejected action. Allowed actions ONLY: ${ALLOWED_ACTIONS.join(', ')}`,
        },
      ],
    };
  }

  const result = await runAllowlistedCheck(action);
  const stdoutBody = result.stdout.trim()
    ? `${result.stdoutTruncated ? '[... truncated earlier stdout ...]\n' : ''}${result.stdout.trim()}`
    : '(empty)';
  const stderrBody = result.stderr.trim()
    ? `${result.stderrTruncated ? '[... truncated earlier stderr ...]\n' : ''}${result.stderr.trim()}`
    : '(empty)';

  const summary = [
    `Action: pnpm ${action}`,
    `CWD: ${REPO_ROOT}`,
    `Exit Code: ${result.exitCode}${result.timedOut ? ' (TIMED OUT)' : ''}`,
    `Duration: ${result.durationMs}ms`,
    '',
    '--- STDOUT ---',
    stdoutBody,
    '',
    '--- STDERR ---',
    stderrBody,
  ].join('\n');

  return {
    isError: result.exitCode !== 0 || result.timedOut,
    content: [{ type: 'text', text: summary }],
  };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[samaan-checks-mcp] Ready on stdio (root: ${REPO_ROOT})`);
}

main().catch((error) => {
  console.error('[samaan-checks-mcp] Fatal startup error:', error);
  process.exit(1);
});
