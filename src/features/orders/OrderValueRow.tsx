import React from 'react'
import { useTranslation } from 'react-i18next'
import { formatQuoted } from '../positions/instrumentQuote'

interface OrderValueRowProps {
  quantity: number
  /** Limit or stop price. A market order has none. */
  price: number | null
  quote: string
  instrumentKind: string | null | undefined
}

/**
 * Value of an order in its quote currency.
 *
 * Only spot and ETF orders get this row. The value of a contract also needs its multiplier,
 * which the instrument catalog doesn't contain.
 */
export const OrderValueRow: React.FC<Readonly<OrderValueRowProps>> = ({
  quantity,
  price,
  quote,
  instrumentKind,
}) => {
  const { t } = useTranslation('orders')

  if (instrumentKind !== 'spot' && instrumentKind !== 'etf') return null

  return (
    <div className='flex justify-between'>
      <span className='text-muted-500'>{t('newOrderModal.fields.value')}</span>
      <span className='text-alpine-900 font-medium'>
        {price === null
          ? t('newOrderModal.valueAtMarket')
          : formatQuoted(quantity * price, quote, { maximumFractionDigits: 8 })}
      </span>
    </div>
  )
}
