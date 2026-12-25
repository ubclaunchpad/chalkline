import { catalog, type CatalogEntry, type ComponentKind } from './catalog'

export interface ComponentGroup {
  id: string
  label: string
  kinds: readonly ComponentKind[]
}

/**
 * How the components panel groups kinds. The catalog has no category field,
 * so the grouping lives with the panel. Every kind belongs to exactly one
 * group; groups.test.ts checks that against the catalog.
 */
export const COMPONENT_GROUPS: readonly ComponentGroup[] = [
  {
    id: 'traffic',
    label: 'Clients and traffic',
    kinds: ['client', 'cdn', 'load_balancer', 'api_gateway'],
  },
  {
    id: 'compute',
    label: 'Compute',
    kinds: ['service', 'serverless_function', 'scheduler'],
  },
  {
    id: 'data',
    label: 'Data and storage',
    kinds: ['database', 'cache', 'object_storage'],
  },
  { id: 'messaging', label: 'Messaging', kinds: ['queue', 'pubsub'] },
  {
    id: 'platform',
    label: 'Platform and external',
    kinds: ['auth', 'monitoring', 'external_service'],
  },
]

// Underscores count as spaces, so kind ids like object_storage match too.
const normalize = (text: string) =>
  text.replaceAll('_', ' ').trim().toLowerCase()

/** True when every word of the query appears in the label, kind or description. */
export const matchesQuery = (entry: CatalogEntry, query: string): boolean => {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  const haystack = normalize(
    `${entry.label} ${entry.kind} ${entry.description}`,
  )
  return words.every((word) => haystack.includes(word))
}

export interface GroupedEntries {
  group: ComponentGroup
  entries: readonly CatalogEntry[]
}

/** Groups in panel order, each with its matching entries; empty groups are dropped. */
export const groupEntries = (
  query: string,
  entries: readonly CatalogEntry[] = catalog,
): GroupedEntries[] => {
  const byKind = new Map(entries.map((entry) => [entry.kind, entry]))
  return COMPONENT_GROUPS.map((group) => ({
    group,
    entries: group.kinds
      .map((kind) => byKind.get(kind))
      .filter(
        (entry): entry is CatalogEntry =>
          entry !== undefined && matchesQuery(entry, query),
      ),
  })).filter(({ entries: matched }) => matched.length > 0)
}
