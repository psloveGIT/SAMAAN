import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyColumnMappingToMatrix,
  computePdfPageRenderDimensions,
  decideDocumentExtractionRoute,
  inferSpreadsheetColumnMappingLocally,
  mapTextToFormFieldsLocally,
  prepareSpreadsheetSample,
  SCANNED_PDF_MAX_DIMENSION,
  SCANNED_PDF_MAX_PAGES,
  SCANNED_PDF_MAX_TOTAL_BYTES,
  validateAndNormalizeTextFieldValues,
  validateVisionImageBatch,
  type FieldSchemaDescriptor,
  type GeneralAiExtractionResult,
} from './smartExtractor.ts';

test('Hybrid Excel/CSV mapping extracts 100% of 260 arbitrary-header rows deterministically with pre-header metadata', () => {
  const matrix: string[][] = [
    ['Supplier', 'Siemens Energy', '', 'Packing List No', 'PL-2026-990'],
    ['Origin', 'Tehran Port', '', 'Arrival Date', '1404/03/15'],
    ['Pkg #', 'Crate Type', 'Pcs', 'Material Spec', 'Gross (kg)', 'Net (kg)', 'L(cm)', 'W(cm)', 'H(cm)'],
  ];

  for (let i = 1; i <= 260; i += 1) {
    matrix.push([
      `PKG-${i}`,
      i % 2 === 0 ? 'Wooden Box' : 'Pallet',
      String((i % 10) + 1),
      `High Pressure Control Valve Model-${i}`,
      String(200 + i),
      String(180 + i),
      '120',
      '80',
      '95',
    ]);
  }
  matrix.push(['Total', '', '', '', '99999', '', '', '', '']);

  const sample = prepareSpreadsheetSample(matrix, 16);
  assert.equal(sample.length, 16);

  const mapping = inferSpreadsheetColumnMappingLocally(sample, 'general');
  assert.equal(mapping.headerRowIndex, 2);
  assert.equal(mapping.columnMap.packageNo, 0);
  assert.equal(mapping.columnMap.packageType, 1);
  assert.equal(mapping.columnMap.itemCount, 2);
  assert.equal(mapping.columnMap.itemDescription, 3);
  assert.equal(mapping.columnMap.grossWeight, 4);
  assert.equal(mapping.columnMap.netWeight, 5);
  assert.equal(mapping.generalMetadata?.packingListNo, 'PL-2026-990');
  assert.equal(mapping.generalMetadata?.supplier, 'Siemens Energy');

  const extracted = applyColumnMappingToMatrix(matrix, mapping, 'general', {
    calendar: 'jalali',
    lang: 'fa',
    engine: 'local',
    route: 'spreadsheet_hybrid',
  }) as GeneralAiExtractionResult;

  // Footer "Total" skipped; all 260 data rows extracted with zero token truncation
  assert.equal(extracted.packages?.length, 260);
  assert.equal(extracted.header?.packingListNo, 'PL-2026-990');
  assert.equal(extracted.header?.supplier, 'Siemens Energy');
  assert.equal(extracted.header?.dispatchLocation, 'Tehran Port');
  assert.equal(extracted.packages?.[0].packageNo, 'PKG-1');
  assert.equal(extracted.packages?.[0].packageType, 'پالت');
  assert.equal(extracted.packages?.[1].packageType, 'صندوق چوبی');
  // Dimensions in cm auto-converted to meters
  assert.equal(extracted.packages?.[0].lengthCm, 1.2);
  assert.equal(extracted.packages?.[259].packageNo, 'PKG-260');
});

test('Scanned PDF-to-JPEG guardrails cap resolution (<=1400px), max pages (5), MIME allowlist, and total bytes (8 MB)', () => {
  // Huge 4000x2800 page must be scaled down so longest side <= 1400px preserving aspect ratio
  const dims = computePdfPageRenderDimensions(4000, 2800);
  assert.ok(dims.width <= SCANNED_PDF_MAX_DIMENSION);
  assert.ok(dims.height <= SCANNED_PDF_MAX_DIMENSION);
  assert.equal(dims.width, SCANNED_PDF_MAX_DIMENSION);
  assert.equal(dims.height, 980);

  // Small 595x842 A4 page scales cleanly within cap
  const a4 = computePdfPageRenderDimensions(595, 842);
  assert.ok(a4.height <= SCANNED_PDF_MAX_DIMENSION);
  assert.ok(a4.width < a4.height);

  // Valid batch of 5 compressed JPEGs
  const fivePages = Array.from({ length: SCANNED_PDF_MAX_PAGES }, (_, idx) => ({
    mimeType: 'image/jpeg',
    base64Data: Buffer.from(`fake-jpeg-page-${idx + 1}`).toString('base64'),
  }));
  const validBatch = validateVisionImageBatch(fivePages);
  assert.equal(validBatch.ok, true);
  if (validBatch.ok) {
    assert.equal(validBatch.images.length, 5);
  }

  // > 5 pages rejected with 413 TOO_MANY_PAGES
  const sixPages = [
    ...fivePages,
    { mimeType: 'image/jpeg', base64Data: Buffer.from('page-6').toString('base64') },
  ];
  const tooMany = validateVisionImageBatch(sixPages);
  assert.equal(tooMany.ok, false);
  if (!tooMany.ok) {
    assert.equal(tooMany.status, 413);
    assert.equal(tooMany.code, 'TOO_MANY_PAGES');
  }

  // Unsupported MIME inside image batch rejected with 415
  const badMime = validateVisionImageBatch([
    { mimeType: 'application/pdf', base64Data: Buffer.from('%PDF-1.4').toString('base64') },
  ]);
  assert.equal(badMime.ok, false);
  if (!badMime.ok) {
    assert.equal(badMime.status, 415);
    assert.equal(badMime.code, 'UNSUPPORTED_IMAGE_MIME');
  }

  // Oversized combined payload > 8 MB rejected with 413
  const hugePage = 'A'.repeat(Math.ceil(((SCANNED_PDF_MAX_TOTAL_BYTES + 2048) * 4) / 3));
  const oversized = validateVisionImageBatch([{ mimeType: 'image/jpeg', base64Data: hugePage }]);
  assert.equal(oversized.ok, false);
  if (!oversized.ok) {
    assert.equal(oversized.status, 413);
    assert.equal(oversized.code, 'VISION_PAYLOAD_TOO_LARGE');
  }
});

test('Document routing cleanly separates single photo -> vision, client-rendered scanned PDF -> pdf_vision, text PDF -> pdf_text, and raw scanned PDF -> 422', () => {
  // 1. Single raster photo -> vision
  const pngDecision = decideDocumentExtractionRoute({
    mimeType: 'image/png',
    base64Data: Buffer.from('fake-png-bytes').toString('base64'),
    mode: 'scan',
  });
  assert.equal(pngDecision.ok, true);
  if (pngDecision.ok) {
    assert.equal(pngDecision.route, 'vision');
    assert.equal(pngDecision.images?.length, 1);
  }

  // 2. Client-rendered scanned PDF JPEG batch -> pdf_vision (free Z.AI Vision)
  const pdfVisionDecision = decideDocumentExtractionRoute({
    sourceType: 'scanned_pdf',
    images: [
      { mimeType: 'image/jpeg', base64Data: Buffer.from('jpeg-p1').toString('base64') },
      { mimeType: 'image/jpeg', base64Data: Buffer.from('jpeg-p2').toString('base64') },
    ],
  });
  assert.equal(pdfVisionDecision.ok, true);
  if (pdfVisionDecision.ok) {
    assert.equal(pdfVisionDecision.route, 'pdf_vision');
    assert.equal(pdfVisionDecision.images?.length, 2);
  }

  // 3. Raw scanned PDF without client-rendered images -> 422 guidance (no paid OCR, never raw PDF in Vision)
  const scannedPdfBytes = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Type /XObject /Subtype /Image /Filter /DCTDecode >> stream \xFF\xD8\xFF endstream endobj\n%%EOF',
    'latin1',
  );
  const rawScanned = decideDocumentExtractionRoute({
    mimeType: 'application/pdf',
    base64Data: scannedPdfBytes.toString('base64'),
    mode: 'file',
  });
  assert.equal(rawScanned.ok, false);
  if (!rawScanned.ok) {
    assert.equal(rawScanned.status, 422);
    assert.equal(rawScanned.code, 'SCANNED_PDF_REQUIRES_IMAGE_RENDER');
  }

  // 4. Selectable-text PDF -> pdf_text
  const richTextPdf = Buffer.from(
    '%PDF-1.4\nBT (Packing List Number PL-9001 Supplier Mapna Group Dispatch Location Karaj Factory) Tj ' +
      '(Package 1 Wooden Box Control Valve Assembly Gross Weight 450 kg Net Weight 410 kg Quantity 12 pcs) Tj ET\n%%EOF',
    'utf8',
  );
  const textPdfDecision = decideDocumentExtractionRoute({
    mimeType: 'application/pdf',
    base64Data: richTextPdf.toString('base64'),
    mode: 'file',
  });
  assert.equal(textPdfDecision.ok, true);
  if (textPdfDecision.ok) {
    assert.equal(textPdfDecision.route, 'pdf_text');
    assert.ok(textPdfDecision.extractedText?.includes('PL-9001'));
  }

  // 5. Unsupported MIME type -> HTTP 415 rejection
  const badMime = decideDocumentExtractionRoute({
    mimeType: 'application/x-msdownload',
    base64Data: Buffer.from('MZ...').toString('base64'),
    mode: 'file',
  });
  assert.equal(badMime.ok, false);
  if (!badMime.ok) {
    assert.equal(badMime.status, 415);
  }
});

test('Persian Text-to-Fields strips undeclared keys, snaps canonical options, and parses natural Persian commands locally', () => {
  const schema: FieldSchemaDescriptor[] = [
    { key: 'packingListNo', labelFa: 'شماره پکینگ لیست', type: 'string' },
    { key: 'supplier', labelFa: 'تامین‌کننده', type: 'string' },
    { key: 'dispatchLocation', labelFa: 'محل ارسال', type: 'string' },
    { key: 'vehicleNo', labelFa: 'پلاک خودرو', type: 'plate' },
    { key: 'driverName', labelFa: 'نام راننده', type: 'string' },
    { key: 'freightCost', labelFa: 'کرایه حمل', type: 'integer' },
    { key: 'packageType', labelFa: 'نوع بسته‌بندی', type: 'string', options: ['صندوق چوبی', 'پالت', 'کارتن'] },
  ];

  // Strict schema validation strips hallucinated keys and snaps canonical options
  const validated = validateAndNormalizeTextFieldValues(
    {
      packingListNo: 'PL-4020',
      freightCost: '45,000,000',
      packageType: 'Wooden Box',
      undeclaredSecretKey: 'should-be-dropped',
    },
    schema,
  );
  assert.equal(validated.fields.packingListNo, 'PL-4020');
  assert.equal(validated.fields.freightCost, 45000000);
  assert.equal(validated.fields.packageType, 'صندوق چوبی');
  assert.equal('undeclaredSecretKey' in validated.fields, false);

  // Deterministic Persian natural-language command parsing
  const localCmd = mapTextToFormFieldsLocally(
    'شماره پکینگ PL-4020 تامین کننده زیمنس محل ارسال تهران خودرو 60 ایران 985 ع 14 راننده علی محمدی کرایه حمل 45000000 ریال نوع بسته بندی صندوق چوبی',
    schema,
    'general',
    'jalali',
  );
  assert.equal(localCmd.engine, 'local');
  assert.equal(localCmd.fields.packingListNo, 'PL-4020');
  assert.equal(localCmd.fields.supplier, 'زیمنس');
  assert.equal(localCmd.fields.dispatchLocation, 'تهران');
  assert.equal(localCmd.fields.vehicleNo, '60 ایران 985 ع 14');
  assert.equal(localCmd.fields.driverName, 'علی محمدی');
  assert.equal(localCmd.fields.freightCost, 45000000);
  assert.equal(localCmd.fields.packageType, 'صندوق چوبی');
  assert.ok(localCmd.updatedKeys.length >= 6);
});
