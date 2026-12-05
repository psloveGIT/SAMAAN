import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { extractJsonFromZaiText } from '../server/zaiService.ts';
import type { DetailedEntry, GeneralEntry } from './types.ts';
import {
  buildVisualSearchCandidates,
  filterImageRowsLocally,
  normalizeVisualFeatures,
  rankVisualSearchCandidates,
  runSerialBatchQueue,
  validateVisualSearchRequest,
  VISUAL_SEARCH_MAX_BATCH,
  VISUAL_SEARCH_MAX_IMAGE_BYTES,
  VISUAL_SEARCH_MAX_TOTAL_BYTES,
} from './visualSearch.ts';

function makeSampleGeneral(overrides: Partial<GeneralEntry> = {}): GeneralEntry {
  return {
    id: 'gen-1',
    rowNo: '1',
    arrivalDate: '2026-05-01',
    releaseNo: '',
    releaseDate: '2026-05-01',
    supplier: 'Siemens Energy',
    dispatchLocation: 'Tehran',
    employerEntryMinutesNo: '',
    mapnaEntryMinutesNo: '',
    packingListNo: 'PL-401',
    packageNo: 'PKG-01',
    packageType: 'صندوق چوبی',
    itemDescription: 'Control Valve DN200 Assembly',
    island: 'Turbine',
    system: 'Steam',
    subSystem: '',
    unit: 'Unit 1',
    grossWeight: 320,
    netWeight: 290,
    lengthCm: 1.2,
    widthCm: 0.8,
    heightCm: 0.9,
    billOfLadingNo: '',
    vehicleNo: '',
    weighbridgeWeight: null,
    freightCost: null,
    opiInvitationNo: '',
    opiInvitationDate: '',
    driverName: '',
    createdAt: '2026-05-01T00:00:00Z',
    updatedAt: '2026-05-01T00:00:00Z',
    createdBy: 'admin',
    ...overrides,
  };
}

function makeSampleDetailed(overrides: Partial<DetailedEntry> = {}): DetailedEntry {
  return {
    id: 'det-1',
    rowNo: '1',
    arrivalDate: '2026-05-01',
    supplier: 'Siemens Energy',
    origin: 'Germany',
    shipmentNo: 'PL-401',
    packageNo: 'PKG-01',
    itemNo: '10',
    generalDescription: 'Control Valve',
    description: 'High Pressure Control Valve DN200 Stainless Steel',
    size: 'DN200',
    itemCode: 'CV-9801-DN200',
    packingQty: 2,
    actualQty: 2,
    damagedQty: 0,
    mtoRef: 'MTO-11',
    repNo: '',
    repStatus: '',
    repDescription: '',
    countingUnit: 'عدد',
    island: 'Turbine',
    system: 'Steam',
    subSystem: '',
    unit: 'Unit 1',
    opiNo: '',
    opiDate: '',
    merNo: '',
    merStatus: '',
    notes: 'Blue painted actuator body',
    materialBalanceNo: '',
    balanceStatus: '',
    storageLocation: 'WH-A-12',
    gcvReceiptNo: '',
    receiver: '',
    gcvDeliveredQty: null,
    mivContractorNo: '',
    mivContractorDate: '',
    mivContractorQty: null,
    smrContractorNo: '',
    smrContractorDate: '',
    smrContractorQty: null,
    smrContractorNote: '',
    smrMapnaNo: '',
    smrMapnaDate: '',
    smrMapnaQty: null,
    smrMapnaNote: '',
    mivMapnaNo: '',
    mivMapnaDate: '',
    mivMapnaQty: null,
    stocktakeInfo: '',
    shortageBackfills: [],
    createdAt: '2026-05-01T00:00:00Z',
    updatedAt: '2026-05-01T00:00:00Z',
    createdBy: 'admin',
    ...overrides,
  };
}

test('validateVisualSearchRequest enforces strict MIME allowlist, max 5 batch cap, per-image & total size bounds', () => {
  const smallImg = Buffer.from('tiny-jpeg-bytes').toString('base64');

  // Valid single image
  const singleOk = validateVisualSearchRequest({
    images: [{ mimeType: 'image/jpeg', base64Data: smallImg, fileName: 'valve.jpg' }],
  });
  assert.equal(singleOk.ok, true);
  if (singleOk.ok) {
    assert.equal(singleOk.mode, 'single');
    assert.equal(singleOk.images.length, 1);
  }

  // Valid 5-photo batch (mixed jpeg, png, webp)
  const batchOk = validateVisualSearchRequest({
    images: [
      { mimeType: 'image/jpeg', base64Data: smallImg },
      { mimeType: 'image/png', base64Data: smallImg },
      { mimeType: 'image/webp', base64Data: smallImg },
      { mimeType: 'image/jpg', base64Data: smallImg },
      { mimeType: 'image/jpeg', base64Data: smallImg },
    ],
  });
  assert.equal(batchOk.ok, true);
  if (batchOk.ok) {
    assert.equal(batchOk.mode, 'batch');
    assert.equal(batchOk.images.length, VISUAL_SEARCH_MAX_BATCH);
  }

  // > 5 photos rejected with 413
  const sixPhotos = Array.from({ length: VISUAL_SEARCH_MAX_BATCH + 1 }, () => ({
    mimeType: 'image/jpeg',
    base64Data: smallImg,
  }));
  const tooMany = validateVisualSearchRequest({ images: sixPhotos });
  assert.equal(tooMany.ok, false);
  if (!tooMany.ok) {
    assert.equal(tooMany.status, 413);
    assert.equal(tooMany.code, 'VISUAL_BATCH_TOO_LARGE');
  }

  // Unsupported MIME (PDF / SVG) rejected with 415
  const badMime = validateVisualSearchRequest({
    images: [{ mimeType: 'image/svg+xml', base64Data: smallImg }],
  });
  assert.equal(badMime.ok, false);
  if (!badMime.ok) {
    assert.equal(badMime.status, 415);
    assert.equal(badMime.code, 'VISUAL_UNSUPPORTED_MIME');
  }

  // Single image > 4 MB rejected with 413
  const oversizedSingle = 'A'.repeat(Math.ceil(((VISUAL_SEARCH_MAX_IMAGE_BYTES + 4096) * 4) / 3));
  const tooBig = validateVisualSearchRequest({
    images: [{ mimeType: 'image/jpeg', base64Data: oversizedSingle }],
  });
  assert.equal(tooBig.ok, false);
  if (!tooBig.ok) {
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.code, 'VISUAL_IMAGE_TOO_LARGE');
  }

  // Combined batch > 12 MB rejected with 413 (4 images x 3.5 MB = 14 MB)
  const chunk35Mb = 'A'.repeat(Math.ceil(((3.5 * 1024 * 1024) * 4) / 3));
  const tooBigBatch = validateVisualSearchRequest({
    images: [
      { mimeType: 'image/jpeg', base64Data: chunk35Mb },
      { mimeType: 'image/jpeg', base64Data: chunk35Mb },
      { mimeType: 'image/jpeg', base64Data: chunk35Mb },
      { mimeType: 'image/jpeg', base64Data: chunk35Mb },
    ],
  });
  assert.equal(tooBigBatch.ok, false);
  if (!tooBigBatch.ok) {
    assert.equal(tooBigBatch.status, 413);
    assert.equal(tooBigBatch.code, 'VISUAL_PAYLOAD_TOO_LARGE');
    assert.ok(VISUAL_SEARCH_MAX_TOTAL_BYTES < 14 * 1024 * 1024);
  }

  // Empty images + empty keywords -> 400; empty images + manualKeywords -> valid offline filter
  const emptyRes = validateVisualSearchRequest({ images: [] });
  assert.equal(emptyRes.ok, false);
  if (!emptyRes.ok) assert.equal(emptyRes.status, 400);

  const kwOnly = validateVisualSearchRequest({ images: [], manualKeywords: 'Valve DN200' });
  assert.equal(kwOnly.ok, true);
});

test('runSerialBatchQueue enforces strict concurrency = 1 and spaces consecutive requests with inter-request delay', async () => {
  const items = ['p1', 'p2', 'p3', 'p4', 'p5'];
  let active = 0;
  let maxConcurrent = 0;
  const order: string[] = [];
  const recordedDelays: number[] = [];

  const results = await runSerialBatchQueue(
    items,
    async (item) => {
      active += 1;
      maxConcurrent = Math.max(maxConcurrent, active);
      order.push(`start:${item}`);
      await new Promise((r) => setTimeout(r, 5));
      order.push(`end:${item}`);
      active -= 1;
      return `done:${item}`;
    },
    {
      delayMs: 500,
      sleepImpl: async (ms) => {
        recordedDelays.push(ms);
      },
    },
  );

  assert.equal(maxConcurrent, 1);
  assert.deepEqual(results, ['done:p1', 'done:p2', 'done:p3', 'done:p4', 'done:p5']);
  // Each item finishes before the next starts
  assert.deepEqual(order, [
    'start:p1',
    'end:p1',
    'start:p2',
    'end:p2',
    'start:p3',
    'end:p3',
    'start:p4',
    'end:p4',
    'start:p5',
    'end:p5',
  ]);
  // Exactly N - 1 inter-request delays (no trailing sleep after last item)
  assert.deepEqual(recordedDelays, [500, 500, 500, 500]);
});

test('Vision JSON fence extraction + bilingual ranking prioritizes stored-image rows and explains matches in Persian', () => {
  // Simulate Z.AI Vision response wrapped in markdown code fences + prose
  const rawVisionText = `این تحلیل تصویر تجهیز است:
\`\`\`json
{
  "partNumbers": ["CV-9801-DN200"],
  "serialNumbers": [],
  "printedText": ["Siemens", "DN200"],
  "category": "Control Valve",
  "material": "Stainless Steel",
  "color": "Blue",
  "keywords": ["شیر کنترل", "valve", "DN200"],
  "summaryFa": "شیر کنترل فشار قوی سایز DN200",
  "summaryEn": "High pressure DN200 control valve"
}
\`\`\``;

  const parsed = extractJsonFromZaiText<Record<string, unknown>>(rawVisionText);
  const features = normalizeVisualFeatures(parsed);
  assert.deepEqual(features.partNumbers, ['CV-9801-DN200']);
  assert.equal(features.category, 'Control Valve');

  const generalRows: GeneralEntry[] = [
    makeSampleGeneral({
      id: 'gen-with-img',
      itemImageThumbs: ['data:image/jpeg;base64,/9j/4AAQ'],
      hasImages: true,
    }),
  ];

  const detailedRows: DetailedEntry[] = [
    // Matching row WITHOUT stored image
    makeSampleDetailed({
      id: 'det-no-img',
      itemCode: 'CV-9801-DN200',
      itemImage: '',
      itemImageThumb: '',
    }),
    // Identical matching row WITH stored image -> must rank #1
    makeSampleDetailed({
      id: 'det-with-img',
      itemCode: 'CV-9801-DN200',
      itemImage: '/api/files/neka/valve1.jpg',
      itemImageThumb: 'data:image/jpeg;base64,/9j/4AAQ',
    }),
    // Unrelated row WITH stored image
    makeSampleDetailed({
      id: 'det-other-cable',
      itemCode: 'CBL-500',
      generalDescription: 'Cable',
      description: 'Armored Power Cable 3x120mm2 Copper',
      size: '3x120',
      supplier: 'Abhar Cable',
      itemImageThumb: 'data:image/jpeg;base64,/9j/4AAQ',
    }),
  ];

  const { candidates, totalImageRowsInProject } = buildVisualSearchCandidates(generalRows, detailedRows);
  assert.equal(totalImageRowsInProject, 3);

  // Ranking across all rows prioritizes the image-bearing match first
  const allRanked = rankVisualSearchCandidates(features, candidates, {
    onlyWithImages: false,
    maxResults: 10,
  });
  assert.ok(allRanked.length >= 2);
  assert.equal(allRanked[0].id, 'det-with-img');
  assert.equal(allRanked[0].hasImage, true);
  assert.ok(allRanked[0].confidence >= allRanked[1].confidence);
  assert.ok(allRanked[0].reasonFa.includes('CV-9801-DN200'));
  assert.ok(allRanked[0].reasonFa.includes('دارای تصویر'));

  // Restricting to onlyWithImages excludes det-no-img cleanly
  const imgOnlyRanked = rankVisualSearchCandidates(features, candidates, {
    onlyWithImages: true,
    maxResults: 10,
  });
  assert.equal(imgOnlyRanked.some((m) => m.id === 'det-no-img'), false);
  assert.equal(imgOnlyRanked[0].id, 'det-with-img');
});

test('Offline / local fallback filters image-bearing rows via Persian/English keywords without remote API calls', () => {
  const { candidates } = buildVisualSearchCandidates(
    [
      makeSampleGeneral({
        id: 'gen-pump',
        packingListNo: 'PL-777',
        itemDescription: 'Feedwater Centrifugal Pump Skid',
        itemImageThumbs: ['data:image/jpeg;base64,/9j/4AAQ'],
        hasImages: true,
      }),
    ],
    [
      makeSampleDetailed({
        id: 'det-cable-img',
        itemCode: 'CBL-3X95',
        generalDescription: 'Cable',
        description: 'Instrumentation Shielded Cable',
        itemImageThumb: 'data:image/jpeg;base64,/9j/4AAQ',
      }),
      makeSampleDetailed({
        id: 'det-cable-no-img',
        itemCode: 'CBL-3X95-NOIMG',
        generalDescription: 'Cable',
        description: 'Instrumentation Shielded Cable',
        itemImageThumb: '',
        itemImage: '',
      }),
    ],
  );

  // Bilingual Persian query "کابل" matches English "Cable" row with stored image
  const localRes = filterImageRowsLocally({
    manualKeywords: 'کابل',
    candidates,
    onlyWithImages: true,
    maxResults: 10,
  });
  assert.equal(localRes.matches.length, 1);
  assert.equal(localRes.matches[0].id, 'det-cable-img');
  assert.equal(localRes.matches[0].hasImage, true);
  assert.ok(localRes.features.summaryFa.includes('کابل'));

  // Empty keywords still safely lists image-bearing rows with zero errors
  const browseRes = filterImageRowsLocally({
    manualKeywords: '',
    candidates,
    onlyWithImages: true,
    maxResults: 10,
  });
  assert.equal(browseRes.matches.length, 2);
  assert.ok(browseRes.matches.every((m) => m.hasImage));
});

test('server.ts registers RBAC-protected POST /api/ai/visual-search using serial batch queue and safe project file isolation', () => {
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.match(serverSrc, /'\/api\/ai\/visual-search'/);
  assert.ok(serverSrc.includes('validateVisualSearchRequest'));
  assert.ok(serverSrc.includes('runSerialBatchQueue'));
  assert.ok(serverSrc.includes('resolveProjectCandidateImageForVerify'));
  assert.ok(serverSrc.includes('if (refProjectId !== projectId) return null;'));
});
