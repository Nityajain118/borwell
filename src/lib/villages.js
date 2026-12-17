/**
 * Canonical Village Normalization, Deduplication & Prefix Filtering Utility
 *
 * Ensures consistent, case-insensitive, whitespace-safe village handling
 * across Borewell Jobs, Customers, and the optional `villages` master table.
 */

/**
 * Trim leading/trailing spaces and collapse repeated internal whitespace.
 */
export function cleanVillageName(raw) {
  if (raw === null || raw === undefined) return ''
  return String(raw).trim().replace(/\s+/g, ' ')
}

/**
 * Canonical case-insensitive lookup key (" SANWER " -> "sanwer").
 */
export function normalizeVillageKey(raw) {
  return cleanVillageName(raw).toLowerCase()
}

function extractName(entry) {
  if (typeof entry === 'string') return entry
  if (entry && typeof entry === 'object') {
    if (typeof entry.name === 'string') return entry.name
    if (typeof entry.village === 'string') return entry.village
  }
  return ''
}

/**
 * Merge any number of village lists (strings or `{ name }` / `{ village }` records)
 * into a single alphabetically sorted, case-insensitive deduplicated array.
 *
 * Earlier lists have higher priority for display capitalization (e.g., pass
 * `masterVillages` first, then `customers`, then `jobs`).
 */
export function dedupeVillages(...lists) {
  const byKey = new Map()
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const entry of list) {
      const cleaned = cleanVillageName(extractName(entry))
      if (!cleaned) continue
      const key = cleaned.toLowerCase()
      if (!byKey.has(key)) {
        byKey.set(key, cleaned)
      }
    }
  }
  return Array.from(byKey.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  )
}

/**
 * Resolve a user-entered village name against registered villages.
 * - If it matches an existing village case-insensitively (ignoring extra spaces),
 *   reuses the existing canonical name (`isExisting: true`).
 * - Otherwise returns the cleaned new name (`isExisting: false`).
 */
export function resolveCanonicalVillage(rawInput, registeredVillages = []) {
  const cleaned = cleanVillageName(rawInput)
  if (!cleaned) {
    return { name: '', isExisting: false, normalizedKey: '' }
  }
  const key = cleaned.toLowerCase()
  for (const v of (registeredVillages || [])) {
    const existing = cleanVillageName(extractName(v))
    if (existing && existing.toLowerCase() === key) {
      return { name: existing, isExisting: true, normalizedKey: key }
    }
  }
  return { name: cleaned, isExisting: false, normalizedKey: key }
}

/**
 * Dynamically filter registered villages for autocomplete suggestions:
 * - Empty query -> all registered villages (sorted alphabetically)
 * - Non-empty query -> exact prefix matches first ("S" -> "Sa" -> "Sanwer"),
 *   followed by secondary word-start matches (e.g. "Khedi" in "Arjun Khedi").
 */
export function filterVillageSuggestions(rawQuery, villages = []) {
  const list = Array.isArray(villages) ? villages : []
  const q = normalizeVillageKey(rawQuery)
  if (!q) return list

  const prefixMatches = []
  const wordMatches = []

  for (const v of list) {
    const cleaned = cleanVillageName(extractName(v))
    if (!cleaned) continue
    const lower = cleaned.toLowerCase()
    if (lower.startsWith(q)) {
      prefixMatches.push(cleaned)
    } else {
      const words = lower.split(/\s+/)
      if (words.length > 1 && words.slice(1).some(w => w.startsWith(q))) {
        wordMatches.push(cleaned)
      }
    }
  }

  return [...prefixMatches, ...wordMatches]
}
