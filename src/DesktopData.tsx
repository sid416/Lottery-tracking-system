// Desktop-only data buttons. All file paths are chosen in main-process
// dialogs; this component never supplies one, it only shows the result.
// Import/restore replace the data under every view, so success reloads the
// app rather than leaving stale screens over new data.
import { useState } from 'react'
import type { DesktopBridge, DesktopResult } from './storage'

export default function DesktopData({ bridge, corrupt = false,
  reload = () => window.location.reload() }:
  { bridge: DesktopBridge; corrupt?: boolean; reload?: () => void }) {
  const [result, setResult] = useState<DesktopResult | null>(null)

  async function run(action: () => Promise<DesktopResult>, replacesData: boolean) {
    // A rejected IPC call (main died, dialog failed) is shown, never an
    // unhandled rejection behind a button that appears to do nothing.
    try {
      const r = await action()
      if (r.ok && replacesData) return reload()
      setResult(r.cancelled ? null : r)
    } catch (e) {
      setResult({ ok: false, message: `Failed: ${e instanceof Error ? e.message : String(e)}` })
    }
  }

  return (
    <section className="data-bar" aria-label="Data file">
      {!corrupt && (
        <button type="button" onClick={() => void run(() => bridge.exportData(), false)}>
          Export data
        </button>
      )}
      <button type="button" onClick={() => void run(() => bridge.importData(), true)}>
        Import data
      </button>
      {corrupt && (
        <button type="button" onClick={() => void run(() => bridge.restoreBackup(), true)}>
          Restore latest backup
        </button>
      )}
      {result && <p role={result.ok ? 'status' : 'alert'}>{result.message}</p>}
    </section>
  )
}
