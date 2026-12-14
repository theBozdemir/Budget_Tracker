import { toDate } from '../constants.js'

const RECENT_DAYS = 90

// The household's most used categories for a type over the last 90 days,
// most used first, limited to categories that still exist.
export function frequentCategories(transactions, type, allowedCategories, limit = 5, now = new Date()) {
  const allowed = new Set(allowedCategories)
  const since = now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000
  const counts = new Map()
  for (const tx of transactions || []) {
    if (tx.type !== type || !allowed.has(tx.category)) continue
    if (toDate(tx.timestamp).getTime() < since) continue
    counts.set(tx.category, (counts.get(tx.category) || 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || allowedCategories.indexOf(a[0]) - allowedCategories.indexOf(b[0]))
    .slice(0, limit)
    .map(([category]) => category)
}
