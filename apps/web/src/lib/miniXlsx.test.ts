import { describe, expect, it } from 'vitest';
import { type DemoImportContext, demoImports } from './demoImports';
import { buildMiniXlsxBlob } from './miniXlsx';

function readStoreZipEntries(bytes: Uint8Array): Map<string, string> {
  const entries = new Map<string, string>();
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  let off = 0;

  while (off + 30 <= bytes.byteLength) {
    const sig = dv.getUint32(off, true);
    if (sig !== 0x04034b50) break;
    const compSize = dv.getUint32(off + 18, true);
    const nameLen = dv.getUint16(off + 26, true);
    const extraLen = dv.getUint16(off + 28, true);
    const name = decoder.decode(bytes.subarray(off + 30, off + 30 + nameLen));
    const dataStart = off + 30 + nameLen + extraLen;
    const content = decoder.decode(bytes.subarray(dataStart, dataStart + compSize));
    entries.set(name, content);
    off = dataStart + compSize;
  }

  return entries;
}

describe('miniXlsx & demoImports OOXML parity', () => {
  it('writes OOXML Normal cellStyle, integer vs decimal numFmts, <cols> widths, and wrapText styles', async () => {
    const blob = buildMiniXlsxBlob([
      {
        name: 'دیتیل',
        sheetType: 'detail',
        headers: ['ردیف', 'مقدار صحیح', 'مقدار اعشاری', 'شماره حواله'],
        columnWidths: [8, 16, 16, 22],
        columnAligns: ['row_no', 'number', 'number', 'multiline'],
        rows: [[1, 45_000_000, 1250.5, 'LINE-1\nLINE-2']],
      },
    ]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const entries = readStoreZipEntries(bytes);

    const styles = entries.get('xl/styles.xml') ?? '';
    expect(styles).toContain(
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    );
    expect(styles).toContain('<numFmt numFmtId="164" formatCode="#,##0"/>');
    expect(styles).toContain('<numFmt numFmtId="165" formatCode="#,##0.###"/>');
    expect(styles).toContain('vertical="center"');
    expect(styles).toContain('wrapText="1"');

    const sheet1 = entries.get('xl/worksheets/sheet1.xml') ?? '';
    const colsPos = sheet1.indexOf('<cols>');
    const dataPos = sheet1.indexOf('<sheetData>');
    expect(colsPos).toBeGreaterThan(-1);
    expect(colsPos).toBeLessThan(dataPos);
    expect(sheet1).toContain('<col min="1" max="1" width="8" customWidth="1"/>');
    expect(sheet1).toContain('<col min="4" max="4" width="22" customWidth="1"/>');
    expect(sheet1).toContain('customHeight="1"');
    expect(sheet1).toContain('<c r="A2" s="8"><v>1</v></c>');
    expect(sheet1).toContain('<c r="B2" s="6"><v>45000000</v></c>');
    expect(sheet1).toContain('<c r="C2" s="7"><v>1250.5</v></c>');
    expect(sheet1).toContain('<c r="D2" s="4" t="inlineStr">');
  });

  it('exports localized Persian synthetic fixtures and enforces RBAC financial redaction in demo mode', async () => {
    const ownerCtx: DemoImportContext = {
      userId: 'demo-owner-1',
      projectId: 'mini-xlsx-test-project-1',
      projectCode: 'NK',
      permissions: ['legacy_import.stage', 'legacy_import.commit', 'export.excel_and_forms'],
      canViewFinancials: true,
    };

    const staged = demoImports.stageSynthetic(ownerCtx);
    demoImports.commitBatch(ownerCtx, staged.batch.id);

    const fullExport = demoImports.exportWorkbook(ownerCtx, { includeFinancials: true });
    expect(fullExport.financials_included).toBe(true);
    expect(fullExport.filename).toMatch(/^SAMAAN-NK-legacy-.*\.xlsx$/);
    expect(fullExport.filename).not.toContain('-redacted');

    const fullEntries = readStoreZipEntries(new Uint8Array(await fullExport.blob.arrayBuffer()));
    const fullXmlAll = [
      fullEntries.get('xl/worksheets/sheet1.xml') ?? '',
      fullEntries.get('xl/worksheets/sheet2.xml') ?? '',
      fullEntries.get('xl/worksheets/sheet3.xml') ?? '',
      fullEntries.get('xl/worksheets/sheet4.xml') ?? '',
    ].join('\n');

    expect(fullXmlAll).toContain('حمل‌ونقل نمونه شمال');
    expect(fullXmlAll).toContain('حمل‌ونقل نمونه شرق');
    expect(fullXmlAll).toContain('تسویه کامل نمونه اول');
    expect(fullXmlAll).toContain('تسویه کامل نمونه دوم');
    expect(fullXmlAll).toContain('۱۴ ب ۲۲۸ - ایران ۶۲');
    expect(fullXmlAll).toContain('۱۲ ع ۳۴۵ - ایران ۶۲');
    expect(fullXmlAll).toContain('در راه');
    expect(fullXmlAll).toContain('1402/06/08\n1402/06/09');
    expect(fullXmlAll).toMatch(/s="4"[^>]*><is><t[^>]*>1402\/06\/08\n1402\/06\/09<\/t><\/is>/);
    expect(fullXmlAll).not.toContain('North Demo Freight');
    expect(fullXmlAll).not.toContain('Industrial Park A');
    expect(fullXmlAll).not.toContain('Synthetic settlement');

    const storekeeperCtx: DemoImportContext = {
      ...ownerCtx,
      userId: 'demo-storekeeper-1',
      permissions: ['export.excel_and_forms'],
      canViewFinancials: false,
    };
    const redactedExport = demoImports.exportWorkbook(storekeeperCtx, { includeFinancials: true });
    expect(redactedExport.financials_included).toBe(false);
    expect(redactedExport.filename).toMatch(/^SAMAAN-NK-legacy-.*-redacted\.xlsx$/);

    const redEntries = readStoreZipEntries(new Uint8Array(await redactedExport.blob.arrayBuffer()));
    const redXmlAll = [
      redEntries.get('xl/worksheets/sheet1.xml') ?? '',
      redEntries.get('xl/worksheets/sheet2.xml') ?? '',
      redEntries.get('xl/worksheets/sheet3.xml') ?? '',
      redEntries.get('xl/worksheets/sheet4.xml') ?? '',
    ].join('\n');

    expect(redXmlAll).not.toContain('45000000');
    expect(redXmlAll).not.toContain('88000000');
    expect(redXmlAll).not.toContain('100000000');
    expect(redXmlAll).not.toContain('تسویه کامل نمونه اول');
  });
});
