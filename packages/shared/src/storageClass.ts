import { z } from 'zod';

export const MapnaStorageClassSchema = z.enum(['A', 'B', 'C', 'D']);
export type MapnaStorageClass = z.infer<typeof MapnaStorageClassSchema>;

export const TugaStorageLevelSchema = z.enum(['Level_D', 'Level_C', 'Level_B', 'Level_A']);
export type TugaStorageLevel = z.infer<typeof TugaStorageLevelSchema>;

const MAPNA_TO_TUGA: Record<MapnaStorageClass, TugaStorageLevel> = {
  A: 'Level_D',
  B: 'Level_C',
  C: 'Level_B',
  D: 'Level_A',
};

const TUGA_TO_MAPNA: Record<TugaStorageLevel, MapnaStorageClass> = {
  Level_D: 'A',
  Level_C: 'B',
  Level_B: 'C',
  Level_A: 'D',
};

const PROTECTION_RANK: Record<MapnaStorageClass, number> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
};

export const STORAGE_CLASS_LABELS: Record<
  MapnaStorageClass,
  { fa: string; en: string; tuga: TugaStorageLevel }
> = {
  A: { fa: 'کلاس A (محوطه باز)', en: 'Class A (Open Yard)', tuga: 'Level_D' },
  B: { fa: 'کلاس B (سوله سرپوشیده)', en: 'Class B (Covered Shed)', tuga: 'Level_C' },
  C: { fa: 'کلاس C (انبار بسته)', en: 'Class C (Closed Warehouse)', tuga: 'Level_B' },
  D: { fa: 'کلاس D (اتاق اقلیم کنترل‌شده)', en: 'Class D (Climate-Controlled)', tuga: 'Level_A' },
};

export function mapnaToTuga(cls: MapnaStorageClass): TugaStorageLevel {
  return MAPNA_TO_TUGA[cls];
}

export function tugaToMapna(level: TugaStorageLevel): MapnaStorageClass {
  return TUGA_TO_MAPNA[level];
}

/**
 * Returns true if the actual storage class provides LESS protection than required
 * (e.g. storing a MAPNA Class D / TUGA Level A item inside Class A Open Yard).
 */
export function isStorageClassMismatch(
  required: MapnaStorageClass,
  actual: MapnaStorageClass,
): boolean {
  return PROTECTION_RANK[actual] < PROTECTION_RANK[required];
}
