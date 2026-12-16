import {
  closeSync,
  fstatSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLES_DIR = join(REPO_ROOT, 'samples');
const OUT_FILE = join(SAMPLES_DIR, '_headers-schema.json');
const MAX_PREVIEW_ROWS = 5;
const MAX_WORKBOOKS = 12;

const requireFromImporter = createRequire(join(REPO_ROOT, 'packages/importer/package.json'));

let ExcelJS;
try {
  ExcelJS = requireFromImporter('exceljs');
} catch {
  console.error(
    '[inspect-sample-headers] exceljs is not installed yet. Run `pnpm --filter @samaan/importer add exceljs` first.',
  );
  process.exit(1);
}

function walkSpreadsheets(dir, acc = []) {
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('~$') || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSpreadsheets(full, acc);
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      if (['.xlsx', '.xlsm', '.xls'].includes(ext)) {
        const st = statSync(full);
        acc.push({
          full,
          rel: relative(SAMPLES_DIR, full).replace(/\\/g, '/'),
          ext,
          size: st.size,
        });
      }
    }
  }
  return acc;
}

function colToLetter(col) {
  let n = col;
  let out = '';
  while (n > 0) {
    const mod = (n - 1) % 26;
    out = String.fromCharCode(65 + mod) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function cellText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) {
      return value.richText
        .map((part) => part.text ?? '')
        .join('')
        .trim();
    }
    if ('result' in value) return cellText(value.result);
    if ('text' in value && typeof value.text === 'string') return value.text.trim();
    if ('error' in value) return `#ERR:${String(value.error)}`;
  }
  return '';
}

function sanitizeHeaderPreview(text, rowNum) {
  const singleLine = text.replace(/\r?\n/g, ' ↵ ').replace(/\s+/g, ' ').trim();
  if (rowNum <= 2) {
    return singleLine.slice(0, 140);
  }
  // Mask potentially sensitive numeric tokens on rows 3+ in case the sheet has a 1-2 row header
  return singleLine
    .replace(/\b09\d{9}\b/g, '[MOBILE]')
    .replace(/\d{6,}/g, '[NUM]')
    .slice(0, 100);
}

function getXmlAttr(tag, attrName) {
  const m = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  const val = m?.[1] ?? m?.[2];
  return val === undefined
    ? null
    : val
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
}

function readZipWorkbookMeta(filePath) {
  let fd;
  try {
    fd = openSync(filePath, 'r');
    const total = fstatSync(fd).size;
    if (total < 22) return null;
    const readSlice = (offset, len) => {
      const buf = Buffer.allocUnsafe(len);
      const n = readSync(fd, buf, 0, len, offset);
      return n === len ? buf : buf.subarray(0, n);
    };
    const tailLen = Math.min(total, 65_557);
    const tail = readSlice(total - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd === -1) return null;
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (cdSize === 0xffffffff || cdOffset === 0xffffffff || cdOffset + cdSize > total) return null;
    const cd = readSlice(cdOffset, cdSize);
    const entries = new Map();
    let pos = 0;
    while (pos + 46 <= cd.length && entries.size < 2) {
      if (cd.readUInt32LE(pos) !== 0x02014b50) break;
      const method = cd.readUInt16LE(pos + 10);
      const compSize = cd.readUInt32LE(pos + 20);
      const nameLen = cd.readUInt16LE(pos + 28);
      const extraLen = cd.readUInt16LE(pos + 30);
      const commentLen = cd.readUInt16LE(pos + 32);
      const lfhOffset = cd.readUInt32LE(pos + 42);
      const name = cd
        .subarray(pos + 46, pos + 46 + nameLen)
        .toString('utf8')
        .replace(/^\//, '');
      pos += 46 + nameLen + extraLen + commentLen;
      if (name !== 'xl/workbook.xml' && name !== 'xl/_rels/workbook.xml.rels') continue;
      const lfh = readSlice(lfhOffset, 30);
      const dataOff = lfhOffset + 30 + lfh.readUInt16LE(26) + lfh.readUInt16LE(28);
      const comp = readSlice(dataOff, compSize);
      const raw = method === 0 ? comp : method === 8 ? inflateRawSync(comp) : null;
      if (raw) entries.set(name, raw.toString('utf8'));
    }
    const rels = [];
    const targetById = new Map();
    for (const tag of (entries.get('xl/_rels/workbook.xml.rels') ?? '').match(
      /<Relationship\b[^>]*\/?>/gi,
    ) ?? []) {
      const Id = getXmlAttr(tag, 'Id');
      const Target = getXmlAttr(tag, 'Target')?.replace(/^\/?(?:xl\/)?/i, '');
      if (Id && Target) {
        rels.push({ Id, Target });
        targetById.set(Id, Target);
      }
    }
    const sheets = [];
    for (const tag of (entries.get('xl/workbook.xml') ?? '').match(/<sheet\b[^>]*\/?>/gi) ?? []) {
      const name = getXmlAttr(tag, 'name');
      const rId = getXmlAttr(tag, 'r:id') ?? '';
      const id = Number.parseInt(getXmlAttr(tag, 'sheetId') ?? '0', 10) || sheets.length + 1;
      const state = getXmlAttr(tag, 'state') ?? 'visible';
      if (name) sheets.push({ id, name, rId, state });
    }
    return { sheets, rels, targetById };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function resolveWorksheetMeta(reader, ws, meta) {
  let name = typeof ws.name === 'string' && ws.name.length > 0 ? ws.name : `Sheet${ws.id}`;
  let state = typeof ws.state === 'string' && ws.state.length > 0 ? ws.state : 'visible';
  const rels = Array.isArray(reader.workbookRels) ? reader.workbookRels : (meta?.rels ?? []);
  const sheets = Array.isArray(reader.model?.sheets) ? reader.model.sheets : (meta?.sheets ?? []);
  if (/^Sheet\d+$/i.test(name) && rels.length > 0 && sheets.length > 0) {
    const suffix = `worksheets/sheet${ws.id}.xml`;
    const rel = rels.find(
      (item) =>
        typeof item.Target === 'string' &&
        item.Target.replace(/^\/?(xl\/)?/i, '').toLowerCase() === suffix.toLowerCase(),
    );
    const sheet = rel ? sheets.find((item) => item.rId === rel.Id) : undefined;
    if (sheet?.name) {
      name = sheet.name;
      if (sheet.state) state = sheet.state;
    }
  }
  return { name, state };
}

function rssMb() {
  return Math.round(process.memoryUsage().rss / (1024 * 1024));
}

const files = walkSpreadsheets(SAMPLES_DIR);
const report = {
  generatedAt: new Date().toISOString(),
  mode: 'streaming-workbook-reader',
  note: 'Headers & lightweight anonymized row counts only. Stored inside git-ignored samples/ and must never be committed.',
  spreadsheetFiles: files.map((file) => ({ rel: file.rel, ext: file.ext, size: file.size })),
  workbooks: [],
};

const targets = files
  .filter((file) => file.ext === '.xlsx' || file.ext === '.xlsm')
  .filter((file) => !/^forms\//i.test(file.rel))
  .slice(0, MAX_WORKBOOKS);

for (const file of targets) {
  const startedAt = Date.now();
  console.log(
    `[inspect-sample-headers] Streaming "${file.rel}" (${(file.size / (1024 * 1024)).toFixed(2)} MB)...`,
  );
  const wbInfo = {
    rel: file.rel,
    size: file.size,
    durationMs: 0,
    peakRssMb: rssMb(),
    sheets: [],
    error: null,
  };

  try {
    // Anti-OOM streaming reader: ignores styles & hyperlinks, caches only shared strings
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(file.full, {
      sharedStrings: 'cache',
      hyperlinks: 'ignore',
      styles: 'ignore',
      worksheets: 'emit',
      entries: 'ignore',
    });

    // Guard against ExcelJS 4.4.0 WorkbookReader race where `this.model` is undefined
    const meta = readZipWorkbookMeta(file.full);
    reader.model = { sheets: meta?.sheets ?? [] };
    if (meta?.rels?.length) reader.workbookRels = [...meta.rels];
    if (typeof reader._parseWorkbook === 'function') {
      const origParseWorkbook = reader._parseWorkbook.bind(reader);
      reader._parseWorkbook = async (entry) => {
        await origParseWorkbook(entry);
        if (!reader.model?.sheets?.length) reader.model = { sheets: meta?.sheets ?? [] };
      };
    }

    for await (const ws of reader) {
      const { name, state } = resolveWorksheetMeta(reader, ws, meta);
      const topRows = [];
      let totalRowsSeen = 0;
      let nonEmptyRows = 0;
      let maxRowNumber = 0;
      let maxColNumber = 0;
      let multilineCells = 0;
      let twoDigitDateLike = 0;
      let questionMarkCells = 0;

      // Always drain every emitted worksheet so unzipper never stalls on backpressure
      for await (const row of ws) {
        totalRowsSeen += 1;
        const rowNum = typeof row.number === 'number' ? row.number : totalRowsSeen;
        if (rowNum > maxRowNumber) maxRowNumber = rowNum;

        const isPreview = rowNum <= MAX_PREVIEW_ROWS;
        const previewCells = isPreview ? [] : null;
        let rowHasValue = false;

        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          const text = cellText(cell.value);
          if (!text) return;
          rowHasValue = true;
          if (colNumber > maxColNumber) maxColNumber = colNumber;

          if (previewCells) {
            previewCells.push({
              col: colNumber,
              letter: colToLetter(colNumber),
              text: sanitizeHeaderPreview(text, rowNum),
            });
          } else {
            if (text.includes('\n')) multilineCells += 1;
            if (text === '?' || text === '؟') questionMarkCells += 1;
            if (/^\d{2}[./-]\d{1,2}[./-]\d{1,2}\.?$/.test(text)) twoDigitDateLike += 1;
          }
        });

        if (rowHasValue) nonEmptyRows += 1;
        if (previewCells && previewCells.length > 0) {
          topRows.push({ row: rowNum, nonEmptyCount: previewCells.length, cells: previewCells });
        }
      }

      const currentRss = rssMb();
      if (currentRss > wbInfo.peakRssMb) wbInfo.peakRssMb = currentRss;

      wbInfo.sheets.push({
        name,
        state,
        totalRowsSeen,
        nonEmptyRows,
        maxRowNumber,
        maxColNumber,
        topRows,
        stats: {
          multilineCells,
          twoDigitDateLike,
          questionMarkCells,
        },
      });

      console.log(
        `  - Sheet "${name}": ${nonEmptyRows} non-empty rows (max row ${maxRowNumber}, max col ${maxColNumber}, RSS ${currentRss} MB)`,
      );
    }
  } catch (error) {
    wbInfo.error = error instanceof Error ? error.message : String(error);
    console.error(`  ! Error inspecting "${file.rel}": ${wbInfo.error}`);
  }

  wbInfo.durationMs = Date.now() - startedAt;
  report.workbooks.push(wbInfo);
}

writeFileSync(OUT_FILE, JSON.stringify(report, null, 2), 'utf8');
console.log(
  `[OK] Found ${files.length} spreadsheet file(s) in samples/, streamed ${report.workbooks.length} workbook(s). Saved headers-only schema to samples/_headers-schema.json`,
);
