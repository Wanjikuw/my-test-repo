/**
 * Plain-language definitions for skin and ingredient words, shown when someone hovers,
 * focuses or taps the word. The page must still make sense without them: a definition
 * explains a word, it never carries the verdict or anything needed to decide.
 *
 * Each entry lists the forms it is printed in. Matching is whole-word and case-insensitive,
 * and the longest form wins, so "fragrance allergen" is explained as one term rather than
 * as "allergen".
 */
export interface GlossaryEntry {
  id: string;
  forms: readonly string[];
  definition: string;
}

export const GLOSSARY: readonly GlossaryEntry[] = [
  {
    id: 'pores',
    forms: ['pores', 'pore'],
    definition:
      'Tiny openings in the skin where oil and sweat come out. Larger ones are easier to see, often on the nose.',
  },
  {
    id: 'flaking',
    forms: ['flake', 'flakes', 'flaking', 'flaky'],
    definition: 'Small, dry bits of skin that lift or peel off, often looking white or rough.',
  },
  {
    id: 'flush',
    forms: ['flush', 'flushes', 'flushing'],
    definition: 'When the skin turns red and warm for a while, for example from heat or a product.',
  },
  {
    id: 'rash',
    forms: ['rash', 'rashes'],
    definition: 'An area of red, itchy or bumpy skin, often caused by something it touched.',
  },
  {
    id: 'barrier',
    forms: ['skin barrier', 'barrier'],
    definition:
      'The outer layer of the skin. It holds water in and keeps irritants out. When it is weak, products sting more.',
  },
  {
    id: 'actives',
    forms: ['strong actives', 'actives'],
    definition:
      'Ingredients added to change the skin, such as acids, retinol or vitamin C. Strong ones can sting.',
  },
  {
    id: 'acids',
    forms: ['acids'],
    definition:
      'Ingredients such as glycolic or salicylic acid that loosen dead skin cells. They can sting sensitive skin.',
  },
  {
    id: 'irritant',
    forms: ['common irritant', 'documented irritant', 'irritants', 'irritant', 'irritation'],
    definition:
      'Something that can make skin red, itchy or sore in anyone who uses enough of it. It is not an allergy.',
  },
  {
    id: 'fragrance-allergen',
    forms: [
      'declarable fragrance allergens',
      'declarable fragrance allergen',
      'fragrance allergens',
      'fragrance allergen',
    ],
    definition:
      'A scent ingredient known to cause allergies. EU law says the label must name it when the product contains more than a very small amount.',
  },
  {
    id: 'allergen',
    forms: ['allergens', 'allergen', 'allergy', 'allergies', 'allergic'],
    definition:
      'An allergen is a substance that can cause an allergic reaction, such as a rash or swelling, in people whose body has become sensitive to it.',
  },
  {
    id: 'sensitiser',
    forms: [
      'preservative sensitisers',
      'preservative sensitiser',
      'preservative sensitizers',
      'preservative sensitizer',
      'sensitisers',
      'sensitiser',
      'sensitizers',
      'sensitizer',
    ],
    definition:
      'An ingredient that can, after repeated use, make the body allergic to it. Many are preservatives, which stop germs growing in the product.',
  },
  {
    id: 'preservative',
    forms: ['preservatives', 'preservative'],
    definition: 'An ingredient that stops germs and mould growing in the product.',
  },
  {
    id: 'comedogenic',
    forms: ['comedogenic'],
    definition: 'Likely to block pores, which can lead to blackheads or spots.',
  },
  {
    id: 'photosensitising',
    forms: ['photosensitising', 'photosensitizing', 'photosensitiser', 'photosensitizer'],
    definition:
      'Makes skin react more strongly to sunlight, so it burns or marks more easily. Use sunscreen.',
  },
  {
    id: 'patch-test',
    forms: ['patch-test', 'patch test', 'patch-testing', 'patch testing'],
    definition:
      'Trying a little of a new product on a small area, such as the inner arm, and waiting a day or two to see whether the skin reacts.',
  },
  {
    id: 'sebum',
    forms: ['sebum'],
    definition: 'The natural oil the skin makes. Too much looks shiny; too little feels dry.',
  },
  {
    id: 't-zone',
    forms: ['t-zone'],
    definition: 'The forehead, nose and chin. It often makes more oil than the cheeks.',
  },
  {
    id: 'emollient',
    forms: ['emollients', 'emollient'],
    definition: 'An ingredient that softens the skin and helps it hold on to water.',
  },
  {
    id: 'restricted',
    forms: ['restricted use', 'restricted'],
    definition:
      'Allowed in cosmetics only up to a set amount, or only in certain kinds of product.',
  },
  {
    id: 'prohibited',
    forms: ['prohibited'],
    definition: 'Banned from cosmetics sold in the European Union.',
  },
  {
    id: 'annex',
    forms: ['annex ii', 'annex iii', 'annex v', 'annex'],
    definition:
      'A list attached to the EU cosmetics law. Annex II lists banned ingredients, Annex III limited ones, Annex V allowed preservatives.',
  },
  {
    id: 'reference-data',
    forms: ['reference data'],
    definition:
      'The list of ingredients Angalia knows about and checks against, taken from EU sources.',
  },
  {
    id: 'inci',
    forms: ['inci'],
    definition:
      'The standard international name for a cosmetic ingredient, the one printed on labels.',
  },
  {
    id: 'leave-on',
    forms: ['leave-on'],
    definition: 'A product left on the skin, such as a cream or serum.',
  },
  {
    id: 'rinse-off',
    forms: ['rinse-off'],
    definition: 'A product washed off soon after use, such as a cleanser or shampoo.',
  },
];

export type GlossarySegment = string | { text: string; entry: GlossaryEntry };

const escape = (form: string) => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const BY_FORM = new Map<string, GlossaryEntry>();
for (const entry of GLOSSARY)
  for (const form of entry.forms) BY_FORM.set(form.toLowerCase(), entry);

/** Longest first, so a regex alternation prefers "fragrance allergen" over "allergen". */
const PATTERN = new RegExp(
  `(?<![\\w-])(${[...BY_FORM.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|')})(?![\\w-])`,
  'gi',
);

/**
 * Splits text into plain runs and glossary terms. Each term is marked once per text, at its
 * first appearance, so a paragraph that repeats a word is not underlined throughout.
 */
export function splitGlossaryTerms(text: string): GlossarySegment[] {
  const segments: GlossarySegment[] = [];
  const marked = new Set<string>();
  let last = 0;
  for (const match of text.matchAll(PATTERN)) {
    const entry = BY_FORM.get(match[0].toLowerCase());
    const at = match.index ?? 0;
    if (!entry || marked.has(entry.id)) continue;
    marked.add(entry.id);
    if (at > last) segments.push(text.slice(last, at));
    segments.push({ text: match[0], entry });
    last = at + match[0].length;
  }
  if (last < text.length) segments.push(text.slice(last));
  return segments;
}
