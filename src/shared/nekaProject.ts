import type { ProjectInfo } from './types.ts';
import type { ResolvedBuiltInFormDesign } from './employers.ts';

/**
 * Built-in default project ID for Neka Combined Cycle Power Plant (نکا)
 * under MAPNA Development 1 (mapna-md1).
 *
 * STRICT ISOLATION RULE:
 * The 6 Neka-specific official forms apply EXCLUSIVELY when `isNekaProject(activeProject)` is true.
 * They MUST NEVER appear, be selectable, or override forms in any other project or employer.
 */
export const NEKA_PROJECT_ID = 'neka-md1';
export const NEKA_PROJECT_NAME = 'نکا';
export const NEKA_CONTRACT_REF = '1401-430-1-027';
export const NEKA_PLANT_ABBREVIATION = 'NK';
export const NEKA_PROJECT_CODE = 'NEKA';
export const NEKA_EMPLOYER_ID = 'mapna-md1';

export const NEKA_MD1_LOGO_URL = './assets/aistudio/______________8a639368.png';
export const NEKA_POWERPLANT_LOGO_URL = './assets/neka-powerplant-logo.svg';

export const NEKA_DEFAULT_PROJECT: ProjectInfo = {
  id: NEKA_PROJECT_ID,
  name: NEKA_PROJECT_NAME,
  code: NEKA_PROJECT_CODE,
  contractRef: NEKA_CONTRACT_REF,
  plantAbbreviation: NEKA_PLANT_ABBREVIATION,
  usePlantAbbreviationInDocs: true,
  plantAbbreviationPosition: 'prefix',
  employerId: NEKA_EMPLOYER_ID,
  isDefault: true,
  createdAt: '2026-06-14T00:00:00.000Z',
};

// Exact Neka Project-Scoped Official Form Codes & Titles (from official Neka forms)
export const NEKA_STORAGE_LABEL_FORM_CODE = 'MD1EX-FQP02/16-01';
export const NEKA_OPI_INVITATION_FORM_CODE = 'MD1EX-FQP02/02-03-NK';
export const NEKA_GCV_FORM_CODE = 'MD1EX-FQP02/11-04-NK';
export const NEKA_SITE_ENTRY_FORM_CODE = 'MD1EX-FQP02/15-01-02-NK';
export const NEKA_OPI_MINUTES_FORM_CODE = 'MD1EX-FQP02/06-03-NK';
export const NEKA_MER_FORM_CODE = 'MD1EX-FQP02/12-04-NK';

export const NEKA_HEADER_PROJECT_TITLE = 'پروژه نیروگاه سیکل ترکیبی نکا';
export const NEKA_SITE_ENTRY_HEADER_TITLE = 'طرح توسعه نیروگاه سیکل ترکیبی نکا';

export const NEKA_OPI_INVITATION_COPY_TEXT = 'رونوشت : تأمین تجهیزات، تامین کننده، مشاور، کارفرما';
export const NEKA_SITE_ENTRY_COPY_TEXT =
  'رونوشت : ۱- درخواست کننده / پیمانکار   ۲- تامین تجهیزات توسعه یک   ۳- نظارت   ۴- کارفرما';
export const NEKA_SITE_ENTRY_QA_NOTICE =
  'توجه : این فرم تحت کنترل واحد QA می‌باشد و هرگونه تغییر در آن غیر مجاز بوده و منوط به اخذ مجوز از واحد QA می‌باشد.';
export const NEKA_OPI_MINUTES_COPY_TEXT = 'رونوشت: تأمین تجهیزات، فروشنده، دستگاه نظارت، کارفرما';
export const NEKA_MER_COPY_TEXT =
  'رونوشت: معاونت تامین تجهیزات، واحد تامین تجهیزات کارگاه، فروشنده، دستگاه نظارت، کارفرما';

/**
 * Returns true ONLY for the built-in Neka project (`neka-md1`).
 * Never matches any other project or employer so Neka's 6 forms remain 100% isolated.
 */
export function isNekaProject(
  project?: Pick<ProjectInfo, 'id' | 'employerId'> | null,
): boolean {
  if (!project) return false;
  return String(project.id || '').trim().toLowerCase() === NEKA_PROJECT_ID;
}

/**
 * Detects whether a Detailed Equipment row's "شرح کلی" (`generalDescription`) represents a Cable
 * (`Cable` or `کابل`), while strictly excluding cable accessories like Cable Tray, Cable Gland,
 * Cable Lug, سینی کابل, گلند, کابلشو, etc.
 */
export function isCableGeneralDescription(rawValue?: string | null): boolean {
  const normalized = String(rawValue || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!normalized) return false;

  // Exclude cable accessories
  if (
    /\b(tray|gland|lug|tie|clip|clamp|cleat|marker|conduit|duct|ladder|reel|drum|terminator|joint|kit)\b/i.test(
      normalized,
    ) ||
    /(سینی|گلند|کابلشو|بست|لوله|داکت|نردبان|قرقره|مفصل|سرکابل)/.test(normalized)
  ) {
    return false;
  }

  if (normalized === 'cable' || normalized === 'cables' || normalized === 'کابل') {
    return true;
  }

  // Match compound cable categories like "Fiber Optic Cable", "Power Cable", "کابل قدرت", "کابل کنترل"
  if (/(^|\s)cables?$/i.test(normalized)) {
    return true;
  }
  if (/^کابل(\s|$)/.test(normalized) || /(\s|^)کابل$/.test(normalized)) {
    return true;
  }

  return false;
}

/**
 * Builds a dual-logo (`split_dual_logo`) sheet design exclusively for Neka project forms.
 * Primary logo (right side in RTL): MD1 official logo.
 * Secondary logo (left of center in RTL): Neka Power Plant logo (or custom project logo if configured).
 */
export function buildNekaDualLogoDesign(
  baseDesign: ResolvedBuiltInFormDesign,
  activeProject: Pick<ProjectInfo, 'employerConfig'> | null | undefined,
  overrides: {
    companyTitle: string;
    titleFa?: string;
    titleEn?: string;
    docCode: string;
    footerCopyText?: string;
  },
): ResolvedBuiltInFormDesign {
  const customProjectLogo = activeProject?.employerConfig?.logoDataUrl?.trim();
  return {
    ...baseDesign,
    headerLayout: 'split_dual_logo',
    primaryLogo: {
      id: 'neka-md1-primary',
      label: 'MAPNA MD1',
      dataUrl: NEKA_MD1_LOGO_URL,
      isDefault: true,
    },
    secondaryLogo: {
      id: 'neka-powerplant-secondary',
      label: 'Neka Combined Cycle Power Plant',
      dataUrl: customProjectLogo || NEKA_POWERPLANT_LOGO_URL,
    },
    companyTitle: overrides.companyTitle,
    ...(overrides.titleFa !== undefined ? { titleFa: overrides.titleFa } : {}),
    ...(overrides.titleEn !== undefined ? { titleEn: overrides.titleEn } : {}),
    docCode: overrides.docCode,
    ...(overrides.footerCopyText !== undefined ? { footerCopyText: overrides.footerCopyText } : {}),
  };
}
