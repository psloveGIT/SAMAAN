import {
  type MapnaStorageClass,
  type ProjectStatus,
  type RegistrationMode,
  STORAGE_CLASS_LABELS,
  type WarehouseType,
} from '@samaan/shared';
import { AlertCircle, Building2, Factory, Pencil, Plus, Trash2, Warehouse } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppModal,
  CodePill,
  FormField,
  GlassCard,
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import {
  type AdminProjectDto,
  ApiClientError,
  type LocationDto,
  type OrganizationDto,
  type UnitDto,
  type WarehouseDto,
} from '../../lib/apiTypes';
import { localizeDemoText } from '../../lib/demoLocalization';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { useAuth } from '../auth/AuthProvider';

const WAREHOUSE_TYPES: readonly WarehouseType[] = [
  'closed_store',
  'covered_shed',
  'climate_room',
  'open_yard',
  'paint_chemical_room',
  'container',
] as const;

const MAPNA_CLASSES: readonly MapnaStorageClass[] = ['A', 'B', 'C', 'D'] as const;

function stripRedundantCodeSuffix(label: string, code: string): string {
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return label.replace(new RegExp(`\\s*\\(${escaped}\\)\\s*$`, 'i'), '').trim();
}

function stripRedundantUnitSuffix(label: string, code: string, lang: 'fa' | 'en'): string {
  const withoutCode = stripRedundantCodeSuffix(label, code);
  if (lang === 'fa') {
    return withoutCode.replace(/\s*\([A-Za-z0-9\s/&-]+\)\s*$/u, '').trim();
  }
  return withoutCode;
}

export function OrgsProjectsTab() {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { refreshSessionAndContext } = useAuth();
  const lang = prefs.language;

  const [orgs, setOrgs] = useState<OrganizationDto[]>([]);
  const [projects, setProjects] = useState<AdminProjectDto[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [units, setUnits] = useState<UnitDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [locations, setLocations] = useState<LocationDto[]>([]);

  // Organization Create / Edit Modal
  const [orgModalOpen, setOrgModalOpen] = useState(false);
  const [editingOrgId, setEditingOrgId] = useState<string | null>(null);
  const [orgCode, setOrgCode] = useState('');
  const [orgNameFa, setOrgNameFa] = useState('');
  const [orgNameEn, setOrgNameEn] = useState('');
  const [orgError, setOrgError] = useState<string | null>(null);
  const [orgSubmitting, setOrgSubmitting] = useState(false);

  // Project Create / Edit Modal
  const [projModalOpen, setProjModalOpen] = useState(false);
  const [editingProjId, setEditingProjId] = useState<string | null>(null);
  const [projOrgId, setProjOrgId] = useState('');
  const [projCode, setProjCode] = useState('');
  const [projNameFa, setProjNameFa] = useState('');
  const [projNameEn, setProjNameEn] = useState('');
  const [projRegMode, setProjRegMode] = useState<RegistrationMode>('open_with_approval');
  const [projStatus, setProjStatus] = useState<ProjectStatus>('active');
  const [seedStandardUnits, setSeedStandardUnits] = useState(true);
  const [projError, setProjError] = useState<string | null>(null);
  const [projSubmitting, setProjSubmitting] = useState(false);

  // Inline Add Dynamic Unit Form
  const [unitCode, setUnitCode] = useState('');
  const [unitNameFa, setUnitNameFa] = useState('');
  const [unitNameEn, setUnitNameEn] = useState('');
  const [unitCodeError, setUnitCodeError] = useState<string | null>(null);
  const [unitNameFaError, setUnitNameFaError] = useState<string | null>(null);
  const [unitError, setUnitError] = useState<string | null>(null);
  const [unitSubmitting, setUnitSubmitting] = useState(false);

  // Edit Unit Modal
  const [editUnitTarget, setEditUnitTarget] = useState<UnitDto | null>(null);
  const [editUnitCode, setEditUnitCode] = useState('');
  const [editUnitNameFa, setEditUnitNameFa] = useState('');
  const [editUnitNameEn, setEditUnitNameEn] = useState('');
  const [editUnitError, setEditUnitError] = useState<string | null>(null);
  const [editUnitSubmitting, setEditUnitSubmitting] = useState(false);

  // Warehouse / Zone Create & Edit Modal
  const [whModalOpen, setWhModalOpen] = useState(false);
  const [editingWhId, setEditingWhId] = useState<string | null>(null);
  const [whCode, setWhCode] = useState('');
  const [whNameFa, setWhNameFa] = useState('');
  const [whNameEn, setWhNameEn] = useState('');
  const [whType, setWhType] = useState<WarehouseType>('closed_store');
  const [whError, setWhError] = useState<string | null>(null);
  const [whSubmitting, setWhSubmitting] = useState(false);

  // Storage Location Create & Edit Modal
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [locWarehouseId, setLocWarehouseId] = useState('');
  const [locCode, setLocCode] = useState('');
  const [locLevel, setLocLevel] = useState('');
  const [locMapnaClass, setLocMapnaClass] = useState<MapnaStorageClass>('C');
  const [locNotes, setLocNotes] = useState('');
  const [locError, setLocError] = useState<string | null>(null);
  const [locSubmitting, setLocSubmitting] = useState(false);

  const resolveApiError = useCallback(
    (err: unknown, submittedCode?: string): string => {
      const codeUpper = (submittedCode ?? '').trim().toUpperCase();
      if (err instanceof ApiClientError) {
        if (err.code === 'ORG_CODE_EXISTS' || err.code === 'DUPLICATE_ORGANIZATION_CODE') {
          return t('admin.orgs.errors.ORG_CODE_EXISTS', { code: codeUpper });
        }
        if (err.code === 'PROJECT_CODE_EXISTS' || err.code === 'DUPLICATE_PROJECT_CODE') {
          return t('admin.orgs.errors.PROJECT_CODE_EXISTS', { code: codeUpper });
        }
        if (err.code === 'UNIT_CODE_EXISTS' || err.code === 'DUPLICATE_UNIT_CODE') {
          return t('admin.orgs.errors.UNIT_CODE_EXISTS', { code: codeUpper });
        }
        if (err.code === 'WAREHOUSE_CODE_EXISTS' || err.code === 'DUPLICATE_WAREHOUSE_CODE') {
          return t('admin.orgs.errors.WAREHOUSE_CODE_EXISTS', { code: codeUpper });
        }
        if (err.code === 'LOCATION_CODE_EXISTS' || err.code === 'DUPLICATE_LOCATION_CODE') {
          return t('admin.orgs.errors.LOCATION_CODE_EXISTS', { code: codeUpper });
        }
        if (lang === 'fa' && err.message) {
          return err.message;
        }
      }
      return t('admin.orgs.errors.generic');
    },
    [lang, t],
  );

  const loadMaster = useCallback(async () => {
    const [oRes, pRes] = await Promise.all([
      samaanApi.adminListOrganizations(),
      samaanApi.adminListProjects(),
    ]);
    setOrgs(oRes.organizations);
    setProjects(pRes.projects);
    if (oRes.organizations[0]) {
      setProjOrgId((prev) => prev || oRes.organizations[0]?.id || '');
    }
    if (pRes.projects[0]) {
      setSelectedProjectId((prev) => prev || pRes.projects[0]?.id || '');
    }
  }, []);

  const loadProjectDetails = useCallback(async (projectId: string) => {
    if (!projectId) return;
    const details = await samaanApi.adminGetProjectDetails(projectId);
    setUnits(details.units);
    setWarehouses(details.warehouses);
    setLocations(details.locations);
  }, []);

  useEffect(() => {
    void loadMaster();
  }, [loadMaster]);

  useEffect(() => {
    if (selectedProjectId) {
      setUnitCodeError(null);
      setUnitNameFaError(null);
      setUnitError(null);
      void loadProjectDetails(selectedProjectId);
    }
  }, [loadProjectDetails, selectedProjectId]);

  // --- Organization Handlers ---
  const openCreateOrgModal = () => {
    setEditingOrgId(null);
    setOrgCode('');
    setOrgNameFa('');
    setOrgNameEn('');
    setOrgError(null);
    setOrgModalOpen(true);
  };

  const openEditOrgModal = (org: OrganizationDto) => {
    setEditingOrgId(org.id);
    setOrgCode(org.code);
    setOrgNameFa(stripRedundantCodeSuffix(org.name_fa, org.code));
    setOrgNameEn(stripRedundantCodeSuffix(org.name_en, org.code));
    setOrgError(null);
    setOrgModalOpen(true);
  };

  const handleSaveOrg = async (event: FormEvent) => {
    event.preventDefault();
    setOrgError(null);
    if (!orgCode.trim()) {
      setOrgError(t('admin.orgs.validation.orgCodeRequired'));
      return;
    }
    if (!orgNameFa.trim()) {
      setOrgError(t('admin.orgs.validation.orgNameFaRequired'));
      return;
    }
    if (!orgNameEn.trim()) {
      setOrgError(t('admin.orgs.validation.orgNameEnRequired'));
      return;
    }

    setOrgSubmitting(true);
    try {
      if (editingOrgId) {
        await samaanApi.adminUpdateOrganization(editingOrgId, {
          code: orgCode.trim(),
          name_fa: orgNameFa.trim(),
          name_en: orgNameEn.trim(),
        });
      } else {
        await samaanApi.adminCreateOrganization({
          code: orgCode.trim(),
          name_fa: orgNameFa.trim(),
          name_en: orgNameEn.trim(),
        });
      }
      setOrgModalOpen(false);
      await loadMaster();
      await refreshSessionAndContext();
    } catch (err) {
      setOrgError(resolveApiError(err, orgCode));
    } finally {
      setOrgSubmitting(false);
    }
  };

  // --- Project Handlers ---
  const openCreateProjectModal = () => {
    setEditingProjId(null);
    setProjOrgId((prev) => prev || orgs[0]?.id || '');
    setProjCode('');
    setProjNameFa('');
    setProjNameEn('');
    setProjRegMode('open_with_approval');
    setProjStatus('active');
    setSeedStandardUnits(true);
    setProjError(null);
    setProjModalOpen(true);
  };

  const openEditProjectModal = (proj: AdminProjectDto) => {
    setEditingProjId(proj.id);
    setProjOrgId(proj.organization_id);
    setProjCode(proj.code);
    setProjNameFa(stripRedundantCodeSuffix(proj.name_fa, proj.code));
    setProjNameEn(stripRedundantCodeSuffix(proj.name_en, proj.code));
    setProjRegMode(proj.registration_mode);
    setProjStatus(proj.status);
    setProjError(null);
    setProjModalOpen(true);
  };

  const handleSaveProject = async (event: FormEvent) => {
    event.preventDefault();
    setProjError(null);
    if (!editingProjId && !projOrgId) {
      setProjError(t('admin.orgs.validation.projectOrgRequired'));
      return;
    }
    if (!projCode.trim()) {
      setProjError(t('admin.orgs.validation.projectCodeRequired'));
      return;
    }
    if (!projNameFa.trim()) {
      setProjError(t('admin.orgs.validation.projectNameFaRequired'));
      return;
    }
    if (!projNameEn.trim()) {
      setProjError(t('admin.orgs.validation.projectNameEnRequired'));
      return;
    }

    setProjSubmitting(true);
    try {
      if (editingProjId) {
        await samaanApi.adminUpdateProject(editingProjId, {
          code: projCode.trim(),
          name_fa: projNameFa.trim(),
          name_en: projNameEn.trim(),
          registration_mode: projRegMode,
          status: projStatus,
        });
        setProjModalOpen(false);
        await loadMaster();
        await refreshSessionAndContext();
      } else {
        const res = await samaanApi.adminCreateProject({
          organization_id: projOrgId,
          code: projCode.trim(),
          name_fa: projNameFa.trim(),
          name_en: projNameEn.trim(),
          registration_mode: projRegMode,
          seed_standard_units: seedStandardUnits,
        });
        setProjModalOpen(false);
        await loadMaster();
        setSelectedProjectId(res.project.id);
        await refreshSessionAndContext();
      }
    } catch (err) {
      setProjError(resolveApiError(err, projCode));
    } finally {
      setProjSubmitting(false);
    }
  };

  // --- Unit Handlers ---
  const handleAddUnit = async (event: FormEvent) => {
    event.preventDefault();
    setUnitCodeError(null);
    setUnitNameFaError(null);
    setUnitError(null);
    if (!selectedProjectId) return;
    if (!unitCode.trim()) {
      setUnitCodeError(t('admin.orgs.validation.unitCodeRequired'));
      return;
    }
    if (!unitNameFa.trim()) {
      setUnitNameFaError(t('admin.orgs.validation.unitNameFaRequired'));
      return;
    }

    setUnitSubmitting(true);
    try {
      await samaanApi.adminAddUnit(selectedProjectId, {
        code: unitCode.trim(),
        name_fa: unitNameFa.trim(),
        name_en: unitNameEn.trim() || unitCode.trim(),
      });
      setUnitCode('');
      setUnitNameFa('');
      setUnitNameEn('');
      await loadProjectDetails(selectedProjectId);
      await refreshSessionAndContext();
    } catch (err) {
      setUnitError(resolveApiError(err, unitCode));
    } finally {
      setUnitSubmitting(false);
    }
  };

  const openEditUnitModal = (unit: UnitDto) => {
    setEditUnitTarget(unit);
    setEditUnitCode(unit.code);
    setEditUnitNameFa(unit.name_fa);
    setEditUnitNameEn(unit.name_en);
    setEditUnitError(null);
  };

  const handleSaveEditUnit = async (event: FormEvent) => {
    event.preventDefault();
    setEditUnitError(null);
    if (!selectedProjectId || !editUnitTarget) return;
    if (!editUnitCode.trim()) {
      setEditUnitError(t('admin.orgs.validation.unitCodeRequired'));
      return;
    }
    if (!editUnitNameFa.trim()) {
      setEditUnitError(t('admin.orgs.validation.unitNameFaRequired'));
      return;
    }

    setEditUnitSubmitting(true);
    try {
      await samaanApi.adminUpdateUnit(selectedProjectId, editUnitTarget.id, {
        code: editUnitCode.trim(),
        name_fa: editUnitNameFa.trim(),
        name_en: editUnitNameEn.trim() || editUnitCode.trim(),
      });
      setEditUnitTarget(null);
      await loadProjectDetails(selectedProjectId);
      await refreshSessionAndContext();
    } catch (err) {
      setEditUnitError(resolveApiError(err, editUnitCode));
    } finally {
      setEditUnitSubmitting(false);
    }
  };

  const handleDeleteUnit = async (unitId: string) => {
    if (!selectedProjectId) return;
    setUnitError(null);
    try {
      await samaanApi.adminDeleteUnit(selectedProjectId, unitId);
      await loadProjectDetails(selectedProjectId);
      await refreshSessionAndContext();
    } catch (err) {
      setUnitError(resolveApiError(err));
    }
  };

  // --- Warehouse / Zone Handlers ---
  const openCreateWarehouseModal = () => {
    setEditingWhId(null);
    setWhCode('');
    setWhNameFa('');
    setWhNameEn('');
    setWhType('closed_store');
    setWhError(null);
    setWhModalOpen(true);
  };

  const openEditWarehouseModal = (wh: WarehouseDto) => {
    setEditingWhId(wh.id);
    setWhCode(wh.code);
    setWhNameFa(stripRedundantCodeSuffix(wh.name_fa, wh.code));
    setWhNameEn(stripRedundantCodeSuffix(wh.name_en, wh.code));
    setWhType(wh.type);
    setWhError(null);
    setWhModalOpen(true);
  };

  const handleSaveWarehouse = async (event: FormEvent) => {
    event.preventDefault();
    setWhError(null);
    if (!selectedProjectId) return;
    if (!whCode.trim()) {
      setWhError(t('admin.orgs.validation.warehouseCodeRequired'));
      return;
    }
    if (!whNameFa.trim()) {
      setWhError(t('admin.orgs.validation.warehouseNameFaRequired'));
      return;
    }

    setWhSubmitting(true);
    try {
      const payload = {
        code: whCode.trim(),
        name_fa: whNameFa.trim(),
        name_en: whNameEn.trim() || whCode.trim(),
        type: whType,
      };
      if (editingWhId) {
        await samaanApi.adminUpdateWarehouse(selectedProjectId, editingWhId, payload);
      } else {
        await samaanApi.adminCreateWarehouse(selectedProjectId, payload);
      }
      setWhModalOpen(false);
      await loadProjectDetails(selectedProjectId);
      await refreshSessionAndContext();
    } catch (err) {
      setWhError(resolveApiError(err, whCode));
    } finally {
      setWhSubmitting(false);
    }
  };

  const handleDeleteWarehouse = async (warehouseId: string) => {
    if (!selectedProjectId) return;
    try {
      await samaanApi.adminDeleteWarehouse(selectedProjectId, warehouseId);
      await loadProjectDetails(selectedProjectId);
      await refreshSessionAndContext();
    } catch {
      // ignore
    }
  };

  // --- Storage Location Handlers ---
  const openCreateLocationModal = () => {
    setEditingLocId(null);
    setLocWarehouseId(warehouses[0]?.id ?? '');
    setLocCode('');
    setLocLevel('');
    setLocMapnaClass('C');
    setLocNotes('');
    setLocError(null);
    setLocModalOpen(true);
  };

  const openEditLocationModal = (loc: LocationDto) => {
    setEditingLocId(loc.id);
    setLocWarehouseId(loc.warehouse_id);
    setLocCode(loc.code);
    setLocLevel(loc.level_label ?? '');
    setLocMapnaClass(loc.storage_class_mapna);
    setLocNotes(loc.capacity_notes ?? '');
    setLocError(null);
    setLocModalOpen(true);
  };

  const handleSaveLocation = async (event: FormEvent) => {
    event.preventDefault();
    setLocError(null);
    if (!selectedProjectId) return;
    if (!locWarehouseId) {
      setLocError(t('admin.orgs.validation.locationWarehouseRequired'));
      return;
    }
    if (!locCode.trim()) {
      setLocError(t('admin.orgs.validation.locationCodeRequired'));
      return;
    }

    setLocSubmitting(true);
    try {
      const payload = {
        warehouse_id: locWarehouseId,
        code: locCode.trim(),
        level_label: locLevel.trim() || null,
        storage_class_mapna: locMapnaClass,
        capacity_notes: locNotes.trim() || null,
      };
      if (editingLocId) {
        await samaanApi.adminUpdateLocation(selectedProjectId, editingLocId, payload);
      } else {
        await samaanApi.adminCreateLocation(selectedProjectId, payload);
      }
      setLocModalOpen(false);
      await loadProjectDetails(selectedProjectId);
      await refreshSessionAndContext();
    } catch (err) {
      setLocError(resolveApiError(err, locCode));
    } finally {
      setLocSubmitting(false);
    }
  };

  const handleDeleteLocation = async (locationId: string) => {
    if (!selectedProjectId) return;
    try {
      await samaanApi.adminDeleteLocation(selectedProjectId, locationId);
      await loadProjectDetails(selectedProjectId);
      await refreshSessionAndContext();
    } catch {
      // ignore
    }
  };

  const selectedProject = projects.find((p) => p.id === selectedProjectId);

  return (
    <div className="flex flex-col gap-4" data-testid="admin-orgs-tab">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Organizations Card */}
        <GlassCard halo className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
              <Building2 className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>{t('admin.orgs.orgsTitle')}</span>
            </h3>
            <AppButton
              variant="primary"
              size="sm"
              data-testid="new-org-btn"
              onClick={openCreateOrgModal}
              icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('admin.orgs.newOrgBtn')}
            </AppButton>
          </div>
          <div className="flex flex-col gap-2" data-testid="organizations-list">
            {orgs.map((o) => (
              <GlassCard
                key={o.id}
                variant="inset"
                className="flex items-center justify-between gap-2 p-3"
              >
                <span className="truncate text-xs font-bold text-fg">
                  {stripRedundantCodeSuffix(lang === 'fa' ? o.name_fa : o.name_en, o.code)}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <CodePill code={o.code} tone="accent" />
                  <AppButton
                    variant="ghost"
                    size="xs"
                    data-testid={`edit-org-btn-${o.code}`}
                    aria-label={`${t('common.edit')} ${o.code}`}
                    title={t('common.edit')}
                    onClick={() => openEditOrgModal(o)}
                    icon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                  />
                </div>
              </GlassCard>
            ))}
          </div>
        </GlassCard>

        {/* Projects / Plants Card */}
        <GlassCard halo className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
              <Factory className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>{t('admin.orgs.projectsTitle')}</span>
            </h3>
            <AppButton
              variant="primary"
              size="sm"
              data-testid="new-project-btn"
              onClick={openCreateProjectModal}
              icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('admin.orgs.newProjectBtn')}
            </AppButton>
          </div>
          <div className="flex flex-col gap-2" data-testid="projects-list">
            {projects.map((p) => {
              const isSelected = p.id === selectedProjectId;
              const cleanTitle = stripRedundantCodeSuffix(
                lang === 'fa' ? p.name_fa : p.name_en,
                p.code,
              );
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition-colors duration-200 ${
                    isSelected
                      ? 'nav-item-active text-fg'
                      : 'surface-inset text-fg hover:bg-[rgb(var(--halo-1-rgb)/0.1)]'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`select-project-${p.code}`}
                    onClick={() => setSelectedProjectId(p.id)}
                    className="min-w-0 flex-1 cursor-pointer text-start"
                  >
                    <p className="truncate text-xs font-bold">{cleanTitle}</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {t(`admin.orgs.regModes.${p.registration_mode}`)}
                    </p>
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <CodePill code={p.code} tone="accent" />
                    <StatusBadge
                      tone={p.status === 'active' ? 'success' : 'neutral'}
                      label={t(`admin.orgs.projectStatusLabels.${p.status}`)}
                    />
                    <AppButton
                      variant="ghost"
                      size="xs"
                      data-testid={`edit-project-btn-${p.code}`}
                      aria-label={`${t('common.edit')} ${p.code}`}
                      title={t('common.edit')}
                      onClick={() => openEditProjectModal(p)}
                      icon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </GlassCard>
      </div>

      {/* Selected Project Dynamic Units & Warehouses / Zones */}
      {selectedProject ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <GlassCard halo className="flex flex-col gap-3.5 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-fg">{t('admin.orgs.unitsTitle')}</h3>
              <CodePill code={selectedProject.code} tone="accent" />
            </div>

            <form
              noValidate
              onSubmit={(e) => void handleAddUnit(e)}
              className="surface-inset flex flex-col gap-2.5 rounded-xl p-3"
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <TextInput
                    data-testid="new-unit-code"
                    dir="ltr"
                    className="text-left"
                    normalize="code"
                    value={unitCode}
                    onChange={(e) => {
                      setUnitCode(e.target.value);
                      if (unitCodeError) setUnitCodeError(null);
                      if (unitError) setUnitError(null);
                    }}
                    onNormalizedChange={setUnitCode}
                    placeholder={t('admin.orgs.addUnitCode')}
                  />
                  {unitCodeError ? (
                    <p
                      role="alert"
                      data-testid="unit-form-error"
                      className="text-xs font-medium text-danger"
                    >
                      {unitCodeError}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1">
                  <TextInput
                    data-testid="new-unit-name-fa"
                    value={unitNameFa}
                    onChange={(e) => {
                      setUnitNameFa(e.target.value);
                      if (unitNameFaError) setUnitNameFaError(null);
                      if (unitError) setUnitError(null);
                    }}
                    placeholder={t('admin.orgs.addUnitFa')}
                  />
                  {unitNameFaError ? (
                    <p
                      role="alert"
                      data-testid="unit-form-error"
                      className="text-xs font-medium text-danger"
                    >
                      {unitNameFaError}
                    </p>
                  ) : null}
                </div>
                <TextInput
                  data-testid="new-unit-name-en"
                  dir="ltr"
                  className="text-left sm:col-span-2"
                  value={unitNameEn}
                  onChange={(e) => setUnitNameEn(e.target.value)}
                  placeholder={t('admin.orgs.addUnitEn')}
                />
              </div>
              {unitError ? (
                <div
                  role="alert"
                  data-testid="unit-form-error"
                  className="flex items-center gap-2 rounded-lg border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{unitError}</span>
                </div>
              ) : null}
              <div className="flex justify-end">
                <AppButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={unitSubmitting}
                  data-testid="add-unit-submit"
                  icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t('admin.orgs.addUnitBtn')}
                </AppButton>
              </div>
            </form>

            {units.length === 0 ? (
              <p className="surface-inset rounded-xl px-3 py-4 text-center text-xs text-muted">
                {t('admin.orgs.emptyUnits')}
              </p>
            ) : (
              <div
                className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                data-testid="project-units-list"
              >
                {units.map((u) => (
                  <div
                    key={u.id}
                    data-testid={`unit-chip-${u.code}`}
                    className="surface-inset flex min-w-0 items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <CodePill code={u.code} tone="accent" />
                      <span className="truncate font-semibold text-fg">
                        {stripRedundantUnitSuffix(
                          lang === 'fa' ? u.name_fa : u.name_en,
                          u.code,
                          lang,
                        )}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <AppButton
                        variant="ghost"
                        size="xs"
                        className="px-1 text-muted hover:text-accent"
                        data-testid={`edit-unit-btn-${u.code}`}
                        onClick={() => openEditUnitModal(u)}
                        aria-label={`${t('common.edit')} ${u.code}`}
                        title={t('common.edit')}
                        icon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                      />
                      <AppButton
                        variant="ghost"
                        size="xs"
                        className="px-1 text-muted hover:text-danger"
                        data-testid={`delete-unit-btn-${u.code}`}
                        onClick={() => void handleDeleteUnit(u.id)}
                        aria-label={`${t('common.delete')} ${u.code}`}
                        title={t('common.delete')}
                        icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>

          <GlassCard halo className="flex flex-col gap-3.5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
                <Warehouse className="h-4 w-4 text-accent" aria-hidden="true" />
                <span>{t('admin.orgs.zonesTitle')}</span>
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="add-warehouse-btn"
                  onClick={openCreateWarehouseModal}
                  icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t('admin.orgs.addWarehouseBtn')}
                </AppButton>
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="add-location-btn"
                  disabled={warehouses.length === 0}
                  onClick={openCreateLocationModal}
                  icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {t('admin.orgs.addLocationBtn')}
                </AppButton>
              </div>
            </div>

            {warehouses.length === 0 ? (
              <div
                data-testid="empty-zones-state"
                className="surface-inset flex flex-col items-center gap-2 rounded-xl px-4 py-6 text-center"
              >
                <Warehouse className="h-6 w-6 text-muted/70" aria-hidden="true" />
                <p className="max-w-sm text-xs leading-relaxed text-muted">
                  {t('admin.orgs.emptyZones')}
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-2">
                  <p className="text-[11px] font-bold text-muted">
                    {t('admin.orgs.zonesSubTitle')}
                  </p>
                  <div className="grid grid-cols-1 gap-2" data-testid="project-warehouses-list">
                    {warehouses.map((w) => (
                      <div
                        key={w.id}
                        data-testid={`warehouse-chip-${w.code}`}
                        className="surface-inset flex min-w-0 items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <CodePill code={w.code} tone="accent" />
                          <span className="break-words font-semibold text-fg">
                            {stripRedundantCodeSuffix(
                              lang === 'fa' ? w.name_fa : w.name_en,
                              w.code,
                            )}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <AppButton
                            variant="ghost"
                            size="xs"
                            className="px-1 text-muted hover:text-accent"
                            data-testid={`edit-warehouse-btn-${w.code}`}
                            onClick={() => openEditWarehouseModal(w)}
                            aria-label={`${t('common.edit')} ${w.code}`}
                            title={t('common.edit')}
                            icon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                          />
                          <AppButton
                            variant="ghost"
                            size="xs"
                            className="px-1 text-muted hover:text-danger"
                            data-testid={`delete-warehouse-btn-${w.code}`}
                            onClick={() => void handleDeleteWarehouse(w.id)}
                            aria-label={`${t('common.delete')} ${w.code}`}
                            title={t('common.delete')}
                            icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2 border-t border-line/70 pt-3">
                  <p className="text-[11px] font-bold text-muted">
                    {t('admin.orgs.locationsSubTitle')}
                  </p>
                  {locations.length === 0 ? (
                    <p className="surface-inset rounded-xl px-3 py-3 text-center text-xs text-muted">
                      {t('admin.orgs.emptyLocations')}
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2" data-testid="project-locations-list">
                      {locations.map((loc) => (
                        <GlassCard
                          key={loc.id}
                          variant="inset"
                          className="flex items-start justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                            <CodePill code={loc.code} />
                            {loc.level_label ? (
                              <span className="break-words text-muted">
                                {localizeDemoText(loc.level_label, lang)}
                              </span>
                            ) : null}
                            {lang === 'fa' ? (
                              <span className="inline-flex items-center whitespace-nowrap rounded-lg border border-[rgb(var(--halo-1-rgb)/0.4)] bg-[rgb(var(--halo-1-rgb)/0.12)] px-2 py-0.5 text-[11px] font-semibold text-accent">
                                {STORAGE_CLASS_LABELS[loc.storage_class_mapna].fa}
                              </span>
                            ) : (
                              <CodePill code={`MAPNA ${loc.storage_class_mapna}`} tone="accent" />
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <AppButton
                              variant="ghost"
                              size="xs"
                              className="px-1 text-muted hover:text-accent"
                              data-testid={`edit-location-btn-${loc.code}`}
                              onClick={() => openEditLocationModal(loc)}
                              aria-label={`${t('common.edit')} ${loc.code}`}
                              title={t('common.edit')}
                              icon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                            />
                            <AppButton
                              variant="ghost"
                              size="xs"
                              className="px-1 text-muted hover:text-danger"
                              data-testid={`delete-location-btn-${loc.code}`}
                              onClick={() => void handleDeleteLocation(loc.id)}
                              aria-label={`${t('common.delete')} ${loc.code}`}
                              title={t('common.delete')}
                              icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                            />
                          </div>
                        </GlassCard>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </GlassCard>
        </div>
      ) : null}

      {/* Create / Edit Organization Modal */}
      <AppModal
        open={orgModalOpen}
        onClose={() => setOrgModalOpen(false)}
        title={editingOrgId ? t('admin.orgs.editOrgTitle') : t('admin.orgs.newOrgBtn')}
        size="md"
        testId="org-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setOrgModalOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              type="submit"
              form="org-form"
              variant="primary"
              size="md"
              disabled={orgSubmitting}
              data-testid="org-modal-save"
            >
              {t('common.save')}
            </AppButton>
          </>
        }
      >
        <form
          id="org-form"
          noValidate
          onSubmit={(e) => void handleSaveOrg(e)}
          className="flex flex-col gap-3"
        >
          {orgError ? (
            <div
              role="alert"
              data-testid="org-modal-error"
              className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2.5 text-xs font-semibold text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{orgError}</span>
            </div>
          ) : null}
          <FormField label={t('admin.orgs.orgCode')} htmlFor="org-code-input" required>
            <TextInput
              id="org-code-input"
              data-testid="org-code-input"
              dir="ltr"
              className="text-left"
              normalize="code"
              value={orgCode}
              onChange={(e) => {
                setOrgCode(e.target.value);
                if (orgError) setOrgError(null);
              }}
              onNormalizedChange={setOrgCode}
              placeholder="MD2"
            />
          </FormField>
          <FormField label={t('admin.orgs.orgNameFa')} htmlFor="org-fa-input" required>
            <TextInput
              id="org-fa-input"
              data-testid="org-fa-input"
              value={orgNameFa}
              onChange={(e) => {
                setOrgNameFa(e.target.value);
                if (orgError) setOrgError(null);
              }}
            />
          </FormField>
          <FormField label={t('admin.orgs.orgNameEn')} htmlFor="org-en-input" required>
            <TextInput
              id="org-en-input"
              data-testid="org-en-input"
              dir="ltr"
              className="text-left"
              value={orgNameEn}
              onChange={(e) => {
                setOrgNameEn(e.target.value);
                if (orgError) setOrgError(null);
              }}
            />
          </FormField>
        </form>
      </AppModal>

      {/* Create / Edit Project Modal */}
      <AppModal
        open={projModalOpen}
        onClose={() => setProjModalOpen(false)}
        title={editingProjId ? t('admin.orgs.editProjectTitle') : t('admin.orgs.newProjectBtn')}
        size="md"
        testId="project-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setProjModalOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              type="submit"
              form="project-form"
              variant="primary"
              size="md"
              disabled={projSubmitting}
              data-testid="project-modal-save"
            >
              {t('common.save')}
            </AppButton>
          </>
        }
      >
        <form
          id="project-form"
          noValidate
          onSubmit={(e) => void handleSaveProject(e)}
          className="flex flex-col gap-3"
        >
          {projError ? (
            <div
              role="alert"
              data-testid="project-modal-error"
              className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2.5 text-xs font-semibold text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{projError}</span>
            </div>
          ) : null}

          {!editingProjId ? (
            <FormField label={t('admin.orgs.orgLabel')} htmlFor="proj-org-select" required>
              <select
                id="proj-org-select"
                data-testid="proj-org-select"
                value={projOrgId}
                onChange={(e) => setProjOrgId(e.target.value)}
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id} className="bg-surface text-fg">
                    {stripRedundantCodeSuffix(lang === 'fa' ? o.name_fa : o.name_en, o.code)} (
                    {o.code})
                  </option>
                ))}
              </select>
            </FormField>
          ) : null}

          <FormField label={t('admin.orgs.projectCode')} htmlFor="proj-code-input" required>
            <TextInput
              id="proj-code-input"
              data-testid="proj-code-input"
              dir="ltr"
              className="text-left"
              normalize="code"
              value={projCode}
              onChange={(e) => {
                setProjCode(e.target.value);
                if (projError) setProjError(null);
              }}
              onNormalizedChange={setProjCode}
              placeholder="TH"
            />
          </FormField>
          <FormField label={t('admin.orgs.projectNameFa')} htmlFor="proj-fa-input" required>
            <TextInput
              id="proj-fa-input"
              data-testid="proj-fa-input"
              value={projNameFa}
              onChange={(e) => {
                setProjNameFa(e.target.value);
                if (projError) setProjError(null);
              }}
            />
          </FormField>
          <FormField label={t('admin.orgs.projectNameEn')} htmlFor="proj-en-input" required>
            <TextInput
              id="proj-en-input"
              data-testid="proj-en-input"
              dir="ltr"
              className="text-left"
              value={projNameEn}
              onChange={(e) => {
                setProjNameEn(e.target.value);
                if (projError) setProjError(null);
              }}
            />
          </FormField>
          <FormField label={t('admin.orgs.regMode')} htmlFor="proj-regmode-select">
            <select
              id="proj-regmode-select"
              value={projRegMode}
              onChange={(e) => setProjRegMode(e.target.value as RegistrationMode)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
            >
              <option value="open_with_approval" className="bg-surface text-fg">
                {t('admin.orgs.regModes.open_with_approval')}
              </option>
              <option value="invite_only" className="bg-surface text-fg">
                {t('admin.orgs.regModes.invite_only')}
              </option>
              <option value="closed" className="bg-surface text-fg">
                {t('admin.orgs.regModes.closed')}
              </option>
            </select>
          </FormField>

          {editingProjId ? (
            <FormField label={t('admin.orgs.projectStatus')} htmlFor="proj-status-select">
              <select
                id="proj-status-select"
                data-testid="proj-status-select"
                value={projStatus}
                onChange={(e) => setProjStatus(e.target.value as ProjectStatus)}
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
              >
                <option value="active" className="bg-surface text-fg">
                  {t('admin.orgs.projectStatusLabels.active')}
                </option>
                <option value="archived_readonly" className="bg-surface text-fg">
                  {t('admin.orgs.projectStatusLabels.archived_readonly')}
                </option>
              </select>
            </FormField>
          ) : (
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-fg">
              <input
                type="checkbox"
                checked={seedStandardUnits}
                onChange={(e) => setSeedStandardUnits(e.target.checked)}
                className="samaan-checkbox"
              />
              <span>{t('admin.orgs.seedUnitsCheckbox')}</span>
            </label>
          )}
        </form>
      </AppModal>

      {/* Edit Unit Modal */}
      <AppModal
        open={editUnitTarget !== null}
        onClose={() => setEditUnitTarget(null)}
        title={t('admin.orgs.editUnitTitle')}
        size="md"
        testId="edit-unit-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setEditUnitTarget(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              type="submit"
              form="edit-unit-form"
              variant="primary"
              size="md"
              disabled={editUnitSubmitting}
              data-testid="edit-unit-save"
            >
              {t('common.save')}
            </AppButton>
          </>
        }
      >
        <form
          id="edit-unit-form"
          noValidate
          onSubmit={(e) => void handleSaveEditUnit(e)}
          className="flex flex-col gap-3"
        >
          {editUnitError ? (
            <div
              role="alert"
              data-testid="edit-unit-error"
              className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2.5 text-xs font-semibold text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{editUnitError}</span>
            </div>
          ) : null}
          <FormField label={t('admin.orgs.addUnitCode')} htmlFor="edit-unit-code" required>
            <TextInput
              id="edit-unit-code"
              data-testid="edit-unit-code"
              dir="ltr"
              className="text-left"
              normalize="code"
              value={editUnitCode}
              onChange={(e) => setEditUnitCode(e.target.value)}
              onNormalizedChange={setEditUnitCode}
            />
          </FormField>
          <FormField label={t('admin.orgs.addUnitFa')} htmlFor="edit-unit-fa" required>
            <TextInput
              id="edit-unit-fa"
              data-testid="edit-unit-fa"
              value={editUnitNameFa}
              onChange={(e) => setEditUnitNameFa(e.target.value)}
            />
          </FormField>
          <FormField label={t('admin.orgs.addUnitEn')} htmlFor="edit-unit-en">
            <TextInput
              id="edit-unit-en"
              data-testid="edit-unit-en"
              dir="ltr"
              className="text-left"
              value={editUnitNameEn}
              onChange={(e) => setEditUnitNameEn(e.target.value)}
            />
          </FormField>
        </form>
      </AppModal>

      {/* Create / Edit Warehouse (Zone) Modal */}
      <AppModal
        open={whModalOpen}
        onClose={() => setWhModalOpen(false)}
        title={editingWhId ? t('admin.orgs.editWarehouseTitle') : t('admin.orgs.addWarehouseBtn')}
        size="md"
        testId="warehouse-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setWhModalOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              type="submit"
              form="warehouse-form"
              variant="primary"
              size="md"
              disabled={whSubmitting}
              data-testid="warehouse-modal-save"
            >
              {t('common.save')}
            </AppButton>
          </>
        }
      >
        <form
          id="warehouse-form"
          noValidate
          onSubmit={(e) => void handleSaveWarehouse(e)}
          className="flex flex-col gap-3"
        >
          {whError ? (
            <div
              role="alert"
              data-testid="warehouse-modal-error"
              className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2.5 text-xs font-semibold text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{whError}</span>
            </div>
          ) : null}
          <FormField label={t('admin.orgs.warehouseCode')} htmlFor="wh-code-input" required>
            <TextInput
              id="wh-code-input"
              data-testid="wh-code-input"
              dir="ltr"
              className="text-left"
              normalize="code"
              value={whCode}
              onChange={(e) => {
                setWhCode(e.target.value);
                if (whError) setWhError(null);
              }}
              onNormalizedChange={setWhCode}
              placeholder="W1"
            />
          </FormField>
          <FormField label={t('admin.orgs.warehouseNameFa')} htmlFor="wh-fa-input" required>
            <TextInput
              id="wh-fa-input"
              data-testid="wh-fa-input"
              value={whNameFa}
              onChange={(e) => {
                setWhNameFa(e.target.value);
                if (whError) setWhError(null);
              }}
            />
          </FormField>
          <FormField label={t('admin.orgs.warehouseNameEn')} htmlFor="wh-en-input">
            <TextInput
              id="wh-en-input"
              data-testid="wh-en-input"
              dir="ltr"
              className="text-left"
              value={whNameEn}
              onChange={(e) => setWhNameEn(e.target.value)}
            />
          </FormField>
          <FormField label={t('admin.orgs.warehouseType')} htmlFor="wh-type-select">
            <select
              id="wh-type-select"
              data-testid="wh-type-select"
              value={whType}
              onChange={(e) => setWhType(e.target.value as WarehouseType)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
            >
              {WAREHOUSE_TYPES.map((wt) => (
                <option key={wt} value={wt} className="bg-surface text-fg">
                  {t(`admin.orgs.warehouseTypes.${wt}`)}
                </option>
              ))}
            </select>
          </FormField>
        </form>
      </AppModal>

      {/* Create / Edit Storage Location Modal */}
      <AppModal
        open={locModalOpen}
        onClose={() => setLocModalOpen(false)}
        title={editingLocId ? t('admin.orgs.editLocationTitle') : t('admin.orgs.addLocationBtn')}
        size="md"
        testId="location-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setLocModalOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              type="submit"
              form="location-form"
              variant="primary"
              size="md"
              disabled={locSubmitting}
              data-testid="location-modal-save"
            >
              {t('common.save')}
            </AppButton>
          </>
        }
      >
        <form
          id="location-form"
          noValidate
          onSubmit={(e) => void handleSaveLocation(e)}
          className="flex flex-col gap-3"
        >
          {locError ? (
            <div
              role="alert"
              data-testid="location-modal-error"
              className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2.5 text-xs font-semibold text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{locError}</span>
            </div>
          ) : null}
          <FormField
            label={t('admin.orgs.locationWarehouse')}
            htmlFor="loc-warehouse-select"
            required
          >
            <select
              id="loc-warehouse-select"
              data-testid="loc-warehouse-select"
              value={locWarehouseId}
              onChange={(e) => setLocWarehouseId(e.target.value)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id} className="bg-surface text-fg">
                  {stripRedundantCodeSuffix(lang === 'fa' ? w.name_fa : w.name_en, w.code)} (
                  {w.code})
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t('admin.orgs.locationCode')} htmlFor="loc-code-input" required>
            <TextInput
              id="loc-code-input"
              data-testid="loc-code-input"
              dir="ltr"
              className="text-left"
              normalize="code"
              value={locCode}
              onChange={(e) => {
                setLocCode(e.target.value);
                if (locError) setLocError(null);
              }}
              onNormalizedChange={setLocCode}
              placeholder="W1-A1"
            />
          </FormField>
          <FormField label={t('admin.orgs.locationLevel')} htmlFor="loc-level-input">
            <TextInput
              id="loc-level-input"
              data-testid="loc-level-input"
              value={locLevel}
              onChange={(e) => setLocLevel(e.target.value)}
            />
          </FormField>
          <FormField label={t('admin.orgs.locationMapnaClass')} htmlFor="loc-class-select">
            <select
              id="loc-class-select"
              data-testid="loc-class-select"
              value={locMapnaClass}
              onChange={(e) => setLocMapnaClass(e.target.value as MapnaStorageClass)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg"
            >
              {MAPNA_CLASSES.map((cls) => (
                <option key={cls} value={cls} className="bg-surface text-fg">
                  {STORAGE_CLASS_LABELS[cls][lang]}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t('admin.orgs.locationNotes')} htmlFor="loc-notes-input">
            <TextInput
              id="loc-notes-input"
              value={locNotes}
              onChange={(e) => setLocNotes(e.target.value)}
            />
          </FormField>
        </form>
      </AppModal>
    </div>
  );
}
