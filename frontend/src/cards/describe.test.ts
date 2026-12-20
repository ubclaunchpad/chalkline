import { describe, expect, it } from 'vitest'
import {
  CATALOG,
  type ComponentData,
  type KindDefinition,
} from '../catalog/catalog.ts'
import { validateComponent } from '../catalog/validate.ts'
import { describeComponent } from './describe.ts'

// Builds valid component data from the catalog defaults plus overrides, so a
// test fails loudly if it uses a setting the catalog does not define.
function component(
  kind: keyof typeof CATALOG,
  props: Record<string, unknown> = {},
): ComponentData {
  const settings: KindDefinition['settings'] = CATALOG[kind].settings
  const defaults = Object.fromEntries(
    Object.entries(settings).map(([key, setting]) => [key, setting.default]),
  )
  const result = validateComponent({
    v: 1,
    kind,
    name: 'Example',
    props: { ...defaults, ...props },
  })
  if (!result.ok) {
    throw new Error(result.problems.join('; '))
  }
  return result.data
}

describe('describeComponent', () => {
  it.each([
    ['client', 'Web'],
    ['cdn', 'Pull CDN'],
    ['load_balancer', 'Layer 7'],
    ['api_gateway', 'JWT'],
    ['service', 'HTTP'],
    ['database', 'PostgreSQL'],
    ['cache', 'Redis'],
    ['queue', 'RabbitMQ'],
    ['object_storage', 'Amazon S3'],
    ['serverless_function', 'AWS Lambda'],
    ['pubsub', 'Kafka'],
    ['auth', 'OpenID Connect'],
    ['external_service', 'Other'],
    ['scheduler', 'cron'],
    ['monitoring', 'Prometheus'],
  ] as const)('shows the key setting of a default %s', (kind, expected) => {
    expect(describeComponent(component(kind))).toBe(expected)
  })

  it('covers every kind in the catalog', () => {
    for (const kind of Object.keys(CATALOG) as (keyof typeof CATALOG)[]) {
      expect(describeComponent(component(kind))).not.toBe('')
    }
  })

  it.each(['gRPC', 'WebSocket'])(
    'shows %s on a service with a saved protocol',
    (protocol) => {
      expect(describeComponent(component('service', { protocol }))).toBe(
        protocol,
      )
    },
  )

  it('follows the setting when it changes', () => {
    expect(
      describeComponent(component('database', { engine: 'MongoDB' })),
    ).toBe('MongoDB')
    expect(describeComponent(component('cdn', { mode: 'Push' }))).toBe(
      'Push CDN',
    )
  })
})
