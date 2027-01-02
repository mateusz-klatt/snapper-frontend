import React from 'react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import { useFuturesKeeperRounds } from '../../hooks/queries/orders'
import { useAppStore } from '../../stores/app'
import { formatDateTime } from '../../lib/dateFormat'
import { LABEL_TONES } from '../../lib/labelTones'
import {
  formatMoney,
  formatPrice,
  formatQuantity,
  intlLocaleFromLanguage,
  type SignDisplay,
} from '../../lib/numberFormat'
import { NumericValue } from '../../components/NumericValue'
import type { AppLocale } from '../../i18n/types'
import type { FuturesKeeperRound } from '../../types/api'

const USD = 'USD'
const USD_DIGITS = 4

const OUTCOME_TONES: Record<FuturesKeeperRound['outcome'], string> = {
  in_progress: LABEL_TONES.info,
  closed: LABEL_TONES.success,
  unknown: LABEL_TONES.warning,
  not_opened: LABEL_TONES.neutral,
}

interface FieldProps {
  label: string
  children: React.ReactNode
}

const Field: React.FC<FieldProps> = ({ label, children }) => (
  <div className='flex flex-col'>
    <dt className='text-xs text-muted-500'>{label}</dt>
    <dd className='text-alpine-900'>{children}</dd>
  </div>
)

/** Which result the card can show, and how to call it. */
const resultOf = (round: FuturesKeeperRound) => {
  if (round.result_with_funding_usd !== null) {
    return { label: 'resultWithFunding', value: round.result_with_funding_usd } as const
  }

  const hasOpenFunding = round.result_usd !== null && round.funding_status !== 'none'

  return {
    label: hasOpenFunding ? 'resultWithoutFunding' : 'result',
    value: round.result_usd,
  } as const
}

const RoundCard: React.FC<{ round: FuturesKeeperRound }> = ({ round }) => {
  const { t, i18n } = useTranslation('orders')
  const locale = intlLocaleFromLanguage(i18n.language)
  const language = i18n.language as AppLocale
  const unknown = t('futuresRounds.unknown')
  const price = (value: string | null) =>
    value === null ? (
      unknown
    ) : (
      <NumericValue formatted={formatPrice(Number(value), { locale, exchange: round.exchange })} />
    )
  const usd = (value: string, signDisplay?: SignDisplay) => (
    <>
      <NumericValue
        formatted={formatMoney(Number(value), {
          locale,
          currency: USD,
          fractionDigits: USD_DIGITS,
          signDisplay,
        })}
      />{' '}
      {USD}
    </>
  )
  const time = (value: string) => formatDateTime(new Date(value), language)
  const unread = round.funding_status === 'unassigned' ? 'unassigned' : 'unknown'
  const result = resultOf(round)

  return (
    <li className='rounded-xl border border-dark-600 bg-alpine-50 p-4 text-sm'>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
        <span className='font-semibold text-alpine-900'>{round.instrument}</span>
        <span className={round.side === 'buy' ? 'text-rising-700' : 'text-falling-700'}>
          {t(`newOrderModal.sideOptions.${round.side}`, { defaultValue: round.side })}
        </span>
        <span className={clsx('rounded-full px-2 py-1 text-xs font-medium', LABEL_TONES.brand)}>
          {t(`futuresRounds.initiator.${round.initiator}`)}
        </span>
        <span className={clsx('rounded-full px-2 py-1 text-xs font-medium', LABEL_TONES.neutral)}>
          {t(`futuresRounds.mode.${round.mode}`)}
        </span>
        <span
          className={clsx(
            'rounded-full px-2 py-1 text-xs font-medium',
            OUTCOME_TONES[round.outcome]
          )}
        >
          {t(`futuresRounds.outcome.${round.outcome}`)}
        </span>
        <span className='text-xs text-muted-500'>{t('futuresRounds.readOnly')}</span>
      </div>
      <dl className='mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4'>
        <Field label={t('futuresRounds.size')}>
          <NumericValue formatted={formatQuantity(Number(round.opened_size), { locale })} />
          {' / '}
          <NumericValue formatted={formatQuantity(Number(round.size), { locale })} />
        </Field>
        <Field label={t('futuresRounds.entry')}>{price(round.entry_price)}</Field>
        <Field label={t('futuresRounds.exit')}>{price(round.exit_price)}</Field>
        <Field label={t('futuresRounds.fee')}>
          {usd(round.fee_usd)}
          {round.fee_source === 'estimated' ? ` (${t('futuresRounds.feeEstimated')})` : null}
        </Field>
        {round.funding_status === 'none' ? null : (
          <Field label={t('futuresRounds.funding')}>
            {round.funding_usd === null
              ? t(`futuresRounds.fundingStatus.${unread}`)
              : usd(round.funding_usd, 'exceptZero')}
            {round.funding_usd !== null && round.funding_status === 'partial'
              ? ` (${t('futuresRounds.fundingStatus.partial')})`
              : null}
          </Field>
        )}
        <Field label={t(`futuresRounds.${result.label}`)}>
          {result.value === null ? unknown : usd(result.value)}
        </Field>
        <Field label={t('futuresRounds.opened')}>{time(round.opened_at)}</Field>
        <Field label={t('futuresRounds.finished')}>
          {round.finished_at === null ? unknown : time(round.finished_at)}
        </Field>
        <Field label={t('futuresRounds.updated')}>{time(round.updated_at)}</Field>
      </dl>
    </li>
  )
}

/**
 * Rounds of the futures loop. The loop sends its own orders and keeps its own journal,
 * so they are not in the order list. They are read only: there is no cancel button,
 * because nothing here can cancel them.
 */
export const FuturesKeeperRounds: React.FC = () => {
  const { t } = useTranslation('orders')
  const asOf = useAppStore(s => s.asOf)
  const { data: rounds = [], isLoading, isError } = useFuturesKeeperRounds()

  if (asOf) return null

  return (
    <section aria-labelledby='futures-rounds-title' className='space-y-3'>
      <div>
        <h3 id='futures-rounds-title' className='text-sm font-semibold text-alpine-900'>
          {t('futuresRounds.title')}
        </h3>
        <p className='text-xs text-muted-500'>{t('futuresRounds.notice')}</p>
      </div>
      {isLoading ? <p className='text-sm text-muted-500'>{t('futuresRounds.loading')}</p> : null}
      {isError ? (
        <p role='alert' className='text-sm text-loss-700'>
          {t('futuresRounds.error')}
        </p>
      ) : null}
      {!isLoading && !isError && rounds.length === 0 ? (
        <p className='text-sm text-muted-500'>{t('futuresRounds.empty')}</p>
      ) : null}
      {rounds.length > 0 ? (
        <ul className='space-y-2'>
          {rounds.map(round => (
            <RoundCard key={round.round_public_id} round={round} />
          ))}
        </ul>
      ) : null}
    </section>
  )
}
