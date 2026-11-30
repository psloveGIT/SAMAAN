import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  chunkItemsByCountAndBytes,
  chunkSpreadsheetMatrix,
  executeWithRetry,
  isRetryableTransferError,
} from './batchTransfer.ts';
import { parseWorkbookArrayBuffer } from './spreadsheetImport.ts';

test('chunkItemsByCountAndBytes bounds batches by both count and byte size for 25,182 mutations', () => {
  const mutations = Array.from({ length: 25182 }, (_, i) => ({
    collection: 'detailed',
    recordId: `rec-${i + 1}`,
    action: 'upsert',
    baseVersion: 0,
    data: { id: `rec-${i + 1}`, description: `تجهیز نیروگاهی شماره ${i + 1}`, qty: 1 },
  }));

  const batches = chunkItemsByCountAndBytes(mutations, {
    maxItems: 400,
    maxBytes: 1_400_000,
  });

  assert.ok(batches.length >= 63, `Expected at least 63 batches, got ${batches.length}`);
  let totalCount = 0;
  for (const batch of batches) {
    assert.ok(batch.length >= 1 && batch.length <= 400);
    const jsonSize = Buffer.byteLength(JSON.stringify({ mutations: batch }), 'utf8');
    assert.ok(jsonSize < 2_000_000, `Batch JSON size ${jsonSize} exceeded safe limit`);
    totalCount += batch.length;
  }
  assert.equal(totalCount, 25182);

  // Oversized single item is still emitted safely as a 1-item batch
  const giant = [{ id: 'big', blob: 'x'.repeat(25000) }];
  const giantBatches = chunkItemsByCountAndBytes(giant, { maxItems: 10, maxBytes: 4096 });
  assert.equal(giantBatches.length, 1);
  assert.equal(giantBatches[0].length, 1);
});

test('chunkSpreadsheetMatrix preserves multi-row headers and remaps sparse formulas accurately across 25,000 rows', () => {
  const header1 = ['گزارش تجهیزات نیروگاه نکا', '', '', ''];
  const header2 = ['Packing List', 'Item No', 'Description', 'Qty'];
  const matrix: string[][] = [header1, header2];
  for (let i = 0; i < 25000; i += 1) {
    matrix.push([`PL-${Math.floor(i / 50)}`, `${i + 1}`, `Cable Segment ${i + 1}`, `${(i % 10) + 1}`]);
  }
  const formulaMap: Record<string, string> = {
    '2:3': '=1+2',
    '1002:3': '=SUM(2,3,4)',
    '25001:3': '=5+5',
  };

  const chunks = chunkSpreadsheetMatrix(matrix, {
    headerRowCount: 2,
    maxDataRows: 1000,
    maxBytes: 1_400_000,
    formulaMap,
  });

  assert.equal(chunks.length, 25);
  let totalDataRows = 0;
  for (const ch of chunks) {
    assert.deepEqual(ch.matrix[0], header1);
    assert.deepEqual(ch.matrix[1], header2);
    assert.equal(ch.matrix.length, 2 + ch.dataRowCount);
    totalDataRows += ch.dataRowCount;
  }
  assert.equal(totalDataRows, 25000);

  // Verify formulas landed at exact local row indices in chunks 0, 1, and 24
  assert.equal(chunks[0].formulaMap?.['2:3'], '=1+2');
  assert.equal(chunks[1].formulaMap?.['2:3'], '=SUM(2,3,4)');
  assert.equal(chunks[24].formulaMap?.['1001:3'], '=5+5');
});

test('executeWithRetry retries transient 502/504 errors and fails fast on permanent 400/413 errors', async () => {
  let transientAttempts = 0;
  const retriesObserved: number[] = [];
  const res = await executeWithRetry(
    async () => {
      transientAttempts += 1;
      if (transientAttempts < 3) {
        const err = new Error('Gateway Timeout') as Error & { status: number };
        err.status = 504;
        throw err;
      }
      return 'ok';
    },
    {
      maxRetries: 3,
      baseDelayMs: 50,
      onRetry: (attempt) => retriesObserved.push(attempt),
    },
  );
  assert.equal(res, 'ok');
  assert.equal(transientAttempts, 3);
  assert.deepEqual(retriesObserved, [1, 2]);

  // Permanent 413 error must NOT retry
  let permAttempts = 0;
  await assert.rejects(
    () =>
      executeWithRetry(
        async () => {
          permAttempts += 1;
          const err = new Error('Payload Too Large') as Error & { status: number; code: string };
          err.status = 413;
          err.code = 'PAYLOAD_TOO_LARGE';
          throw err;
        },
        { maxRetries: 3, baseDelayMs: 50 },
      ),
    /Payload Too Large/,
  );
  assert.equal(permAttempts, 1);
  assert.equal(isRetryableTransferError({ status: 403 }), false);
  assert.equal(isRetryableTransferError({ status: 502 }), true);
});

test('parseWorkbookArrayBuffer extracts 20,000+ rows and sparse formulas cleanly and rapidly', () => {
  const rows: unknown[][] = [['Packing List', 'Item No', 'Description', 'Qty']];
  for (let i = 0; i < 20000; i += 1) {
    rows.push([`PL-${i}`, `${i + 1}`, `Equipment ${i + 1}`, 10]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  // Inject a real formula cell on row 5 (0-indexed 4) and last row (0-indexed 20000)
  ws['D5'] = { t: 'n', v: 15, f: '10+5' };
  ws['D20001'] = { t: 'n', v: 30, f: 'SUM(10,20)' };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Detailed');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const progressEvents: string[] = [];
  const parsed = parseWorkbookArrayBuffer(out, 'huge-20k.xlsx', (p) => {
    progressEvents.push(`${p.phase}:${p.sheetIndex}/${p.totalSheets}`);
  });

  assert.deepEqual(parsed.sheetNames, ['Detailed']);
  assert.equal(parsed.sheets['Detailed'].length, 20001);
  assert.equal(parsed.sheetFormulas?.['Detailed']?.['4:3'], '=10+5');
  assert.equal(parsed.sheetFormulas?.['Detailed']?.['20000:3'], '=SUM(10,20)');
  assert.ok(progressEvents.includes('extracting_sheet:1/1'));
});
