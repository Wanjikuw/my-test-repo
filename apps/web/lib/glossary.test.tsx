import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Explained } from '../components/glossary-term';
import { splitGlossaryTerms } from './glossary';

const terms = (text: string) =>
  splitGlossaryTerms(text).flatMap((s) => (typeof s === 'string' ? [] : [s.text]));

describe('splitGlossaryTerms', () => {
  it('finds a skin word, whatever its case', () => {
    expect(terms('How visible are your Pores?')).toEqual(['Pores']);
  });

  it('prefers the longest term, so a fragrance allergen is one word, not two', () => {
    const found = splitGlossaryTerms('Linalool is a declarable fragrance allergen.');
    expect(terms('Linalool is a declarable fragrance allergen.')).toEqual([
      'declarable fragrance allergen',
    ]);
    expect(found[1]).toMatchObject({ entry: { id: 'fragrance-allergen' } });
  });

  it('matches whole words only', () => {
    expect(terms('A rashly written sentence about flushing toilets')).toEqual(['flushing']);
    expect(terms('Use a non-comedogenic cream')).toEqual([]);
  });

  it('explains a word once per text, at its first appearance', () => {
    expect(terms('Patch-test first. If unsure, patch-test again.')).toEqual(['Patch-test']);
  });

  it('keeps the text intact around the terms', () => {
    const text = 'Products sting, which points to a weakened skin barrier and strong actives.';
    const joined = splitGlossaryTerms(text)
      .map((s) => (typeof s === 'string' ? s : s.text))
      .join('');
    expect(joined).toBe(text);
    expect(terms(text)).toEqual(['skin barrier', 'strong actives']);
  });
});

describe('Explained', () => {
  it('links each term to its definition for screen readers', () => {
    const html = renderToStaticMarkup(<Explained text="How visible are your pores?" />);
    expect(html).toContain('aria-describedby');
    expect(html).toContain('role="tooltip"');
    expect(html).toContain('Tiny openings in the skin');
  });

  it('renders plain text unchanged when there is nothing to explain', () => {
    expect(renderToStaticMarkup(<Explained text="Tight or rough" />)).toBe('Tight or rough');
  });
});
