import stylesheet from '../index.css?raw'
import { describe, expect, it } from 'vitest'
import { LABEL_TONES } from './labelTones'

type Rgb = readonly [number, number, number]
type Tokens = ReadonlyMap<string, Rgb>

interface Paint {
  readonly name: string
  readonly token: string
  readonly alpha: number
}

/** Smallest contrast that WCAG AA accepts for text of normal size. */
const WCAG_AA = 4.5

const CARD = 'alpine-50'
const PAGE = 'dark-900'
const INSET_PANEL = 'dark-700'

const COLOR_CLASS = /(?<![\w:/.-])((?:[a-z-]+:)*)(text|bg)-([a-z]+-\d+)(?:\/(\d+))?(?![\w/-])/g
/** Quotes are character codes, because check-no-comments takes a bare one for a string. */
const STRING_LITERAL = /\x27([^\x27\n]*)\x27|\x22([^\x22\n]*)\x22|\x60([^\x60]*)\x60/g

const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
  eager: true,
  import: 'default',
  query: '?raw',
}) as Record<string, string>

const withoutComments = (code: string): string =>
  code.replace(/[/][*][\s\S]*?[*][/]/g, comment => comment.replace(/[^\n]/g, ' '))

const channel = (hex: string, start: number): number =>
  Number.parseInt(hex.slice(start, start + 2), 16)

const tokensOf = (selector: string): Tokens => {
  const bodies = [...withoutComments(stylesheet).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, name = '']) => name.trim() === selector)
    .map(([, , body = '']) => body)
  const colors = [...bodies.join('\n').matchAll(/--color-([a-z]+-\d+):\s*#([0-9a-f]{6});/g)]

  if (colors.length === 0) throw new Error(`index.css has no colours in ${selector}`)

  return new Map(
    colors.map(([, name = '', hex = '']) => [
      name,
      [channel(hex, 0), channel(hex, 2), channel(hex, 4)],
    ])
  )
}

const cascade = (...layers: readonly Tokens[]): Tokens =>
  new Map(layers.flatMap(layer => [...layer]))

const light = tokensOf('@theme')
const dark = tokensOf('html.dark')
const risingRed = tokensOf("[data-color-convention='rising-red']")
const darkRisingRed = tokensOf("html.dark[data-color-convention='rising-red']")

const THEMES: readonly (readonly [string, Tokens])[] = [
  ['light', light],
  ['light, rising red', cascade(light, risingRed)],
  ['dark', cascade(light, dark)],
  ['dark, rising red', cascade(light, risingRed, dark, darkRisingRed)],
]

const colorOf = (tokens: Tokens, token: string): Rgb => {
  const color = tokens.get(token)

  if (color === undefined) throw new Error(`index.css has no colour ${token}`)

  return color
}

/** Lay a translucent colour over another one. */
const blend = (top: Rgb, alpha: number, below: Rgb): Rgb => [
  top[0] * alpha + below[0] * (1 - alpha),
  top[1] * alpha + below[1] * (1 - alpha),
  top[2] * alpha + below[2] * (1 - alpha),
]

const linear = (value: number): number => {
  const share = value / 255

  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
}

const luminance = ([red, green, blue]: Rgb): number =>
  0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)

const contrast = (first: Rgb, second: Rgb): number => {
  const [one, other] = [luminance(first), luminance(second)]

  return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05)
}

/** Colours of `index.css` that a class list paints with, plain or while hovered. */
const paints = (classes: string, kind: 'text' | 'bg', variant: '' | 'hover:' = ''): Paint[] =>
  [...classes.matchAll(COLOR_CLASS)].flatMap(
    ([name, itsVariant, itsKind, token = '', opacity = '100']) =>
      itsVariant === variant && itsKind === kind && light.has(token)
        ? [{ name, token, alpha: Number(opacity) / 100 }]
        : []
  )

const measure = (tokens: Tokens, text: Paint, fill: Paint | null, surface: string): number => {
  const below = colorOf(tokens, surface)
  const background = fill === null ? below : blend(colorOf(tokens, fill.token), fill.alpha, below)

  return contrast(blend(colorOf(tokens, text.token), text.alpha, background), background)
}

const weakest = (text: Paint, fill: Paint | null, surfaces: readonly string[]): string[] => {
  const [theme, ratio] = THEMES.flatMap(([name, tokens]) =>
    surfaces.map(surface => [name, measure(tokens, text, fill, surface)] as const)
  ).reduce((lowest, entry) => (entry[1] < lowest[1] ? entry : lowest))
  const place = fill === null ? '' : ` on ${fill.name}`

  return ratio < WCAG_AA ? [`${text.name}${place}: ${ratio.toFixed(2)} (${theme})`] : []
}

/**
 * Text colours of a class list that are too weak in some theme on some surface.
 *
 * Without a background of its own the text is measured on the bare surface. A hovered
 * element keeps every colour that its `hover:` classes don't replace. White text belongs to
 * the filled buttons, and this test doesn't judge their colours.
 */
const weakText = (classes: string, surfaces: readonly string[]): string[] => {
  const texts = paints(classes, 'text')
  const fills = paints(classes, 'bg')
  const hoverTexts = paints(classes, 'text', 'hover:')
  const hoverFills = paints(classes, 'bg', 'hover:')
  const keepsText = hoverTexts.length === 0 && !classes.includes('hover:text-white')
  const states = [
    [texts, fills],
    [keepsText ? texts : hoverTexts, hoverFills.length > 0 ? hoverFills : fills],
  ] as const
  const weak = states.flatMap(([stateTexts, stateFills]) =>
    stateTexts.flatMap(text =>
      (stateFills.length > 0 ? stateFills : [null]).flatMap(fill => weakest(text, fill, surfaces))
    )
  )

  return [...new Set(weak)]
}

/** Class lists that a template can produce: its fixed part with each quoted alternative. */
const templateLists = (template: string): string[] => {
  const fixed = template.replace(/\$\{[^}]*\}/g, ' ')
  const choices = [...template.matchAll(/\$\{([^}]*)\}/g)].flatMap(([, expression = '']) =>
    [...expression.matchAll(/\x27([^\x27]*)\x27/g)].map(([, choice = '']) => choice)
  )

  return choices.length === 0 ? [fixed] : choices.map(choice => `${fixed} ${choice}`)
}

const weakPlaces = (path: string, code: string): string[] => {
  const bare = withoutComments(code)

  return [...bare.matchAll(STRING_LITERAL)].flatMap(match => {
    const [, single, double, template] = match
    const lists = template === undefined ? [single ?? double ?? ''] : templateLists(template)
    const line = (): number => bare.slice(0, match.index).split('\n').length

    return lists.flatMap(classes =>
      weakText(classes, [CARD, PAGE]).map(problem => `${path}:${line()} ${problem}`)
    )
  })
}

describe('contrast of coloured text', () => {
  it('comes close to what a browser showed for the old label of a closed order', () => {
    const [text] = paints('text-muted-400', 'text')
    const [fill] = paints('bg-muted-900/20', 'bg')
    const ratio = (tokens: Tokens): number => measure(tokens, text as Paint, fill as Paint, CARD)

    expect(ratio(light)).toBeCloseTo(1.32, 1)
    expect(ratio(cascade(light, dark))).toBeCloseTo(1.19, 1)
  })

  it('reports a weak class with its place, also in a template and while hovered', () => {
    const code = [
      "const label = 'text-muted-400 bg-muted-900/20'",
      '/** A comment may name text-muted-400. */',
      "const tone = `px-2 ${up ? 'text-gain-700' : 'text-loss-600'}`",
      "const link = 'text-brand-700 hover:text-brand-900'",
    ].join('\n')

    expect(weakPlaces('Card.tsx', code)).toEqual([
      'Card.tsx:1 text-muted-400 on bg-muted-900/20: 1.19 (dark)',
      'Card.tsx:3 text-loss-600: 4.04 (dark)',
      'Card.tsx:4 hover:text-brand-900: 1.10 (dark)',
    ])
  })

  it('leaves white text and alternatives that never meet alone', () => {
    const code = [
      "const remove = 'bg-loss-50 text-loss-700 hover:bg-loss-800 hover:text-white'",
      "const preset = `p-1 ${on ? 'bg-brand-500 text-white' : 'text-muted-600'}`",
    ].join('\n')

    expect(weakPlaces('Button.tsx', code)).toEqual([])
  })

  it.each(Object.entries(LABEL_TONES))('keeps the %s label readable', (_tone, classes) => {
    expect(paints(classes, 'text')).toHaveLength(1)
    expect(paints(classes, 'bg')).toHaveLength(1)
    expect(weakText(classes, [CARD, PAGE, INSET_PANEL])).toEqual([])
  })

  it('finds no weak text colour in the sources', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(200)
    expect(Object.entries(sources).flatMap(([path, code]) => weakPlaces(path, code))).toEqual([])
  })
})
