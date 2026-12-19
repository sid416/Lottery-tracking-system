import { expect, test } from '@playwright/test'

test('story 7: mismatch rejected, whole remaining book sold, slot freed, day close includes it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /books/i }).click()
  for (const code of ['90001-111222-035', '90001-555666-055', '90001-333444-000']) {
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

  // count both books today: $20 on 111222 (035 -> 039), zero-sale on 555666
  await page.getByRole('button', { name: /sales/i }).click()
  await page.getByLabel(/ticket barcode/i).fill('90001-111222-039')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await page.getByLabel(/ticket barcode/i).fill('90001-555666-055')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await page.getByRole('button', { name: /^submit$/i }).click()

  // a scan past the recorded ticket is uncounted sales, never absorbed
  await page.getByRole('button', { name: /book sale/i }).click()
  await page.getByLabel(/ticket barcode/i).fill('90001-111222-045')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await expect(page.getByRole('alert')).toContainText(/sales entry first/i)

  // matching scan: confirm step shows the figures, cancel sells nothing
  await page.getByLabel(/ticket barcode/i).fill('90001-111222-039')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await expect(page.getByText(/21 remaining tickets.*\$105\.00/i)).toBeVisible()
  await page.getByRole('button', { name: /^cancel$/i }).click()
  await expect(page.getByRole('button', { name: /confirm book sale/i })).toHaveCount(0)

  // Find Ticket fallback: the typed physical ticket must match exactly
  await page.getByLabel(/find ticket/i).fill('111222')
  await page.getByRole('button', { name: /sell book 90001-111222/i }).click()
  await expect(page.getByRole('alert')).toContainText(/physical book/i)
  await page.getByLabel(/physical current ticket/i).fill('045')
  await page.getByRole('button', { name: /sell book 90001-111222/i }).click()
  await expect(page.getByRole('alert')).toContainText(/sales entry first/i)
  await page.getByLabel(/physical current ticket/i).fill('039')
  await page.getByRole('button', { name: /sell book 90001-111222/i }).click()
  await expect(page.getByText(/21 remaining tickets.*\$105\.00/i)).toBeVisible()
  await page.getByRole('button', { name: /confirm book sale/i }).click()
  await expect(page.getByText(/book sale recorded: 90001-111222.*21 tickets, \$105\.00/i)).toBeVisible()

  // the freed green slot 7 takes the inventory book; count it zero-sale
  await page.getByRole('button', { name: /books/i }).click()
  await page.getByLabel(/book to activate/i).selectOption('90001-333444')
  await page.getByLabel(/location/i).selectOption('green')
  await page.getByLabel(/slot/i).fill('7')
  await page.getByRole('button', { name: /put on sale/i }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: /sales/i }).click()
  await page.getByLabel(/ticket barcode/i).fill('90001-333444-000')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await page.getByRole('button', { name: /submit anyway — 1 unscanned/i }).click()

  // day close: $20 scan + $105 book sale = $125 instant, book resolved, locks
  await page.getByRole('button', { name: /day close/i }).click()
  await expect(page.getByText(/instant sales: \$125\.00 \(25 tickets/i)).toBeVisible()
  await expect(page.getByRole('heading', { name: /unresolved/i })).toHaveCount(0)
  await page.getByRole('button', { name: /^close day$/i }).click()
  await expect(page.getByText(/already closed and locked/i)).toBeVisible()

  // and a book sale can no longer be entered into the locked day
  await page.getByRole('button', { name: /book sale/i }).click()
  await page.getByLabel(/ticket barcode/i).fill('90001-555666-055')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await expect(page.getByRole('alert')).toContainText(/closed and locked/i)
})
