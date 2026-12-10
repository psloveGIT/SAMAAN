export type FormTemplateScope = 'project' | 'organization' | 'global';
export type FormTemplateStatus = 'draft' | 'active' | 'retired';

export interface FormTemplateRecord {
  id: string;
  form_type: string;
  scope: FormTemplateScope;
  scope_id: string | null;
  version: number;
  printed_code: string;
  effective_from: string;
  status: FormTemplateStatus;
}

export interface ResolveTemplateQuery {
  formType: string;
  projectId: string;
  organizationId: string;
  at?: string;
}

/**
 * 3-Layer QA Form Template Resolution (First Match Wins):
 * 1. Project override (e.g. NK) → 2. Organization template (e.g. MD1) → 3. Global default.
 * Only `active` templates with `effective_from <= at` qualify; highest `version` wins within a layer.
 */
export function resolveTemplate(
  templates: readonly FormTemplateRecord[],
  query: ResolveTemplateQuery,
): FormTemplateRecord | null {
  const effectiveAt = query.at ?? new Date().toISOString();

  const eligible = templates.filter(
    (tpl) =>
      tpl.form_type === query.formType &&
      tpl.status === 'active' &&
      tpl.effective_from <= effectiveAt,
  );

  const pickHighest = (items: readonly FormTemplateRecord[]): FormTemplateRecord | null => {
    let best: FormTemplateRecord | null = null;
    for (const item of items) {
      if (!best || item.version > best.version) {
        best = item;
      }
    }
    return best;
  };

  const projectMatch = pickHighest(
    eligible.filter((t) => t.scope === 'project' && t.scope_id === query.projectId),
  );
  if (projectMatch) return projectMatch;

  const orgMatch = pickHighest(
    eligible.filter((t) => t.scope === 'organization' && t.scope_id === query.organizationId),
  );
  if (orgMatch) return orgMatch;

  return pickHighest(eligible.filter((t) => t.scope === 'global'));
}
