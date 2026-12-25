import { useMemo, useSyncExternalStore } from 'react'
import {
  clearCompare,
  getProgressSnapshot,
  markSeen,
  restoreProgress,
  setCompareSlot,
  subscribeProgress,
  swapCompare,
  toggleCaught,
  toggleCompare,
  toggleFavorite,
  toggleSeen,
} from '@/lib/storage'

export function useTrainerProgress() {
  const snapshot = useSyncExternalStore(subscribeProgress, getProgressSnapshot, getProgressSnapshot)

  const sets = useMemo(
    () => ({
      favoriteSet: new Set(snapshot.favorites),
      seenSet: new Set(snapshot.seen),
      caughtSet: new Set(snapshot.caught),
      compareSet: new Set(snapshot.compareIds),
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
    toggleCompare,
    setCompareSlot,
    swapCompare,
    clearCompare,
    restoreProgress,
  }
}
