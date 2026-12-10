import { stripBidiControls, toLatinDigits } from './normalize.js';

/**
 * Formats rows as Excel-safe TSV: strips BiDi control characters,
 * converts Persian/Arabic digits to Latin, flattens inner tabs/newlines,
 * and uses Windows CRLF row endings for clean paste into Excel.
 */
export function toExcelSafeTsv(rows: readonly (readonly string[])[]): string {
  const lines: string[] = [];
  for (const row of rows) {
    const cells: string[] = [];
    for (const cell of row) {
      const sanitized = toLatinDigits(stripBidiControls(cell))
        .replace(/[\t\r\n]+/g, ' ')
        .trim();
      cells.push(sanitized);
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\r\n');
}
