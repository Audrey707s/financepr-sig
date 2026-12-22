export function formatNumberID(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return "0";
  const normalized = Math.abs(value) < 1e-9 ? 0 : value;
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(normalized);
}

export function formatRupiah(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const normalized = Math.abs(value) < 0.5 ? 0 : Math.round(value);
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(normalized);
}

export function formatMillions(value: number, decimals = 2): string {
  return formatNumberID(value, decimals);
}

export function formatCompactRupiah(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) < 0.5) return "-";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000_000) {
    return `${sign}${formatNumberID(abs / 1_000_000_000, 2)} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${formatNumberID(abs / 1_000_000, 1)} jt`;
  }
  if (abs >= 1_000) {
    return `${sign}${formatNumberID(abs / 1_000, 0)} rb`;
  }
  return `${sign}${formatRupiah(abs)}`;
}

export function formatPercent(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "0%";
  return `${formatNumberID(value * 100, decimals)}%`;
}
