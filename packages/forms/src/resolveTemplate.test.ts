import { describe, expect, it } from 'vitest';
import { type FormTemplateRecord, resolveTemplate } from './resolveTemplate.js';

describe('3-layer QA template resolver', () => {
  const templates: FormTemplateRecord[] = [
    {
      id: 'tpl-global-1',
      form_type: 'arrival_notice',
      scope: 'global',
      scope_id: null,
      version: 1,
      printed_code: 'GLOBAL-AN',
      effective_from: '2026-01-01T00:00:00Z',
      status: 'active',
    },
    {
      id: 'tpl-md1-1',
      form_type: 'arrival_notice',
      scope: 'organization',
      scope_id: 'org-md1',
      version: 1,
      printed_code: 'FQP02/15-01',
      effective_from: '2026-01-01T00:00:00Z',
      status: 'active',
    },
    {
      id: 'tpl-nk-2',
      form_type: 'arrival_notice',
      scope: 'project',
      scope_id: 'proj-nk',
      version: 2,
      printed_code: 'FQP02/15-01-02-NK',
      effective_from: '2026-06-01T00:00:00Z',
      status: 'active',
    },
    {
      id: 'tpl-nk-3-draft',
      form_type: 'arrival_notice',
      scope: 'project',
      scope_id: 'proj-nk',
      version: 3,
      printed_code: 'FQP02/15-01-03-NK',
      effective_from: '2026-06-01T00:00:00Z',
      status: 'draft',
    },
  ];

  it('resolves Project → Organization → Global and ignores drafts/future versions', () => {
    const nk = resolveTemplate(templates, {
      formType: 'arrival_notice',
      projectId: 'proj-nk',
      organizationId: 'org-md1',
      at: '2026-12-08T00:00:00Z',
    });
    expect(nk?.id).toBe('tpl-nk-2');

    const otherPlant = resolveTemplate(templates, {
      formType: 'arrival_notice',
      projectId: 'proj-other',
      organizationId: 'org-md1',
      at: '2026-12-08T00:00:00Z',
    });
    expect(otherPlant?.id).toBe('tpl-md1-1');

    const otherOrg = resolveTemplate(templates, {
      formType: 'arrival_notice',
      projectId: 'proj-other',
      organizationId: 'org-external',
      at: '2026-12-08T00:00:00Z',
    });
    expect(otherOrg?.id).toBe('tpl-global-1');
  });
});
