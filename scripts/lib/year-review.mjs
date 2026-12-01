// Reads a first-published review file (data/reports/first-published-review-*.md).
// Each ticked line: "- [x] 1977 · Title · Author · app 1634, Wikidata 1977 · why · id:3f2a9c1b"
// -> { save: [{ idStart, year, title, app, wikidata }], unticked, problems }
export function parseYearReview(text) {
  const save = []
  const problems = []
  let unticked = 0
  for (const [n, line] of text.split('\n').entries()) {
    const box = line.match(/^- \[( |x|X)\] /)
    if (!box) continue
    if (box[1] === ' ') {
      unticked++
      continue
    }
    const parts = line.slice(box[0].length).split(' · ')
    const year = parts[0].trim()
    const idStart = line.match(/id:([0-9a-f]{8})\s*$/)?.[1]
    const facts = line.match(/ · app (\d+|none), Wikidata (\d+) · /)
    if (!idStart || !facts) problems.push(`Line ${n + 1}: the id or "app …, Wikidata …" part is missing.`)
    else if (!/^\d{3,4}$/.test(year) || Number(year) > new Date().getFullYear()) problems.push(`Line ${n + 1}: "${year}" isn't a year.`)
    else save.push({ idStart, year: Number(year), title: parts[1], app: facts[1] === 'none' ? null : Number(facts[1]), wikidata: Number(facts[2]) })
  }
  return { save, unticked, problems }
}
