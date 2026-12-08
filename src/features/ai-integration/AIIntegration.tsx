import React, { useState } from 'react'
import { ChevronRight, Info, Loader2, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LiveOnlyNotice } from '../../components/LiveOnlyNotice'
import { Button, EmptyState } from '../../components/ui'
import { CreateDelegateWizard } from './CreateDelegateWizard'
import { CreateResearcherModal } from './CreateResearcherModal'
import { ResearcherDetailView } from './ResearcherDetailView'
import { DelegateDetailView } from './DelegateDetailView'
import { DelegateTokenExpiry } from './DelegateTokenExpiry'
import { useAiResearchers } from '../../hooks/queries/ai-researchers'
import { useAiDelegates } from '../../hooks/queries/ai-delegates'
import { useFeatureFlags } from '../../hooks/queries/feature-flags'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import { formatDateTime } from '../../lib/dateFormat'
import type { AppLocale } from '../../i18n/types'
import type { DelegateRead, ResearcherRead } from '../../types/api'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'

export function AIIntegration(): React.ReactElement {
  const { isEnabled, isLoading } = useFeatureFlags()

  if (isLoading) return <LoadingShell />

  if (!isEnabled) return <DisabledPanel />

  return <EnabledShell />
}

function LoadingShell(): React.ReactElement {
  const { t } = useTranslation('aiIntegration')

  return (
    <div className='flex items-center justify-center p-8 text-muted-500'>
      <Loader2 className='w-5 h-5 mr-2 animate-spin' />
      <span>{t('page.loading')}</span>
    </div>
  )
}

function DisabledPanel(): React.ReactElement {
  const { t } = useTranslation('aiIntegration')

  return (
    <div className='p-6'>
      <div className='flex items-start gap-3 p-4 rounded-lg bg-warning-50 border border-warning-200 text-warning-800'>
        <ShieldAlert className='w-5 h-5 shrink-0 mt-0.5' />
        <div>
          <h2 className='font-semibold mb-1'>{t('disabled.title')}</h2>
          <p className='text-sm'>{t('disabled.message')}</p>
        </div>
      </div>
    </div>
  )
}

type PrincipalKind = 'delegate' | 'researcher'

function EnabledShell(): React.ReactElement {
  const { t } = useTranslation('aiIntegration')
  const delegatesQuery = useAiDelegates()
  const researchersQuery = useAiResearchers()
  const readOnly = useIsReadOnly()
  const { hasPermission } = useAuth()
  const canManage = hasPermission(Permission.MANAGE_AI_INTEGRATION)
  const [createKind, setCreateKind] = useState<PrincipalKind | null>(null)
  const [detail, setDetail] = useState<{ kind: PrincipalKind; publicId: string } | null>(null)
  const closeDetail = (): void => setDetail(null)
  const closeCreate = (): void => setCreateKind(null)

  if (detail?.kind === 'delegate') {
    return <DelegateDetailView publicId={detail.publicId} onBack={closeDetail} />
  }

  if (detail?.kind === 'researcher') {
    return <ResearcherDetailView publicId={detail.publicId} onBack={closeDetail} />
  }

  return (
    <div className='p-6 space-y-4'>
      <LiveOnlyNotice />
      <header>
        <h1 className='text-2xl font-bold'>{t('page.title')}</h1>
        <p className='text-sm text-muted-500'>{t('page.subtitle')}</p>
      </header>

      <PrincipalSection
        kind='delegate'
        query={delegatesQuery}
        onSelect={publicId => setDetail({ kind: 'delegate', publicId })}
        createButton={
          canManage && (
            <Button variant='primary' onClick={() => setCreateKind('delegate')} disabled={readOnly}>
              {t('page.createDelegate')}
            </Button>
          )
        }
      />
      <PrincipalSection
        kind='researcher'
        query={researchersQuery}
        onSelect={publicId => setDetail({ kind: 'researcher', publicId })}
        createButton={
          canManage && (
            <Button
              variant='primary'
              onClick={() => setCreateKind('researcher')}
              disabled={readOnly}
            >
              {t('researchers.create')}
            </Button>
          )
        }
      />

      <CreateDelegateWizard open={createKind === 'delegate' && canManage} onClose={closeCreate} />
      {createKind === 'researcher' && canManage && (
        <CreateResearcherModal readOnly={readOnly} onClose={closeCreate} />
      )}
    </div>
  )
}

interface PrincipalListQuery {
  data?:
    | {
        payload: readonly (DelegateRead | ResearcherRead)[]
        count: number
        active_limit?: number | null | undefined
      }
    | undefined
  isLoading: boolean
  isError: boolean
}

function PrincipalSection({
  kind,
  query,
  onSelect,
  createButton,
}: Readonly<{
  kind: PrincipalKind
  query: PrincipalListQuery
  onSelect: (publicId: string) => void
  createButton: React.ReactNode
}>): React.ReactElement {
  const { t } = useTranslation('aiIntegration')
  const isResearcher = kind === 'researcher'
  const { data } = query

  return (
    <section className='space-y-3'>
      <div className='flex items-center justify-between gap-3'>
        <div>
          <h2 className='text-lg font-semibold'>
            {t(isResearcher ? 'researchers.title' : 'list.title')}
          </h2>
          {data?.active_limit != null && (
            <p className='text-sm text-muted-500'>
              {t('list.activeLimit', { count: data.count, limit: data.active_limit })}
            </p>
          )}
        </div>
        {createButton}
      </div>
      <PrincipalList kind={kind} query={query} onSelect={onSelect} />
    </section>
  )
}

function PrincipalList({
  kind,
  query,
  onSelect,
}: Readonly<{
  kind: PrincipalKind
  query: PrincipalListQuery
  onSelect: (publicId: string) => void
}>): React.ReactElement {
  const { t, i18n } = useTranslation('aiIntegration')
  const isResearcher = kind === 'researcher'
  const principals = query.data?.payload ?? []

  if (query.isLoading) {
    return (
      <div className='flex items-center justify-center p-8 text-muted-500'>
        <Loader2 className='w-5 h-5 mr-2 animate-spin' />
        <span>{t(isResearcher ? 'researchers.loading' : 'list.loadingDelegates')}</span>
      </div>
    )
  }

  if (query.isError) {
    return <p role='alert'>{t(isResearcher ? 'researchers.loadError' : 'list.loadError')}</p>
  }

  if (principals.length === 0) {
    return (
      <EmptyState
        icon={<Info className='w-5 h-5' />}
        title={t(isResearcher ? 'researchers.emptyTitle' : 'list.emptyTitle')}
        message={t(isResearcher ? 'researchers.emptyMessage' : 'list.emptyMessage')}
      />
    )
  }

  return (
    <div className='overflow-x-auto border border-dark-600 rounded-lg'>
      <table className='min-w-full text-sm'>
        <thead className='bg-dark-700 text-muted-700 text-left'>
          <tr>
            <th className='px-4 py-2 font-semibold'>{t('list.columns.label')}</th>
            <th className='px-4 py-2 font-semibold'>{t('list.columns.username')}</th>
            <th className='px-4 py-2 font-semibold'>{t('list.columns.created')}</th>
            {!isResearcher && (
              <>
                <th className='px-4 py-2 font-semibold'>{t('list.columns.maxOpenOrders')}</th>
                <th className='px-4 py-2 font-semibold'>{t('list.columns.maxDailyUsd')}</th>
              </>
            )}
            <th className='px-4 py-2 font-semibold'>{t('list.columns.status')}</th>
            <th className='px-4 py-2 font-semibold'>{t('list.columns.tokenExpires')}</th>
            <th className='px-4 py-2 font-semibold text-right'>{t('list.columns.actions')}</th>
          </tr>
        </thead>
        <tbody className='divide-y divide-dark-600'>
          {principals.map(d => (
            <tr key={d.public_id} data-testid={`${kind}-row-${d.public_id}`}>
              <td className='px-4 py-2'>{d.label}</td>
              <td className='px-4 py-2 font-mono text-xs'>{d.username}</td>
              <td className='px-4 py-2 text-muted-600'>
                {formatDateTime(new Date(d.created_at), i18n.language as AppLocale)}
              </td>
              {'caps' in d && (
                <>
                  <td className='px-4 py-2'>{d.caps.max_open_orders ?? t('list.default')}</td>
                  <td className='px-4 py-2'>
                    {d.caps.max_daily_notional_usd ?? t('list.default')}
                  </td>
                </>
              )}
              <td className='px-4 py-2'>
                <span
                  className={
                    d.is_active
                      ? 'inline-flex px-2 py-0.5 rounded-full text-xs bg-gain-50 text-gain-700'
                      : 'inline-flex px-2 py-0.5 rounded-full text-xs bg-dark-700 text-muted-600'
                  }
                >
                  {d.is_active ? t('list.status.active') : t('list.status.revoked')}
                </span>
              </td>
              <td className='px-4 py-2'>
                <DelegateTokenExpiry
                  isActive={d.is_active}
                  expiresAt={d.token_expires_at}
                  researcher={isResearcher}
                />
              </td>
              <td className='px-4 py-2 text-right'>
                <button
                  type='button'
                  onClick={() => onSelect(d.public_id)}
                  className='text-brand-600 hover:text-brand-700 text-sm font-medium inline-flex items-center'
                  aria-label={t(isResearcher ? 'researchers.viewAriaLabel' : 'list.viewAriaLabel', {
                    label: d.label,
                  })}
                >
                  {t('list.details')}
                  <ChevronRight className='w-4 h-4' />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
