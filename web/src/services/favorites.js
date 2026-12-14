import { doc, getDoc, setDoc } from 'firebase/firestore'
import { db } from '../firebase'

// Favorites are one-tap entries ("Coffee $5") saved on the person's own profile,
// so they follow them across devices. Each one belongs to a household.

const MAX_PER_HOUSEHOLD = 12

async function readAll(userId) {
  const snap = await getDoc(doc(db, 'users', userId))
  const list = snap.exists() ? snap.data().favorites : null
  return Array.isArray(list) ? list : []
}

async function writeAll(userId, favorites) {
  await setDoc(doc(db, 'users', userId), { favorites }, { merge: true })
}

export async function fetchFavorites(userId, householdId) {
  return (await readAll(userId)).filter((fav) => fav.householdId === householdId)
}

export async function addFavorite(userId, favorite) {
  const all = await readAll(userId)
  const sameHousehold = all.filter((fav) => fav.householdId === favorite.householdId)
  const duplicate = sameHousehold.find(
    (fav) =>
      fav.type === favorite.type &&
      fav.category === favorite.category &&
      fav.amount === favorite.amount &&
      (fav.note || '') === (favorite.note || '')
  )
  if (duplicate) return duplicate
  if (sameHousehold.length >= MAX_PER_HOUSEHOLD) {
    throw new Error(`You can keep up to ${MAX_PER_HOUSEHOLD} favorites per household. Remove one first.`)
  }
  const saved = { ...favorite, id: `fav_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` }
  await writeAll(userId, [...all, saved])
  return saved
}

export async function removeFavorite(userId, favoriteId) {
  const all = await readAll(userId)
  await writeAll(userId, all.filter((fav) => fav.id !== favoriteId))
}

export function favoriteLabel(favorite) {
  return favorite.note?.trim() || favorite.category
}
