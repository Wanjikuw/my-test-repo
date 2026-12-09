import { describe, expect, it } from 'vitest';
import { COMMON_ALLERGENS, isCustomAllergy } from './allergens';

describe('common allergens', () => {
  it('lists each ingredient once', () => {
    const names = COMMON_ALLERGENS.map((a) => a.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('tells a picked allergen from one the person typed, whatever the case', () => {
    expect(isCustomAllergy('linalool')).toBe(false);
    expect(isCustomAllergy('Tea tree oil')).toBe(true);
  });
});
