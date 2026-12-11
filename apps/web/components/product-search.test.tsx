import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BarcodeLookup } from './barcode-lookup';
import { preview, productTitle } from './product-search';

describe('product search', () => {
  it('sits in the barcode form, above the barcode box, without nesting a form', () => {
    const html = renderToStaticMarkup(<BarcodeLookup onProduct={() => {}} />);
    expect(html).toContain('Search for a product by name or brand');
    expect(html).toContain('role="search"');
    expect(html).not.toContain('<form');
    expect(html.indexOf('product-search')).toBeLessThan(html.indexOf('id="barcode"'));
  });

  it('names a product by brand and name, falling back to its barcode', () => {
    expect(productTitle({ brand: 'NIVEA', name: 'Soft', barcode: '4005808890576' })).toBe(
      'NIVEA – Soft',
    );
    expect(productTitle({ brand: null, name: null, barcode: '4005808890576' })).toBe(
      '4005808890576',
    );
  });

  it('shortens a long ingredient list for the result row only', () => {
    expect(preview('Aqua, Glycerin')).toBe('Aqua, Glycerin');
    const long = preview('Aqua, '.repeat(60));
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(141);
  });
});
