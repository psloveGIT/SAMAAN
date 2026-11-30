/**
 * Pure batching, size-bounded chunking, and exponential-backoff retry utilities
 * for large Excel/spreadsheet imports (20,000+ rows) and large offline sync queues.
 */

export interface ChunkByCountAndBytesOptions {
  maxItems: number;
  maxBytes: number;
  estimateBytes?: (item: unknown) => number;
}

export interface SpreadsheetChunkOptions {
  headerRowCount?: number;
  maxDataRows: number;
  maxBytes: number;
  formulaMap?: Record<string, string>;
}

export interface SpreadsheetMatrixChunk {
  matrix: string[][];
  formulaMap?: Record<string, string>;
  startDataRow: number;
  endDataRow: number;
  dataRowCount: number;
  chunkIndex: number;
  totalChunks: number;
}

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  isRetryable?: (err: unknown) => boolean;
  onRetry?: (attempt: number, delayMs: number, err: unknown) => void;
}

/**
 * Fast approximate UTF-8 byte-length estimator for JSON-serializable objects.
 * Uses JSON.stringify length with a conservative multiplier for Persian/Unicode text
 * (UTF-8 Persian chars are 2 bytes vs 1 UTF-16 code unit).
 */
export function estimateJsonUtf8Bytes(value: unknown): number {
  try {
    const raw = JSON.stringify(value);
    if (!raw) return 2;
    // Conservative 1.5x factor accounts for Persian/Arabic 2-byte UTF-8 characters without
    // incurring TextEncoder allocation overhead on tens of thousands of rows.
    return Math.ceil(raw.length * 1.5) + 4;
  } catch {
    return 1024;
  }
}

/**
 * Splits an array of items into sequential chunks bounded by BOTH `maxItems` and `maxBytes`.
 * Always guarantees at least 1 item per chunk even if a single item exceeds `maxBytes`.
 */
export function chunkItemsByCountAndBytes<T>(
  items: T[],
  options: ChunkByCountAndBytesOptions,
): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const maxItems = Math.max(1, Math.floor(options.maxItems || 1));
  const maxBytes = Math.max(1024, Math.floor(options.maxBytes || 1_400_000));
  const estimator = options.estimateBytes || estimateJsonUtf8Bytes;

  const chunks: T[][] = [];
  let current: T[] = [];
  let currentBytes = 64; // Envelope overhead

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const itemBytes = estimator(item);

    if (
      current.length > 0 &&
      (current.length >= maxItems || currentBytes + itemBytes > maxBytes)
    ) {
      chunks.push(current);
      current = [];
      currentBytes = 64;
    }

    current.push(item);
    currentBytes += itemBytes;
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

/**
 * Pre-indexes a sparse formulaMap (`"${rowIdx}:${colIdx}" -> "=..."`) by row number
 * so chunking 20,000+ rows runs in O(rows + formulas) instead of O(chunks * formulas).
 */
function indexFormulasByRow(
  formulaMap?: Record<string, string>,
): Map<number, Array<{ col: string; formula: string }>> | null {
  if (!formulaMap) return null;
  const entries = Object.entries(formulaMap);
  if (entries.length === 0) return null;
  const byRow = new Map<number, Array<{ col: string; formula: string }>>();
  for (let i = 0; i < entries.length; i += 1) {
    const [key, formula] = entries[i];
    const sep = key.indexOf(':');
    if (sep <= 0) continue;
    const rowIdx = Number(key.slice(0, sep));
    if (!Number.isInteger(rowIdx) || rowIdx < 0) continue;
    const col = key.slice(sep + 1);
    const list = byRow.get(rowIdx);
    if (list) {
      list.push({ col, formula });
    } else {
      byRow.set(rowIdx, [{ col, formula }]);
    }
  }
  return byRow.size > 0 ? byRow : null;
}

/**
 * Splits a large spreadsheet `string[][]` matrix into sequential chunks suitable for
 * `/api/import/commit`, repeating the detected header rows at the top of every chunk
 * and remapping sparse cell formulas to each chunk's local row indices.
 */
export function chunkSpreadsheetMatrix(
  matrix: string[][],
  options: SpreadsheetChunkOptions,
): SpreadsheetMatrixChunk[] {
  if (!Array.isArray(matrix) || matrix.length === 0) return [];

  const maxDataRows = Math.max(1, Math.floor(options.maxDataRows || 1000));
  const maxBytes = Math.max(8 * 1024, Math.floor(options.maxBytes || 1_400_000));
  const rawHeaderCount =
    typeof options.headerRowCount === 'number' && Number.isFinite(options.headerRowCount)
      ? Math.max(1, Math.floor(options.headerRowCount))
      : 1;
  const headerRowCount = Math.min(rawHeaderCount, matrix.length);

  const headerRows = matrix.slice(0, headerRowCount);
  const dataRowCountTotal = matrix.length - headerRowCount;

  // If there are no data rows beyond headers, return single chunk as-is
  if (dataRowCountTotal <= 0) {
    return [
      {
        matrix,
        ...(options.formulaMap && Object.keys(options.formulaMap).length > 0
          ? { formulaMap: options.formulaMap }
          : {}),
        startDataRow: 0,
        endDataRow: 0,
        dataRowCount: 0,
        chunkIndex: 0,
        totalChunks: 1,
      },
    ];
  }

  const headerBytes = estimateJsonUtf8Bytes(headerRows);
  const formulasByRow = indexFormulasByRow(options.formulaMap);
  const rawChunks: Array<{ startIdx: number; endIdx: number }> = [];

  let chunkStart = headerRowCount;
  let currentCount = 0;
  let currentBytes = headerBytes + 128;

  for (let r = headerRowCount; r < matrix.length; r += 1) {
    const rowBytes = estimateJsonUtf8Bytes(matrix[r]);

    if (
      currentCount > 0 &&
      (currentCount >= maxDataRows || currentBytes + rowBytes > maxBytes)
    ) {
      rawChunks.push({ startIdx: chunkStart, endIdx: r });
      chunkStart = r;
      currentCount = 0;
      currentBytes = headerBytes + 128;
    }

    currentCount += 1;
    currentBytes += rowBytes;
  }

  if (currentCount > 0) {
    rawChunks.push({ startIdx: chunkStart, endIdx: matrix.length });
  }

  const totalChunks = rawChunks.length;
  return rawChunks.map(({ startIdx, endIdx }, chunkIndex) => {
    const dataSlice = matrix.slice(startIdx, endIdx);
    const chunkMatrix =
      chunkIndex === 0 && totalChunks === 1 ? matrix : [...headerRows, ...dataSlice];

    let chunkFormulaMap: Record<string, string> | undefined;
    if (formulasByRow) {
      const remapped: Record<string, string> = {};
      for (let h = 0; h < headerRowCount; h += 1) {
        const list = formulasByRow.get(h);
        if (!list) continue;
        for (const item of list) {
          remapped[`${h}:${item.col}`] = item.formula;
        }
      }
      for (let r = startIdx; r < endIdx; r += 1) {
        const list = formulasByRow.get(r);
        if (!list) continue;
        const localRow = headerRowCount + (r - startIdx);
        for (const item of list) {
          remapped[`${localRow}:${item.col}`] = item.formula;
        }
      }
      if (Object.keys(remapped).length > 0) {
        chunkFormulaMap = remapped;
      }
    }

    return {
      matrix: chunkMatrix,
      ...(chunkFormulaMap ? { formulaMap: chunkFormulaMap } : {}),
      startDataRow: startIdx - headerRowCount,
      endDataRow: endIdx - headerRowCount,
      dataRowCount: endIdx - startIdx,
      chunkIndex,
      totalChunks,
    };
  });
}

/**
 * Determines whether a transfer error (sync push or chunked Excel commit) is transient
 * and safe to retry automatically. Permanent client/validation/auth/payload-size errors
 * (400, 401, 403, 404, 413, 422, AbortError) return false.
 */
export function isRetryableTransferError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: number; code?: string; name?: string; message?: string };

  if (e.name === 'AbortError') return false;
  if (e.code === 'OFFLINE_SYNC_UNAVAILABLE') return false;
  if (e.code === 'PAYLOAD_TOO_LARGE') return false;

  if (typeof e.status === 'number') {
    // 408 Request Timeout, 429 Too Many Requests, 500/502/503/504 transient server/proxy failures
    if (e.status === 408 || e.status === 429) return true;
    if (e.status >= 500 && e.status <= 504) return true;
    return false;
  }

  if (
    e.code === 'SYNC_NETWORK_ERROR' ||
    e.code === 'REQUEST_TIMEOUT' ||
    e.code === 'GATEWAY_TIMEOUT'
  ) {
    return true;
  }

  const msg = String(e.message || '').toLowerCase();
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('timeout')
  ) {
    return true;
  }

  return false;
}

/**
 * Executes an async batch operation with bounded exponential-backoff retry for transient errors.
 */
export async function executeWithRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxRetries = Math.max(0, Math.floor(options.maxRetries ?? 3));
  const baseDelayMs = Math.max(50, Math.floor(options.baseDelayMs ?? 800));
  const maxDelayMs = Math.max(baseDelayMs, Math.floor(options.maxDelayMs ?? 6000));
  const checkRetryable = options.isRetryable || isRetryableTransferError;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (attempt >= maxRetries || !checkRetryable(err)) {
        throw err;
      }
      const delayMs = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
      options.onRetry?.(attempt + 1, delayMs, err);
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}
