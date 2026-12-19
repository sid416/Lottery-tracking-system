// Types for storage.cjs so the TypeScript test suite can import it without
// a second build for the Electron main process.
export interface StoreOptions {
  now?: () => Date
  fs?: typeof import('node:fs')
  maxValueBytes?: number
  maxImportBytes?: number
}
export interface DesktopStore {
  storageError(): string | null
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
  exportText(): string
  importText(text: string): void
  restoreLatestBackup(): string
}
export const ALLOWED_KEYS: Set<string>
export const MAX_VALUE_BYTES: number
export const MAX_IMPORT_BYTES: number
export function createStore(dir: string, options?: StoreOptions): DesktopStore
export function validateImport(
  text: string,
  limits?: { maxValueBytes?: number; maxImportBytes?: number },
): Record<string, string>
export interface InspectedImport {
  data: Record<string, string>
  exportedAt: string | null
  counts: { games: number; books: number; sales: number; closes: number }
}
export function inspectImport(
  text: string,
  limits?: { maxValueBytes?: number; maxImportBytes?: number },
): InspectedImport
export function describeImport(filename: string, inspected: InspectedImport): string
export function writeFileAtomic(target: string, text: string, fs?: typeof import('node:fs')): void
