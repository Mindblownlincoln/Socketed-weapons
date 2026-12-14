export const MODULE_ID = "socketed-weapons";

/** Item types that can be offered as filter choices. */
export const FILTER_TYPES = ["weapon", "equipment", "consumable", "tool", "loot", "container", "spell", "feat"];

/** Where the unlock progress value comes from. */
export const PROGRESS_SOURCES = {
  manual: "SOCKETS.Progress.manual",
  level: "SOCKETS.Progress.level",
  prof: "SOCKETS.Progress.prof"
};

/**
 * Read the normalised socket configuration of a host item.
 * @param {Item} item
 */
export function getConfig(item) {
  const f = item.flags?.[MODULE_ID] ?? {};
  const filters = f.filters ?? {};
  const num = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
  return {
    enabled: !!f.enabled,
    capacity: Math.max(num(f.capacity, 1), 0),
    filters: {
      types: filters.types ?? {},
      rarities: filters.rarities ?? {},
      magical: !!filters.magical,
      include: String(filters.include ?? "").trim(),
      exclude: String(filters.exclude ?? "").trim(),
      limits: filters.limits ?? {}
    },
    progress: { source: f.progress?.source ?? "manual", value: num(f.progress?.value) },
    tiers: Object.entries(f.tiers ?? {}).map(([id, t]) => ({
      id, at: num(t?.at), slots: num(t?.slots), feature: String(t?.feature ?? "").trim(), label: String(t?.label ?? "")
    })).sort((a, b) => a.at - b.at),
    stored: Object.entries(f.stored ?? {}).map(([id, e]) => ({
      id, sort: num(e?.sort), enabled: e?.enabled !== false, activities: e?.activities !== false, pool: e?.pool !== false,
      attack: String(e?.attack ?? "").trim(), damage: String(e?.damage ?? "").trim(),
      extra: String(e?.extra ?? "").trim(), extraType: String(e?.extraType ?? "")
    })).sort((a, b) => a.sort - b.sort)
  };
}
