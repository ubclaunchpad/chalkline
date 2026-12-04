import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CATALOG,
  type ComponentData,
  type KindDefinition,
} from '../catalog/catalog.ts'
import { validateComponent } from '../catalog/validate.ts'
import {
  CARD,
  CARD_TOKENS,
  DETAIL_MAX_CHARACTERS,
  DETAIL_WIDTH,
  NAME_WIDTH,
  cardTexts,
  fitText,
} from './cardLook.ts'
import { describeComponent } from './describe.ts'

// The dark theme is the first block of tokens in index.css; the light theme
// follows under [data-theme='light'].
function darkToken(name: string): string | undefined {
  const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
  const darkBlock = css.split("[data-theme='light']")[0]
  return new RegExp(`--chalkline-color-${name}:\\s*(#[0-9a-fA-F]{6})`)
    .exec(darkBlock)?.[1]
    ?.toLowerCase()
}

describe('card tokens', () => {
  it.each([
    ['fill', 'surface'],
    ['border', 'border'],
    ['name', 'ink'],
    ['detail', 'ink-muted'],
    ['chipIcon', 'on-accent'],
  ] as const)('keeps %s equal to the %s token in index.css', (key, token) => {
    expect(CARD_TOKENS[key]).toBe(darkToken(token))
  })
})

describe('card layout', () => {
  // Excalidraw draws Nunito text 1.35 lines tall.
  const lineHeight = (fontSize: number) => fontSize * 1.35

  it('puts the chip on the left and both lines beside it', () => {
    expect(CARD.icon.x + CARD.icon.size).toBeLessThan(CARD.name.x)
    expect(CARD.detail.x).toBe(CARD.name.x)
    expect(CARD.name.x + NAME_WIDTH).toBe(CARD.width - CARD.padding)
    expect(CARD.detail.x + DETAIL_WIDTH).toBe(CARD.width - CARD.padding)
  })

  it('centres the chip and the two lines vertically', () => {
    const middle = CARD.height / 2
    expect(CARD.icon.y + CARD.icon.size / 2).toBe(middle)
    const top = CARD.name.y
    const bottom = CARD.detail.y + lineHeight(CARD.detail.fontSize)
    expect(Math.abs((top + bottom) / 2 - middle)).toBeLessThanOrEqual(1)
    expect(CARD.name.y + lineHeight(CARD.name.fontSize)).toBeLessThanOrEqual(
      CARD.detail.y,
    )
  })

  it('centres the icon on its chip', () => {
    expect((CARD.icon.size - CARD.icon.glyph) % 2).toBe(0)
  })
})

describe('fitText', () => {
  it('leaves text that fits unchanged', () => {
    expect(fitText('orders', 18)).toBe('orders')
    expect(fitText('a'.repeat(18), 18)).toBe('a'.repeat(18))
  })

  it('cuts longer text and ends it with an ellipsis', () => {
    expect(fitText('a'.repeat(19), 18)).toBe(`${'a'.repeat(17)}…`)
  })

  it('does not leave a space before the ellipsis', () => {
    expect(fitText('Payments service v2', 10)).toBe('Payments…')
  })

  it('puts text on one line', () => {
    expect(fitText('  orders\n  primary  ', 18)).toBe('orders primary')
  })

  it('counts an emoji as one character', () => {
    expect(fitText('🙂🙂🙂', 2)).toBe('🙂…')
  })

  it('handles empty text', () => {
    expect(fitText('', 18)).toBe('')
  })
})

describe('cardTexts', () => {
  const database: ComponentData = {
    v: 1,
    kind: 'database',
    name: 'orders',
    props: { engine: 'PostgreSQL', replicas: 3 },
  }

  it('shows the name and the key setting', () => {
    expect(cardTexts(database)).toEqual({
      name: 'orders',
      detail: 'PostgreSQL',
    })
  })

  // New components are named after their kind, numbered when taken
  // ("Database 2"), so a new card never shows a shortened name.
  it.each(Object.values(CATALOG).map((kind) => kind.label))(
    'shows the default name "%s 99" in full',
    (label) => {
      expect(cardTexts({ ...database, name: `${label} 99` }).name).toBe(
        `${label} 99`,
      )
    },
  )

  it('shortens a long name', () => {
    expect(
      cardTexts({ ...database, name: 'Primary orders database' }).name,
    ).toBe('Primary orders databa…')
  })

  // The secondary text shows one setting (sometimes with a word added, like
  // "Pull CDN"), so every option of every choice setting must show in full.
  it('shows every choice of every setting in full on the secondary line', () => {
    for (const [kind, definition] of Object.entries(CATALOG)) {
      const settings: KindDefinition['settings'] = definition.settings
      const defaults = Object.fromEntries(
        Object.entries(settings).map(([key, setting]) => [
          key,
          setting.default,
        ]),
      )
      for (const [key, setting] of Object.entries(settings)) {
        const options: readonly string[] =
          setting.type === 'choice' ? setting.options : []
        for (const option of options) {
          const result = validateComponent({
            v: 1,
            kind,
            name: 'Example',
            props: { ...defaults, [key]: option },
          })
          if (!result.ok) {
            throw new Error(result.problems.join('; '))
          }
          expect(cardTexts(result.data).detail).toBe(
            describeComponent(result.data),
          )
        }
      }
    }
  })

  it('shortens a long secondary line', () => {
    expect(fitText('x'.repeat(30), DETAIL_MAX_CHARACTERS)).toHaveLength(
      DETAIL_MAX_CHARACTERS,
    )
  })
})
