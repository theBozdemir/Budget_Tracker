// Suggests a category from what the household chose before for similar notes,
// e.g. a note "Costco run" -> Groceries because past "Costco" entries were Groceries.
// Runs entirely on the device, from transactions the app has already loaded.

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'to', 'of', 'at', 'in', 'on', 'a', 'an', 'my', 'our',
  'payment', 'purchase', 'pos', 'debit', 'credit', 'card', 'visa', 'mastercard', 'interac',
])

export function normalizeText(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // drop accents: "café" -> "cafe"
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function keywords(text) {
  return normalizeText(text)
    .split(' ')
    .filter((word) => word.length >= 2 && !/^\d+$/.test(word) && !STOP_WORDS.has(word))
}

function bump(map, key, category) {
  let counts = map.get(key)
  if (!counts) map.set(key, (counts = new Map()))
  counts.set(category, (counts.get(category) || 0) + 1)
}

function best(counts, allowed) {
  let top = null
  for (const [category, count] of counts) {
    if (allowed && !allowed.has(category)) continue
    if (!top || count > top.count) top = { category, count }
  }
  return top
}

export function buildCategorySuggester(transactions) {
  const byType = { expense: { notes: new Map(), words: new Map() }, income: { notes: new Map(), words: new Map() } }
  for (const tx of transactions || []) {
    const index = byType[tx.type]
    if (!index || !tx.category || !tx.note) continue
    const note = normalizeText(tx.note)
    if (!note) continue
    bump(index.notes, note, tx.category)
    for (const word of new Set(keywords(note))) bump(index.words, word, tx.category)
  }

  // Returns { category, reason } or null. `allowedCategories` limits the answer
  // to categories that still exist in the household's list.
  return function suggest(note, type, allowedCategories) {
    const index = byType[type]
    if (!index) return null
    const allowed = allowedCategories ? new Set(allowedCategories) : null
    const normalized = normalizeText(note)
    if (!normalized) return null

    const exact = index.notes.get(normalized)
    if (exact) {
      const top = best(exact, allowed)
      if (top) return { category: top.category, reason: 'exact' }
    }

    // Score each category by the words it shares with the note: each word votes
    // for the categories it was used with, in proportion to how often. A word seen
    // with only one category ("costco" -> Groceries) votes strongly; a word spread
    // across many ("store") barely tips the balance.
    const scores = new Map()
    for (const word of new Set(keywords(normalized))) {
      const counts = index.words.get(word)
      if (!counts) continue
      let total = 0
      for (const [category, count] of counts) if (!allowed || allowed.has(category)) total += count
      if (!total) continue
      for (const [category, count] of counts) {
        if (allowed && !allowed.has(category)) continue
        scores.set(category, (scores.get(category) || 0) + count / total)
      }
    }
    let top = null
    for (const [category, score] of scores) {
      if (!top || score > top.score) top = { category, score }
    }
    return top && top.score >= 0.5 ? { category: top.category, reason: 'keyword' } : null
  }
}
