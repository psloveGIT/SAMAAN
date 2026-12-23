export type OpsTabKey = 'overview' | 'guardTemp' | 'arrivalOpi' | 'gcv' | 'miv' | 'smrBmr';

export type OpsGuardTempSubTab = 'guard' | 'temp';
export type OpsArrivalOpiSubTab = 'arrival' | 'opi';
export type OpsSmrBmrSubTab = 'smr' | 'bmr';

export interface OpsNavTarget {
  tab: OpsTabKey;
  subTab?: string;
  openCreate?: boolean;
}
