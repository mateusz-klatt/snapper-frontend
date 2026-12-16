import { useTranslation } from 'react-i18next'

interface Props {
  isWarm: boolean
  sampleCount: number
  expected: number
  source: 'cache' | 'derived' | 'db'
  timeframe: string
}

export function CacheWarmingBanner({
  isWarm,
  sampleCount,
  expected,
  source,
  timeframe,
}: Readonly<Props>) {
  const { t } = useTranslation('market')
  const isDerived = source === 'derived'

  if (isWarm && !isDerived) {
    return null
  }

  const sourceLabel = t(`cacheBanner.sources.${source}`)
  const message = isDerived
    ? t('cacheBanner.derivedSnapshot', { timeframe, sourceLabel })
    : t('cacheBanner.message', { sampleCount, expected, sourceLabel })
  const colors = isDerived
    ? 'text-muted-500 bg-alpine-50 border-dark-600'
    : 'text-amber-700 bg-amber-50 border-amber-200'

  return (
    <div
      role='status'
      aria-live='polite'
      className={`flex items-center justify-between gap-2 px-3 py-1 text-xs border-b ${colors}`}
    >
      <span>{message}</span>{' '}
      <span className='font-mono text-[10px] opacity-70'>{isDerived ? sampleCount : source}</span>
    </div>
  )
}
