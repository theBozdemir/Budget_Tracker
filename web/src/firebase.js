import { Capacitor } from '@capacitor/core'
import { initializeApp } from 'firebase/app'
import { getAuth, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth'
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore'

const firebaseConfig = {
  apiKey: 'AIzaSyDVfSdueIXMdZfG-S82mhXGNbb2wrCHsVc',
  authDomain: 'budget-tracker-74611.firebaseapp.com',
  projectId: 'budget-tracker-74611',
  storageBucket: 'budget-tracker-74611.firebasestorage.app',
  messagingSenderId: '958755122153',
  appId: '1:958755122153:web:a8e935dc6d25708cfef978',
}

const app = initializeApp(firebaseConfig)
export default app
// Inside the iOS/Android app shell, getAuth() waits on a sign-in-popup helper
// iframe that never loads, so set up email/password auth without it
export const auth = Capacitor.isNativePlatform()
  ? initializeAuth(app, { persistence: indexedDBLocalPersistence })
  : getAuth(app)

// Keep a copy of the household's data on the device so the app opens and shows
// entries without signal, and new entries wait on the device until it's back
// online. Falls back to the default (memory-only) cache where the browser can't
// store it, e.g. some private-browsing modes.
function createFirestore() {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    })
  } catch (error) {
    console.warn('Offline storage unavailable, continuing without it:', error)
    return getFirestore(app)
  }
}

export const db = createFirestore()
