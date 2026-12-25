import React, { useState } from 'react'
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

const ProposalSummaryHeader: React.FC<{ proposal: OrderProposal; titleId: string }> = ({
  proposal,
  titleId,
}) => {
  const { t } = useTranslation('orders')

  return (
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
  )
}

const ProposalReason: React.FC<{ reason: string }> = ({ reason }) => {
  const { t } = useTranslation('orders')

  return (
    <figure className='rounded-md border border-dark-600 p-3'>
      <figcaption className='text-xs text-muted-500'>{t('proposals.reason')}</figcaption>
      <blockquote
        dir='auto'
        className='mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-alpine-900'
      >
        {reason}
      </blockquote>
    </figure>
  )
}

interface ProposalCardProps {
  proposal: OrderProposal
  busy: boolean
  onReviewConfirm: (proposal: OrderProposal) => void
  onReject: (publicId: string) => void
}

const ProposalCard: React.FC<ProposalCardProps> = ({
  proposal,
  busy,
  onReviewConfirm,
  onReject,
}) => {
  const { t, i18n } = useTranslation('orders')
  const titleId = `proposal-${proposal.proposal_public_id}`

  return (
    <li
      aria-labelledby={titleId}
      className='space-y-3 rounded-xl border border-dark-600 bg-alpine-50 p-4 text-sm'
    >
      <ProposalSummaryHeader proposal={proposal} titleId={titleId} />
      <ProposalFacts proposal={proposal} />
      <ProposalReason reason={proposal.reason} />
      <p className='text-xs text-muted-500'>
        {t('proposals.validUntil', {
          time: formatDateTime(new Date(proposal.expires_at), i18n.language as AppLocale),
        })}
      </p>
      {proposal.status === 'confirming' ? (
        <p role='status' className='font-medium text-alpine-900'>
          {t('proposals.confirming')}
        </p>
      ) : (
        <div className='flex gap-3'>
          <button
            type='button'
            disabled={busy}
            onClick={() => onReject(proposal.proposal_public_id)}
            className='flex-1 rounded-md border border-dark-600 px-4 py-2 font-medium text-alpine-900 hover:bg-dark-700 disabled:cursor-not-allowed disabled:opacity-50'
          >
            {t('proposals.reject')}
          </button>
          <button
            type='button'
            disabled={busy}
            onClick={() => onReviewConfirm(proposal)}
            className='flex-1 rounded-md bg-primary-600 px-4 py-2 font-medium text-white hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50'
          >
            {t('newOrderModal.buttons.confirmOrder')}
          </button>
        </div>
      )}
    </li>
  )
}

interface ConfirmDialogProps {
  proposal: OrderProposal
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

const ConfirmProposalDialog: React.FC<ConfirmDialogProps> = ({
  proposal,
  busy,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation('orders')
  const titleId = 'order-proposal-confirm-title'

  return (
    <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4'>
      <div
        role='dialog'
        aria-modal='true'
        aria-labelledby={titleId}
        className='w-full max-w-md space-y-3 rounded-xl border border-dark-600 bg-alpine-50 p-5 text-sm shadow-xl'
      >
        <h3 className='text-base font-semibold text-alpine-900'>{t('proposals.reviewTitle')}</h3>
        <ProposalSummaryHeader proposal={proposal} titleId={titleId} />
        <ProposalFacts proposal={proposal} />
        <ProposalReason reason={proposal.reason} />
        <div className='flex gap-3 pt-1'>
          <button
            type='button'
            onClick={onCancel}
            className='flex-1 rounded-md border border-dark-600 px-4 py-2 font-medium text-alpine-900 hover:bg-dark-700'
          >
            {t('newOrderModal.buttons.cancel')}
          </button>
          <button
            type='button'
            disabled={busy}
            onClick={onConfirm}
            className='flex-1 rounded-md bg-primary-600 px-4 py-2 font-medium text-white hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50'
          >
            {t('newOrderModal.buttons.confirmOrder')}
          </button>
        </div>
      </div>
    </div>
  )
}

const Outcome: React.FC<{ decision: ReturnType<typeof useDecideOrderProposal> }> = ({
  decision,
}) => {
  const { t } = useTranslation('orders')

  if (decision.isError) {
    if (decision.error instanceof APIError && decision.error.status === 409) {
      return <p role='alert'>{t('proposals.gone')}</p>
    }

    if (decision.error instanceof APIError && decision.error.status === 503) {
      return <p role='alert'>{t('proposals.tryAgain')}</p>
    }

    return <p role='alert'>{t('proposals.outcomeUnknown')}</p>
  }

  const result = decision.data?.payload

  if (result?.status === 'confirmed') return <p role='status'>{t('proposals.confirmed')}</p>
  if (result?.status === 'confirming') return <p role='status'>{t('proposals.outcomeUnknown')}</p>
  if (result?.status !== 'refused') return null

  return (
    <p role='alert'>
      {result.refusal_code === 'proposal_price_moved'
        ? t('proposals.moved')
        : t('proposals.refused', { code: result.refusal_code })}
    </p>
  )
}

export const OrderProposals: React.FC = () => {
  const { t } = useTranslation('orders')
  const asOf = useAppStore(s => s.asOf)
  const { data: proposals = [] } = useOrderProposals()
  const decision = useDecideOrderProposal()
  const [selected, setSelected] = useState<OrderProposal | null>(null)
  const open = proposals.filter(p => p.status === 'waiting' || p.status === 'confirming')

  if (asOf || (open.length === 0 && decision.isIdle)) return null

  return (
    <section aria-labelledby='order-proposals-title' className='space-y-3 text-sm'>
      <h3 id='order-proposals-title' className='font-semibold text-alpine-900'>
        {t('proposals.title')} ({open.length})
      </h3>
      <Outcome decision={decision} />
      <ul className='space-y-2'>
        {open.map(proposal => (
          <ProposalCard
            key={proposal.proposal_public_id}
            proposal={proposal}
            busy={decision.isPending}
            onReviewConfirm={frozen => setSelected(frozen)}
            onReject={publicId => decision.mutate({ publicId, decision: 'reject' })}
          />
        ))}
      </ul>
      {selected ? (
        <ConfirmProposalDialog
          proposal={selected}
          busy={decision.isPending}
          onCancel={() => setSelected(null)}
          onConfirm={() => {
            const publicId = selected.proposal_public_id

            setSelected(null)
            decision.mutate({ publicId, decision: 'confirm' })
          }}
        />
      ) : null}
    </section>
  )
}
