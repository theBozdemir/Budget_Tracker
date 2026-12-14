// Remembers the household opened most recently on this device, so the
// "Add expense" home-screen shortcut knows where to go.
const KEY = 'lastHouseholdId'

export function rememberHousehold(id) {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // Only a convenience
  }
}

export function lastHouseholdId() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

// Which household a shortcut should open: the last one used if it's still in the
// list, otherwise the only one. With several and no history, the person picks.
export function shortcutHousehold(households) {
  const last = lastHouseholdId()
  if (last && households.some((h) => h.id === last)) return last
  return households.length === 1 ? households[0].id : null
}
