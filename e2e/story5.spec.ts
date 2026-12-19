import { expect, test } from '@playwright/test'

test('story 5: unscanned reminder, mark completed records final sale, slot freed', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /books/i }).click()
  for (const code of ['90001-111222-035', '90001-555666-055', '90001-777888-000']) {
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

  await page.getByRole('button', { name: /sales/i }).click()
  await page.getByLabel(/ticket barcode/i).fill('90001-111222-039')
  await page.getByLabel(/ticket barcode/i).press('Enter')
  await expect(page.getByText(/register total: \$20\.00/i)).toBeVisible()
  // the uncounted book is listed and a partial submit must say so explicitly
  await expect(page.getByRole('heading', { name: /unscanned/i })).toBeVisible()
  await expect(page.getByRole('button', { name: /submit anyway — 1 unscanned/i })).toBeVisible()

  await page.getByRole('button', { name: /mark completed 555666/i }).click()
  // 55 -> 60 on the $5 sample = $25 final sale, on top of the $20 scan
  await expect(page.getByText(/register total: \$45\.00/i)).toBeVisible()
  await page.getByRole('button', { name: /^submit$/i }).click()

  await page.reload()
  await page.getByRole('button', { name: /books/i }).click()
  await expect(page.getByRole('cell', { name: 'completed', exact: true })).toBeVisible()
  // green slot 8 was freed on submit and takes the inventory book
  await page.getByLabel(/book to activate/i).selectOption('90001-777888')
  await page.getByLabel(/location/i).selectOption('green')
  await page.getByLabel(/slot/i).fill('8')
  await page.getByRole('button', { name: /put on sale/i }).click()
  await expect(page.getByText(/green machine slot 8/i)).toBeVisible()
})
