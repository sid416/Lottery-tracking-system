// Coverage must not drop. Baseline lives in coverage-baseline.json and is
// only ever raised (on a passing run), never lowered by this script.
import { readFileSync, writeFileSync } from 'node:fs'

const summary = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'))
const lines = summary.total.lines.pct
const baseline = JSON.parse(readFileSync('coverage-baseline.json', 'utf8'))
if (lines < baseline.lines) {
  console.error(`COVERAGE DROP: lines ${lines}% < baseline ${baseline.lines}%`)
  process.exit(1)
}
if (lines > baseline.lines) {
  writeFileSync('coverage-baseline.json', JSON.stringify({ lines }, null, 2) + '\n')
  console.log(`Coverage lines ${lines}% (baseline raised from ${baseline.lines}%)`)
} else {
  console.log(`Coverage lines ${lines}% (baseline ${baseline.lines}%)`)
}
