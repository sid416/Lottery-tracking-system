import { expect, test } from '@playwright/test'

test('story 1: add a game, duplicate is rejected, survives reload', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Game number').fill('90099')
  await page.getByLabel('Name').fill('Sample E2E Game')
  await page.getByLabel('Price ($)').fill('30.00')
  await page.getByLabel('Tickets per book').fill('20')
  await page.getByRole('button', { name: /add game/i }).click()
  await expect(page.getByText('Sample E2E Game')).toBeVisible()

  await page.getByLabel('Game number').fill('90099')
  await page.getByLabel('Name').fill('Duplicate')
  await page.getByLabel('Price ($)').fill('30')
  await page.getByLabel('Tickets per book').fill('20')
  await page.getByRole('button', { name: /add game/i }).click()
  await expect(page.getByRole('alert')).toContainText(/already exists/i)

  await page.reload()
  await expect(page.getByText('Sample E2E Game')).toBeVisible()
  await expect(page.getByText('$30.00')).toBeVisible()
})
