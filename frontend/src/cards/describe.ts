// The short secondary text shown under a component's name on its card: the
// one setting that best says what the component is, such as its engine or
// provider. Built only from the component's validated settings.

import type { ComponentData } from '../catalog/catalog.ts'

/** The card's secondary text, e.g. "PostgreSQL" for a database. */
export function describeComponent(data: ComponentData): string {
  switch (data.kind) {
    case 'client':
      return data.props.platform
    case 'cdn':
      return `${data.props.mode} CDN`
    case 'load_balancer':
      return data.props.layer
    case 'api_gateway':
      return data.props.auth
    case 'service':
      return data.props.protocol
    case 'database':
    case 'cache':
    case 'queue':
    case 'pubsub':
    case 'scheduler':
      return data.props.engine
    case 'object_storage':
    case 'serverless_function':
      return data.props.provider
    case 'auth':
      return data.props.protocol
    case 'external_service':
      return data.props.category
    case 'monitoring':
      return data.props.tool
  }
}
