import { expect, test } from '@playwright/test'

// Honest scope: Playwright here runs the WEB build, not Electron. This
// proves the storage abstraction did not break web mode -- no desktop
// bridge, no desktop buttons, no console errors, localStorage still
// persists. The desktop data file is unit-tested in Node; the installer
// itself is built and verified only by the Windows CI workflow.
test('story 8: web mode has no desktop bridge and still persists', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto('/')
  expect(await page.evaluate(() => 'storeopsDesktop' in globalThis)).toBe(false)
  await expect(page.getByRole('button', { name: /export data/i })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /import data/i })).toHaveCount(0)

  await page.getByLabel('Game number').fill('90009')
  await page.getByLabel('Name').fill('Sample Desktop Check')
  await page.getByLabel('Price ($)').fill('5')
  await page.getByLabel('Tickets per book').fill('60')
  await page.getByRole('button', { name: /add game/i }).click()
  await expect(page.getByText('Sample Desktop Check')).toBeVisible()

  await page.reload()
  await expect(page.getByText('Sample Desktop Check')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('storeops.games.v1')))
    .toContain('90009')
  expect(errors).toEqual([])
})
