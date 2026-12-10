import { execFileSync } from 'node:child_process';

const FORBIDDEN_PATTERNS = [
  { name: 'samples directory (real company data)', regex: /^samples\//i },
  { name: 'secret .env file', regex: /(^|\/)\.env$/i },
  { name: 'secret .env.* file', regex: /(^|\/)\.env\.(?!example$)/i },
  { name: 'private key or encrypted archive', regex: /\.(pem|key|age)$/i },
  { name: 'local PGlite database directory', regex: /(^|\/)\.pglite\//i },
  {
    name: 'unapproved office/binary data file outside synthetic fixtures',
    regex: /\.(xlsx|xlsm|xls|docx|doc|pdf|csv)$/i,
    allow: (filePath) => filePath.startsWith('packages/forms/test/fixtures/'),
  },
];

let rawOutput = '';
try {
  rawOutput = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
} catch (error) {
  console.error('Privacy Guard failed to list tracked git files:', error);
  process.exit(1);
}

const trackedFiles = rawOutput.split('\0').filter((item) => item.length > 0);
const violations = [];

for (const filePath of trackedFiles) {
  const normalized = filePath.replace(/\\/g, '/');
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(normalized) && !rule.allow?.(normalized)) {
      violations.push({ filePath: normalized, rule: rule.name });
    }
  }
}

if (violations.length > 0) {
  console.error('\n[SAMAAN PRIVACY GUARD] BLOCKED: Forbidden files are tracked in Git:');
  for (const violation of violations) {
    console.error(`  - ${violation.filePath} (${violation.rule})`);
  }
  console.error('\nRemove them with `git rm --cached <file>` before committing.\n');
  process.exit(1);
}

console.log(
  `[SAMAAN PRIVACY GUARD] OK — Checked ${trackedFiles.length} tracked files. Zero forbidden data or secrets found. (بررسی حریم خصوصی با موفقیت انجام شد)`,
);
