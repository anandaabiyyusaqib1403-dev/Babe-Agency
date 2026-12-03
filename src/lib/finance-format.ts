export function formatIdr(value: string | number | null | undefined): string {
  const raw = String(value ?? "0").trim();
  const match = raw.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) return "Rp 0";

  const [, sign, integer, fraction = ""] = match;
  let rounded = BigInt(integer);
  if ((fraction[0] ?? "0") >= "5") rounded += BigInt(1);
  return `Rp ${sign === "-" ? "-" : ""}${new Intl.NumberFormat("id-ID").format(rounded)}`;
}

export function toMinorUnits(value: string): bigint {
  const match = value.match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw new Error("Invalid monetary value.");
  const [, sign, whole, fraction = ""] = match;
  const absolute = BigInt(whole) * BigInt(100) + BigInt((fraction + "00").slice(0, 2));
  return sign === "-" ? -absolute : absolute;
}

export function formatMinorUnits(value: bigint): string {
  const sign = value < BigInt(0) ? "-" : "";
  const absolute = value < BigInt(0) ? -value : value;
  return formatIdr(`${sign}${absolute / BigInt(100)}.${String(absolute % BigInt(100)).padStart(2, "0")}`);
}
