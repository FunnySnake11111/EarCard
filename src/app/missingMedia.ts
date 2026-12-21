export interface CoverMediaCard {
  readonly coverMediaId?: string | undefined;
}

function normalizeMediaId(value: string | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

export function missingMediaIds<TCard extends CoverMediaCard = CoverMediaCard>(
  cards: readonly TCard[],
  indexedIds: readonly string[],
  presentIds: readonly string[],
): Set<string> {
  const present = new Set<string>();
  for (const rawId of presentIds) {
    const id = normalizeMediaId(rawId);
    if (id !== null) {
      present.add(id);
    }
  }

  const missing = new Set<string>();

  for (const card of cards) {
    const id = normalizeMediaId(card.coverMediaId);
    if (id !== null && !present.has(id)) {
      missing.add(id);
    }
  }

  for (const rawId of indexedIds) {
    const id = normalizeMediaId(rawId);
    if (id !== null && !present.has(id)) {
      missing.add(id);
    }
  }

  return missing;
}
