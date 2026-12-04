import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeReconciledTransitMetrics,
  computeStocktakeSummary,
  matchesStocktakeStatusFilter,
  paginateArraySlice,
  stripDetailedEntryImages,
  stripGeneralEntryImages,
} from './stage3b2.ts';
import { computeSelectionFormulaSummary } from './formulas.ts';
import {
  computeStorageLabelBatches,
  MAX_LABELS_PER_PRINT_BATCH,
  sliceIdsForStorageLabelBatch,
} from './storageLabel.ts';
import { APP_BUILD_ID, APP_CHANGELOG, APP_VERSION } from './appVersion.ts';
import type { DetailedComputed, GeneralEntry, TransitEntry } from './types.ts';

test('1. Reconciled transit row vs. unique non-empty packing counts match across Dashboard & Transit summary', () => {
  // Reproduce production-like dataset: 674 rows -> 667 arrived (597 unique non-empty packings + 50 duplicate packing rows + 20 empty packingListNo) + 7 in-transit
  const rows: TransitEntry[] = [];
  let idx = 0;
  // 597 unique non-empty arrived packings
  for (let i = 0; i < 597; i += 1) {
    rows.push({
      id: `t-${idx++}`,
      rowNo: String(idx),
      overallStatus: 'رسیده',
      packingListNo: `PK-${String(i + 1).padStart(4, '0')}`,
      packageNo: '1',
      itemDescription: 'Pipe',
      supplier: 'SUP',
      arrivalDate: '2026-01-10',
      dispatchLocation: '',
      inspectionRequest: '',
      releaseNetNo: '',
      releaseNetDate: '',
      mapnaShippingNotice: '',
      interimNo: '',
      interimDate: '',
      system: '',
      subSystem: '',
      unit: '',
      equipmentSupplyCode: '',
      carrierContractor: '',
      billOfLadingNo: '',
      amount: 10,
      createdBy: 'tester',
      createdAt: '',
      updatedAt: '',
    });
  }
  // 50 additional arrived rows sharing existing packingListNo (multi-package packing lists)
  for (let i = 0; i < 50; i += 1) {
    rows.push({
      ...rows[i],
      id: `t-${idx++}`,
      rowNo: String(idx),
      packageNo: '2',
    });
  }
  // 20 arrived rows with EMPTY packingListNo
  for (let i = 0; i < 20; i += 1) {
    rows.push({
      ...rows[0],
      id: `t-${idx++}`,
      rowNo: String(idx),
      packingListNo: '',
    });
  }
  // 5 shipping rows (4 unique packings + 1 empty) + 2 inspection rows (2 unique packings)
  for (let i = 0; i < 5; i += 1) {
    rows.push({
      ...rows[0],
      id: `t-${idx++}`,
      rowNo: String(idx),
      overallStatus: 'در دست ارسال',
      packingListNo: i < 4 ? `SHIP-${i}` : '',
    });
  }
  for (let i = 0; i < 2; i += 1) {
    rows.push({
      ...rows[0],
      id: `t-${idx++}`,
      rowNo: String(idx),
      overallStatus: 'در دست بازرسی',
      packingListNo: `INSP-${i}`,
    });
  }

  assert.equal(rows.length, 674);
  const metrics = computeReconciledTransitMetrics(rows);
  const summary = computeSelectionFormulaSummary({ transit: rows });

  assert.equal(metrics.totalRows, 674);
  assert.equal(metrics.arrived.rowCount, 667);
  assert.equal(metrics.arrived.uniquePackingsCount, 597);
  assert.equal(metrics.arrived.missingPackingNoCount, 20);
  assert.equal(metrics.shipping.rowCount, 5);
  assert.equal(metrics.shipping.uniquePackingsCount, 4);
  assert.equal(metrics.shipping.missingPackingNoCount, 1);
  assert.equal(metrics.inspection.rowCount, 2);
  assert.equal(metrics.inspection.uniquePackingsCount, 2);

  // SelectionFormulaSummary MUST match computeReconciledTransitMetrics 100%
  assert.equal(summary.transitArrivedRowsCount, metrics.arrived.rowCount);
  assert.equal(summary.transitArrivedPackingsCount, metrics.arrived.uniquePackingsCount);
  assert.equal(summary.transitArrivedMissingPackingNoCount, metrics.arrived.missingPackingNoCount);
  assert.equal(summary.transitShippingRowsCount, metrics.shipping.rowCount);
  assert.equal(summary.transitShippingPackingsCount, metrics.shipping.uniquePackingsCount);
  assert.equal(summary.transitInspectionRowsCount, metrics.inspection.rowCount);
  assert.equal(summary.transitInspectionPackingsCount, metrics.inspection.uniquePackingsCount);
  assert.deepEqual(summary.transitMetrics, metrics);
});

test('2. Uncapped Stocktake pagination, status filtering, and stocktakeSummary exceed old 1,000-row cap', () => {
  const total = 2540;
  const detailed = Array.from({ length: total }, (_, i) => ({
    id: `d-${i + 1}`,
    stocktakeStatus:
      i % 5 === 0
        ? 'شمارش شده (تطابق)'
        : i % 5 === 1
          ? 'Counted (Discrepancy)'
          : '',
  })) as unknown as DetailedComputed[];

  const countedOnly = detailed.filter((d) => matchesStocktakeStatusFilter(d.stocktakeStatus, 'counted'));
  const uncountedOnly = detailed.filter((d) => matchesStocktakeStatusFilter(d.stocktakeStatus, 'uncounted'));
  const matchedEn = detailed.filter((d) => matchesStocktakeStatusFilter(d.stocktakeStatus, 'Counted (Matched)'));
  const discrepancyFa = detailed.filter((d) => matchesStocktakeStatusFilter(d.stocktakeStatus, 'شمارش شده (مغایرت)'));

  assert.equal(countedOnly.length, 1016); // > old 1,000 cap
  assert.equal(uncountedOnly.length, 1524);
  assert.equal(matchedEn.length, 508); // bilingual preset equivalence works
  assert.equal(discrepancyFa.length, 508);

  const summary = computeStocktakeSummary(detailed, uncountedOnly, ['نیاز به بازشماری']);
  assert.equal(summary.totalItems, 2540);
  assert.equal(summary.countedTotal, 1016);
  assert.equal(summary.uncountedTotal, 1524);
  assert.equal(summary.matchingTotal, 1524);
  assert.equal(summary.matchingCountedTotal, 0);
  assert.ok(summary.knownStatuses.includes('شمارش شده (تطابق)'));
  assert.ok(summary.knownStatuses.includes('نیاز به بازشماری'));

  // Server pagination past row 1,000 (page 51 of 50-row pages = rows 2501..2540)
  const lastPage = paginateArraySlice(detailed, 51, 50);
  assert.equal(lastPage.pagination.total, 2540);
  assert.equal(lastPage.pagination.totalPages, 51);
  assert.equal(lastPage.items.length, 40);
  assert.equal(lastPage.items[0].id, 'd-2501');
});

test('3. Lightweight payload image stripping removes all base64 data from General & Detailed records', () => {
  const gen = {
    id: 'g-1',
    packingListNo: 'PK-10',
    itemImages: ['data:image/jpeg;base64,HUGE_IMAGE_DATA'],
    itemImageThumbs: ['data:image/jpeg;base64,THUMB_DATA'],
  } as unknown as GeneralEntry;

  const strippedGeneral = stripGeneralEntryImages(gen, false);
  assert.equal('itemImages' in strippedGeneral, false);
  assert.equal('itemImageThumbs' in strippedGeneral, false);
  assert.equal(strippedGeneral.hasImages, true);

  const det = {
    id: 'd-1',
    shipmentNo: 'PK-10',
    itemImage: 'data:image/png;base64,HUGE_DETAIL_IMAGE',
    itemImageThumb: 'data:image/png;base64,THUMB_DETAIL',
  } as unknown as DetailedComputed;

  const strippedDetailed = stripDetailedEntryImages(det);
  assert.equal('itemImage' in strippedDetailed, false);
  assert.equal('itemImageThumb' in strippedDetailed, false);
  assert.equal(strippedDetailed.id, 'd-1');
});

test('4. Per-scope Global Search pagination returns exact slice and uncapped totals', () => {
  const detailedMatches = Array.from({ length: 1245 }, (_, i) => ({ id: `d-${i + 1}` }));
  const p1 = paginateArraySlice(detailedMatches, 1, 25);
  const p50 = paginateArraySlice(detailedMatches, 50, 25);
  const outOfRange = paginateArraySlice(detailedMatches, 999, 25);

  assert.equal(p1.pagination.total, 1245);
  assert.equal(p1.pagination.totalPages, 50);
  assert.equal(p1.items.length, 25);
  assert.equal(p1.items[0].id, 'd-1');

  assert.equal(p50.items.length, 20);
  assert.equal(p50.items[0].id, 'd-1226');

  // Out-of-range page clamps safely to last page
  assert.equal(outOfRange.pagination.page, 50);
  assert.equal(outOfRange.items.length, 20);
});

test('5. Storage Label 500-label A4 print batch guard splits 21,775 rows cleanly across copiesPerRow', () => {
  assert.equal(MAX_LABELS_PER_PRINT_BATCH, 500);

  // Under limit: 500 labels (1 copy of 500 rows) -> no batching required
  const under = computeStorageLabelBatches(500, 1);
  assert.equal(under.requiresBatching, false);
  assert.equal(under.batches.length, 1);
  assert.equal(under.batches[0].labelCount, 500);
  assert.equal(under.batches[0].pageCount, 125);

  // Over limit: 21,775 rows x 1 copy -> 44 batches, max 500 labels per batch
  const large1x = computeStorageLabelBatches(21775, 1);
  assert.equal(large1x.requiresBatching, true);
  assert.equal(large1x.rowsPerBatch, 500);
  assert.equal(large1x.batches.length, 44);
  assert.equal(large1x.batches[0].startLabel, 1);
  assert.equal(large1x.batches[0].endLabel, 500);
  assert.equal(large1x.batches[43].startLabel, 21501);
  assert.equal(large1x.batches[43].endLabel, 21775);
  assert.equal(large1x.batches[43].labelCount, 275);

  // 4 copies per row -> max 125 rows per batch (= 500 labels)
  const copies4x = computeStorageLabelBatches(300, 4);
  assert.equal(copies4x.requiresBatching, true);
  assert.equal(copies4x.rowsPerBatch, 125);
  assert.equal(copies4x.batches.length, 3);
  assert.equal(copies4x.batches[0].labelCount, 500);
  assert.equal(copies4x.batches[1].labelCount, 500);
  assert.equal(copies4x.batches[2].labelCount, 200);

  const ids = Array.from({ length: 300 }, (_, i) => `id-${i + 1}`);
  const batch2Ids = sliceIdsForStorageLabelBatch(ids, 1, 4);
  assert.equal(batch2Ids.length, 125);
  assert.equal(batch2Ids[0], 'id-126');
  assert.equal(batch2Ids[124], 'id-250');
});

test('6. Unified release version parity across package.json, appVersion.ts, and public/app-version.json', () => {
  const rootDir = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as { version: string };
  const pub = JSON.parse(fs.readFileSync(path.join(rootDir, 'public/app-version.json'), 'utf8')) as {
    version: string;
    buildId: string;
    latestRelease?: { version: string; titleFa: string; titleEn: string; changesFa: string[]; changesEn: string[] };
  };

  assert.equal(pkg.version, APP_VERSION);
  assert.equal(pub.version, APP_VERSION);
  assert.equal(pub.buildId, APP_BUILD_ID);
  assert.ok(APP_CHANGELOG.length > 0 && APP_CHANGELOG[0].version === APP_VERSION);
  assert.ok(APP_CHANGELOG.some((r) => r.version === '2.27.1'));
  assert.equal(pub.latestRelease?.version, APP_VERSION);
  assert.ok(Boolean(pub.latestRelease?.titleFa?.trim()));
  assert.ok(Boolean(pub.latestRelease?.titleEn?.trim()));
  assert.ok((pub.latestRelease?.changesFa?.length || 0) >= 4);
  assert.ok((pub.latestRelease?.changesEn?.length || 0) >= 4);
});
