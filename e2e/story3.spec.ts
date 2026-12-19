import { expect, test } from '@playwright/test'

test('story 3: add a book and put it on sale in the green machine', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /books/i }).click()
  await page.getByLabel(/barcode/i).fill('90001-111222-000')
  await page.getByLabel(/barcode/i).press('Enter')
  await page.getByLabel(/book to activate/i).selectOption('90001-111222')
  await page.getByLabel(/location/i).selectOption('green')
  await page.getByLabel(/slot/i).fill('7')
  await page.getByRole('button', { name: /put on sale/i }).click()
  await expect(page.getByRole('cell', { name: 'active', exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /books/i }).click()
  await expect(page.getByText(/green.*7/i)).toBeVisible()
})
