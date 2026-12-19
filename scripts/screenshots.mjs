// Screenshots with fictional sample data only, seeded through the real UI.
// Usage: npm run dev (another terminal), then node scripts/screenshots.mjs
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'

const out = new URL('../docs/screenshots/', import.meta.url).pathname
await mkdir(out, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
await page.goto(process.env.STOREOPS_URL ?? 'http://localhost:5173')

for (const [number, name, price, tickets] of [
  ['90004', 'Sample Fiesta', '30', '20'],
  ['90005', 'Sample Lucky Sevens', '3', '100'],
  ['90006', 'Sample Payday', '10', '30'],
]) {
  await page.getByLabel('Game number').fill(number)
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Price ($)').fill(price)
  await page.getByLabel('Tickets per book').fill(tickets)
  await page.getByRole('button', { name: /add game/i }).click()
}
await page.screenshot({ path: `${out}01-game-info.png` })

await page.getByRole('button', { name: /books/i }).click()
const books = [
  ['90001-111222-035', 'green', '7'], ['90002-222333-012', 'black', '4'],
  ['90003-333444-008', 'counter', '12'], ['90004-444555-005', 'green', '15'],
  ['90005-555666-042', 'counter', '3'], ['90006-666777-017', 'black', '10'],
]
for (const [code] of books) {
  await page.getByLabel(/barcode/i).fill(code)
  await page.getByLabel(/barcode/i).press('Enter')
}
for (const [code, kind, slot] of books) {
  await page.getByLabel(/book to activate/i).selectOption(code.slice(0, 12))
  await page.getByLabel(/location/i).selectOption(kind)
  await page.getByLabel(/slot/i).fill(slot)
  await page.getByRole('button', { name: /put on sale/i }).click()
}
await page.screenshot({ path: `${out}02-books.png` })

await page.getByRole('button', { name: /sales/i }).click()
for (const code of ['90001-111222-039', '90002-222333-018', '90003-333444-011', '90005-555666-051']) {
  await page.getByLabel(/ticket barcode/i).fill(code)
  await page.getByLabel(/ticket barcode/i).press('Enter')
}
await page.screenshot({ path: `${out}03-sales-entry.png`, fullPage: true })
await page.setViewportSize({ width: 1024, height: 768 })
await page.screenshot({ path: `${out}04-sales-1024x768.png` })
await page.setViewportSize({ width: 1366, height: 900 })
await page.getByRole('button', { name: /day close/i }).click()
await page.screenshot({ path: `${out}05-day-close.png`, fullPage: true })
await page.getByRole('button', { name: /book sale/i }).click()
await page.screenshot({ path: `${out}06-book-sale.png`, fullPage: true })
await browser.close()
console.log('screenshots in', out)
