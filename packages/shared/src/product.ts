/**
 * `GET /product/:barcode`: a product's printed ingredient text, taken from Open Beauty Facts.
 * Community-entered and unchecked, so it only fills the editable box and is scored like typed text.
 */
export interface ProductResponse {
  barcode: string;
  name: string | null;
  brand: string | null;
  ingredientsText: string;
}

/** One match from `GET /products/search`. `ingredientsText` is null when nobody has entered it. */
export interface ProductSearchItem {
  barcode: string;
  name: string | null;
  brand: string | null;
  ingredientsText: string | null;
}

/**
 * `GET /products/search?q=&page=`: products whose name or brand matches, from Open Beauty
 * Facts. Those with an ingredient list come first, since only they can be checked.
 */
export interface ProductSearchResponse {
  items: ProductSearchItem[];
  /** Matches upstream, across every page, with or without an ingredient list. */
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}
