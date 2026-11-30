import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISPOSABLE_AND_FAKE_EMAIL_DOMAINS,
  EMAIL_DOMAIN_TYPO_SUGGESTIONS,
  isDisposableOrFakeDomain,
  isPreferredCorporateDomain,
  MAPNA_CORPORATE_BADGE_FA,
  normalizeEmailInput,
  REGISTRATION_EMAIL_HELPER_FA,
  validateEmailAddress,
} from './emailValidation.ts';
import { verifyEmailDomainMx } from '../server/emailService.ts';

test('normalizeEmailInput trims whitespace, converts to lowercase, and normalizes Persian/Arabic digits', () => {
  assert.equal(normalizeEmailInput('  Ali.Rezaei۱۲۳@MAPNAGROUP.COM  '), 'ali.rezaei123@mapnagroup.com');
  assert.equal(normalizeEmailInput('  USER٤٥@Gmail.Com\n'), 'user45@gmail.com');
  assert.equal(normalizeEmailInput(''), '');
  assert.equal(normalizeEmailInput(null), '');
});

test('validateEmailAddress marks @mapnagroup.com and subdomains as preferred corporate emails', () => {
  const root = validateEmailAddress('  Engineer.One@MAPNAGROUP.com  ');
  assert.equal(root.valid, true);
  assert.equal(root.normalized, 'engineer.one@mapnagroup.com');
  assert.equal(root.isPreferredCorporate, true);
  assert.equal(root.category, 'corporate_preferred');
  assert.equal(isPreferredCorporateDomain('mapnagroup.com'), true);

  const sub = validateEmailAddress('s.karimi@md1.mapnagroup.com');
  assert.equal(sub.valid, true);
  assert.equal(sub.isPreferredCorporate, true);
  assert.equal(sub.category, 'corporate_preferred');
  assert.equal(isPreferredCorporateDomain('md1.mapnagroup.com'), true);

  // Lookalike domain must NOT be treated as preferred corporate
  const lookalike = validateEmailAddress('user@notmapnagroup.com');
  assert.equal(lookalike.valid, true);
  assert.equal(lookalike.isPreferredCorporate, false);
  assert.equal(lookalike.category, 'organizational');
});

test('validateEmailAddress accepts valid personal and organizational email domains', () => {
  const validAddresses = [
    'warehouse.lead@gmail.com',
    'ops.team@outlook.com',
    'inspector@hotmail.com',
    'qa_engineer@yahoo.com',
    'procurement@icloud.com',
    'security@proton.me',
    'support@zoho.com',
    'admin@samaanapp.ir',
    'info@niroo-contractor.co.ir',
  ];

  for (const addr of validAddresses) {
    const res = validateEmailAddress(addr);
    assert.equal(res.valid, true, `Expected ${addr} to be valid, got: ${res.errorEn}`);
    assert.equal(res.isPreferredCorporate, false);
  }
});

test('validateEmailAddress blocks disposable, temporary, fake, placeholder domains and their subdomains', () => {
  const blockedAddresses = [
    'test@mailinator.com',
    'user@sub.mailinator.com',
    'user@guerrillamail.com',
    'user@tempmail.com',
    'user@temp-mail.org',
    'user@10minutemail.com',
    'user@yopmail.com',
    'user@trashmail.com',
    'user@sharklasers.com',
    'user@getnada.com',
    'user@dispostable.com',
    'user@maildrop.cc',
    'user@fakeinbox.com',
    'user@example.com',
    'user@example.org',
    'user@test.com',
    'user@invalid.com',
    'admin@localhost',
    'fake@foo.yopmail.com',
  ];

  assert.ok(DISPOSABLE_AND_FAKE_EMAIL_DOMAINS.size >= 100);
  for (const addr of blockedAddresses) {
    const res = validateEmailAddress(addr);
    assert.equal(res.valid, false, `Expected ${addr} to be blocked`);
    assert.equal(res.code, 'DISPOSABLE_DOMAIN', `Expected DISPOSABLE_DOMAIN for ${addr}, got ${res.code}`);
    assert.ok(res.errorFa && res.errorFa.length > 10);
  }

  assert.equal(isDisposableOrFakeDomain('nested.sub.trashmail.com'), true);
  assert.equal(isDisposableOrFakeDomain('mapnagroup.com'), false);
});

test('validateEmailAddress detects common domain typos and returns clear Persian & English suggestions', () => {
  const typoCases: Array<[string, string]> = [
    ['ali@gmial.com', 'ali@gmail.com'],
    ['ali@gmal.com', 'ali@gmail.com'],
    ['sara@yaho.com', 'sara@yahoo.com'],
    ['reza@outlok.com', 'reza@outlook.com'],
    ['mina@hotmial.com', 'mina@hotmail.com'],
    ['omid@mapnagrup.com', 'omid@mapnagroup.com'],
    ['omid@mapnagroup.ir', 'omid@mapnagroup.com'],
  ];

  assert.ok(Object.keys(EMAIL_DOMAIN_TYPO_SUGGESTIONS).length >= 25);
  for (const [input, expectedSuggestion] of typoCases) {
    const res = validateEmailAddress(input);
    assert.equal(res.valid, false, `Expected typo ${input} to be rejected`);
    assert.equal(res.code, 'DOMAIN_TYPO');
    assert.equal(res.suggestedEmail, expectedSuggestion);
    assert.ok(res.errorFa?.includes(expectedSuggestion));
  }
});

test('validateEmailAddress rejects invalid email syntax cleanly', () => {
  const invalidAddresses = [
    '',
    '   ',
    'not-an-email',
    'two@@gmail.com',
    'has space@gmail.com',
    '.leadingdot@gmail.com',
    'trailingdot.@gmail.com',
    'double..dot@gmail.com',
    'user@nodot',
    'user@domain.c',
    'user@-badlabel.com',
    'user@badlabel-.com',
    'user@bad..domain.com',
    'user@domain.123',
  ];

  for (const addr of invalidAddresses) {
    const res = validateEmailAddress(addr);
    assert.equal(res.valid, false, `Expected "${addr}" to fail syntax check`);
    assert.ok(res.code === 'EMPTY' || res.code === 'INVALID_SYNTAX');
  }
});

test('Exported Persian helper and MAPNA corporate badge copy match requirements', () => {
  assert.ok(REGISTRATION_EMAIL_HELPER_FA.includes('@mapnagroup.com'));
  assert.ok(MAPNA_CORPORATE_BADGE_FA.includes('مپنا'));
});

test('verifyEmailDomainMx skips well-known/MAPNA domains, rejects ENOTFOUND, and fails open on timeout/network errors', async () => {
  // 1. Preferred corporate and well-known domains skip live DNS lookup
  let called = false;
  const mapnaRes = await verifyEmailDomainMx('engineer@mapnagroup.com', {
    resolver: async () => {
      called = true;
      return [];
    },
  });
  assert.equal(mapnaRes.ok, true);
  assert.equal(mapnaRes.skippedReason, 'well_known');
  assert.equal(called, false);

  const gmailRes = await verifyEmailDomainMx('user@gmail.com', {
    resolver: async () => {
      called = true;
      return [];
    },
  });
  assert.equal(gmailRes.ok, true);
  assert.equal(gmailRes.skippedReason, 'well_known');
  assert.equal(called, false);

  // 2. Custom organizational domain with valid MX passes
  const validOrgRes = await verifyEmailDomainMx('ops@contractor-power.ir', {
    resolver: async () => [{ exchange: 'mail.contractor-power.ir', priority: 10 }],
  });
  assert.equal(validOrgRes.ok, true);
  assert.equal(validOrgRes.checked, true);

  // 3. Definitive ENOTFOUND rejects cleanly with Persian error
  const notFoundRes = await verifyEmailDomainMx('ops@nonexistent-domain-xyz99.ir', {
    resolver: async () => {
      const err = new Error('queryMx ENOTFOUND') as NodeJS.ErrnoException;
      err.code = 'ENOTFOUND';
      throw err;
    },
  });
  assert.equal(notFoundRes.ok, false);
  assert.equal(notFoundRes.checked, true);
  assert.ok(notFoundRes.errorFa?.includes('nonexistent-domain-xyz99.ir'));

  // 4. Empty MX list rejects cleanly
  const emptyMxRes = await verifyEmailDomainMx('ops@nomx-domain.ir', {
    resolver: async () => [],
  });
  assert.equal(emptyMxRes.ok, false);
  assert.equal(emptyMxRes.checked, true);

  // 5. DNS timeout / offline environment fails open gracefully without blocking valid registration
  const timeoutRes = await verifyEmailDomainMx('ops@slow-corp.ir', {
    timeoutMs: 30,
    resolver: () => new Promise(() => {}),
  });
  assert.equal(timeoutRes.ok, true);
  assert.equal(timeoutRes.skippedReason, 'timeout_or_network');
});
