import type { Page } from '@playwright/test';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

/**
 * Records any outgoing HTTP(S) network request whose hostname is not localhost/127.0.0.1.
 * Inline `data:` and `blob:` URIs are ignored.
 */
export function collectExternalRequests(page: Page): string[] {
  const externalUrls: string[] = [];

  page.on('request', (request) => {
    const rawUrl = request.url();
    if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:') || rawUrl.startsWith('about:')) {
      return;
    }
    try {
      const parsed = new URL(rawUrl);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        !LOCAL_HOSTS.has(parsed.hostname)
      ) {
        externalUrls.push(rawUrl);
      }
    } catch {
      // Non-URL schemes are ignored
    }
  });

  return externalUrls;
}
