// One storage for both builds. Repositories already take StorageLike
// (getItem/setItem); on desktop that is the preload bridge to the data
// file in the OS user-data folder, on the web it is localStorage. Keys and
// values are identical either way.
//
// The desktop bridge is synchronous on purpose (PLAN story 8): the
// fail-closed domain code re-loads fresh storage before every write and
// treats a thrown setItem as "not saved", so a write must be durable --
// or have thrown -- before the UI says saved. An async cache would break
// both guarantees.
import type { StorageLike } from './games'

export interface DesktopResult { ok: boolean; cancelled?: boolean; message: string }

export interface DesktopBridge extends StorageLike {
  removeItem(key: string): void
  /** Non-null when the data file is corrupt; the app must not show views. */
  storageError(): string | null
  exportData(): Promise<DesktopResult>
  importData(): Promise<DesktopResult>
  restoreBackup(): Promise<DesktopResult>
}

declare global {
  interface Window { storeopsDesktop?: DesktopBridge }
}

export function desktopBridge(): DesktopBridge | null {
  return window.storeopsDesktop ?? null
}

export function resolveStorage(bridge: DesktopBridge | null, fallback: StorageLike): StorageLike {
  return bridge ?? fallback
}

export const appStorage: StorageLike = resolveStorage(desktopBridge(), localStorage)
