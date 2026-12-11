'use client';

import type { ProductSearchItem } from '@allergy-checker/shared';
import { useEffect, useRef, useState } from 'react';
import { ApiError, searchProducts } from '../lib/api';

const PREVIEW_CHARS = 140;

type Status =
  { kind: 'idle' } | { kind: 'searching' } | { kind: 'error'; message: string } | { kind: 'done' };

export function productTitle(item: Pick<ProductSearchItem, 'brand' | 'name' | 'barcode'>): string {
  return [item.brand, item.name].filter(Boolean).join(' – ') || item.barcode;
}

export function preview(text: string): string {
  return text.length <= PREVIEW_CHARS ? text : `${text.slice(0, PREVIEW_CHARS).trimEnd()}…`;
}

/**
 * Find a product by name or brand when there is no barcode to hand. Results come from Open
 * Beauty Facts, which volunteers fill in; picking one checks its list against the person's
 * profile and also puts it in the editable box, so it can be corrected against the pack.
 */
export function ProductSearch({
  onPick,
}: {
  onPick: (item: ProductSearchItem & { ingredientsText: string }) => void;
}) {
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [items, setItems] = useState<ProductSearchItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [picked, setPicked] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  async function run(term: string, nextPage: number) {
    const q = term.trim();
    if (q.length < 2) {
      setStatus({ kind: 'error', message: 'Type at least two letters of the product or brand.' });
      return;
    }
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setStatus({ kind: 'searching' });
    if (nextPage === 1) {
      setItems([]);
      setPicked(null);
    }
    try {
      const result = await searchProducts(q, nextPage, controller.signal);
      setSearched(q);
      setTotal(result.total);
      setPage(result.page);
      setHasMore(result.hasMore);
      setItems((current) => {
        if (nextPage === 1) return result.items;
        const known = new Set(current.map((item) => item.barcode));
        return [...current, ...result.items.filter((item) => !known.has(item.barcode))];
      });
      setStatus({ kind: 'done' });
    } catch (cause) {
      if (controller.signal.aborted) return;
      setStatus({
        kind: 'error',
        message:
          cause instanceof ApiError
            ? cause.message
            : 'The search did not work. Try again, or use the barcode instead.',
      });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  const busy = status.kind === 'searching';
  const checkable = items.filter((item) => item.ingredientsText !== null).length;

  return (
    <div>
      <label htmlFor="product-search" className="text-xs text-muted">
        Search for a product by name or brand
      </label>
      {/* A div, not a form: this sits inside the page's own form, and forms cannot nest. */}
      <div role="search" className="mt-1.5 flex flex-col gap-2 sm:flex-row">
        <input
          id="product-search"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={100}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void run(query, 1);
            }
          }}
          placeholder="For example: Nivea Soft, or CeraVe cleanser"
          className="min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-ink sm:max-w-md"
        />
        <button
          type="button"
          onClick={() => void run(query, 1)}
          disabled={busy || query.trim().length === 0}
          className="min-h-11 shrink-0 rounded-md border border-line px-4 py-2 text-sm hover:border-muted disabled:opacity-40"
        >
          {busy && items.length === 0 ? 'Searching…' : 'Search'}
        </button>
      </div>

      <div aria-live="polite" className="mt-2 text-sm">
        {busy && items.length === 0 && <p className="text-muted">Searching Open Beauty Facts…</p>}
        {status.kind === 'error' && <p className="text-avoid">{status.message}</p>}
        {status.kind === 'done' && items.length === 0 && (
          <p className="text-muted">
            No products match “{searched}”. Try the brand alone, fewer words, or the barcode.
          </p>
        )}
        {items.length > 0 && (
          <p className="text-muted">
            {checkable} of the {items.length} shown {checkable === 1 ? 'has' : 'have'} an ingredient
            list{total > items.length ? `, from ${total.toLocaleString()} matches` : ''}.
          </p>
        )}
      </div>

      {items.length > 0 && (
        <ul
          aria-label={`Products matching ${searched}`}
          className="mt-3 divide-y divide-line overflow-y-auto rounded-md border border-line bg-surface sm:max-h-[28rem]"
        >
          {items.map((item) => {
            const title = productTitle(item);
            const chosen = picked === item.barcode;
            return (
              <li
                key={item.barcode}
                className={`flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4 ${
                  chosen ? 'bg-shell' : ''
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium break-words">{title}</p>
                  <p className="text-xs text-muted tabular-nums">Barcode {item.barcode}</p>
                  {item.ingredientsText ? (
                    <details className="mt-1 text-xs leading-relaxed text-muted">
                      <summary className="cursor-pointer break-words marker:text-line">
                        {preview(item.ingredientsText)}
                      </summary>
                      <p className="mt-1 break-words text-ink">{item.ingredientsText}</p>
                    </details>
                  ) : (
                    <p className="mt-1 text-xs text-muted">
                      No ingredient list yet. You can type it from the pack.
                    </p>
                  )}
                </div>
                {item.ingredientsText && (
                  <button
                    type="button"
                    aria-pressed={chosen}
                    aria-label={`Check ${title} against your profile`}
                    onClick={() => {
                      const ingredientsText = item.ingredientsText;
                      if (!ingredientsText) return;
                      setPicked(item.barcode);
                      onPick({ ...item, ingredientsText });
                    }}
                    className={`min-h-11 w-full shrink-0 rounded-md px-4 py-2 text-sm sm:w-auto ${
                      chosen ? 'bg-ink text-shell' : 'border border-line hover:border-muted'
                    }`}
                  >
                    {chosen ? 'Checked' : 'Check this product'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && items.length > 0 && (
        <button
          type="button"
          onClick={() => void run(searched, page + 1)}
          disabled={busy}
          className="mt-3 min-h-11 w-full rounded-md border border-line px-4 py-2 text-sm hover:border-muted disabled:opacity-40 sm:w-auto"
        >
          {busy ? 'Loading…' : 'Show more results'}
        </button>
      )}
    </div>
  );
}
