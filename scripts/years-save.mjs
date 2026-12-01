// Saves the first-published years ticked in a review file that Claude made from
// the Wikidata check (2026-12-01; see decisions-log.md). The owner runs this:
//
//   npm run years:save -- data/reports/first-published-review-2026-12-01.md
//
// Only ticked ([x]) lines are saved. A book whose year has changed since the
// file was made (fixed on Edit a Book, say) is left alone and listed. The year
// is saved with Wikidata as its source when it's Wikidata's year, else with no
// source (the book page then says "entered by hand"). It shows what it would
// save and asks before saving; one problem in the file stops it with nothing saved.
import { readFile } from 'node:fs/promises'
import { BOOK_TABLES, fetchTable } from './lib/catalog.mjs'
import { ask, signIn } from './lib/session.mjs'
import { parseYearReview } from './lib/year-review.mjs'

const file = process.argv[2]
if (!file) throw new Error('Name the review file: npm run years:save -- data/reports/first-published-review-2026-12-01.md')
const { save, unticked, problems } = parseYearReview(await readFile(file, 'utf8'))
if (problems.length) {
  console.log(`Fix these in the file first (nothing was saved):\n  ${problems.join('\n  ')}`)
  process.exit(1)
}

const { supabase, libraryId } = await signIn()
const works = await fetchTable(supabase, BOOK_TABLES.find((t) => t.name === 'works'), libraryId)

const plan = []
const changedSince = []
const notFound = []
for (const row of save) {
  const matches = works.filter((w) => w.id.startsWith(row.idStart))
  if (matches.length !== 1) {
    notFound.push(row.title)
    continue
  }
  const work = matches[0]
  if (work.first_published_year === row.year) continue
  if (work.first_published_year !== row.app) {
    changedSince.push(`${row.title}: now ${work.first_published_year ?? 'none'} (file says app ${row.app ?? 'none'})`)
    continue
  }
  plan.push({ id: work.id, title: work.title, from: work.first_published_year, year: row.year, source: row.year === row.wikidata ? 'Wikidata' : null })
}

console.log(`\n${plan.length} years to save; ${save.length - plan.length - changedSince.length - notFound.length} already right; ${unticked} unticked lines left alone.`)
for (const p of plan) console.log(`  ${p.title}: ${p.from ?? 'none'} → ${p.year}`)
if (changedSince.length) console.log(`\nChanged since the file was made, left alone (${changedSince.length}):\n  ${changedSince.join('\n  ')}`)
if (notFound.length) console.log(`\nNot in the catalog any more, skipped (${notFound.length}):\n  ${notFound.join('\n  ')}`)
if (!plan.length) process.exit(0)
if ((await ask('\nType SAVE to save them (anything else stops): ')).trim() !== 'SAVE') {
  console.log('Stopped. Nothing was saved.')
  process.exit(0)
}

for (const [i, p] of plan.entries()) {
  const { error } = await supabase.from('works').update({ first_published_year: p.year, first_published_source: p.source }).eq('id', p.id)
  if (error) throw new Error(`Saving ${p.title}: ${error.message} (${i} of ${plan.length} were saved; running again finishes the job)`)
}
console.log(`Saved ${plan.length} years.`)
process.exit(0)
