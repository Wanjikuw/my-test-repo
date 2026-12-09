/**
 * The cosmetic allergens people most often react to, offered as a list to pick from. Each
 * `name` is the ingredient name sent to the API, so a pick is matched on a label exactly as a
 * typed name would be; `label` is what the person reads.
 *
 * Drawn from the EU's declarable fragrance allergens (Regulation 2023/1545), the preservatives
 * most often behind contact allergy, and the other common culprits on patch-test series.
 */
export interface CommonAllergen {
  name: string;
  label: string;
}

export const COMMON_ALLERGENS: readonly CommonAllergen[] = [
  { name: 'Parfum', label: 'Fragrance or perfume' },
  { name: 'Linalool', label: 'Linalool (a fragrance)' },
  { name: 'Limonene', label: 'Limonene (citrus scent)' },
  { name: 'Geraniol', label: 'Geraniol (rose scent)' },
  { name: 'Citronellol', label: 'Citronellol (rose scent)' },
  { name: 'Eugenol', label: 'Eugenol (clove scent)' },
  { name: 'Isoeugenol', label: 'Isoeugenol (clove scent)' },
  { name: 'Cinnamal', label: 'Cinnamal (cinnamon scent)' },
  { name: 'Coumarin', label: 'Coumarin (vanilla-like scent)' },
  { name: 'Hydroxycitronellal', label: 'Hydroxycitronellal (a fragrance)' },
  { name: 'Evernia Prunastri Extract', label: 'Oakmoss' },
  { name: 'Myroxylon Pereirae Oil/Extract', label: 'Balsam of Peru' },
  { name: 'Methylisothiazolinone', label: 'Methylisothiazolinone (MI, a preservative)' },
  {
    name: 'Methylchloroisothiazolinone',
    label: 'Methylchloroisothiazolinone (MCI, a preservative)',
  },
  { name: 'Formaldehyde', label: 'Formaldehyde (a preservative)' },
  { name: 'Benzyl Alcohol', label: 'Benzyl alcohol (a preservative)' },
  { name: 'Lanolin', label: 'Lanolin (wool fat)' },
  { name: 'Propylene Glycol', label: 'Propylene glycol' },
  { name: 'Cocamidopropyl Betaine', label: 'Cocamidopropyl betaine (in foaming cleansers)' },
  { name: 'p-Phenylenediamine', label: 'PPD (in hair dye)' },
];

const COMMON_NAMES = new Set(COMMON_ALLERGENS.map((a) => a.name.toLowerCase()));

/** A declared allergy the person typed themselves, rather than picked from the list. */
export function isCustomAllergy(name: string): boolean {
  return !COMMON_NAMES.has(name.toLowerCase());
}
