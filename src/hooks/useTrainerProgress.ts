import { useMemo, useSyncExternalStore } from 'react'
import {
  clearCompare,
  getProgressSnapshot,
  markSeen,
  restoreProgress,
  setCaughtBatch,
  setCompareForm,
  setCompareSlot,
  subscribeProgress,
  swapCompare,
  toggleCaught,
  toggleCompare,
  toggleFavorite,
  toggleFormCaught,
  toggleSeen,
  toggleShinyCaught,
} from '@/lib/storage'

export function useTrainerProgress() {
  const snapshot = useSyncExternalStore(subscribeProgress, getProgressSnapshot, getProgressSnapshot)

  const sets = useMemo(
    () => ({
      favoriteSet: new Set(snapshot.favorites),
      seenSet: new Set(snapshot.seen),
      caughtSet: new Set(snapshot.caught),
      shinyCaughtSet: new Set(snapshot.shinyCaught),
      formCaughtSet: new Set(snapshot.formCaught),
      compareSet: new Set(snapshot.compareIds),
      compareEntrySet: new Set(
        snapshot.compareIds.map((id, idx) => `${id}:${snapshot.compareForms[idx] ?? 'default'}`),
      ),
    }),
    [snapshot],
  )

  return {
    ...snapshot,
    ...sets,
    toggleFavorite,
    toggleSeen,
    markSeen,
    toggleCaught,
    setCaughtBatch,
    toggleShinyCaught,
    toggleFormCaught,
    toggleCompare,
    setCompareSlot,
    setCompareForm,
    swapCompare,
    clearCompare,
    restoreProgress,
  }
}
