export type BrandPortfolioData = {
  description: string;
  positioning: string;
  targetMarket: string;
  services: string[];
  colors: string[];
};

export const DEFAULT_BRAND_COLORS = ["#173E31", "#D7B56D", "#F2EBDD"];

export function isValidBrandHex(value: string) {
  return /^#(?:[0-9A-F]{3}|[0-9A-F]{6})$/i.test(value);
}

export function normalizeBrandHex(value: string) {
  if (!isValidBrandHex(value)) return value;

  const hex = value.slice(1);
  if (hex.length === 3) {
    return `#${hex.split("").map(character => character + character).join("")}`.toUpperCase();
  }

  return value.toUpperCase();
}

export function getInitialBrandPortfolioData(data: BrandPortfolioData): BrandPortfolioData {
  return {
    description: data.description ?? "",
    positioning: data.positioning ?? "",
    targetMarket: data.targetMarket ?? "",
    services: [...(data.services ?? [])],
    colors: data.colors?.length ? [...data.colors] : [...DEFAULT_BRAND_COLORS],
  };
}

export function normalizeBrandPortfolioData(data: BrandPortfolioData): BrandPortfolioData {
  return {
    description: data.description.trim(),
    positioning: data.positioning.trim(),
    targetMarket: data.targetMarket.trim(),
    services: data.services.map(service => service.trim()).filter(Boolean),
    colors: data.colors.map(normalizeBrandHex),
  };
}

export function isBrandPortfolioDataEqual(left: BrandPortfolioData, right: BrandPortfolioData) {
  return left.description === right.description
    && left.positioning === right.positioning
    && left.targetMarket === right.targetMarket
    && left.services.length === right.services.length
    && left.services.every((service, index) => service === right.services[index])
    && left.colors.length === right.colors.length
    && left.colors.every((color, index) => color === right.colors[index]);
}
