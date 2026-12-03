// Figma icons for each component kind (#76). The record type makes a new
// catalog kind fail to compile until it has an icon.
import apiGateway from '../assets/icons/api_gateway.svg'
import auth from '../assets/icons/auth.svg'
import cache from '../assets/icons/cache.svg'
import cdn from '../assets/icons/cdn.svg'
import clientWeb from '../assets/icons/client_web.svg'
import database from '../assets/icons/database.svg'
import externalService from '../assets/icons/external_service.svg'
import loadBalancer from '../assets/icons/load_balancer.svg'
import monitoring from '../assets/icons/monitoring.svg'
import objectStorage from '../assets/icons/object_storage.svg'
import pubsub from '../assets/icons/pubsub.svg'
import queue from '../assets/icons/queue.svg'
import scheduler from '../assets/icons/scheduler.svg'
import serverlessFunction from '../assets/icons/serverless_function.svg'
import service from '../assets/icons/service.svg'
import type { ComponentKind } from './catalog'

export const COMPONENT_ICONS: Readonly<Record<ComponentKind, string>> = {
  // The catalog has one client kind; the web icon stands for all clients.
  client: clientWeb,
  cdn,
  load_balancer: loadBalancer,
  api_gateway: apiGateway,
  service,
  database,
  cache,
  queue,
  object_storage: objectStorage,
  serverless_function: serverlessFunction,
  pubsub,
  auth,
  external_service: externalService,
  scheduler,
  monitoring,
}
