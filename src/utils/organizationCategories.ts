/** Combined Planning+Decor category — hidden from selectable dropdowns. */
export function isPlanningAndDecorCategoryOption(option: { id: string; label: string }): boolean {
  const normalizedId = option.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const normalizedLabel = option.label.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  return normalizedId === 'PLANNINGANDDECOR' || normalizedLabel === 'planninganddecor';
}

export function isPlanningAndDecorCategoryCode(code: string | null | undefined): boolean {
  if (!code) return false;
  return isPlanningAndDecorCategoryOption({ id: code, label: code });
}

export function filterSelectableCategoryOptions<T extends { id: string; label: string }>(
  options: T[],
  currentValue?: string | null,
): T[] {
  return options.filter((option) => {
    if (!isPlanningAndDecorCategoryOption(option)) return true;
    return currentValue != null && option.id === currentValue;
  });
}

export function filterSelectableOrganizationCategories(
  categories: Array<{ code: string; label: string }>,
  currentValue?: string | null,
): Array<{ code: string; label: string }> {
  return categories.filter((category) => {
    if (!isPlanningAndDecorCategoryOption({ id: category.code, label: category.label })) {
      return true;
    }
    return currentValue != null && category.code === currentValue;
  });
}
