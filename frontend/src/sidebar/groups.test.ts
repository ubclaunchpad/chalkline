import { describe, expect, it } from 'vitest'
import { catalog, type CatalogEntry } from './catalog'
import { COMPONENT_ICONS } from './componentIcons'
import { COMPONENT_GROUPS, groupEntries, matchesQuery } from './groups'

const entry = (kind: string): CatalogEntry => {
  const found = catalog.find((candidate) => candidate.kind === kind)
  if (!found) throw new Error(`no catalog entry for ${kind}`)
  return found
}

describe('COMPONENT_GROUPS', () => {
  it('puts every catalog kind in exactly one group', () => {
    const grouped = COMPONENT_GROUPS.flatMap((group) => group.kinds)

    expect([...grouped].sort()).toEqual(
      catalog.map((candidate) => candidate.kind).sort(),
    )
    expect(new Set(grouped).size).toBe(grouped.length)
  })

  it('gives every group a unique id and a label', () => {
    const ids = COMPONENT_GROUPS.map((group) => group.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const group of COMPONENT_GROUPS) {
      expect(group.label.trim()).not.toBe('')
      expect(group.kinds.length).toBeGreaterThan(0)
    }
  })

  it('has an icon for every kind', () => {
    for (const { kind } of catalog) {
      expect(COMPONENT_ICONS[kind]).toBeTruthy()
    }
  })
})

describe('matchesQuery', () => {
  it('matches everything for an empty or blank query', () => {
    expect(matchesQuery(entry('cache'), '')).toBe(true)
    expect(matchesQuery(entry('cache'), '   ')).toBe(true)
  })

  it.each([
    ['cache', 'Cache'],
    ['CACHE', 'any case'],
    ['  load bal ', 'surrounding spaces and a partial word'],
    ['serverless function', 'words from the label'],
    ['object_storage', 'the kind id'],
    ['pub sub', 'the kind id split into words'],
  ])('matches "%s" (%s)', (query) => {
    const matches = catalog.filter((candidate) =>
      matchesQuery(candidate, query),
    )
    expect(matches.length).toBeGreaterThan(0)
  })

  it('matches words from the description', () => {
    expect(matchesQuery(entry('database'), 'queries')).toBe(true)
  })

  it('needs every word to match', () => {
    expect(matchesQuery(entry('database'), 'database zebra')).toBe(false)
  })

  it('does not match unrelated text', () => {
    expect(matchesQuery(entry('cache'), 'zzz')).toBe(false)
  })
})

describe('groupEntries', () => {
  it('returns every group in order with no query', () => {
    const groups = groupEntries('')

    expect(groups.map(({ group }) => group.id)).toEqual(
      COMPONENT_GROUPS.map((group) => group.id),
    )
    expect(groups.flatMap(({ entries }) => entries)).toHaveLength(
      catalog.length,
    )
  })

  it('keeps each group in its own kind order', () => {
    const [first] = groupEntries('')
    expect(first.entries.map((candidate) => candidate.kind)).toEqual(
      COMPONENT_GROUPS[0]?.kinds,
    )
  })

  it('drops groups with no matches', () => {
    const groups = groupEntries('queue')

    expect(groups.map(({ group }) => group.id)).toEqual(['messaging'])
    expect(groups[0]?.entries.map((candidate) => candidate.kind)).toEqual([
      'queue',
    ])
  })

  it('returns no groups when nothing matches', () => {
    expect(groupEntries('zzz')).toEqual([])
  })

  it('ignores entries that are not in the catalog list it was given', () => {
    const groups = groupEntries('', [entry('cache')])

    expect(groups).toHaveLength(1)
    expect(groups[0]?.entries).toEqual([entry('cache')])
  })
})
