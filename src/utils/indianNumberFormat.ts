/** Strip grouping commas; keeps digits and at most one decimal point for parsing. */
export function parseIndianCurrency(value: string): string {
  return value.replace(/,/g, '');
}

/** Indian grouping (thousands/lakhs/crores) via `en-IN`. */
export function formatIndianCurrency(value: number | string): string {
  if (value === '' || value === null || value === undefined) return '';
  const numValue = typeof value === 'string' ? parseFloat(value.replace(/,/g, '')) : value;
  if (Number.isNaN(numValue)) return '';
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(numValue);
}
