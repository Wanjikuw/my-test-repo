import type { AnalyzeResponse } from '@allergy-checker/shared';
import { describe, expect, it } from 'vitest';
import { checkedFor } from './checked-for';

const profile = (skinType: AnalyzeResponse['profile']['skinType']): AnalyzeResponse['profile'] => ({
  skinType,
  sunExposure: null,
  unresolvedAllergies: [],
});

describe('checkedFor', () => {
  it('names the skin type and how many allergies the result was worked out for', () => {
    expect(checkedFor(profile('oily'), 0)).toBe(
      'Checked for oily skin, with no declared allergies.',
    );
    expect(checkedFor(profile('dry'), 1)).toBe('Checked for dry skin, with 1 declared allergy.');
    expect(checkedFor(profile('sensitive'), 3)).toBe(
      'Checked for sensitive skin, with 3 declared allergies.',
    );
  });

  it('says plainly when no skin type was given', () => {
    expect(checkedFor(profile(null), 0)).toMatch(/no skin type .* skin-specific warnings/);
  });
});
