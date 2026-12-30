import React, { useState } from 'react'
import clsx from 'clsx'
import { AlertTriangle, Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { usePortfolioAccounts } from '../../hooks/queries/portfolio'
import { useAppStore } from '../../stores/app'
import { useAuthStore } from '../../stores/auth'
import { useNow } from '../../hooks/useNow'
import { deriveAccountTruth } from '../../lib/accountTruth'
import { classifiableMethodsForExchange, deriveReconciliation } from '../../lib/reconciliation'
import { OrderCardSkeleton } from '../../components/Skeleton'
import { EmptyState } from '../../components/ui'
import { NumericValue } from '../../components/NumericValue'
import { readDisplayFields } from '../../lib/displayFields'
import { formatDateTime } from '../../lib/dateFormat'
import {
  formatMoney,
  formatPrice,
  formatQuantity,
  intlLocaleFromLanguage,
  maxFractionDigits,
  priceFractionDigits,
  quantityFractionDigits,
  signedTone,
} from '../../lib/numberFormat'
import { quoteCurrency } from '../positions/instrumentQuote'
import type { AppLocale } from '../../i18n/types'
import { Permission } from '../../types/permissions.generated'
import { AccountTruthBadge } from './AccountTruthBadge'
import { ReconciliationBadge } from './ReconciliationBadge'
import { PortfolioTruthBanner } from './PortfolioTruthBanner'
import { ClassifyReconciliationDialog } from './ClassifyReconciliationDialog'
import type {
  AccountBalanceEntry,
  AccountPositionEntry,
  PortfolioAccountState,
} from '../../types/api'

/** How often the client re-derives authority as wall-clock time advances. */
const CLOCK_TICK_MS = 1_000

const accountKey = (account: PortfolioAccountState): string =>
  `${account.wallet_public_id}-${account.exchange}-${account.mode}`

/**
 * Format an ISO timestamp string, falling back to the raw value if it is not a
 * parseable date (defensive — a malformed timestamp must never crash the row).
 */
const formatTimestamp = (value: string, locale: AppLocale): string => {
  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? value : formatDateTime(date, locale)
}

const TONE_CLASS = {
  up: 'text-rising-700',
  down: 'text-falling-700',
  flat: 'text-muted-500',
} as const

const SYNTHETIC_COLLATERAL_KEYS = {
  flex_collateral_value: 'balance.syntheticCurrency.flexCollateralValue',
  cash_collateral_value: 'balance.syntheticCurrency.cashCollateralValue',
} as const

type SyntheticCollateralCurrency = keyof typeof SYNTHETIC_COLLATERAL_KEYS

const isSyntheticCollateralCurrency = (currency: string): currency is SyntheticCollateralCurrency =>
  Object.hasOwn(SYNTHETIC_COLLATERAL_KEYS, currency)

interface BalancesTableProps {
  balances: AccountBalanceEntry[] | null | undefined
  suffix: string
}

const BalancesTable: React.FC<Readonly<BalancesTableProps>> = ({ balances, suffix }) => {
  const { t, i18n } = useTranslation('accounts')
  const locale = intlLocaleFromLanguage(i18n.language)
  const noValue = t('noValue')

  if (balances == null || balances.length === 0) {
    return (
      <div className='text-sm text-muted-500' data-testid={`account-balances-empty-${suffix}`}>
        {t('sectionEmpty.balances')}
      </div>
    )
  }

  return (
    <table
      className='w-full text-left text-sm tabular-nums'
      data-testid={`account-balances-${suffix}`}
    >
      <thead>
        <tr className='text-muted-500'>
          <th className='py-1 pr-4 font-medium'>{t('balance.currency')}</th>
          <th className='py-1 pr-4 font-medium'>{t('balance.total')}</th>
          <th className='py-1 pr-4 font-medium'>{t('balance.free')}</th>
          <th className='py-1 font-medium'>{t('balance.used')}</th>
        </tr>
      </thead>
      <tbody className='font-mono text-alpine-900'>
        {balances.map(entry => {
          const quantityDecimals = readDisplayFields(entry).quantityDecimals
          const amount = (value: number) =>
            formatMoney(value, { locale, currency: entry.currency, quantityDecimals })
          const synthetic = isSyntheticCollateralCurrency(entry.currency)
          const currencyLabel = isSyntheticCollateralCurrency(entry.currency)
            ? t(SYNTHETIC_COLLATERAL_KEYS[entry.currency])
            : entry.currency
          const emptySubfield = synthetic ? '—' : noValue

          return (
            <tr key={entry.currency} data-testid={`account-balance-${suffix}-${entry.currency}`}>
              <td className={clsx('py-1 pr-4', synthetic && 'font-sans')}>{currencyLabel}</td>
              <td className='py-1 pr-4'>
                <NumericValue formatted={amount(entry.total)} />
              </td>
              <td className='py-1 pr-4'>
                {entry.free == null ? (
                  emptySubfield
                ) : (
                  <NumericValue formatted={amount(entry.free)} />
                )}
              </td>
              <td className='py-1'>
                {entry.used == null ? (
                  emptySubfield
                ) : (
                  <NumericValue formatted={amount(entry.used)} />
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

interface PositionsTableProps {
  positions: AccountPositionEntry[] | null | undefined
  suffix: string
  exchange: string
}

const PositionsTable: React.FC<Readonly<PositionsTableProps>> = ({
  positions,
  suffix,
  exchange,
}) => {
  const { t, i18n } = useTranslation(['accounts', 'positions', 'common'])
  const locale = intlLocaleFromLanguage(i18n.language)
  const noValue = t('noValue')
  const markUnavailableLabel = t('positions:timeline.incompleteness.reasons.mark_unavailable')

  if (positions == null || positions.length === 0) {
    return (
      <div className='text-sm text-muted-500' data-testid={`account-positions-empty-${suffix}`}>
        {t('sectionEmpty.positions')}
      </div>
    )
  }

  return (
    <table
      className='w-full text-left text-sm tabular-nums'
      data-testid={`account-positions-${suffix}`}
    >
      <thead>
        <tr className='text-muted-500'>
          <th className='py-1 pr-4 font-medium'>{t('position.symbol')}</th>
          <th className='py-1 pr-4 font-medium'>{t('position.side')}</th>
          <th className='py-1 pr-4 font-medium'>{t('position.size')}</th>
          <th className='py-1 pr-4 font-medium'>{t('position.entryPrice')}</th>
          <th className='py-1 pr-4 font-medium'>{t('position.markPrice')}</th>
          <th className='py-1 pr-4 font-medium'>{t('position.unrealizedPnl')}</th>
          <th className='py-1 font-medium'>{t('position.unrealizedFunding')}</th>
        </tr>
      </thead>
      <tbody className='font-mono text-alpine-900'>
        {positions.map(entry => {
          const display = readDisplayFields(entry)
          const quote = quoteCurrency(entry.symbol)
          const quantityDigits = maxFractionDigits(
            positions.map(row =>
              quantityFractionDigits(Math.abs(row.size), readDisplayFields(row).quantityDecimals)
            )
          )
          const priceDigits = maxFractionDigits(
            positions.flatMap(row => {
              const rowDisplay = readDisplayFields(row)

              return [row.entry_price, row.mark_price].flatMap(price =>
                price == null
                  ? []
                  : [
                      priceFractionDigits(price, {
                        priceDecimals: rowDisplay.priceDecimals,
                        exchange,
                      }),
                    ]
              )
            })
          )
          const size = formatQuantity(entry.size, {
            locale,
            quantityDecimals: display.quantityDecimals,
            fractionDigits: quantityDigits,
          })
          const entryPrice = formatPrice(entry.entry_price, {
            locale,
            exchange,
            priceDecimals: display.priceDecimals,
            fractionDigits: priceDigits,
          })
          const markPrice =
            entry.mark_price == null
              ? null
              : formatPrice(entry.mark_price, {
                  locale,
                  exchange,
                  priceDecimals: display.priceDecimals,
                  fractionDigits: priceDigits,
                })
          const unrealized = formatMoney(entry.unrealized_pnl, {
            locale,
            currency: quote,
            signDisplay: 'exceptZero',
          })
          const funding =
            entry.unrealized_funding == null
              ? null
              : formatMoney(entry.unrealized_funding, {
                  locale,
                  currency: quote,
                  signDisplay: 'exceptZero',
                })

          return (
            <tr key={entry.symbol} data-testid={`account-position-${suffix}-${entry.symbol}`}>
              <td className='py-1 pr-4'>{entry.symbol}</td>
              <td className='py-1 pr-4'>{t(`side.${entry.side}`, { defaultValue: entry.side })}</td>
              <td className='py-1 pr-4'>
                <NumericValue formatted={size} />
              </td>
              <td className='py-1 pr-4'>
                <NumericValue formatted={entryPrice} />
              </td>
              <td className='py-1 pr-4' data-mark-source={entry.mark_source ?? 'unavailable'}>
                {markPrice == null ? (
                  <span className='font-sans text-muted-600'>{markUnavailableLabel}</span>
                ) : (
                  <>
                    <NumericValue formatted={markPrice} />
                    {entry.mark_source === 'futures_ticker' && (
                      <span
                        className='ml-1.5 rounded bg-muted-500/15 px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-600'
                        data-testid={`account-position-mark-source-${suffix}-${entry.symbol}`}
                      >
                        {entry.mark_as_of == null
                          ? t('common:nav.market')
                          : `${t('common:nav.market')} · ${t('positions:markStatus.asOf', {
                              time: formatTimestamp(entry.mark_as_of, locale),
                            })}`}
                      </span>
                    )}
                  </>
                )}
              </td>
              <td className={clsx('py-1 pr-4', TONE_CLASS[signedTone(unrealized)])}>
                <NumericValue formatted={unrealized} />
              </td>
              <td
                className={clsx(
                  'py-1',
                  funding == null ? 'text-muted-500' : TONE_CLASS[signedTone(funding)]
                )}
              >
                {funding == null ? (
                  <span className='font-sans'>{noValue}</span>
                ) : (
                  <NumericValue formatted={funding} />
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

interface AccountCardProps {
  account: PortfolioAccountState
  clientEffectiveStatus: string
  isClientAuthoritative: boolean
}

const AccountCard: React.FC<Readonly<AccountCardProps>> = ({
  account,
  clientEffectiveStatus,
  isClientAuthoritative,
}) => {
  const { t, i18n } = useTranslation('accounts')
  const locale = i18n.language as AppLocale
  const suffix = accountKey(account)
  const { hasPermission } = useAuthStore()
  const [classifyOpen, setClassifyOpen] = useState(false)
  const [classified, setClassified] = useState(false)
  const presentation = deriveReconciliation(account.reconciliation, isClientAuthoritative)
  const canClassify =
    presentation.displayStatus === 'unclassified' &&
    account.mode === 'live' &&
    classifiableMethodsForExchange(account.exchange).length > 0 &&
    hasPermission(Permission.MANAGE_WALLET_CREDENTIALS) &&
    !classified

  return (
    <div
      className='rounded-2xl border border-dark-600 bg-alpine-50 p-5'
      data-testid={`account-${suffix}`}
    >
      <div className='mb-3 flex flex-wrap items-center justify-between gap-2'>
        <div className='flex items-center gap-3'>
          <span className='font-semibold text-alpine-900'>{account.exchange}</span>
          <span className='rounded-full bg-muted-500/20 px-2 py-1 text-xs font-medium text-muted-600'>
            {t(`mode.${account.mode}`, { defaultValue: account.mode })}
          </span>
          <span className='text-sm text-muted-500'>{account.wallet_public_id}</span>
        </div>
        <div className='flex flex-wrap items-center justify-end gap-2'>
          <AccountTruthBadge status={clientEffectiveStatus} />
          <ReconciliationBadge
            reconciliation={account.reconciliation}
            isClientAuthoritative={isClientAuthoritative}
          />
          {canClassify && (
            <>
              <button
                type='button'
                onClick={() => setClassifyOpen(true)}
                data-testid={`classify-action-${suffix}`}
                className='rounded-full border border-warning-500/40 bg-warning-500/10 px-2 py-1 text-xs font-medium text-warning-700 transition-colors hover:bg-warning-500/20'
              >
                {t('reconciliation.classify.action')}
              </button>
              <ClassifyReconciliationDialog
                account={account}
                open={classifyOpen}
                onClose={() => setClassifyOpen(false)}
                onClassified={() => setClassified(true)}
              />
            </>
          )}
        </div>
      </div>

      <div className='space-y-4'>
        <div>
          <div className='mb-1 text-xs font-semibold uppercase tracking-wide text-muted-500'>
            {t('section.balances')}
          </div>
          <BalancesTable balances={account.balances} suffix={suffix} />
          {account.balance_observed_at != null && (
            <div
              className='mt-1 text-xs text-muted-500'
              data-testid={`account-balances-observed-${suffix}`}
            >
              {t('meta.balancesObserved', {
                timestamp: formatTimestamp(account.balance_observed_at, locale),
              })}
            </div>
          )}
        </div>

        <div>
          <div className='mb-1 text-xs font-semibold uppercase tracking-wide text-muted-500'>
            {t('section.positions')}
          </div>
          <PositionsTable
            positions={account.open_positions}
            suffix={suffix}
            exchange={account.exchange}
          />
          {account.position_observed_at != null && (
            <div
              className='mt-1 text-xs text-muted-500'
              data-testid={`account-positions-observed-${suffix}`}
            >
              {t('meta.positionsObserved', {
                timestamp: formatTimestamp(account.position_observed_at, locale),
              })}
            </div>
          )}
        </div>
      </div>

      {account.authoritative_until != null && (
        <div
          className='mt-3 text-xs text-muted-500'
          data-testid={`account-authoritative-until-${suffix}`}
        >
          {t('meta.authoritativeUntil', {
            timestamp: formatTimestamp(account.authoritative_until, locale),
          })}
        </div>
      )}
      {account.error != null && account.error !== '' && (
        <div className='mt-3 text-xs text-loss-700' data-testid={`account-error-${suffix}`}>
          {t('meta.error', { message: account.error })}
        </div>
      )}
    </div>
  )
}

/**
 * Venue-account truth page: exchange cash balances + open positions, each row
 * labeled by its CLIENT-effective status (server truth demoted for authority
 * expiry / polling failure), fronted by a banner whenever any row is not live
 * authoritative truth.
 */
export const Accounts: React.FC = () => {
  const { t } = useTranslation('accounts')
  const { t: tCommon } = useTranslation('common')
  const asOf = useAppStore(s => s.asOf)
  const liveNow = useNow(CLOCK_TICK_MS)
  const { data: accounts = [], isLoading, isError, dataUpdatedAt } = usePortfolioAccounts()

  const header = (
    <div>
      <h2 className='text-xl font-semibold text-alpine-900'>{t('page.title')}</h2>
      <p className='mt-1 text-sm text-muted-500'>{t('page.subtitle')}</p>
    </div>
  )

  if (asOf != null) {
    return (
      <div className='space-y-6'>
        {header}
        <output
          data-testid='accounts-live-only'
          className='flex items-center gap-2 rounded-lg border border-info-200 bg-info-50 px-4 py-3 text-sm text-info-700'
        >
          <Info className='h-4 w-4 shrink-0' aria-hidden='true' />
          <span>{tCommon('chrome.liveOnly.notice')}</span>
        </output>
      </div>
    )
  }

  const rows = accounts.map(account => ({
    account,
    truth: deriveAccountTruth(account, liveNow, dataUpdatedAt),
  }))
  const anyNonAuthoritative = rows.some(row => !row.truth.isAuthoritative)

  return (
    <div className='space-y-6'>
      {header}

      <PortfolioTruthBanner visible={anyNonAuthoritative} />

      <div className='space-y-4'>
        {isLoading && (
          <div className='space-y-3'>
            <OrderCardSkeleton />
            <OrderCardSkeleton />
          </div>
        )}
        {!isLoading && isError && rows.length === 0 && (
          <output
            data-testid='accounts-unavailable'
            className='flex items-start gap-2 rounded-lg border border-warning-500/40 bg-warning-500/10 px-4 py-3 text-warning-700'
          >
            <AlertTriangle className='mt-0.5 h-4 w-4 shrink-0' aria-hidden='true' />
            <span>
              <span className='block text-sm font-medium'>{t('unavailable.title')}</span>
              <span className='block text-xs'>{t('unavailable.message')}</span>
            </span>
          </output>
        )}
        {!isLoading && !isError && rows.length === 0 && (
          <EmptyState
            icon={
              <svg
                aria-hidden='true'
                className='h-6 w-6'
                fill='none'
                stroke='currentColor'
                viewBox='0 0 24 24'
              >
                <path
                  strokeLinecap='round'
                  strokeLinejoin='round'
                  strokeWidth={2}
                  d='M3 10h18M3 6h18M3 14h18M3 18h18'
                />
              </svg>
            }
            title={t('empty.title')}
            message={t('empty.message')}
          />
        )}
        {!isLoading && rows.length > 0 && (
          <div className='grid gap-4'>
            {rows.map(({ account, truth }) => (
              <AccountCard
                key={accountKey(account)}
                account={account}
                clientEffectiveStatus={truth.clientEffectiveStatus}
                isClientAuthoritative={truth.isAuthoritative}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
