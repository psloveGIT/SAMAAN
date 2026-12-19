import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { extractLocalPdfText } from './pdfTextExtractor';

function encodePdf(streams: ReadonlyArray<{ dict: string; body: string | Buffer }>): Blob {
  const parts: Array<string | Buffer> = ['%PDF-1.4\n'];
  for (let i = 0; i < streams.length; i += 1) {
    const s = streams[i];
    if (!s) continue;
    const bodyBuf = typeof s.body === 'string' ? Buffer.from(s.body, 'latin1') : s.body;
    parts.push(`${i + 1} 0 obj\n<< /Type /Page >>\nendobj\n`);
    parts.push(
      `${i + 10} 0 obj\n<< ${s.dict} /Length ${bodyBuf.length} >>\nstream\n`,
      bodyBuf,
      '\nendstream\nendobj\n',
    );
  }
  parts.push('%%EOF');
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

describe('extractLocalPdfText (pure-JS browser PDF reader)', () => {
  it('extracts literal strings, TJ kerning arrays, and UTF-16BE hex strings from uncompressed PDFs', async () => {
    const pdf = encodePdf([
      {
        dict: '',
        body: 'BT /F1 12 Tf [(FQP0) 15 (2/12-04)] TJ (MER-SYN-01) Tj <FEFF00530059004E002D0042004D0052002D0039> Tj ET',
      },
    ]);

    const res = await extractLocalPdfText(pdf, 3);
    expect(res.hasTextLayer).toBe(true);
    expect(res.pagesScanned).toBe(1);
    expect(res.extractedText).toContain('FQP02/12-04');
    expect(res.extractedText).toContain('MER-SYN-01');
    expect(res.extractedText).toContain('SYN-BMR-9');
  });

  it('decompresses /FlateDecode streams and respects maxPages cap', async () => {
    const p1 = deflateSync(Buffer.from('BT /F1 12 Tf (Page1 SYN-MER-1) Tj ET', 'latin1'));
    const p2 = deflateSync(Buffer.from('BT /F1 12 Tf (Page2 SYN-OPI-2) Tj ET', 'latin1'));
    const p3 = deflateSync(Buffer.from('BT /F1 12 Tf (Page3 SYN-GCV-3) Tj ET', 'latin1'));
    const p4 = deflateSync(Buffer.from('BT /F1 12 Tf (Page4 SYN-SKIP-4) Tj ET', 'latin1'));

    const pdf = encodePdf([
      { dict: '/Filter /FlateDecode', body: p1 },
      { dict: '/Filter /FlateDecode', body: p2 },
      { dict: '/Filter /FlateDecode', body: p3 },
      { dict: '/Filter /FlateDecode', body: p4 },
    ]);

    const res = await extractLocalPdfText(pdf, 3);
    expect(res.hasTextLayer).toBe(true);
    expect(res.pagesScanned).toBe(3);
    expect(res.extractedText).toContain('SYN-MER-1');
    expect(res.extractedText).toContain('SYN-GCV-3');
    expect(res.extractedText).not.toContain('SYN-SKIP-4');
  });

  it('flags image-only scanned PDFs cleanly with hasTextLayer: false and handles non-PDF input safely', async () => {
    const imageScan = encodePdf([
      {
        dict: '/Subtype /Image /Filter /DCTDecode /Width 1200 /Height 1600',
        body: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
      },
    ]);
    const scanRes = await extractLocalPdfText(imageScan, 3);
    expect(scanRes.hasTextLayer).toBe(false);
    expect(scanRes.extractedText).toBe('');
    expect(scanRes.pagesScanned).toBe(1);

    const notPdf = new Blob(['plain text not a pdf'], { type: 'text/plain' });
    const badRes = await extractLocalPdfText(notPdf, 3);
    expect(badRes).toEqual({ extractedText: '', hasTextLayer: false, pagesScanned: 0 });
  });
});
