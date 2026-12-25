import React, { useState } from 'react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import { Modal } from '../../components/ui/Modal'
import { useCreateTrailingStop } from '../../hooks/queries/positions'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import { LABEL_TONES } from '../../lib/labelTones'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'
import { validateTrailingStopParams } from './validation'
import { formatQuoted, quoteCurrency } from './instrumentQuote'

interface AttachTrailingStopModalProps {
  open: boolean
  onClose: () => void
  positionCyclePublicId: string
  instrument: string
  side: 'LONG' | 'SHORT'
  averagePrice: number
}

export const AttachTrailingStopModal: React.FC<AttachTrailingStopModalProps> = ({
  open,
  onClose,
  positionCyclePublicId,
  instrument,
  side,
  averagePrice,
}) => {
  const { t } = useTranslation('positions')
  const { hasPermission } = useAuth()
  const readOnly = useIsReadOnly()
  const canCreateOrders = hasPermission(Permission.CREATE_ORDERS) && !readOnly
  const createTrailingStop = useCreateTrailingStop()
  const [trailingPct, setTrailingPct] = useState('')
  const [minLockPct, setMinLockPct] = useState('')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)

  const handleClose = () => {
    setTrailingPct('')
    setMinLockPct('')
    setError('')
    setConfirming(false)
    createTrailingStop.reset()
    onClose()
  }

  const handleSubmit = () => {
    if (!hasPermission(Permission.CREATE_ORDERS) || readOnly) return

    setError('')
    const pct = trailingPct ? Number.parseFloat(trailingPct) : null
    const lock = minLockPct ? Number.parseFloat(minLockPct) : null
    const validationError = validateTrailingStopParams(pct, lock)

    if (validationError) {
      const key = `validation.${validationError.key}` as 'validation.trailingRequired'

      setError(t(key, validationError.params ?? {}))

      return
    }

    setConfirming(true)
  }

  const handleConfirm = () => {
    if (!hasPermission(Permission.CREATE_ORDERS) || readOnly) return

    const pct = Number.parseFloat(trailingPct)
    const lock = Number.parseFloat(minLockPct || '0')

    createTrailingStop.mutate(
      {
        position_cycle_public_id: positionCyclePublicId,
        trailing_pct: pct,
        min_lock_pct: lock,
      },
      {
        onSuccess: () => {
          handleClose()
        },
        onError: (err: Error) => {
          setError(err.message)
          setConfirming(false)
        },
      }
    )
  }

  const isEditingStep = !confirming

  return (
    <Modal
      open={open && canCreateOrders}
      onClose={handleClose}
      title={t('trailingStopModal.title', { instrument })}
      size='sm'
    >
      {isEditingStep ? (
        <div className='space-y-4'>
          <div className='rounded-lg border border-dark-600 bg-dark-700 p-3 text-sm'>
            <div className='flex justify-between'>
              <span className='text-muted-500'>{t('trailingStopModal.position')}</span>
              <span className='text-alpine-900'>
                {side} {instrument}
              </span>
            </div>
            <div className='mt-1 flex justify-between'>
              <span className='text-muted-500'>{t('trailingStopModal.entryPrice')}</span>
              <span className='font-mono text-alpine-900'>
                {formatQuoted(averagePrice, quoteCurrency(instrument))}
              </span>
            </div>
          </div>
          <div>
            <label htmlFor='trailing-pct' className='mb-1 block text-sm text-muted-500'>
              {t('trailingStopModal.trailingDistanceLabel')}
            </label>
            <input
              id='trailing-pct'
              type='number'
              step='0.1'
              min='0.1'
              max='99'
              value={trailingPct}
              onChange={e => setTrailingPct(e.target.value)}
              placeholder={t('trailingStopModal.placeholders.trailingPct')}
              className='w-full rounded-lg border border-dark-600 bg-dark-700 px-3 py-2 text-sm text-alpine-900 placeholder-muted-500 focus:border-brand-500 focus:outline-none'
              data-testid='trailing-pct-input'
            />
          </div>
          <div>
            <label htmlFor='min-lock-pct' className='mb-1 block text-sm text-muted-500'>
              {t('trailingStopModal.minLockLabel')}
            </label>
            <input
              id='min-lock-pct'
              type='number'
              step='0.1'
              min='0'
              max='99'
              value={minLockPct}
              onChange={e => setMinLockPct(e.target.value)}
              placeholder={t('trailingStopModal.placeholders.minLockPct')}
              className='w-full rounded-lg border border-dark-600 bg-dark-700 px-3 py-2 text-sm text-alpine-900 placeholder-muted-500 focus:border-brand-500 focus:outline-none'
              data-testid='min-lock-pct-input'
            />
          </div>
          {error ? (
            <div
              className='rounded-lg bg-loss-900/20 p-3 text-sm text-loss-700'
              data-testid='trailing-stop-error'
            >
              {error}
            </div>
          ) : null}
          <div className='flex justify-end gap-2'>
            <button
              type='button'
              onClick={handleClose}
              className='rounded-lg border border-dark-600 px-4 py-2 text-sm text-muted-600 transition-colors hover:bg-muted-200'
            >
              {t('trailingStopModal.buttons.cancel')}
            </button>
            <button
              type='button'
              onClick={handleSubmit}
              disabled={!canCreateOrders}
              className='rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700'
              data-testid='trailing-stop-submit'
            >
              {t('trailingStopModal.buttons.review')}
            </button>
          </div>
        </div>
      ) : (
        <div className='space-y-4'>
          <div className='rounded-lg border border-dark-600 bg-dark-700 p-3 text-sm'>
            <div className='font-medium text-alpine-900'>{t('trailingStopModal.confirmTitle')}</div>
            <div className='mt-2 space-y-1'>
              <div className='flex justify-between'>
                <span className='text-muted-500'>{t('trailingStopModal.position')}</span>
                <span className='text-alpine-900'>
                  {side} {instrument}
                </span>
              </div>
              <div className='flex justify-between'>
                <span className='text-muted-500'>{t('trailingStopModal.trailingDistance')}</span>
                <span className='font-mono text-brand-700'>
                  {Number.parseFloat(trailingPct).toFixed(1)}%
                </span>
              </div>
              {minLockPct && Number.parseFloat(minLockPct) > 0 ? (
                <div className='flex justify-between'>
                  <span className='text-muted-500'>{t('trailingStopModal.minLockProfit')}</span>
                  <span className='font-mono text-rising-700'>
                    {Number.parseFloat(minLockPct).toFixed(1)}%
                  </span>
                </div>
              ) : null}
            </div>
          </div>
          {minLockPct && Number.parseFloat(minLockPct) > 0 ? (
            <div className={clsx('rounded-lg p-3 text-sm', LABEL_TONES.warning)}>
              {t('trailingStopModal.minLockWarning', { minLockPct })}
            </div>
          ) : null}
          <div className='flex justify-end gap-2'>
            <button
              type='button'
              onClick={() => setConfirming(false)}
              disabled={createTrailingStop.isPending}
              className='rounded-lg border border-dark-600 px-4 py-2 text-sm text-muted-600 transition-colors hover:bg-muted-200 disabled:opacity-50'
            >
              {t('trailingStopModal.buttons.back')}
            </button>
            <button
              type='button'
              onClick={handleConfirm}
              disabled={!canCreateOrders || createTrailingStop.isPending}
              className='rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700 disabled:opacity-50'
              data-testid='trailing-stop-confirm'
            >
              {createTrailingStop.isPending
                ? t('trailingStopModal.buttons.creating')
                : t('trailingStopModal.buttons.confirm')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
