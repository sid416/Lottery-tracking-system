import { expect, test } from '@playwright/test'

test('story 6: unresolved book blocks day close, zero-sale resolves, day locks', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /books/i }).click()
  for (const code of ['90001-111222-035', '90001-555666-055']) {
    await page.getByLabel(/barcode/i).fill(code)
    await page.getByLabel(/barcode/i).press('Enter')
  }
  await page.getByLabel(/book to activate/i).selectOption('90001-111222')
  await page.getByLabel(/location/i).selectOption('green')
  await page.getByLabel(/slot/i).fill('7')
  await page.getByRole('button', { name: /put on sale/i }).click()
  await page.getByLabel(/book to activate/i).selectOption('90001-555666')
  await page.getByLabel(/slot/i).fill('8')
  await page.getByRole('button', { name: /put on sale/i }).click()

  // one book counted this shift ($20), the other left for later
  await page.getByRole('button', { name: /sales/i }).click()
  await page.getByLabel(/ticket barcode/i).fill('90001-111222-039')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await page.getByRole('button', { name: /submit anyway — 1 unscanned/i }).click()

  // day close has no submit-anyway: 555666 is listed and blocks
  await page.getByRole('button', { name: /day close/i }).click()
  await expect(page.getByText(/instant sales: \$20\.00/i)).toBeVisible()
  await expect(page.getByRole('heading', { name: /unresolved books \(1\)/i })).toBeVisible()
  await page.getByLabel(/online sales/i).fill('100')
  await page.getByLabel(/online cancels/i).fill('5')
  await page.getByLabel(/online payouts/i).fill('30')
  await page.getByLabel(/instant payouts/i).fill('10')
  await expect(page.getByText(/daily net preview: \$75\.00/i)).toBeVisible()
  await page.getByRole('button', { name: /^close day$/i }).click()
  await expect(page.getByRole('alert')).toContainText(/unresolved.*90001-555666/i)

  // a zero-sale scan in a later session resolves it across sessions
  await page.getByRole('button', { name: /sales/i }).click()
  await page.getByLabel(/ticket barcode/i).fill('90001-555666-055')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await page.getByRole('button', { name: /submit anyway — 1 unscanned/i }).click()

  await page.getByRole('button', { name: /day close/i }).click()
  await expect(page.getByRole('heading', { name: /unresolved/i })).toHaveCount(0)
  await page.getByLabel(/online sales/i).fill('100')
  await page.getByLabel(/online cancels/i).fill('5')
  await page.getByLabel(/online payouts/i).fill('30')
  await page.getByLabel(/instant payouts/i).fill('10')
  // $20 instant + $100 online - $5 cancels - $30 - $10 payouts = $75
  await expect(page.getByText(/daily net preview: \$75\.00/i)).toBeVisible()
  await page.getByRole('button', { name: /^close day$/i }).click()
  await expect(page.getByText(/already closed and locked/i)).toBeVisible()
  await expect(page.getByRole('heading', { name: /closed days/i })).toBeVisible()

  // locked across reload, and sales can no longer be entered into the day
  await page.reload()
  await page.getByRole('button', { name: /day close/i }).click()
  await expect(page.getByText(/already closed and locked/i)).toBeVisible()
  await page.getByRole('button', { name: /sales/i }).click()
  await page.getByLabel(/ticket barcode/i).fill('90001-111222-040')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await expect(page.getByRole('alert')).toContainText(/closed and locked/i)
})
