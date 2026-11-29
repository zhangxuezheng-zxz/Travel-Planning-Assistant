export interface PackingItem {
  id: string;
  label: string;
  packed: boolean;
}

/** Only merge saved state into the items that belong to a visible category. */
export function mergePackingCategory(
  categoryItems: PackingItem[],
  savedItems: PackingItem[],
): PackingItem[] {
  const savedById = new Map(savedItems.map((item) => [item.id, item]));
  return categoryItems.map((item) => savedById.get(item.id) ?? item);
}

export function updatePackingItem(
  savedItems: PackingItem[],
  item: PackingItem,
  packed: boolean,
): PackingItem[] {
  const updated = { ...item, packed };
  const exists = savedItems.some((saved) => saved.id === item.id);
  return exists
    ? savedItems.map((saved) => (saved.id === item.id ? updated : saved))
    : [...savedItems, updated];
}
