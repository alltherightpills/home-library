// Wikidata's first-published year for a book, found by title and author.
// Wikidata rarely lists ISBNs, so the title must match one of its labels exactly
// (a few spellings are tried) and an author's surname must match. Its records of
// particular editions and translations are left out: their dates are the
// edition's, not the book's. Checked 2026-12-01 against the catalog: right in
// about 80 of 90 big disagreements with Open Library; when wrong, it had matched
// a story or poem with the same title as the collection (see decisions-log.md).
import { plain, shortTitle } from './bookLookups.js'

const ENDPOINT = 'https://query.wikidata.org/sparql'
const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to', 'with'])

// "the wind in the willows" -> "The Wind in the Willows"
const titleCase = (text) =>
  text.split(' ').map((word, i) => (i > 0 && SMALL_WORDS.has(word.toLowerCase()) ? word.toLowerCase() : word[0].toUpperCase() + word.slice(1))).join(' ')

// The spellings to look for: as given, in title case, and without a leading "The"/"A"/"An".
export function titleVariants(title) {
  const short = shortTitle(title ?? '').replace(/\.$/, '')
  if (!short) return []
  const forms = [short, titleCase(short)]
  for (const form of [...forms]) {
    const bare = form.replace(/^(the|a|an) /i, '')
    if (bare !== form && bare) forms.push(bare[0].toUpperCase() + bare.slice(1))
  }
  return [...new Set(forms)]
}

const quote = (text) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

export function wikidataQuery(titles) {
  const values = titles.flatMap((t) => [`${quote(t)}@en`, `${quote(t)}@mul`]).join(' ')
  return `SELECT ?item (MIN(YEAR(?date)) AS ?year) (GROUP_CONCAT(DISTINCT ?name; separator="|") AS ?names) WHERE {
  VALUES ?label { ${values} }
  ?item rdfs:label ?label ; wdt:P577 ?date ; wdt:P50 ?author .
  ?author rdfs:label ?name . FILTER(LANG(?name) IN ("en", "mul"))
  FILTER NOT EXISTS { ?item wdt:P629 ?original }
  FILTER NOT EXISTS { ?item wdt:P31 wd:Q3331189 }
} GROUP BY ?item`
}

// The earliest year among Wikidata's answers whose authors share a surname
// with the book's. -> { year, item } or null
export function pickWikidataYear(bindings, authors) {
  // "Toni Morrison" or "Morrison, Toni" -> "morrison"
  const surnames = authors.map((a) => plain(a.includes(',') ? a.split(',')[0] : a).split(' ').at(-1)).filter((s) => s.length > 1)
  const matches = bindings
    .filter((b) => b.year?.value && b.names?.value)
    .map((b) => ({ year: Number(b.year.value), item: b.item.value.split('/').pop(), names: plain(b.names.value).split(' ') }))
    .filter((m) => m.year > 0 && surnames.some((s) => m.names.includes(s)))
    .sort((a, b) => a.year - b.year)
  return matches[0] ? { year: matches[0].year, item: matches[0].item } : null
}

// -> { year, item } or null. Without an author there's no safe match, so it isn't asked.
// Throws if Wikidata can't be reached (or takes over 8 seconds).
export async function lookUpWikidataYear({ title, authors }, fetchJson = fetchWikidata) {
  const titles = titleVariants(title)
  if (!titles.length || !authors?.length) return null
  const data = await fetchJson(`${ENDPOINT}?format=json&query=${encodeURIComponent(wikidataQuery(titles))}`)
  return pickWikidataYear(data?.results?.bindings ?? [], authors)
}

async function fetchWikidata(url) {
  const res = await fetch(url, { headers: { Accept: 'application/sparql-results+json' }, signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

// The first-published year for the check form, from the other sources' pick
// (`firstPublished` in scanLookup.js) and Wikidata's year. A year after this
// edition's can't be right. When they differ by more than two years, neither
// is taken: `choices` holds both and the owner taps one.
// -> { year, source, choices }
export function settleFirstPublished(other, wikidata, editionYear) {
  const wd = wikidata?.year && (!editionYear || wikidata.year <= editionYear) ? { year: wikidata.year, source: 'Wikidata' } : null
  if (!wd) return { ...other, choices: [] }
  if (!other.year) return { ...wd, choices: [] }
  if (Math.abs(other.year - wd.year) <= 2) return { ...other, choices: [] }
  return { year: null, source: null, choices: [other, wd].sort((a, b) => a.year - b.year) }
}
