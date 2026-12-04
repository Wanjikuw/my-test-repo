import { describe, it, expect } from 'vitest';
import {
  normaliseInciName,
  looseInciName,
  commonNameVariant,
  foldOcrDigitSlips,
  parseIngredientList,
  stripTrailingPercent,
  trimTrailingNoise,
} from './normalise';

describe('foldOcrDigitSlips', () => {
  it('repairs lookalike letters inside a number', () => {
    expect(foldOcrDigitSlips('peg 4o')).toBe('peg 40');
    expect(foldOcrDigitSlips('ci 7749l')).toBe('ci 77491');
    expect(foldOcrDigitSlips('polysorbate 2o')).toBe('polysorbate 20');
  });

  it('leaves words and chemical names that merely contain those letters', () => {
    expect(foldOcrDigitSlips('simmondsia chinensis seed oil')).toBe(
      'simmondsia chinensis seed oil',
    );
    expect(foldOcrDigitSlips('4-methylbenzylidene camphor')).toBe('4-methylbenzylidene camphor');
    expect(foldOcrDigitSlips('1,2-hexanediol')).toBe('1,2-hexanediol');
  });

  it('needs at least one real digit, so a lone word like oil is never changed', () => {
    expect(foldOcrDigitSlips('oil')).toBe('oil');
    expect(foldOcrDigitSlips('lil')).toBe('lil');
  });
});

describe('parseIngredientList', () => {
  it('splits an ordinary comma-separated label', () => {
    expect(parseIngredientList('Aqua, Glycerin, Squalane')).toEqual([
      'Aqua',
      'Glycerin',
      'Squalane',
    ]);
  });

  // The failure this guards is silent: the fragments simply never match anything.
  it('does not split a chemical name on its internal comma', () => {
    expect(parseIngredientList('Aqua, 1,2-Hexanediol, Glycerin')).toEqual([
      'Aqua',
      '1,2-Hexanediol',
      'Glycerin',
    ]);
    expect(parseIngredientList('2,6-Dihydroxy-4-methyl-benzaldehyde')).toEqual([
      '2,6-Dihydroxy-4-methyl-benzaldehyde',
    ]);
  });

  // A name may legitimately end in a digit. Colour indices are printed in runs, so
  // treating a digit on one side as reason enough to keep a comma merged every shade on
  // the label into a single unmatchable name.
  it('still splits when only one side of the comma is a digit', () => {
    expect(parseIngredientList('CI 77491, CI 77492, CI 77499')).toEqual([
      'CI 77491',
      'CI 77492',
      'CI 77499',
    ]);
    expect(parseIngredientList('Aqua, 1,2-Hexanediol, CI 77891')).toEqual([
      'Aqua',
      '1,2-Hexanediol',
      'CI 77891',
    ]);
  });

  // A Moroccan label on Open Beauty Facts used ` - ` throughout and parsed to one name.
  it('splits on a dash with space on both sides, and only there', () => {
    expect(parseIngredientList('ETHYLHEXYL STEARATE - ZEA MAYS STARCH – CERA ALBA')).toEqual([
      'ETHYLHEXYL STEARATE',
      'ZEA MAYS STARCH',
      'CERA ALBA',
    ]);
    expect(parseIngredientList('PEG-8, C12-15 Alkyl Benzoate')).toEqual([
      'PEG-8',
      'C12-15 Alkyl Benzoate',
    ]);
  });

  it('accepts newlines and semicolons as separators', () => {
    expect(parseIngredientList('Aqua\nGlycerin; Squalane')).toEqual([
      'Aqua',
      'Glycerin',
      'Squalane',
    ]);
  });

  it('drops empty segments and trailing punctuation', () => {
    expect(parseIngredientList('Aqua, , Glycerin.')).toEqual(['Aqua', 'Glycerin']);
  });

  it('strips organic markers printed next to a name', () => {
    expect(parseIngredientList('Aloe Barbadensis Leaf Juice*, Glycerin')).toEqual([
      'Aloe Barbadensis Leaf Juice',
      'Glycerin',
    ]);
  });

  it('handles the zero-width space a real retailer label carried', () => {
    expect(parseIngredientList('Caprylic/\u200bCapric Triglyceride')).toEqual([
      'Caprylic/Capric Triglyceride',
    ]);
  });

  it('returns nothing for an empty or whitespace-only label', () => {
    expect(parseIngredientList('')).toEqual([]);
    expect(parseIngredientList('   \n  ')).toEqual([]);
  });
});

describe('parseIngredientList — label furniture', () => {
  // Without this the first name reads `Ingredients: Aqua` and never matches.
  it('drops the heading and everything printed before it', () => {
    expect(parseIngredientList('Hydrating cream 50 ml. INGREDIENTS: Aqua, Glycerin')).toEqual([
      'Aqua',
      'Glycerin',
    ]);
  });

  it('reads a bilingual heading', () => {
    expect(parseIngredientList('Ingredients/Ingrédients: Aqua, Glycerin')).toEqual([
      'Aqua',
      'Glycerin',
    ]);
  });

  it('treats a later heading as the list repeated, not as a name', () => {
    expect(parseIngredientList('Ingredients: Aqua, Glycerin. Zutaten: Aqua')).toEqual([
      'Aqua',
      'Glycerin',
      'Aqua',
    ]);
  });

  it('drops a heading OCR printed without its colon, where it opens the text', () => {
    expect(parseIngredientList('Ingredients Aqua, Glycerin')).toEqual(['Aqua', 'Glycerin']);
  });

  it('unpacks a may-contain block into the shades it lists', () => {
    expect(parseIngredientList('Mica, Talc [+/- CI 77491, CI 77492, CI 77499]')).toEqual([
      'Mica',
      'Talc',
      'CI 77491',
      'CI 77492',
      'CI 77499',
    ]);
    expect(parseIngredientList('Talc, May contain: CI 77891, (+/-) CI 77007')).toEqual([
      'Talc',
      'CI 77891',
      'CI 77007',
    ]);
  });

  it('drops a concentration printed after a name', () => {
    expect(parseIngredientList('Niacinamide 10%, Zinc PCA (1%), Aqua')).toEqual([
      'Niacinamide',
      'Zinc PCA',
      'Aqua',
    ]);
  });

  it('splits on bullets and full-width commas as well', () => {
    expect(parseIngredientList('Aqua • Glycerin · Squalane，Tocopherol')).toEqual([
      'Aqua',
      'Glycerin',
      'Squalane',
      'Tocopherol',
    ]);
  });

  it('drops list bullets printed ahead of a name', () => {
    expect(parseIngredientList('- Aqua\n* Glycerin')).toEqual(['Aqua', 'Glycerin']);
  });

  it('keeps a chemical name whose hyphen opens a locant', () => {
    expect(parseIngredientList('Aqua, 1,2-Hexanediol')).toEqual(['Aqua', '1,2-Hexanediol']);
  });
});

describe('normaliseInciName', () => {
  it('is case- and whitespace-insensitive', () => {
    expect(normaliseInciName('  SODIUM   Lauryl Sulfate ')).toBe('sodium lauryl sulfate');
  });

  it('folds unicode dashes onto the plain hyphen INCI uses', () => {
    expect(normaliseInciName('C12\u201315 Alkyl Benzoate')).toBe('c12-15 alkyl benzoate');
  });

  it('removes invisible characters', () => {
    expect(normaliseInciName('Caprylic/\u200bCapric Triglyceride')).toBe(
      'caprylic/capric triglyceride',
    );
  });

  // Keeping parentheses is what stops two different chemicals collapsing onto one key.
  it('keeps parentheses, so it cannot merge distinct chemical names', () => {
    expect(
      normaliseInciName('3- and 4-(4-Hydroxy-4-methylpentyl) cyclohex-3-ene-1-carbaldehyde'),
    ).toContain('(4-hydroxy-4-methylpentyl)');
  });
});

describe('looseInciName', () => {
  it('removes the common-name insert from an INCI binomial', () => {
    expect(looseInciName('Simmondsia Chinensis (Jojoba) Seed Oil')).toBe(
      'simmondsia chinensis seed oil',
    );
    expect(looseInciName('Rosmarinus Officinalis (Rosemary) Leaf Extract')).toBe(
      'rosmarinus officinalis leaf extract',
    );
  });

  it('leaves a name without parentheses untouched', () => {
    expect(looseInciName('Squalane')).toBe('squalane');
  });

  it('collapses the gap the removed insert leaves behind', () => {
    expect(looseInciName('Aqua (Water)')).toBe('aqua');
  });

  // Seen on Open Beauty Facts: labels print the space where INCI has the hyphen.
  it('treats a space before a number as the hyphen INCI prints', () => {
    expect(looseInciName('Polyquaternium 7')).toBe(looseInciName('POLYQUATERNIUM-7'));
    expect(looseInciName('PEG 100 Stearate')).toBe(looseInciName('PEG-100 STEARATE'));
    expect(looseInciName('CI 77491')).toBe('ci-77491');
  });
});

describe('spelling canonicalisation', () => {
  it('folds British spellings onto the INCI glossary forms', () => {
    expect(normaliseInciName('Sodium Laureth Sulphate')).toBe('sodium laureth sulfate');
    expect(normaliseInciName('Aluminium Starch Octenylsuccinate')).toBe(
      'aluminum starch octenylsuccinate',
    );
    expect(normaliseInciName('Glycerine')).toBe('glycerin');
  });

  it('folds the same way from either direction, so the index and query agree', () => {
    expect(normaliseInciName('Sulphate')).toBe(normaliseInciName('Sulfate'));
  });

  it('folds the sulpho- compounds too, not only sulphate', () => {
    expect(normaliseInciName('Sodium Lauryl Sulphoacetate')).toBe('sodium lauryl sulfoacetate');
  });
});

describe('commonNameVariant', () => {
  it('swaps the binomial for the bracketed common name', () => {
    expect(commonNameVariant('Theobroma Cacao (Cocoa) Seed Butter')).toBe('cocoa seed butter');
    expect(commonNameVariant('Simmondsia Chinensis (Jojoba) Seed Oil')).toBe('jojoba seed oil');
  });

  it('handles an insert with nothing after it', () => {
    expect(commonNameVariant('Aqua (Water)')).toBe('water');
  });

  it('returns null when there is no parenthetical', () => {
    expect(commonNameVariant('Squalane')).toBeNull();
  });

  // Without this guard a chemical fragment becomes a nonsense key that fuzzy search
  // could later latch onto.
  it('refuses a parenthetical that is not a plain word', () => {
    expect(commonNameVariant('3- and 4-(4-Hydroxy-4-methylpentyl) cyclohex-3-ene')).toBeNull();
    expect(commonNameVariant('Something (C12-15) Else')).toBeNull();
  });

  it('refuses when there is more than one parenthetical', () => {
    expect(commonNameVariant('Aqua (Water) (Eau)')).toBeNull();
  });

  it('refuses when nothing precedes the insert', () => {
    expect(commonNameVariant('(Jojoba) Seed Oil')).toBeNull();
  });
});

describe('trimTrailingNoise', () => {
  it('drops asterisks, daggers, dots and whitespace from the end', () => {
    expect(trimTrailingNoise('Aqua*')).toBe('Aqua');
    expect(trimTrailingNoise('Aqua \u2020 ')).toBe('Aqua');
    expect(trimTrailingNoise('Aqua. .*')).toBe('Aqua');
  });

  it('leaves the same characters alone anywhere but the end', () => {
    expect(trimTrailingNoise('*Aqua')).toBe('*Aqua');
    expect(trimTrailingNoise('C12.5 Alkyl')).toBe('C12.5 Alkyl');
  });

  it('reduces a string of nothing else to nothing', () => {
    expect(trimTrailingNoise(' . * ')).toBe('');
    expect(trimTrailingNoise('')).toBe('');
  });
});

describe('stripTrailingPercent', () => {
  it.each([
    ['Niacinamide 10%', 'Niacinamide'],
    ['Niacinamide 10 %', 'Niacinamide'],
    ['Zinc PCA (1%)', 'Zinc PCA'],
    ['Aqua ( 95.5 % )', 'Aqua'],
    ['Parfum 0,5%', 'Parfum'],
  ])('drops the concentration from %j', (printed, name) => {
    expect(stripTrailingPercent(printed)).toBe(name);
  });

  it.each(['Glycerin', 'Sodium Hydroxide 10', '50% Aqua', 'Aqua (Water)', '%'])(
    'leaves %j alone',
    (printed) => {
      expect(stripTrailingPercent(printed)).toBe(printed);
    },
  );

  // A decimal point belongs to the number only when digits stand on both sides of it.
  it('takes a fraction only when digits precede its separator', () => {
    expect(stripTrailingPercent('12.5%')).toBe('');
    expect(stripTrailingPercent('x.5%')).toBe('x.');
  });
});
