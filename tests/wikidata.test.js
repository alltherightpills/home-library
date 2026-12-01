// Wikidata's first-published year: title spellings, author matching, and
// settling it against Open Library's year. Made-up answers in Wikidata's shape.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { addProblem } from '../src/addBook.js'
import { lookUpWikidataYear, pickWikidataYear, settleFirstPublished, titleVariants } from '../src/wikidata.js'

const answer = (item, year, names) => ({
  item: { value: `http://www.wikidata.org/entity/${item}` },
  year: { value: String(year) },
  names: { value: names },
})

describe('Wikidata title spellings', () => {
  test('library-style lower case gets a title-case try', () => {
    assert.deepEqual(titleVariants('The wind in the willows'), ['The wind in the willows', 'The Wind in the Willows', 'Wind in the willows', 'Wind in the Willows'])
  })
  test('subtitle and trailing period dropped', () => {
    assert.deepEqual(titleVariants('Team of Rivals: The Political Genius of Abraham Lincoln'), ['Team of Rivals'])
    assert.deepEqual(titleVariants('The way things work.')[1], 'The Way Things Work')
  })
  test('no title, nothing to ask', () => assert.deepEqual(titleVariants(''), []))
})

describe('Wikidata author match', () => {
  const possession = [
    answer('Q1', 1925, 'Louis Bromfield'),
    answer('Q2', 1990, 'A. S. Byatt'),
  ]
  test('picks the book whose author shares a surname', () => {
    assert.deepEqual(pickWikidataYear(possession, ['A. S. Byatt']), { year: 1990, item: 'Q2' })
    assert.deepEqual(pickWikidataYear(possession, ['Byatt, A. S.']), { year: 1990, item: 'Q2' })
  })
  test('no shared surname, no year', () => assert.equal(pickWikidataYear(possession, ['Toni Morrison']), null))
  test('a blank date is skipped', () => {
    assert.equal(pickWikidataYear([{ item: { value: 'x/Q3' }, names: { value: 'A. S. Byatt' } }], ['A. S. Byatt']), null)
  })
  test('no author: Wikidata is not asked', async () => {
    let asked = false
    const year = await lookUpWikidataYear({ title: 'Possession', authors: [] }, async () => (asked = true))
    assert.equal(year, null)
    assert.equal(asked, false)
  })
  test('asks with the title and reads the answer', async () => {
    const year = await lookUpWikidataYear({ title: 'Possession', authors: ['A. S. Byatt'] }, async (url) => {
      assert.match(decodeURIComponent(url), /"Possession"@en/)
      return { results: { bindings: possession } }
    })
    assert.deepEqual(year, { year: 1990, item: 'Q2' })
  })
})

describe('settling the first-published year', () => {
  const ol = (year) => ({ year, source: 'Open Library' })
  const wd = (year) => ({ year, item: 'Q1' })
  test('Wikidata missing: the other year stands', () => {
    assert.deepEqual(settleFirstPublished(ol(1977), null, 1987), { year: 1977, source: 'Open Library', choices: [] })
  })
  test('only Wikidata has one: it is used', () => {
    assert.deepEqual(settleFirstPublished(ol(null), wd(1977), 1987), { year: 1977, source: 'Wikidata', choices: [] })
  })
  test('within two years: the other year stands', () => {
    assert.deepEqual(settleFirstPublished(ol(2000), wd(2001), 2005), { year: 2000, source: 'Open Library', choices: [] })
  })
  test('far apart: neither, both offered, earliest first', () => {
    assert.deepEqual(settleFirstPublished(ol(1634), wd(1977), 1987), {
      year: null,
      source: null,
      choices: [{ year: 1634, source: 'Open Library' }, { year: 1977, source: 'Wikidata' }],
    })
  })
  test('a Wikidata year after this edition is ignored', () => {
    assert.deepEqual(settleFirstPublished(ol(1983), wd(2006), 1990), { year: 1983, source: 'Open Library', choices: [] })
  })
})

describe('Save waits for a pick', () => {
  const form = {
    title: 'Song of Solomon',
    people: [{ last: 'Morrison', first: 'Toni' }],
    firstPublished: '',
    pickFirstPublished: true,
    editionYear: '1987',
    pages: '',
    series: [],
    publisherSeries: [],
    acquiredYear: '',
    workId: '',
  }
  test('not picked yet', () => assert.match(addProblem(form), /Tap the first-published year/))
  test('picked', () => assert.equal(addProblem({ ...form, firstPublished: '1977', pickFirstPublished: false }), ''))
  test('Neither', () => assert.equal(addProblem({ ...form, pickFirstPublished: false }), ''))
  test('joined to another edition: its year is used', () => assert.equal(addProblem({ ...form, workId: 'w1' }), ''))
})

describe('first-published review file', async () => {
  const { parseYearReview } = await import('../scripts/lib/year-review.mjs')
  const file = [
    '- [x] 1977 · Song of Solomon · Toni Morrison · app 1634, Wikidata 1977 · id:3f2a9c1b',
    '- [x] 1594 · Henry VI, Part 2 · William Shakespeare · app none, Wikidata 1623 · first printed 1594 · id:aa00bb11',
    '- [ ] 2006 · Blind Willow, Sleeping Woman · Haruki Murakami · app 2006, Wikidata 1983 · the story · id:5e7b7185',
  ].join('\n')
  test('ticked lines saved, unticked counted', () => {
    const { save, unticked, problems } = parseYearReview(file)
    assert.deepEqual(problems, [])
    assert.equal(unticked, 1)
    assert.deepEqual(save, [
      { idStart: '3f2a9c1b', year: 1977, title: 'Song of Solomon', app: 1634, wikidata: 1977 },
      { idStart: 'aa00bb11', year: 1594, title: 'Henry VI, Part 2', app: null, wikidata: 1623 },
    ])
  })
  test('a mistyped year stops it', () => {
    assert.match(parseYearReview('- [x] 19777 · X · Y · app 1, Wikidata 2 · id:3f2a9c1b').problems[0], /isn't a year/)
  })
})
