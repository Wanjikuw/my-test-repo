import type { AnalyzeResponse } from '@allergy-checker/shared';

/**
 * Which profile a result was worked out for. The skin type is read from the answer rather
 * than the form, so it cannot disagree with the verdict. A missing skin type is said plainly,
 * because without it skin-specific warnings are not given.
 */
export function checkedFor(profile: AnalyzeResponse['profile'], allergyCount: number): string {
  const skin = profile.skinType
    ? `${profile.skinType} skin`
    : 'no skin type (set one above to get skin-specific warnings)';
  const allergies =
    allergyCount === 0
      ? 'no declared allergies'
      : `${allergyCount} declared ${allergyCount === 1 ? 'allergy' : 'allergies'}`;
  return `Checked for ${skin}, with ${allergies}.`;
}
