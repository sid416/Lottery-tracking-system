import { expect, test } from '@playwright/test'

test('story 2: scan a book into inventory, duplicate rejected, survives reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /books/i }).click()
  await page.getByLabel(/barcode/i).fill('90001-111222-000')
  await page.getByLabel(/barcode/i).press('Enter')
  await expect(page.getByText('111222')).toBeVisible()
  await page.getByLabel(/barcode/i).fill('90001-111222-000')
  await page.getByLabel(/barcode/i).press('Enter')
  await expect(page.getByRole('alert')).toContainText(/already/i)
  await page.reload()
  await page.getByRole('button', { name: /books/i }).click()
  await expect(page.getByText('111222')).toBeVisible()
})
