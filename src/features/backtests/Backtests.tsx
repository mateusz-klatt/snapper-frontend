import React, { useState } from 'react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import { Play, RotateCcw, WalletCards, XCircle } from 'lucide-react'
import { useBacktests, useCancelBacktest, useRerunBacktest } from '../../hooks/queries/backtests'
import { BacktestCreateForm } from './BacktestCreateForm'
import { useAppStore } from '../../stores/app'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'
import { currentHashQuery } from '../../lib/hash/currentHashQuery'
import { navigateHash } from '../../lib/hash/navigation'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import { OrderCardSkeleton } from '../../components/Skeleton'
import { EmptyState } from '../../components/ui'
import { formatDate } from '../../lib/dateFormat'
import type { AppLocale } from '../../i18n/types'
import type { BacktestRunData } from '../../types/api'

const BACKTEST_STATUS_KEYS = ['pending', 'running', 'completed', 'failed', 'cancelled'] as const

type StatusColor = 'text-gain-700' | 'text-loss-700' | 'text-brand-700' | 'text-muted-600'

const getStatusColor = (status: string): StatusColor => {
  switch (status) {
    case 'completed':
      return 'text-gain-700'
    case 'failed':
      return 'text-loss-700'
    case 'running':
      return 'text-brand-700'
    default:
      return 'text-muted-600'
  }
}

const formatRunDate = (dateStr: string, locale: AppLocale): string =>
  formatDate(new Date(dateStr), locale)

interface BacktestRowProps {
  run: BacktestRunData
  onCancel: (publicId: string) => void
  onRerun: (publicId: string) => void
  canManage: boolean
}

const BacktestRow: React.FC<BacktestRowProps> = ({ run, onCancel, onRerun, canManage }) => {
  const { t, i18n } = useTranslation('backtests')
  const canCancel = run.status === 'pending' || run.status === 'running'
  const statusLabel = t(`status.${run.status}`, { defaultValue: run.status })

  return (
    <div
      className='rounded-2xl border border-dark-600 bg-alpine-50 p-5 transition-colors hover:border-muted-400'
      data-testid={`backtest-${run.public_id}`}
    >
      <div className='mb-3 flex items-center justify-between'>
        <a
          href={`#backtests/${run.public_id}${currentHashQuery()}`}
          className='flex cursor-pointer items-center space-x-3 hover:underline'
          data-testid={`open-${run.public_id}`}
        >
          <span className='font-semibold text-alpine-900'>{run.strategy_name}</span>
          <span className='font-mono text-sm text-alpine-700'>
            {run.instrument ?? run.instrument_public_id}
          </span>
          <span className='text-sm text-muted-500'>
            {run.exchange}
            {run.target_execution_exchange && (
              <span className='ml-1 text-brand-700'>→ {run.target_execution_exchange}</span>
            )}
          </span>
          <span className={clsx('text-sm font-medium', getStatusColor(run.status))}>
            {statusLabel}
          </span>
        </a>
        <div className='flex items-center gap-2'>
          {canManage && canCancel && (
            <button
              type='button'
              onClick={() => onCancel(run.public_id)}
              className='flex items-center gap-1 rounded-lg border border-loss-500 px-2 py-1 text-xs font-medium text-loss-700 transition-colors hover:bg-loss-900/20'
              data-testid={`cancel-${run.public_id}`}
            >
              <XCircle size={12} />
              {t('list.actions.cancel')}
            </button>
          )}
          {canManage && (
            <button
              type='button'
              onClick={() => onRerun(run.public_id)}
              className='flex items-center gap-1 rounded-lg border border-brand-500 px-2 py-1 text-xs font-medium text-brand-700 transition-colors hover:bg-brand-900/20'
              data-testid={`rerun-${run.public_id}`}
            >
              <RotateCcw size={12} />
              {t('list.actions.rerun')}
            </button>
          )}
        </div>
      </div>
      <div className='grid grid-cols-2 gap-4 text-sm md:grid-cols-4'>
        <div>
          <div className='text-muted-500'>{t('list.fields.timeframe')}</div>
          <div className='font-mono text-alpine-900'>{run.timeframe}</div>
        </div>
        <div>
          <div className='text-muted-500'>{t('list.fields.period')}</div>
          <div className='font-mono text-alpine-900'>
            {formatRunDate(run.start_date, i18n.language as AppLocale)} -{' '}
            {formatRunDate(run.end_date, i18n.language as AppLocale)}
          </div>
        </div>
        <div>
          <div className='text-muted-500'>{t('list.fields.initialCash')}</div>
          <div className='font-mono text-alpine-900'>${run.initial_cash.toFixed(2)}</div>
        </div>
        <div>
          <div className='text-muted-500'>{t('list.fields.id')}</div>
          <div className='font-mono text-xs text-muted-500'>{run.public_id.slice(0, 12)}</div>
        </div>
      </div>
      {run.error && (
        <div className='mt-3 text-xs text-loss-700'>
          {t('list.errorPrefix', { message: run.error })}
        </div>
      )}
    </div>
  )
}

const BacktestList: React.FC = () => {
  const { t } = useTranslation('backtests')
  const { t: tCommon } = useTranslation('common')
  const { hasPermission } = useAuth()
  const readOnly = useIsReadOnly()
  const canManage = hasPermission(Permission.MANAGE_BACKTESTS) && !readOnly
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [createOpen, setCreateOpen] = useState<boolean>(false)
  const { data, isLoading, isError, refetch } = useBacktests(undefined, statusFilter || undefined)
  const cancelMutation = useCancelBacktest()
  const rerunMutation = useRerunBacktest()

  const runs = data?.payload ?? []

  const runIfCanManage = (action: () => void): void => {
    if (!hasPermission(Permission.MANAGE_BACKTESTS) || readOnly) return

    action()
  }

  const handleCancel = (publicId: string) => {
    runIfCanManage(() => cancelMutation.mutate(publicId))
  }

  const handleRerun = (publicId: string) => {
    runIfCanManage(() => rerunMutation.mutate(publicId))
  }

  const openCreateForm = (): void => {
    runIfCanManage(() => setCreateOpen(true))
  }

  return (
    <div className='space-y-6'>
      <div className='flex items-center justify-between'>
        <h2 className='text-xl font-semibold text-alpine-900'>{t('list.title')}</h2>
        <div className='flex items-center gap-2'>
          {canManage && (
            <button
              type='button'
              onClick={openCreateForm}
              className='rounded-md bg-primary-600 px-4 py-1 text-sm font-medium text-white hover:bg-primary-700'
              data-testid='new-backtest'
            >
              {t('list.actions.create')}
            </button>
          )}
          <select
            id='backtests-status-filter'
            name='status-filter'
            aria-label={t('list.filter.ariaLabel')}
            className='rounded-lg border border-dark-600 bg-alpine-50 px-3 py-1 text-sm text-alpine-900'
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            data-testid='status-filter'
          >
            <option value=''>{t('list.filter.options.all')}</option>
            {BACKTEST_STATUS_KEYS.map(status => (
              <option key={status} value={status}>
                {t(`list.filter.options.${status}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className='space-y-4'>
        {isError && (
          <div
            role='alert'
            className='flex items-center justify-between gap-3 rounded-lg border border-loss-500 p-4 text-sm text-loss-700'
          >
            <span>
              {tCommon('errorBoundary.titleWithComponent', { componentName: t('list.title') })}
            </span>
            <button
              type='button'
              onClick={() => void refetch()}
              className='rounded-md border border-loss-500 px-3 py-1 hover:bg-loss-900/20'
            >
              {tCommon('retry')}
            </button>
          </div>
        )}
        {isLoading && (
          <div className='space-y-3'>
            <OrderCardSkeleton />
            <OrderCardSkeleton />
          </div>
        )}
        {!isLoading && !isError && runs.length === 0 && (
          <EmptyState
            icon={<Play className='h-6 w-6' />}
            title={t('list.empty.title')}
            message={t('list.empty.message')}
          />
        )}
        {!isLoading && runs.length > 0 && (
          <div className='grid gap-4'>
            {runs.map((run: BacktestRunData) => (
              <BacktestRow
                key={run.public_id}
                run={run}
                onCancel={handleCancel}
                onRerun={handleRerun}
                canManage={canManage}
              />
            ))}
          </div>
        )}
      </div>
      <BacktestCreateForm
        open={createOpen && canManage}
        onClose={() => setCreateOpen(false)}
        onSuccess={runPublicId => {
          navigateHash(`#backtests/${runPublicId}${currentHashQuery()}`)
        }}
      />
    </div>
  )
}

export const Backtests: React.FC = () => {
  const { t } = useTranslation('backtests')
  const walletPublicId = useAppStore(s => s.currentWalletPublicId)

  if (walletPublicId !== null) return <BacktestList />

  return (
    <div className='space-y-6'>
      <h2 className='text-xl font-semibold text-alpine-900'>{t('list.title')}</h2>
      <EmptyState icon={<WalletCards className='h-6 w-6' />} title={t('list.noWallet.title')} />
    </div>
  )
}
