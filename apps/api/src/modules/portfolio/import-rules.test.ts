import { describe, expect, it } from 'vitest';
import { consentStage, importPublishBlock, photoOffered, type LatestConsent } from './import-rules';

const JOB = '11111111-1111-4111-8111-111111111111';
const OTHER_JOB = '22222222-2222-4222-8222-222222222222';
const SHA = 'a'.repeat(64);
const granted: LatestConsent = { status: 'granted', projectId: JOB, contentSha256: SHA };

describe('importPublishBlock (HZ-04 FR-3)', () => {
  it('leaves a hand-made project to the rights rule', () => {
    expect(importPublishBlock(null, null, SHA)).toBeNull();
  });

  it('needs an ask for an imported project', () => {
    expect(importPublishBlock(JOB, null, SHA)).toBe('portfolio_consent_required');
  });

  it('never takes an agreement about another job', () => {
    expect(importPublishBlock(JOB, { ...granted, projectId: OTHER_JOB }, SHA)).toBe(
      'portfolio_consent_required',
    );
    expect(importPublishBlock(JOB, { ...granted, projectId: null }, SHA)).toBe(
      'portfolio_consent_required',
    );
  });

  it('waits, refuses after a decline or a withdrawal', () => {
    expect(importPublishBlock(JOB, { ...granted, status: 'pending' }, SHA)).toBe(
      'portfolio_consent_pending',
    );
    expect(importPublishBlock(JOB, { ...granted, status: 'declined' }, SHA)).toBe(
      'portfolio_consent_declined',
    );
    expect(importPublishBlock(JOB, { ...granted, status: 'revoked' }, SHA)).toBe(
      'portfolio_consent_revoked',
    );
  });

  it('is stale once the words or photos changed', () => {
    expect(importPublishBlock(JOB, granted, 'b'.repeat(64))).toBe('portfolio_consent_changed');
  });

  it('publishes with a current agreement for this job', () => {
    expect(importPublishBlock(JOB, granted, SHA)).toBeNull();
  });
});

describe('consentStage', () => {
  it('names every stage', () => {
    expect(consentStage(null, null, SHA)).toBe('not_needed');
    expect(consentStage(JOB, null, SHA)).toBe('not_asked');
    expect(consentStage(JOB, { ...granted, status: 'pending' }, SHA)).toBe('waiting');
    expect(consentStage(JOB, granted, SHA)).toBe('ready');
    expect(consentStage(JOB, granted, 'c'.repeat(64))).toBe('stale');
    expect(consentStage(JOB, { ...granted, status: 'declined' }, SHA)).toBe('declined');
    expect(consentStage(JOB, { ...granted, status: 'revoked' }, SHA)).toBe('withdrawn');
  });
  it('offers to ask again 30 days after a no, while publishing stays blocked', () => {
    const now = new Date('2026-12-31T00:00:00.000Z');
    const no = (days: number) => ({
      ...granted,
      status: 'declined' as const,
      declinedAt: new Date(now.getTime() - days * 86_400_000),
    });
    expect(consentStage(JOB, no(29), SHA, now)).toBe('declined');
    expect(consentStage(JOB, no(30), SHA, now)).toBe('not_asked');
    expect(importPublishBlock(JOB, no(30), SHA)).toBe('portfolio_consent_declined');
  });
});

describe('photoOffered (FR-8)', () => {
  const ok = {
    purpose: 'project_evidence',
    scanStatus: 'clean',
    moderationStatus: 'not_applicable',
    deleted: false,
    hasOriginal: true,
    declaredAi: false,
  };
  it('offers a ready job photo', () => {
    expect(photoOffered(ok)).toBe(true);
  });
  it('never offers an AI picture, another purpose, or a photo not ready', () => {
    expect(photoOffered({ ...ok, declaredAi: true })).toBe(false);
    expect(photoOffered({ ...ok, purpose: 'ai_output' })).toBe(false);
    expect(photoOffered({ ...ok, scanStatus: 'pending' })).toBe(false);
    expect(photoOffered({ ...ok, moderationStatus: 'removed' })).toBe(false);
    expect(photoOffered({ ...ok, deleted: true })).toBe(false);
    expect(photoOffered({ ...ok, hasOriginal: false })).toBe(false);
  });
});
