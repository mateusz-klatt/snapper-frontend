import React from 'react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import { useDecideOrderProposal, useOrderProposals } from '../../hooks/queries/orders'
import { useWallets } from '../../hooks/queries/wallets'
import { useAppStore } from '../../stores/app'
import { APIError } from '../../lib/api/error'
import { formatDateTime } from '../../lib/dateFormat'
import { LABEL_TONES } from '../../lib/labelTones'
import { formatPrice, formatQuantity, intlLocaleFromLanguage } from '../../lib/numberFormat'
import { formatQuoted } from '../positions/instrumentQuote'
import type { AppLocale } from '../../i18n/types'
import type { OrderProposal } from '../../types/api'

const usd = (value: number): string => formatQuoted(value, 'USD', { maximumFractionDigits: 8 })

const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className='flex justify-between gap-4'>
    <dt className='text-muted-500'>{label}</dt>
    <dd className='break-words text-end font-medium text-alpine-900'>{children}</dd>
  </div>
)

const ProposalFacts: React.FC<{ proposal: OrderProposal }> = ({ proposal }) => {
  const { t, i18n } = useTranslation('orders')
  const { data: wallets } = useWallets()
  const locale = intlLocaleFromLanguage(i18n.language)
  const wallet = wallets?.payload.find(w => w.public_id === proposal.wallet_public_id)
  const price = (value: number) => formatPrice(value, { locale, exchange: proposal.exchange }).text
  const unitPrice = proposal.price_now_usd ?? proposal.reference_price_usd

  return (
    <dl className='space-y-1'>
      <Fact label={t('newOrderModal.fields.wallet')}>
        {wallet?.label ?? proposal.wallet_public_id}
      </Fact>
      <Fact label={t('newOrderModal.fields.exchange')}>{proposal.exchange}</Fact>
      <Fact label={t('newOrderModal.fields.quantity')}>
        {formatQuantity(proposal.quantity, { locale }).text}
      </Fact>
      <Fact label={t('newOrderModal.fields.orderType')}>
        {t(`newOrderModal.orderTypeOptions.${proposal.order_type}`, {
          defaultValue: proposal.order_type,
        })}
      </Fact>
      {proposal.price === null ? null : (
        <Fact label={t('newOrderModal.fields.price')}>{price(proposal.price)}</Fact>
      )}
      {proposal.stop_price === null ? null : (
        <Fact label={t('newOrderModal.fields.stopPrice')}>{price(proposal.stop_price)}</Fact>
      )}
      {proposal.leverage === null ? null : (
        <Fact label={t('orderCard.leverage')}>
          {t('orderCard.leverageValue', { leverage: proposal.leverage })}
        </Fact>
      )}
      <Fact label={t('newOrderModal.fields.value')}>{usd(proposal.quantity * unitPrice)}</Fact>
      <Fact label={t('proposals.priceThen')}>{usd(proposal.reference_price_usd)}</Fact>
      <Fact label={t('proposals.priceNow')}>
        {proposal.price_now_usd === null ? '—' : usd(proposal.price_now_usd)}
      </Fact>
    </dl>
  )
}

interface ProposalCardProps {
  proposal: OrderProposal
  busy: boolean
  onDecide: (publicId: string, decision: 'confirm' | 'reject') => void
}

const ProposalCard: React.FC<ProposalCardProps> = ({ proposal, busy, onDecide }) => {
  const { t, i18n } = useTranslation('orders')
  const titleId = `proposal-${proposal.proposal_public_id}`

  return (
    <li
      aria-labelledby={titleId}
      className='space-y-3 rounded-xl border border-dark-600 bg-alpine-50 p-4 text-sm'
    >
      <div className='flex flex-wrap items-center gap-3'>
        <span
          className={clsx(
            'rounded-md px-3 py-1 text-lg font-bold uppercase',
            proposal.mode === 'live' ? LABEL_TONES.danger : LABEL_TONES.info
          )}
        >
          {t(`newOrderModal.modeOptions.${proposal.mode}`, { defaultValue: proposal.mode })}
        </span>
        <h4 id={titleId} className='text-lg font-semibold text-alpine-900'>
          <span className={proposal.side === 'buy' ? 'text-rising-700' : 'text-falling-700'}>
            {t(`newOrderModal.sideOptions.${proposal.side}`, { defaultValue: proposal.side })}
          </span>{' '}
          {proposal.instrument}
        </h4>
        {proposal.reduce_only ? <span>{t('orderCard.reduceOnly')}</span> : null}
        {proposal.post_only ? <span>{t('newOrderModal.fields.postOnly')}</span> : null}
      </div>
      <ProposalFacts proposal={proposal} />
      <figure className='rounded-md border border-dark-600 p-3'>
        <figcaption className='text-xs text-muted-500'>{t('proposals.reason')}</figcaption>
        <blockquote dir='auto' className='mt-1 whitespace-pre-wrap break-words text-alpine-900'>
          {proposal.reason}
        </blockquote>
      </figure>
      <p className='text-xs text-muted-500'>
        {t('proposals.validUntil', {
          time: formatDateTime(new Date(proposal.expires_at), i18n.language as AppLocale),
        })}
      </p>
      <div className='flex gap-3'>
        <button
          type='button'
          disabled={busy}
          onClick={() => onDecide(proposal.proposal_public_id, 'reject')}
          className='flex-1 rounded-md border border-dark-600 px-4 py-2 font-medium text-alpine-900 hover:bg-dark-700 disabled:cursor-not-allowed disabled:opacity-50'
        >
          {t('proposals.reject')}
        </button>
        <button
          type='button'
          disabled={busy}
          onClick={() => onDecide(proposal.proposal_public_id, 'confirm')}
          className='flex-1 rounded-md bg-primary-600 px-4 py-2 font-medium text-white hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50'
        >
          {t('newOrderModal.buttons.confirmOrder')}
        </button>
      </div>
    </li>
  )
}

/** What came of the last decision. The proposal itself has left the list by then. */
const Outcome: React.FC<{ decision: ReturnType<typeof useDecideOrderProposal> }> = ({
  decision,
}) => {
  const { t } = useTranslation('orders')

  if (decision.isError) {
    const isGone = decision.error instanceof APIError && decision.error.status === 409

    return <p role='alert'>{t(isGone ? 'proposals.gone' : 'proposals.tryAgain')}</p>
  }

  const result = decision.data?.payload

  if (result?.status === 'confirmed') return <p role='status'>{t('proposals.confirmed')}</p>
  if (result?.status !== 'refused') return null

  return (
    <p role='alert'>
      {result.refusal_code === 'proposal_price_moved'
        ? t('proposals.moved')
        : t('proposals.refused', { code: result.refusal_code })}
    </p>
  )
}

/** Orders that an assistant proposed. Nothing is ordered until the user confirms here. */
export const OrderProposals: React.FC = () => {
  const { t } = useTranslation('orders')
  const asOf = useAppStore(s => s.asOf)
  const { data: proposals = [] } = useOrderProposals()
  const decision = useDecideOrderProposal()
  const waiting = proposals.filter(p => p.status === 'waiting')

  if (asOf || (waiting.length === 0 && decision.isIdle)) return null

  return (
    <section aria-labelledby='order-proposals-title' className='space-y-3 text-sm'>
      <h3 id='order-proposals-title' className='font-semibold text-alpine-900'>
        {t('proposals.title')} ({waiting.length})
      </h3>
      <Outcome decision={decision} />
      <ul className='space-y-2'>
        {waiting.map(proposal => (
          <ProposalCard
            key={proposal.proposal_public_id}
            proposal={proposal}
            busy={decision.isPending}
            onDecide={(publicId, choice) => decision.mutate({ publicId, decision: choice })}
          />
        ))}
      </ul>
    </section>
  )
}
