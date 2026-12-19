import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import DesktopData from './DesktopData'
import { desktopBridge, resolveStorage, type DesktopBridge } from './storage'

function fakeBridge(over: Partial<DesktopBridge> = {}): DesktopBridge {
  const data = new Map<string, string>()
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v) },
    removeItem: (k) => { data.delete(k) },
    storageError: () => null,
    exportData: async () => ({ ok: true, message: 'Exported to storeops-backup.json.' }),
    importData: async () => ({ ok: true, message: 'Data imported.' }),
    restoreBackup: async () => ({ ok: true, message: 'Restored backup.' }),
    ...over,
  }
}

beforeEach(() => localStorage.clear())
afterEach(() => { delete window.storeopsDesktop })

describe('storage resolution', () => {
  it('web has no bridge and falls back to localStorage; desktop bridge wins', () => {
    expect(desktopBridge()).toBeNull()
    expect(resolveStorage(null, localStorage)).toBe(localStorage)
    const bridge = fakeBridge()
    window.storeopsDesktop = bridge
    expect(desktopBridge()).toBe(bridge)
    const storage = resolveStorage(bridge, localStorage)
    storage.setItem('storeops.games.v1', '[]')
    expect(bridge.getItem('storeops.games.v1')).toBe('[]')
    expect(localStorage.getItem('storeops.games.v1')).toBeNull() // not browser storage
  })
})

describe('desktop data UI', () => {
  it('web mode shows no desktop buttons', () => {
    render(<App bridge={null} />)
    expect(screen.queryByRole('button', { name: /export data/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /import data/i })).toBeNull()
    expect(screen.getByRole('button', { name: /games/i })).toBeInTheDocument()
  })

  it('desktop mode shows export/import beside the normal views', () => {
    render(<App bridge={fakeBridge()} />)
    expect(screen.getByRole('button', { name: /export data/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /import data/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /restore latest backup/i })).toBeNull()
    expect(screen.getByRole('button', { name: /games/i })).toBeInTheDocument()
  })

  it('export reports the result; a cancelled dialog says nothing alarming', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<DesktopData bridge={fakeBridge()} />)
    await user.click(screen.getByRole('button', { name: /export data/i }))
    expect(await screen.findByRole('status')).toHaveTextContent(/exported/i)
    unmount()
    render(<DesktopData bridge={fakeBridge({
      exportData: async () => ({ ok: false, cancelled: true, message: 'Export cancelled.' }) })} />)
    await user.click(screen.getByRole('button', { name: /export data/i }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('import reloads only on success; a rejected import is a visible error', async () => {
    const user = userEvent.setup()
    const reload = vi.fn()
    const { unmount } = render(<DesktopData bridge={fakeBridge()} reload={reload} />)
    await user.click(screen.getByRole('button', { name: /import data/i }))
    expect(reload).toHaveBeenCalledTimes(1)
    unmount()
    render(<DesktopData reload={reload} bridge={fakeBridge({
      importData: async () => ({ ok: false, message: 'Not a storeops export. Nothing was changed.' }) })} />)
    await user.click(screen.getByRole('button', { name: /import data/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/nothing was changed/i)
    expect(reload).toHaveBeenCalledTimes(1) // no reload over a failed import
  })

  it('corrupt data blocks every view and offers restore or import', async () => {
    const user = userEvent.setup()
    const reload = vi.fn()
    render(<App reload={reload} bridge={fakeBridge({
      storageError: () => 'The data file could not be read. Nothing has been overwritten.' })} />)
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be read/i)
    expect(screen.queryByRole('button', { name: /games/i })).toBeNull() // no empty-looking store
    expect(screen.queryByRole('button', { name: /export data/i })).toBeNull()
    await user.click(screen.getByRole('button', { name: /restore latest backup/i }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('without an injected reload, a successful import reloads the window', async () => {
    const user = userEvent.setup()
    const reload = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { reload } })
    try {
      render(<DesktopData bridge={fakeBridge()} />)
      await user.click(screen.getByRole('button', { name: /import data/i }))
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })

  it('a failed restore stays on the error screen with the reason', async () => {
    const user = userEvent.setup()
    const reload = vi.fn()
    render(<DesktopData corrupt reload={reload} bridge={fakeBridge({
      restoreBackup: async () => ({ ok: false, message: 'No valid backup was found.' }) })} />)
    await user.click(screen.getByRole('button', { name: /restore latest backup/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/no valid backup/i)
    expect(reload).not.toHaveBeenCalled()
  })
})
