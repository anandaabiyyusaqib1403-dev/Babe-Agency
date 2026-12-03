export function resolvePortfolioView(value) {
  return value === "list" ? "list" : "grid";
}

export function sanitizePortfolioSearch(value) {
  return value.replace(/[%,()]/g, " ").trim();
}

export function buildPortfolioHref(filters, page) {
  const params = new URLSearchParams();
  for (const key of ["q", "status", "industry", "sort", "direction", "view"]) {
    if (filters[key]) params.set(key, filters[key]);
  }
  if (page !== undefined) params.set("page", String(page));
  return `/clients?${params.toString()}`;
}
