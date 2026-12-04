import { COMPONENT_SIDEBAR_ID } from '../sidebar/catalog'

/**
 * Moves focus into the components panel: its search box when it has one,
 * otherwise the first draggable component. Kept outside the panel so the
 * panel's markup can change without touching callers.
 */
export const focusFirstComponent = (): void => {
  document
    .getElementById(COMPONENT_SIDEBAR_ID)
    ?.querySelector<HTMLElement>('input, [draggable="true"]')
    ?.focus()
}
