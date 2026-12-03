import type { QuizResult } from '@allergy-checker/shared';
import { describe, expect, it } from 'vitest';
import { combineSkinEvidence, issuesToApply } from './skin-analysis';
import type { SkinHint } from './skin-hint';

function quiz(overrides: Partial<QuizResult> = {}): QuizResult {
  return {
    skinType: 'oily',
    baseType: 'oily',
    issues: [],
    scores: { dry: 0, oily: 4, combination: 1, sensitive: 0, normal: 0 },
    confidence: 'clear',
    runnerUp: null,
    answered: 8,
    ...overrides,
  };
}

function photo(skinType: 'oily' | 'combination' | null, rednessSeen = false): SkinHint {
  return {
    status: 'ok',
    skinType,
    candidates: skinType ? [skinType] : ['normal', 'dry'],
    rednessSeen,
    summary: '',
    tZoneShine: 0,
    cheekShine: 0,
    cheekRedness: 0,
  };
}

describe('combineSkinEvidence', () => {
  it('keeps the answers when there is no photo', () => {
    expect(combineSkinEvidence(quiz(), null)).toMatchObject({ choices: ['oily'], photo: 'none' });
  });

  it('ignores a photo that could not be read', () => {
    const retake: SkinHint = { status: 'retake', reason: 'Too dark.' };
    expect(combineSkinEvidence(quiz(), retake)).toMatchObject({ choices: ['oily'], photo: 'none' });
  });

  it('says when the photo agrees', () => {
    expect(combineSkinEvidence(quiz(), photo('oily'))).toMatchObject({
      choices: ['oily'],
      photo: 'agrees',
    });
  });

  it('lets the photo settle a close call', () => {
    const close = quiz({ skinType: 'oily', confidence: 'close', runnerUp: 'combination' });
    expect(combineSkinEvidence(close, photo('combination'))).toMatchObject({
      choices: ['combination', 'oily'],
      photo: 'tips',
    });
  });

  it('never lets the photo override a clear answer, but offers its reading', () => {
    const dry = quiz({ skinType: 'dry', baseType: 'dry' });
    expect(combineSkinEvidence(dry, photo('oily'))).toMatchObject({
      choices: ['dry', 'oily'],
      photo: 'differs',
    });
  });

  it('keeps an oily answer when the photo shows no shine, and says so', () => {
    expect(combineSkinEvidence(quiz(), photo(null))).toMatchObject({
      choices: ['oily'],
      photo: 'differs',
    });
  });

  it('treats no shine as consistent with dry or normal answers', () => {
    const normal = quiz({ skinType: 'normal', baseType: 'normal' });
    expect(combineSkinEvidence(normal, photo(null))).toMatchObject({
      choices: ['normal'],
      photo: 'agrees',
    });
  });

  it('leaves sensitivity to the answers', () => {
    const sensitive = quiz({ skinType: 'sensitive', issues: ['stinging', 'rash'] });
    expect(combineSkinEvidence(sensitive, photo('oily'))).toMatchObject({
      choices: ['sensitive'],
      photo: 'not-applicable',
    });
  });

  it('uses the photo alone when the answers pointed nowhere, and never leaves nothing to choose', () => {
    const none = quiz({ skinType: null, baseType: null, confidence: 'none', answered: 0 });
    expect(combineSkinEvidence(none, photo('combination'))).toMatchObject({
      choices: ['combination'],
      photo: 'only',
    });
    expect(combineSkinEvidence(none, photo(null))).toMatchObject({
      choices: ['normal', 'dry'],
      photo: 'only',
    });
  });

  it('offers redness only when it was seen and not already reported', () => {
    expect(combineSkinEvidence(quiz(), photo('oily', true)).offerRedness).toBe(true);
    const reported = quiz({ issues: ['redness'] });
    expect(combineSkinEvidence(reported, photo('oily', true)).offerRedness).toBe(false);
  });
});

describe('issuesToApply', () => {
  it('adds redness only when chosen, in the canonical order', () => {
    const answered = quiz({ issues: ['rash'] });
    expect(issuesToApply(answered, false)).toEqual(['rash']);
    expect(issuesToApply(answered, true)).toEqual(['redness', 'rash']);
  });
});
