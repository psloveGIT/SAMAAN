import { z } from 'zod';

/**
 * Official MAPNA MD1 storage protection classes (A = Open Yard -> D = Climate-Controlled).
 */
export const MapnaStorageClassSchema = z.enum(['A', 'B', 'C', 'D']);
export type MapnaStorageClass = z.infer<typeof MapnaStorageClassSchema>;

const PROTECTION_RANK: Record<MapnaStorageClass, number> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
};

export const STORAGE_CLASS_LABELS: Record<
  MapnaStorageClass,
  { fa: string; en: string; shortFa: string; shortEn: string }
> = {
  A: {
    fa: 'کلاس A · محوطه باز',
    en: 'Class A · Open Yard',
    shortFa: 'کلاس A',
    shortEn: 'MAPNA A',
  },
  B: {
    fa: 'کلاس B · سوله سرپوشیده',
    en: 'Class B · Covered Shed',
    shortFa: 'کلاس B',
    shortEn: 'MAPNA B',
  },
  C: {
    fa: 'کلاس C · انبار بسته',
    en: 'Class C · Closed Warehouse',
    shortFa: 'کلاس C',
    shortEn: 'MAPNA C',
  },
  D: {
    fa: 'کلاس D · اتاق اقلیم',
    en: 'Class D · Climate-Controlled',
    shortFa: 'کلاس D',
    shortEn: 'MAPNA D',
  },
};

/**
 * Returns true if the actual MAPNA storage class provides LESS protection than required
 * (e.g. storing a MAPNA Class D item inside a Class A Open Yard).
 */
export function isStorageClassMismatch(
  required: MapnaStorageClass,
  actual: MapnaStorageClass,
): boolean {
  return PROTECTION_RANK[actual] < PROTECTION_RANK[required];
}
