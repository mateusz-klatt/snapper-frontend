import React from 'react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import { useUnplacedOrders } from '../../hooks/queries/orders'
import { useAppStore } from '../../stores/app'
import { formatDateTime } from '../../lib/dateFormat'
import { LABEL_TONES } from '../../lib/labelTones'
import { formatPrice, formatQuantity, intlLocaleFromLanguage } from '../../lib/numberFormat'
import { NumericValue } from '../../components/NumericValue'
import type { AppLocale } from '../../i18n/types'
import type { UnplacedOrder } from '../../types/api'

const UnplacedOrderCard: React.FC<{ order: UnplacedOrder }> = ({ order }) => {
  const { t, i18n } = useTranslation('orders')
  const locale = intlLocaleFromLanguage(i18n.language)

  return (
    <li className='rounded-xl border border-dark-600 bg-alpine-50 p-4 text-sm'>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
        <span className='font-semibold text-alpine-900'>{order.instrument}</span>
        <span className={order.side === 'buy' ? 'text-rising-700' : 'text-falling-700'}>
          {t(`newOrderModal.sideOptions.${order.side}`, { defaultValue: order.side })}
        </span>
        <span className='text-alpine-900'>
          <NumericValue formatted={formatQuantity(order.quantity, { locale })} />
          {' @ '}
          {order.price ? (
            <NumericValue
              formatted={formatPrice(order.price, { locale, exchange: order.exchange })}
            />
          ) : (
            t(`newOrderModal.orderTypeOptions.${order.order_type}`, {
              defaultValue: order.order_type,
            })
          )}
        </span>
        <span className='text-muted-500'>{order.exchange}</span>
        <span className={clsx('rounded-full px-2 py-1 text-xs font-medium', LABEL_TONES.danger)}>
          {t(`filters.options.${order.status === 'failed' ? 'error' : order.status}`, {
            defaultValue: order.status,
          })}
        </span>
        <span className='text-xs text-muted-500'>
          {formatDateTime(new Date(order.created_at), i18n.language as AppLocale)}
        </span>
      </div>
      {order.reason ? <p className='mt-2 break-words text-alpine-900'>{order.reason}</p> : null}
    </li>
  )
}

/**
 * Orders of the last 24 hours that Snapper didn't send or the venue refused.
 * They have no row in the order list, so without this section nobody sees them.
 */
export const UnplacedOrders: React.FC = () => {
  const { t } = useTranslation('orders')
  const asOf = useAppStore(s => s.asOf)
  const { data: orders = [] } = useUnplacedOrders()

  if (asOf || orders.length === 0) return null

  return (
    <section aria-labelledby='unplaced-orders-title' className='space-y-3'>
      <h3 id='unplaced-orders-title' className='text-sm font-semibold text-alpine-900'>
        {t('unplaced.title')}
      </h3>
      <ul className='space-y-2'>
        {orders.map(order => (
          <UnplacedOrderCard key={order.command_public_id} order={order} />
        ))}
      </ul>
    </section>
  )
}
