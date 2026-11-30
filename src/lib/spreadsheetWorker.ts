/// <reference lib="webworker" />

import {
  parseWorkbookArrayBuffer,
  type ParsedSpreadsheetFile,
  type SpreadsheetParseProgress,
} from '../shared/spreadsheetImport.ts';

interface ParseWorkbookWorkerRequest {
  type: 'parse_workbook';
  fileName: string;
  buffer: ArrayBuffer;
}

type ParseWorkbookWorkerResponse =
  | { type: 'progress'; progress: SpreadsheetParseProgress }
  | { type: 'done'; result: ParsedSpreadsheetFile }
  | { type: 'error'; message: string };

const ctx: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (event: MessageEvent<ParseWorkbookWorkerRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'parse_workbook') return;

  try {
    const result = parseWorkbookArrayBuffer(msg.buffer, msg.fileName, (progress) => {
      const payload: ParseWorkbookWorkerResponse = { type: 'progress', progress };
      ctx.postMessage(payload);
    });
    const donePayload: ParseWorkbookWorkerResponse = { type: 'done', result };
    ctx.postMessage(donePayload);
  } catch (err) {
    const errPayload: ParseWorkbookWorkerResponse = {
      type: 'error',
      message: err instanceof Error ? err.message : String(err || 'Failed to parse workbook'),
    };
    ctx.postMessage(errPayload);
  }
};
