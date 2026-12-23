/**
 * Colours of the status labels, one entry per meaning.
 *
 * Each entry pairs a light tint with the 700 shade of the same colour. That shade is dark
 * in the light theme and bright in the dark theme, so the text stays readable on both. The
 * 400 shades don't change with the theme, and the 600 shades of red and amber stay too dark
 * for a dark card. `contrast.test.ts` measures every entry against the tokens in `index.css`.
 *
 * `rising` and `falling` follow the reader's market colour convention. All other tones are
 * about severity and never flip. The border colour only shows on a label that has a border.
 */
export const LABEL_TONES = {
  success: 'border-gain-500/40 bg-gain-500/20 text-gain-700',
  danger: 'border-loss-500/40 bg-loss-500/20 text-loss-700',
  warning: 'border-warning-500/40 bg-warning-500/20 text-warning-700',
  info: 'border-info-500/40 bg-info-500/20 text-info-700',
  neutral: 'border-muted-500/40 bg-muted-500/20 text-muted-700',
  brand: 'border-brand-500/40 bg-brand-500/20 text-brand-700',
  rising: 'border-rising-500/40 bg-rising-500/20 text-rising-700',
  falling: 'border-falling-500/40 bg-falling-500/20 text-falling-700',
} as const

export type LabelTone = keyof typeof LABEL_TONES
