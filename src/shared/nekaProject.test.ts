import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  NEKA_CONTRACT_REF,
  NEKA_DEFAULT_PROJECT,
  NEKA_EMPLOYER_ID,
  NEKA_GCV_FORM_CODE,
  NEKA_MER_FORM_CODE,
  NEKA_OPI_INVITATION_FORM_CODE,
  NEKA_OPI_MINUTES_FORM_CODE,
  NEKA_PLANT_ABBREVIATION,
  NEKA_PROJECT_CODE,
  NEKA_PROJECT_ID,
  NEKA_PROJECT_NAME,
  NEKA_SITE_ENTRY_FORM_CODE,
  NEKA_STORAGE_LABEL_FORM_CODE,
  buildNekaDualLogoDesign,
  isCableGeneralDescription,
  isNekaProject,
} from './nekaProject.ts';
import { buildMd1StorageLabelData, formatStorageLabelQuantity } from './storageLabel.ts';
import { buildSiteEntryHeaderAutoFill } from './siteEntryMinutes.ts';
import { resolveBuiltInFormDesign, resolveEmployerProfile } from './employers.ts';
import type { GeneralEntry } from './types.ts';

describe('Neka built-in project definition & strict isolation', () => {
  it('defines the exact default Neka project fields under mapna-md1', () => {
    assert.equal(NEKA_DEFAULT_PROJECT.id, NEKA_PROJECT_ID);
    assert.equal(NEKA_DEFAULT_PROJECT.name, NEKA_PROJECT_NAME);
    assert.equal(NEKA_DEFAULT_PROJECT.name, 'نکا');
    assert.equal(NEKA_DEFAULT_PROJECT.contractRef, NEKA_CONTRACT_REF);
    assert.equal(NEKA_DEFAULT_PROJECT.contractRef, '1401-430-1-027');
    assert.equal(NEKA_DEFAULT_PROJECT.plantAbbreviation, NEKA_PLANT_ABBREVIATION);
    assert.equal(NEKA_DEFAULT_PROJECT.plantAbbreviation, 'NK');
    assert.equal(NEKA_DEFAULT_PROJECT.usePlantAbbreviationInDocs, true);
    assert.equal(NEKA_DEFAULT_PROJECT.plantAbbreviationPosition, 'prefix');
    assert.equal(NEKA_DEFAULT_PROJECT.code, NEKA_PROJECT_CODE);
    assert.equal(NEKA_DEFAULT_PROJECT.employerId, NEKA_EMPLOYER_ID);
    assert.equal(NEKA_DEFAULT_PROJECT.isDefault, true);
  });

  it('strictly isolates Neka forms exclusively to project id neka-md1', () => {
    assert.equal(isNekaProject(NEKA_DEFAULT_PROJECT), true);
    assert.equal(isNekaProject({ id: 'neka-md1', employerId: 'mapna-md1' }), true);
    assert.equal(isNekaProject({ id: 'default', employerId: 'mapna-md1' }), false);
    assert.equal(isNekaProject({ id: 'default-md2', employerId: 'mapna-md2' }), false);
    assert.equal(isNekaProject({ id: 'default-md3', employerId: 'mapna-md3' }), false);
    assert.equal(isNekaProject({ id: 'custom-neka-clone', employerId: 'mapna-md1' }), false);
    assert.equal(isNekaProject(null), false);
    assert.equal(isNekaProject(undefined), false);
  });

  it('exposes the exact 6 official Neka form codes and builds dual-logo header design', () => {
    assert.equal(NEKA_STORAGE_LABEL_FORM_CODE, 'MD1EX-FQP02/16-01');
    assert.equal(NEKA_OPI_INVITATION_FORM_CODE, 'MD1EX-FQP02/02-03-NK');
    assert.equal(NEKA_GCV_FORM_CODE, 'MD1EX-FQP02/11-04-NK');
    assert.equal(NEKA_SITE_ENTRY_FORM_CODE, 'MD1EX-FQP02/15-01-02-NK');
    assert.equal(NEKA_OPI_MINUTES_FORM_CODE, 'MD1EX-FQP02/06-03-NK');
    assert.equal(NEKA_MER_FORM_CODE, 'MD1EX-FQP02/12-04-NK');

    const employer = resolveEmployerProfile(NEKA_DEFAULT_PROJECT);
    const base = resolveBuiltInFormDesign(employer, 'opi');
    const dual = buildNekaDualLogoDesign(base, NEKA_DEFAULT_PROJECT, {
      companyTitle: 'پروژه نیروگاه سیکل ترکیبی نکا',
      docCode: NEKA_OPI_INVITATION_FORM_CODE,
    });
    assert.equal(dual.headerLayout, 'split_dual_logo');
    assert.equal(dual.docCode, 'MD1EX-FQP02/02-03-NK');
    assert.ok(dual.primaryLogo?.dataUrl.includes('aistudio'));
    assert.ok(dual.secondaryLogo?.dataUrl.includes('neka-powerplant-logo.svg'));
  });
});

describe('isCableGeneralDescription detection', () => {
  it('matches Cable and کابل variants accurately', () => {
    assert.equal(isCableGeneralDescription('Cable'), true);
    assert.equal(isCableGeneralDescription('cable'), true);
    assert.equal(isCableGeneralDescription('Cables'), true);
    assert.equal(isCableGeneralDescription('کابل'), true);
    assert.equal(isCableGeneralDescription('كابل'), true); // Arabic kaf normalized
    assert.equal(isCableGeneralDescription('Power Cable'), true);
    assert.equal(isCableGeneralDescription('Fiber Optic Cable'), true);
    assert.equal(isCableGeneralDescription('کابل قدرت'), true);
    assert.equal(isCableGeneralDescription('کابل کنترل'), true);
  });

  it('rejects cable accessories and non-cable items', () => {
    assert.equal(isCableGeneralDescription('Cable Tray'), false);
    assert.equal(isCableGeneralDescription('Cable Gland'), false);
    assert.equal(isCableGeneralDescription('Cable Lug'), false);
    assert.equal(isCableGeneralDescription('سینی کابل'), false);
    assert.equal(isCableGeneralDescription('گلند کابل'), false);
    assert.equal(isCableGeneralDescription('کابلشو'), false);
    assert.equal(isCableGeneralDescription('Valve'), false);
    assert.equal(isCableGeneralDescription('Pipe'), false);
    assert.equal(isCableGeneralDescription(''), false);
    assert.equal(isCableGeneralDescription(null), false);
  });
});

describe('Neka Storage Label & Site Entry helpers', () => {
  it('formats Storage Label Quantity as "<actualQty> <countingUnit>" and populates cableStart/cableEnd', () => {
    assert.equal(formatStorageLabelQuantity(120, 'M'), '120 M');
    assert.equal(formatStorageLabelQuantity(15, 'PCS'), '15 PCS');
    assert.equal(formatStorageLabelQuantity(0, 'M'), '0 M');
    assert.equal(formatStorageLabelQuantity(undefined, 'M'), '');

    const label = buildMd1StorageLabelData(
      {
        id: 'det-cable-1',
        itemCode: 'CBL-101',
        description: 'XLPE Power Cable 3x95mm2',
        system: 'ELECTRICAL',
        subSystem: '',
        shipmentNo: 'PL-NK-01',
        packageNo: 'PKG-01',
        itemNo: '3',
        storageLocation: 'W1-01',
        supplier: 'Abhar Cable',
        notes: '',
        actualQty: 450,
        countingUnit: 'M',
        cableStartNumber: '100',
        cableEndNumber: '550',
      },
      'نکا',
    );
    assert.equal(label.quantity, '450 M');
    assert.equal(label.cableStart, '100');
    assert.equal(label.cableEnd, '550');
    assert.equal(label.tagNo, 'CBL-101');
    assert.equal(label.project, 'نکا');
  });

  it('auto-fills securityPermitNo from General Entry employerEntryMinutesNo', () => {
    const generalRows = [
      {
        id: 'gen-1',
        packingListNo: 'PL-NK-01',
        supplier: 'MAPNA',
        arrivalDate: '2026-06-14',
        employerEntryMinutesNo: 'SEC-9941',
        billOfLadingNo: 'WB-100',
        vehicleNo: '12 الف 345 ایران 62',
        createdAt: '2026-06-14T00:00:00.000Z',
      },
    ] as unknown as GeneralEntry[];

    const autoFill = buildSiteEntryHeaderAutoFill(generalRows, NEKA_DEFAULT_PROJECT);
    assert.equal(autoFill.securityPermitNo, 'SEC-9941');
    assert.equal(autoFill.contractNo, '1401-430-1-027');
  });
});
