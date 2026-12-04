import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyColumnMappingToMatrix,
  decideDocumentExtractionRoute,
  inferSpreadsheetColumnMappingLocally,
  mapTextToFormFieldsLocally,
  MAX_AUDIO_BYTES,
  prepareSpreadsheetSample,
  validateAndNormalizeVoiceFieldValues,
  validateAudioPayload,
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

test('Scanned PDF vs. Text PDF vs. Raster Image routing enforces strict guardrail (PDF NEVER routes to Vision)', () => {
  // 1. Raster image -> vision
  const pngDecision = decideDocumentExtractionRoute({
    mimeType: 'image/png',
    base64Data: Buffer.from('fake-png-bytes').toString('base64'),
    mode: 'scan',
  });
  assert.equal(pngDecision.ok, true);
  if (pngDecision.ok) {
    assert.equal(pngDecision.route, 'vision');
  }

  // 2. Scanned PDF (image XObject + no selectable text) -> pdf_ocr (NEVER vision!)
  const scannedPdfBytes = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Type /XObject /Subtype /Image /Filter /DCTDecode >> stream \xFF\xD8\xFF endstream endobj\n%%EOF',
    'latin1',
  );
  const scannedDecision = decideDocumentExtractionRoute({
    mimeType: 'application/pdf',
    base64Data: scannedPdfBytes.toString('base64'),
    mode: 'file',
  });
  assert.equal(scannedDecision.ok, true);
  if (scannedDecision.ok) {
    assert.equal(scannedDecision.route, 'pdf_ocr');
    assert.notEqual(scannedDecision.route, 'vision');
  }

  // 3. Selectable-text PDF -> pdf_text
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

  // 4. Unsupported MIME type -> HTTP 415 rejection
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

test('Voice & text-to-fields validates audio MIME/size bounds, strips undeclared keys, and parses Persian commands locally', () => {
  // Audio validation: valid mp4 (iPhone Safari)
  const validAudio = validateAudioPayload({
    base64Data: Buffer.from('small-audio-sample').toString('base64'),
    mimeType: 'audio/mp4',
  });
  assert.equal(validAudio.ok, true);

  // Audio validation: invalid MIME
  const badAudioMime = validateAudioPayload({
    base64Data: Buffer.from('not-audio').toString('base64'),
    mimeType: 'text/html',
  });
  assert.equal(badAudioMime.ok, false);
  if (!badAudioMime.ok) assert.equal(badAudioMime.status, 415);

  // Audio validation: > 10 MB payload rejected with 413
  const hugeBase64 = 'A'.repeat(Math.ceil(((MAX_AUDIO_BYTES + 1024) * 4) / 3));
  const oversized = validateAudioPayload({
    base64Data: hugeBase64,
    mimeType: 'audio/webm',
  });
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.equal(oversized.status, 413);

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
  const validated = validateAndNormalizeVoiceFieldValues(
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
  const localVoice = mapTextToFormFieldsLocally(
    'شماره پکینگ PL-4020 تامین کننده زیمنس محل ارسال تهران خودرو 60 ایران 985 ع 14 راننده علی محمدی کرایه حمل 45000000 ریال نوع بسته بندی صندوق چوبی',
    schema,
    'general',
    'jalali',
  );
  assert.equal(localVoice.engine, 'local');
  assert.equal(localVoice.fields.packingListNo, 'PL-4020');
  assert.equal(localVoice.fields.supplier, 'زیمنس');
  assert.equal(localVoice.fields.dispatchLocation, 'تهران');
  assert.equal(localVoice.fields.vehicleNo, '60 ایران 985 ع 14');
  assert.equal(localVoice.fields.driverName, 'علی محمدی');
  assert.equal(localVoice.fields.freightCost, 45000000);
  assert.equal(localVoice.fields.packageType, 'صندوق چوبی');
  assert.ok(localVoice.updatedKeys.length >= 6);
});
