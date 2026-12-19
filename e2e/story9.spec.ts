import { expect, test, type Locator } from '@playwright/test'

// e2e tsconfig has no DOM lib; reach computed style through globalThis.
type BrowserGlobals = {
  getComputedStyle: (e: unknown) => { fontSize: string; backgroundColor: string }
  document: { documentElement: { scrollWidth: number } }
  innerWidth: number
}
const fontSize = (l: Locator) => l.evaluate((e) =>
  parseFloat((globalThis as unknown as BrowserGlobals).getComputedStyle(e).fontSize))

test('story 9: POS tiles, prominent scan box and register total at 1024x768', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/')

  // Game info still loads first; the tile menu is the header, real screens only.
  await expect(page.getByRole('heading', { name: 'Game info' })).toBeVisible()
  const tiles = page.getByRole('navigation').getByRole('button')
  await expect(tiles).toHaveCount(5)
  for (let i = 0; i < 5; i++) {
    const box = await tiles.nth(i).boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(64)
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(140)
    await expect(tiles.nth(i)).toContainText(`Alt+${i + 1}`)
  }
  // Sales and game tiles are in different color families.
  const colors = await tiles.evaluateAll((els) => els.map((e) =>
    (globalThis as unknown as BrowserGlobals).getComputedStyle(e).backgroundColor))
  expect(new Set(colors).size).toBeGreaterThanOrEqual(4)
  await expect(page.locator('.topbar-date')).not.toBeEmpty()

  // Seed one fictional active book through the real UI.
  await page.getByRole('button', { name: /books/i }).click()
  await page.getByLabel(/barcode/i).fill('90001-111222-035')
  await page.getByLabel(/barcode/i).press('Enter')
  await page.getByLabel(/book to activate/i).selectOption('90001-111222')
  await page.getByLabel(/location/i).selectOption('green')
  await page.getByLabel(/slot/i).fill('7')
  await page.getByRole('button', { name: /put on sale/i }).click()

  // Shortcut still works, scan box is focused, large, and near the top.
  await page.keyboard.press('Alt+3')
  await expect(page.getByRole('heading', { name: 'Sales entry' })).toBeVisible()
  const scan = page.getByLabel(/ticket barcode/i)
  await expect(scan).toBeFocused()
  const scanBox = await scan.boundingBox()
  expect(scanBox?.height ?? 0).toBeGreaterThanOrEqual(56)
  expect(scanBox?.width ?? 0).toBeGreaterThanOrEqual(320)
  expect(await fontSize(scan)).toBeGreaterThanOrEqual(20)
  for (const col of ['LAST#', 'CURRENT#', 'SOLD#']) {
    await expect(page.getByRole('columnheader', { name: col })).toBeVisible()
  }

  await scan.fill('90001-111222-039')
  await scan.press('Enter')
  const total = page.getByText(/register total: \$20\.00/i)
  await expect(total).toBeVisible()
  expect(await fontSize(total)).toBeGreaterThanOrEqual(28)
  const submit = page.getByRole('button', { name: /^submit$/i })
  expect((await submit.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(52)

  // No horizontal page scroll on a small counter monitor.
  expect(await page.evaluate(() => {
    const g = globalThis as unknown as BrowserGlobals
    return g.document.documentElement.scrollWidth <= g.innerWidth + 1
  })).toBe(true)
})
