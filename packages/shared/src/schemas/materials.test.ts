import { describe, expect, it } from 'vitest';
import { MaterialSchema, StockLotSchema } from './materials.js';

describe('materials vs stock_lots separation invariant', () => {
  it('keeps all lot/expiry/drum/cable fields strictly off MaterialSchema and on StockLotSchema', () => {
    const materialKeys = Object.keys(MaterialSchema.shape);
    const lotKeys = Object.keys(StockLotSchema.shape);

    const lotOnlyFields = [
      'batch_no',
      'heat_no',
      'manufacture_date',
      'expiry_date',
      'drum_no',
      'cable_start_m',
      'cable_end_m',
      'bare_copper_weight_kg',
      'qc_status',
    ];

    for (const field of lotOnlyFields) {
      expect(materialKeys).not.toContain(field);
      expect(lotKeys).toContain(field);
    }
  });
});
