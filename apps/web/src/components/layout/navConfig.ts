import type { ModuleKey, Permission } from '@samaan/shared';
import {
  Activity,
  AlertTriangle,
  Boxes,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  PackageCheck,
  Settings,
  Shield,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { DiscrepancySubTab, ProcurementSubTab } from '../../features/control/controlTypes';
import type { OpsNavTarget } from '../../features/operations/opsTypes';

export type NavGroupKey = 'general' | 'receiving' | 'issuance' | 'control' | 'settings';

export interface NavItemConfig {
  id: string;
  group: NavGroupKey;
  labelKey: string;
  moduleKey: ModuleKey;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  implemented: boolean;
  action?:
    | 'dashboard'
    | 'operations'
    | 'discrepancies'
    | 'inventoryControl'
    | 'procurement'
    | 'admin'
    | 'imports'
    | 'settings';
  opsTarget?: OpsNavTarget;
  discrepancyTab?: DiscrepancySubTab;
  procurementTab?: ProcurementSubTab;
  ownerOnly?: boolean;
  anyPermission?: readonly Permission[];
}

export const NAV_GROUP_ORDER: readonly NavGroupKey[] = [
  'general',
  'receiving',
  'issuance',
  'control',
  'settings',
] as const;

export const NAV_ITEMS: readonly NavItemConfig[] = [
  {
    id: 'dashboard',
    group: 'general',
    labelKey: 'nav.items.dashboard',
    moduleKey: 'core.inventory',
    icon: LayoutDashboard,
    implemented: true,
    action: 'dashboard',
  },
  {
    id: 'operations',
    group: 'general',
    labelKey: 'nav.items.operations',
    moduleKey: 'core.inventory',
    icon: Activity,
    implemented: true,
    action: 'operations',
    opsTarget: { tab: 'overview' },
    anyPermission: ['operational.view'],
  },
  {
    id: 'admin',
    group: 'general',
    labelKey: 'nav.items.admin',
    moduleKey: 'core.inventory',
    icon: ShieldCheck,
    implemented: true,
    action: 'admin',
    ownerOnly: true,
  },
  {
    id: 'imports',
    group: 'general',
    labelKey: 'nav.items.imports',
    moduleKey: 'core.inventory',
    icon: FileSpreadsheet,
    implemented: true,
    action: 'imports',
    anyPermission: ['legacy_import.stage', 'export.excel_and_forms', 'operational.view'],
  },
  {
    id: 'in-transit',
    group: 'receiving',
    labelKey: 'nav.items.inTransit',
    moduleKey: 'core.receiving',
    icon: Truck,
    implemented: false,
  },
  {
    id: 'guard-pre-entry',
    group: 'receiving',
    labelKey: 'nav.items.guardPreEntry',
    moduleKey: 'plugins.guard_pre_entry',
    icon: Shield,
    implemented: true,
    action: 'operations',
    opsTarget: { tab: 'guardTemp', subTab: 'guard' },
    anyPermission: ['operational.view'],
  },
  {
    id: 'arrivals',
    group: 'receiving',
    labelKey: 'nav.items.arrivals',
    moduleKey: 'core.receiving',
    icon: PackageCheck,
    implemented: true,
    action: 'operations',
    opsTarget: { tab: 'arrivalOpi', subTab: 'arrival' },
    anyPermission: ['operational.view'],
  },
  {
    id: 'opi',
    group: 'receiving',
    labelKey: 'nav.items.opi',
    moduleKey: 'core.opi',
    icon: ClipboardList,
    implemented: true,
    action: 'operations',
    opsTarget: { tab: 'arrivalOpi', subTab: 'opi' },
    anyPermission: ['operational.view'],
  },
  {
    id: 'temp-entries',
    group: 'receiving',
    labelKey: 'nav.items.temporaryEntries',
    moduleKey: 'core.temporary_entries',
    icon: ClipboardList,
    implemented: true,
    action: 'operations',
    opsTarget: { tab: 'guardTemp', subTab: 'temp' },
    anyPermission: ['operational.view'],
  },
  {
    id: 'gcv',
    group: 'issuance',
    labelKey: 'nav.items.gcv',
    moduleKey: 'core.gcv',
    icon: Boxes,
    implemented: true,
    action: 'operations',
    opsTarget: { tab: 'gcv' },
    anyPermission: ['operational.view'],
  },
  {
    id: 'miv',
    group: 'issuance',
    labelKey: 'nav.items.miv',
    moduleKey: 'core.miv',
    icon: ClipboardList,
    implemented: true,
    action: 'operations',
    opsTarget: { tab: 'miv' },
    anyPermission: ['operational.view'],
  },
  {
    id: 'smr',
    group: 'issuance',
    labelKey: 'nav.items.smr',
    moduleKey: 'core.smr',
    icon: PackageCheck,
    implemented: true,
    action: 'operations',
    opsTarget: { tab: 'smrBmr', subTab: 'smr' },
    anyPermission: ['operational.view'],
  },
  {
    id: 'inventory',
    group: 'control',
    labelKey: 'nav.items.inventory',
    moduleKey: 'core.inventory',
    icon: Boxes,
    implemented: true,
    action: 'inventoryControl',
    anyPermission: ['operational.view'],
  },
  {
    id: 'discrepancies',
    group: 'control',
    labelKey: 'nav.items.discrepancies',
    moduleKey: 'core.opi',
    icon: AlertTriangle,
    implemented: true,
    action: 'discrepancies',
    discrepancyTab: 'mer',
    anyPermission: ['operational.view'],
  },
  {
    id: 'bmr',
    group: 'control',
    labelKey: 'nav.items.bmr',
    moduleKey: 'core.bmr',
    icon: FileText,
    implemented: true,
    action: 'operations',
    opsTarget: { tab: 'smrBmr', subTab: 'bmr' },
    anyPermission: ['operational.view'],
  },
  {
    id: 'purchase-request',
    group: 'control',
    labelKey: 'nav.items.purchaseRequest',
    moduleKey: 'core.purchase_request',
    icon: FileText,
    implemented: true,
    action: 'procurement',
    procurementTab: 'pr',
    anyPermission: ['operational.view'],
  },
  {
    id: 'liquidity',
    group: 'control',
    labelKey: 'nav.items.liquidity',
    moduleKey: 'core.liquidity',
    icon: FileText,
    implemented: true,
    action: 'procurement',
    procurementTab: 'liquidity',
    anyPermission: ['liquidity.view'],
  },
  {
    id: 'resupply-debt',
    group: 'control',
    labelKey: 'nav.items.resupplyDebt',
    moduleKey: 'control.resupply_debt',
    icon: Shield,
    implemented: true,
    action: 'discrepancies',
    discrepancyTab: 'repResupply',
    anyPermission: ['operational.view'],
  },
  {
    id: 'forms',
    group: 'control',
    labelKey: 'nav.items.forms',
    moduleKey: 'core.forms',
    icon: FileText,
    implemented: false,
  },
  {
    id: 'settings',
    group: 'settings',
    labelKey: 'nav.items.settings',
    moduleKey: 'core.inventory',
    icon: Settings,
    implemented: true,
    action: 'settings',
  },
] as const;
