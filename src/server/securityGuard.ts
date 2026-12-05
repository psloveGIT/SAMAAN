/**
 * Server-side secret redaction and security hardening helpers (Stage 5).
 * Ensures sensitive server environment secrets never appear in API responses,
 * error messages, or server logs.
 */

export const SENSITIVE_SERVER_ENV_KEYS = [
  'ZAI_API_KEY',
  'SMTP_PASS',
  'JWT_SECRET',
  'DATABASE_URL',
  'AUTH_ENCRYPTION_KEY',
  'BACKUP_ENCRYPTION_KEY',
  'POSTGRES_PASSWORD',
  'RESEND_API_KEY',
  'SUPERUSER_PASSWORD',
] as const;

export function collectSensitiveSecretValues(env: NodeJS.ProcessEnv = process.env): string[] {
  const secrets = new Set<string>();
  for (const key of SENSITIVE_SERVER_ENV_KEYS) {
    const raw = String(env[key] || '').trim();
    if (raw.length >= 4) {
      secrets.add(raw);
      // Also capture URL-encoded password portion of DATABASE_URL if present
      if (key === 'DATABASE_URL') {
        try {
          const parsed = new URL(raw);
          if (parsed.password && parsed.password.length >= 4) {
            secrets.add(parsed.password);
            secrets.add(decodeURIComponent(parsed.password));
          }
        } catch {
          // Ignore malformed URLs
        }
      }
    }
  }
  return Array.from(secrets).sort((a, b) => b.length - a.length);
}

/**
 * Replaces any occurrence of configured server secrets or credential URI patterns
 * with `[REDACTED]` so logs and error responses can never leak secrets.
 */
export function redactServerSecrets(
  input: unknown,
  env: NodeJS.ProcessEnv = process.env,
): string {
  let text =
    input instanceof Error
      ? input.message || 'Error'
      : typeof input === 'string'
        ? input
        : String(input ?? '');

  if (!text) return '';

  const secretValues = collectSensitiveSecretValues(env);
  for (const secret of secretValues) {
    if (secret && text.includes(secret)) {
      text = text.split(secret).join('[REDACTED]');
    }
  }

  // Redact postgres://user:pass@host patterns and Bearer tokens generically
  text = text.replace(
    /(postgres(?:ql)?:\/\/[^:\s/]+:)([^@\s]+)(@)/gi,
    '$1[REDACTED]$3',
  );
  text = text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]');
  text = text.replace(/(AUTH\s+(?:PLAIN|LOGIN)\s+)[A-Za-z0-9+/=]{6,}/gi, '$1[REDACTED]');

  return text;
}
