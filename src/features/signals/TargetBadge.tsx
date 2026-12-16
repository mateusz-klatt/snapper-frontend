import { useTranslation } from 'react-i18next'
import type { Signal } from '../../types/entities'
import { targetDirection } from './target'

const colors = {
  long: 'bg-rising-50 text-rising-800 border-rising-200',
  short: 'bg-falling-50 text-falling-800 border-falling-200',
  flat: 'bg-dark-600 text-alpine-900 border-muted-400',
}

export function TargetBadge({ signal }: Readonly<{ signal: Signal }>) {
  const { t } = useTranslation('signals')
  const direction = targetDirection(signal)
  const labels = {
    long: t('stats.long'),
    short: t('stats.short'),
    flat: t('stats.flat'),
  }

  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${colors[direction]}`}
    >
      {labels[direction]}
    </span>
  )
}
