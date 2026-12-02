import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  enrichMaterialEstimates,
  queryEstimationTemplates,
  queryMaterialEstimates,
} from './materialEstimation.ts';
import type { DetailedComputed, MaterialEstimateRecord } from './types.ts';

function makeDetailed(overrides: Partial<DetailedComputed> & { id: string }): DetailedComputed {
  return {
    shipmentNo: 'PL-001',
    packageNo: 'PKG-1',
    itemNo: '1',
    description: 'Gate Valve',
    generalDescription: 'Valves',
    size: '4 inch',
    itemCode: '',
    mtoRef: '',
    island: 'GTG',
    system: 'Fuel',
    subSystem: 'Main',
    unit: 'Unit 1',
    countingUnit: 'PCS',
    packingQty: 10,
    effectiveActualQty: 10,
    opiPending: false,
    mapnaInventory: 6,
    contractorInventory: 4,
    gcvDeliveredQty: 0,
    mivMapnaQty: 0,
    mivContractorQty: 0,
    ...overrides,
  } as unknown as DetailedComputed;
}

function makeEstimate(
  overrides: Partial<MaterialEstimateRecord> & { id: string; description: string },
): MaterialEstimateRecord {
  return {
    mtoCode: '',
    generalDescription: '',
    itemCode: '',
    size: '',
    island: 'GTG',
    system: 'Fuel',
    subSystem: '',
    unit: 'Unit 1',
    countingUnit: 'PCS',
    estimatedQty: 10,
    priority: 'normal',
    notes: '',
    createdBy: 'admin',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('materialEstimation O(N + M) enrichment, pagination, and templates', () => {
  it('matches estimates by itemCode -> mtoCode -> description+size and computes exact KPIs', () => {
    const detailed: DetailedComputed[] = [
      makeDetailed({
        id: 'd1',
        itemCode: 'VAL-100',
        description: 'Gate Valve',
        size: '4 inch',
        packingQty: 6,
        effectiveActualQty: 6,
        mapnaInventory: 4,
        mivMapnaQty: 2,
      }),
      makeDetailed({
        id: 'd2',
        itemCode: 'VAL-100',
        description: 'Gate Valve',
        size: '4 inch',
        packingQty: 4,
        effectiveActualQty: 4,
        mapnaInventory: 4,
        mivMapnaQty: 0,
      }),
      makeDetailed({
        id: 'd3',
        mtoRef: 'MTO-200',
        description: 'Control Cable',
        size: '3x2.5',
        packingQty: 25,
        effectiveActualQty: 25,
        mapnaInventory: 20,
        mivContractorQty: 5,
      }),
      makeDetailed({
        id: 'd4',
        itemCode: '',
        description: 'Steel Flange',
        size: 'DN80',
        packingQty: 3,
        effectiveActualQty: 3,
        mapnaInventory: 3,
      }),
    ];

    const records: MaterialEstimateRecord[] = [
      makeEstimate({ id: 'e1', itemCode: 'VAL-100', description: 'Gate Valve', estimatedQty: 10 }), // fulfilled
      makeEstimate({ id: 'e2', mtoCode: 'MTO-200', description: 'Control Cable', estimatedQty: 20 }), // fulfilled with surplus +5
      makeEstimate({ id: 'e3', description: 'Steel Flange', size: 'DN80', estimatedQty: 8 }), // partial (remaining 5)
      makeEstimate({ id: 'e4', description: 'Unreceived Pump', size: '50kW', estimatedQty: 2 }), // not_supplied
    ];

    const enriched = enrichMaterialEstimates(records, detailed);
    assert.equal(enriched.length, 4);

    assert.equal(enriched[0].supplyStatus, 'fulfilled');
    assert.equal(enriched[0].actualReceivedQty, 10);
    assert.equal(enriched[0].mapnaStockSum, 8);
    assert.equal(enriched[0].issuedSum, 2);
    assert.equal(enriched[0].remainingNeed, 0);
    assert.equal(enriched[0].surplusOverEstimate, 0);
    assert.equal(enriched[0].coveragePct, 100);

    assert.equal(enriched[1].supplyStatus, 'fulfilled');
    assert.equal(enriched[1].surplusOverEstimate, 5);

    assert.equal(enriched[2].supplyStatus, 'partial');
    assert.equal(enriched[2].remainingNeed, 5);

    assert.equal(enriched[3].supplyStatus, 'not_supplied');
    assert.equal(enriched[3].actualReceivedQty, 0);

    const queried = queryMaterialEstimates(records, detailed, { page: 1, pageSize: 10 });
    assert.equal(queried.total, 4);
    assert.equal(queried.totalPages, 1);
    assert.equal(queried.items.length, 4);
    assert.deepEqual(queried.kpis, {
      total: 4,
      fulfilled: 2,
      partial: 1,
      notSupplied: 1,
    });

    const filteredPartial = queryMaterialEstimates(records, detailed, {
      status: 'partial',
      q: 'flange',
    });
    assert.equal(filteredPartial.total, 1);
    assert.equal(filteredPartial.items[0].id, 'e3');
  });

  it('deduplicates templates, paginates, searches, and omits all base64 image fields', () => {
    const detailed: DetailedComputed[] = [
      makeDetailed({
        id: 'd1',
        itemCode: 'PMP-01',
        description: 'Boiler Feed Pump',
        size: '100m3/h',
        itemImage: 'data:image/png;base64,HUGE_IMAGE_BLOB',
        itemImageThumb: 'data:image/jpeg;base64,HUGE_THUMB',
      }),
      makeDetailed({
        id: 'd2',
        itemCode: 'PMP-01',
        description: 'Boiler Feed Pump',
        size: '100m3/h',
      }),
      makeDetailed({
        id: 'd3',
        itemCode: 'VLV-02',
        description: 'Check Valve',
        size: '6 inch',
      }),
    ];

    const res = queryEstimationTemplates(detailed, { q: 'pump', page: 1, pageSize: 10 });
    assert.equal(res.total, 1);
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].itemCode, 'PMP-01');
    assert.equal('itemImage' in (res.items[0] as unknown as Record<string, unknown>), false);
    assert.equal('itemImageThumb' in (res.items[0] as unknown as Record<string, unknown>), false);
  });

  it('scales cleanly to 25,000 detailed items in linear O(N + M) time', () => {
    const detailed: DetailedComputed[] = [];
    for (let i = 0; i < 25000; i++) {
      detailed.push(
        makeDetailed({
          id: `d-${i}`,
          itemCode: `CODE-${i % 500}`,
          description: `Industrial Item ${i % 500}`,
          size: `SZ-${i % 10}`,
          packingQty: 2,
          effectiveActualQty: 2,
          mapnaInventory: 1,
          mivMapnaQty: 1,
        }),
      );
    }
    const estimates: MaterialEstimateRecord[] = [];
    for (let j = 0; j < 500; j++) {
      estimates.push(
        makeEstimate({
          id: `e-${j}`,
          itemCode: `CODE-${j}`,
          description: `Industrial Item ${j}`,
          estimatedQty: 100,
        }),
      );
    }

    const t0 = performance.now();
    const res = queryMaterialEstimates(estimates, detailed, { page: 1, pageSize: 25 });
    const elapsedMs = performance.now() - t0;

    assert.equal(res.total, 500);
    assert.equal(res.items.length, 25);
    // 25,000 rows / 500 buckets = 50 rows per code * 2 effectiveActualQty = 100 -> fulfilled!
    assert.equal(res.kpis.fulfilled, 500);
    assert.ok(elapsedMs < 1000, `Expected <1000ms for 25k detailed rows, took ${elapsedMs.toFixed(1)}ms`);
  });
});
