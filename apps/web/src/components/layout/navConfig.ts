import type { ModuleKey, Permission } from '@samaan/shared';
import {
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

export type NavGroupKey = 'general' | 'receiving' | 'issuance' | 'control' | 'settings';

export interface NavItemConfig {
  id: string;
  group: NavGroupKey;
  labelKey: string;
  moduleKey: ModuleKey;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  implemented: boolean;
  action?: 'dashboard' | 'admin' | 'imports' | 'settings';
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
    implemented: false,
  },
  {
    id: 'arrivals',
    group: 'receiving',
    labelKey: 'nav.items.arrivals',
    moduleKey: 'core.receiving',
    icon: PackageCheck,
    implemented: false,
  },
  {
    id: 'temp-entries',
    group: 'receiving',
    labelKey: 'nav.items.temporaryEntries',
    moduleKey: 'core.temporary_entries',
    icon: ClipboardList,
    implemented: false,
  },
  {
    id: 'gcv',
    group: 'issuance',
    labelKey: 'nav.items.gcv',
    moduleKey: 'core.gcv',
    icon: Boxes,
    implemented: false,
  },
  {
    id: 'miv',
    group: 'issuance',
    labelKey: 'nav.items.miv',
    moduleKey: 'core.miv',
    icon: ClipboardList,
    implemented: false,
  },
  {
    id: 'smr',
    group: 'issuance',
    labelKey: 'nav.items.smr',
    moduleKey: 'core.smr',
    icon: PackageCheck,
    implemented: false,
  },
  {
    id: 'inventory',
    group: 'control',
    labelKey: 'nav.items.inventory',
    moduleKey: 'core.inventory',
    icon: Boxes,
    implemented: false,
  },
  {
    id: 'opi',
    group: 'control',
    labelKey: 'nav.items.opi',
    moduleKey: 'core.opi',
    icon: ClipboardList,
    implemented: false,
  },
  {
    id: 'bmr',
    group: 'control',
    labelKey: 'nav.items.bmr',
    moduleKey: 'core.bmr',
    icon: FileText,
    implemented: false,
  },
  {
    id: 'purchase-request',
    group: 'control',
    labelKey: 'nav.items.purchaseRequest',
    moduleKey: 'core.purchase_request',
    icon: FileText,
    implemented: false,
  },
  {
    id: 'liquidity',
    group: 'control',
    labelKey: 'nav.items.liquidity',
    moduleKey: 'core.liquidity',
    icon: FileText,
    implemented: false,
  },
  {
    id: 'resupply-debt',
    group: 'control',
    labelKey: 'nav.items.resupplyDebt',
    moduleKey: 'control.resupply_debt',
    icon: Shield,
    implemented: false,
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
