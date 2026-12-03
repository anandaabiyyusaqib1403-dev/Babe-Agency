export type PortfolioView = "grid" | "list";
export type PortfolioFilters = {
  q: string;
  status: string;
  industry: string;
  sort: string;
  direction: string;
  view: PortfolioView;
};
export function resolvePortfolioView(value: string): PortfolioView;
export function sanitizePortfolioSearch(value: string): string;
export function buildPortfolioHref(filters: PortfolioFilters, page?: number): string;
