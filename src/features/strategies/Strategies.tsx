import React, { useState, useEffect, useMemo } from 'react'
import { v7 as uuid7 } from 'uuid'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Gauge } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { ThemeSelect } from '../../components/ThemeSelect'
import {
  usePendingProcessNames,
  useStartProcessByName,
  useStopProcessByName,
  usePatchProcessDesiredState,
  useAvailableProcesses,
  useCreateProcessConfig,
  useConfiguredProcesses,
} from '../../hooks/queries/processes'
import {
  useStrategies,
  useStrategyVisibility,
  useSetStrategyVisibility,
} from '../../hooks/queries/strategies'
import { useWebSocketStore } from '../../stores/websocket'
import { useAppStore } from '../../stores/app'
import { useAuth } from '../../stores/auth'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import { LiveOnlyNotice } from '../../components/LiveOnlyNotice'
import { Permission } from '../../types/permissions.generated'
import { StrategyLaunchModal, type StrategyLaunchData } from './StrategyLaunchModal'
import { StrategyScopeEditModal, type StrategyScopeEditTarget } from './StrategyScopeEditModal'
import { BacktestCreateForm } from '../backtests/BacktestCreateForm'
import { currentHashQuery } from '../../lib/hash/currentHashQuery'
import { navigateHash } from '../../lib/hash/navigation'
import { StrategyCard, type FeedHealth, type HealthStatus } from './StrategyCard'
import { StrategiesSkeleton } from '../../components/Skeleton'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'
import { useLiveGuardPrompt } from '../../hooks/useLiveGuardPrompt'
import type { StrategyProcess, ConfiguredProcess } from '../../types/api'

type RemoteProcessAction = 'enable' | 'disable' | 'restart'
type StrategyCardAction = () => void

const expectedFeedsSchema = z.array(z.string())
const candleAgesSchema = z.record(z.string(), z.number().int().nonnegative().nullable())

interface RemoteMutationOptions {
  restartNonce?: string
  overrideLiveGuard?: true
}

interface RemoteMutationCallbacks {
  onSuccess: () => void
  onError: (error: Error) => void
}

const remoteActionPermissions = (action: RemoteProcessAction): readonly Permission[] => {
  if (action === 'enable') return [Permission.START_STRATEGIES]
  if (action === 'disable') return [Permission.STOP_STRATEGIES]

  return [Permission.START_STRATEGIES, Permission.STOP_STRATEGIES]
}

interface StrategyCardRenderParams {
  strategy: StrategyProcess
  canConfigure: boolean
  canStart: boolean
  canStop: boolean
  canBacktest: boolean
  readOnly: boolean
  health: HealthStatus | undefined
  startingNames: string[]
  stoppingNames: string[]
  remotePending: (name: string, action: RemoteProcessAction) => boolean
  requestRemoteEnable: (name: string) => void
  requestStartStrategy: (name: string, mode: string) => void
  requestRemoteDisable: (name: string) => void
  requestStopStrategy: (name: string) => void
  requestRemoteRestart: (name: string) => void
  setBacktestStrategyClass: React.Dispatch<React.SetStateAction<string | null>>
  config: ConfiguredProcess | undefined
  requestEditScope: (config: ConfiguredProcess) => void
}

function startAction(params: StrategyCardRenderParams): StrategyCardAction | undefined {
  if (!params.canStart) {
    return undefined
  }

  if (params.strategy.managed_remotely) {
    return () => params.requestRemoteEnable(params.strategy.name)
  }

  return () => params.requestStartStrategy(params.strategy.name, params.strategy.mode)
}

function stopAction(params: StrategyCardRenderParams): StrategyCardAction | undefined {
  if (!params.canStop) {
    return undefined
  }

  if (params.strategy.managed_remotely) {
    return () => params.requestRemoteDisable(params.strategy.name)
  }

  return () => params.requestStopStrategy(params.strategy.name)
}

function restartAction(params: StrategyCardRenderParams): StrategyCardAction | undefined {
  if (!params.canStart || !params.canStop || !params.strategy.managed_remotely) {
    return undefined
  }

  return () => params.requestRemoteRestart(params.strategy.name)
}

function backtestAction(params: StrategyCardRenderParams): StrategyCardAction | undefined {
  const backtestClass = params.strategy.strategy_class ?? null

  if (!params.canBacktest || !backtestClass || params.readOnly) {
    return undefined
  }

  return () => params.setBacktestStrategyClass(backtestClass)
}

function editScopeAction(params: StrategyCardRenderParams): StrategyCardAction | undefined {
  const config = params.config

  if (!params.canConfigure || params.readOnly || config === undefined) {
    return undefined
  }

  const parameters = config.parameters
  const isScoped = 'operator_public_id' in parameters || 'wallet_public_id' in parameters

  if (!isScoped) {
    return undefined
  }

  return () => params.requestEditScope(config)
}

function strategyIsStarting(params: StrategyCardRenderParams): boolean {
  if (params.strategy.managed_remotely) {
    return params.remotePending(params.strategy.name, 'enable')
  }

  return params.startingNames.includes(params.strategy.name)
}

function strategyIsStopping(params: StrategyCardRenderParams): boolean {
  if (params.strategy.managed_remotely) {
    return params.remotePending(params.strategy.name, 'disable')
  }

  return params.stoppingNames.includes(params.strategy.name)
}

function strategyIsRestarting(params: StrategyCardRenderParams): boolean {
  return params.strategy.managed_remotely && params.remotePending(params.strategy.name, 'restart')
}

function renderStrategyCard(params: StrategyCardRenderParams): React.ReactElement {
  const strategy = params.strategy

  return (
    <StrategyCard
      key={strategy.name}
      name={strategy.name}
      running={strategy.running}
      autoStartEnabled={strategy.enabled}
      mode={strategy.mode}
      health={params.health}
      coordinator={strategy.coordinator}
      coordinatorLabel={strategy.coordinator_label}
      managedRemotely={strategy.managed_remotely}
      onStart={startAction(params)}
      onStop={stopAction(params)}
      onRestart={restartAction(params)}
      onBacktest={backtestAction(params)}
      onEditScope={editScopeAction(params)}
      isStarting={strategyIsStarting(params)}
      isStopping={strategyIsStopping(params)}
      isRestarting={strategyIsRestarting(params)}
      readOnly={params.readOnly}
    />
  )
}

export const Strategies: React.FC = () => {
  const { t } = useTranslation('strategies')
  const { hasPermission } = useAuth()
  const readOnly = useIsReadOnly()
  const canConfigure = hasPermission(Permission.CONFIGURE_STRATEGIES)
  const canStart = hasPermission(Permission.START_STRATEGIES)
  const canStop = hasPermission(Permission.STOP_STRATEGIES)
  const canControl = canStart || canStop
  const canBacktest = hasPermission(Permission.MANAGE_BACKTESTS)
  const [strategyModalOpen, setStrategyModalOpen] = useState(false)
  const [backtestStrategyClass, setBacktestStrategyClass] = useState<string | null>(null)
  const [healthStatuses, setHealthStatuses] = useState<Record<string, HealthStatus>>({})
  const { openConfirm, dialogProps: confirmDialogProps } = useConfirmDialog()
  const promptLiveGuard = useLiveGuardPrompt(openConfirm)
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'stopped'>('all')
  const queryClient = useQueryClient()
  const { wsClient } = useWebSocketStore()
  const isTimeTraveling = useAppStore(s => s.isTimeTraveling)
  const startProcess = useStartProcessByName()
  const stopProcess = useStopProcessByName()
  const startingNames = usePendingProcessNames('start')
  const stoppingNames = usePendingProcessNames('stop')
  const patchDesiredState = usePatchProcessDesiredState()
  const [pendingRemote, setPendingRemote] = useState<Record<string, RemoteProcessAction>>({})
  const createProcessConfig = useCreateProcessConfig()
  const { data: strategiesData, isLoading } = useStrategies()
  const { data: visibilityData } = useStrategyVisibility()
  const setStrategyVisibility = useSetStrategyVisibility()
  const showBuiltin = visibilityData?.payload.show_builtin ?? null
  const hiddenBuiltinCount = useMemo(
    () =>
      new Set([
        ...(visibilityData?.payload.hidden_strategy_names ?? []),
        ...(visibilityData?.payload.hidden_template_names ?? []),
      ]).size,
    [visibilityData?.payload.hidden_strategy_names, visibilityData?.payload.hidden_template_names]
  )
  const { data: availableProcesses } = useAvailableProcesses()
  const strategyTemplates = useMemo(() => {
    return availableProcesses?.payload.filter(process => process.role === 'strategy') ?? []
  }, [availableProcesses?.payload])
  const strategies = useMemo(() => strategiesData?.payload ?? [], [strategiesData?.payload])
  const { data: configuredData } = useConfiguredProcesses()
  const configByName = useMemo(
    () => new Map((configuredData?.payload ?? []).map(config => [config.name, config])),
    [configuredData?.payload]
  )
  const [editScopeTarget, setEditScopeTarget] = useState<StrategyScopeEditTarget | null>(null)

  const runIfAllowed = <T,>(permissions: readonly Permission[], action: () => T): T | undefined => {
    if (readOnly || permissions.some(permission => !hasPermission(permission))) return undefined

    return action()
  }

  const requestEditScope = (config: ConfiguredProcess): void => {
    runIfAllowed([Permission.CONFIGURE_STRATEGIES], () => {
      setEditScopeTarget({
        processName: config.name,
        template: config.template ?? null,
        parameters: config.parameters,
      })
    })
  }

  useEffect(() => {
    if (isTimeTraveling || !wsClient) {
      return
    }

    const activeClient = wsClient
    const heartbeatTopics = strategies.map(s => {
      const strategyId = s.name.startsWith('strategy_') ? s.name.replace(/^strategy_/, '') : s.name

      return `system.heartbeats.strategy.${strategyId}`
    })

    if (heartbeatTopics.length === 0) {
      return
    }

    activeClient.subscribe(heartbeatTopics)
    const unsubscribeConnection = activeClient.onConnection((connected: boolean) => {
      if (connected) {
        activeClient.subscribe(heartbeatTopics)
      }
    })
    const unsubscribeHeartbeat = activeClient.onMessage('heartbeat', message => {
      const meta = message.meta as
        | {
            feed_health?: Record<string, FeedHealth>
            inputs?: string[]
            outputs?: string[]
            running?: boolean
          }
        | undefined

      if (message.component.startsWith('strategy.') || message.component.startsWith('strategy_')) {
        const rawName = message.component.replace(/^strategy[._]/, '')
        const matched = strategies.find(s => s.name === rawName || s.name === `strategy_${rawName}`)

        if (matched) {
          const status = message.status

          setHealthStatuses(prev => ({
            ...prev,
            [matched.name]: {
              status,
              lag_ms: message.lag_ms || 0,
              timestamp: Date.now(),
              seq: message.sequence,
              feed_health: meta?.feed_health,
              expected_feeds: expectedFeedsSchema.safeParse(message.meta?.expected_feeds).data,
              closed_candle_age_ms: candleAgesSchema.safeParse(message.meta?.closed_candle_age_ms)
                .data,
              inputs: meta?.inputs,
              outputs: meta?.outputs,
            },
          }))
        }
      }
    })

    return () => {
      unsubscribeConnection()
      unsubscribeHeartbeat()
      activeClient.unsubscribe(heartbeatTopics)
    }
  }, [strategies, wsClient, isTimeTraveling])

  const handleStrategyLaunch = async (data: StrategyLaunchData) => {
    await runIfAllowed([Permission.CONFIGURE_STRATEGIES], async () => {
      try {
        const canStartNow = hasPermission(Permission.START_STRATEGIES) && !readOnly

        await createProcessConfig.mutateAsync({
          name: data.processName,
          template: data.template,
          enabled: canStartNow && data.autostart,
          mode: data.executionMode,
          parameters: data.parameters,
          ...(data.note === undefined ? {} : { note: data.note }),
        })
        toast.success(t('toast.saved', { name: data.processName }))

        if (canStartNow && data.startImmediately) {
          await startProcess.mutateAsync({
            name: data.processName,
            mode: data.executionMode,
          })
          toast.success(t('toast.started', { name: data.processName }))
        }

        setStrategyModalOpen(false)
        void queryClient.invalidateQueries({ queryKey: ['strategies'] })
      } catch (error) {
        const message = error instanceof Error ? error.message : t('toast.unknownError')

        toast.error(t('toast.registerFailed', { message }))
      }
    })
  }

  const requestStartStrategy = (processName: string, mode: string) => {
    runIfAllowed([Permission.START_STRATEGIES], () => {
      openConfirm({
        title: t('confirm.startTitle', { name: processName }),
        message: t('confirm.startMessage', { name: processName }),
        variant: 'default',
        onConfirm: () => handleStartStrategy(processName, mode),
      })
    })
  }

  const requestStopStrategy = (processName: string) => {
    runIfAllowed([Permission.STOP_STRATEGIES], () => {
      openConfirm({
        title: t('confirm.stopTitle', { name: processName }),
        message: t('confirm.stopMessage', { name: processName }),
        variant: 'danger',
        onConfirm: () => handleStopStrategy(processName),
      })
    })
  }

  const clearPendingRemote = (name: string): void => {
    setPendingRemote(prev => {
      const next = { ...prev }

      delete next[name]

      return next
    })
  }

  const mutateRemote = (
    name: string,
    action: RemoteProcessAction,
    callbacks: RemoteMutationCallbacks,
    { restartNonce, overrideLiveGuard }: RemoteMutationOptions = {}
  ): void => {
    runIfAllowed(remoteActionPermissions(action), () => {
      setPendingRemote(prev => ({ ...prev, [name]: action }))
      patchDesiredState
        .mutateAsync({
          name,
          body: { action, ...(restartNonce === undefined ? {} : { restart_nonce: restartNonce }) },
          ...(overrideLiveGuard === undefined ? {} : { overrideLiveGuard }),
        })
        .then(callbacks.onSuccess)
        .catch((error: unknown) =>
          callbacks.onError(error instanceof Error ? error : new Error(String(error)))
        )
        .finally(clearPendingRemote.bind(null, name))
    })
  }

  const remotePending = (name: string, action: RemoteProcessAction): boolean =>
    pendingRemote[name] === action

  const remoteEnableSucceeded = (): void => {
    toast.success(t('toast.startSuccess'), { duration: 3000, icon: '🚀' })
  }

  const remoteEnableFailed = (error: Error): void => {
    toast.error(t('toast.startFailed', { message: error.message }), {
      duration: 5000,
      icon: '⚠️',
    })
  }

  const confirmRemoteEnable = (processName: string): void => {
    mutateRemote(processName, 'enable', {
      onSuccess: remoteEnableSucceeded,
      onError: remoteEnableFailed,
    })
  }

  const requestRemoteEnable = (processName: string) => {
    runIfAllowed([Permission.START_STRATEGIES], () => {
      openConfirm({
        title: t('confirm.startTitle', { name: processName }),
        message: t('confirm.startMessage', { name: processName }),
        variant: 'default',
        onConfirm: confirmRemoteEnable.bind(null, processName),
      })
    })
  }

  const remoteDisableSucceeded = (): void => {
    toast.success(t('toast.stopSuccess'), { duration: 3000, icon: '✋' })
  }

  const remoteDisableFailed = (processName: string, error: Error): void => {
    if (
      promptLiveGuard(error, processName, () =>
        confirmRemoteDisable(processName, { overrideLiveGuard: true })
      )
    ) {
      return
    }

    toast.error(t('toast.stopFailed', { message: error.message }), {
      duration: 5000,
      icon: '⚠️',
    })
  }

  const confirmRemoteDisable = (processName: string, options?: RemoteMutationOptions): void => {
    mutateRemote(
      processName,
      'disable',
      {
        onSuccess: remoteDisableSucceeded,
        onError: remoteDisableFailed.bind(null, processName),
      },
      options
    )
  }

  const requestRemoteDisable = (processName: string) => {
    runIfAllowed([Permission.STOP_STRATEGIES], () => {
      openConfirm({
        title: t('confirm.stopTitle', { name: processName }),
        message: t('confirm.stopMessage', { name: processName }),
        variant: 'danger',
        onConfirm: () => confirmRemoteDisable(processName),
      })
    })
  }

  const remoteRestartSucceeded = (): void => {
    toast.success(t('toast.restartSuccess'), { duration: 3000, icon: '🔄' })
  }

  const remoteRestartFailed = (error: Error): void => {
    toast.error(t('toast.restartFailed', { message: error.message }), {
      duration: 5000,
      icon: '⚠️',
    })
  }

  const confirmRemoteRestart = (processName: string, restartNonce: string): void => {
    mutateRemote(
      processName,
      'restart',
      {
        onSuccess: remoteRestartSucceeded,
        onError: remoteRestartFailed,
      },
      { restartNonce }
    )
  }

  const requestRemoteRestart = (processName: string) => {
    runIfAllowed([Permission.START_STRATEGIES, Permission.STOP_STRATEGIES], () => {
      const restartNonce = uuid7()

      openConfirm({
        title: t('confirm.restartTitle', { name: processName }),
        message: t('confirm.restartMessage', { name: processName }),
        variant: 'default',
        onConfirm: confirmRemoteRestart.bind(null, processName, restartNonce),
      })
    })
  }

  const handleStartStrategy = (processName: string, mode: string) => {
    runIfAllowed([Permission.START_STRATEGIES], () => {
      startProcess.mutate(
        {
          name: processName,
          mode: (mode || 'thread') as 'thread' | 'process',
        },
        {
          onSuccess: () => {
            toast.success(t('toast.startSuccess'), {
              duration: 3000,
              icon: '🚀',
            })
            void queryClient.invalidateQueries({ queryKey: ['strategies'] })
          },
          onError: (error: Error) => {
            const errorMessage = error.message.toLowerCase()

            if (errorMessage.includes('already running')) {
              toast.error(t('toast.alreadyRunning'), {
                duration: 4000,
                icon: '⚠️',
              })
            } else if (errorMessage.includes('not found')) {
              toast.error(t('toast.configNotFound'), {
                duration: 5000,
                icon: '❌',
              })
            } else if (errorMessage.includes('network') || errorMessage.includes('timeout')) {
              toast.error(t('toast.networkError'), {
                duration: 5000,
                icon: '🌐',
              })
            } else {
              toast.error(t('toast.startFailed', { message: error.message }), {
                duration: 5000,
                icon: '⚠️',
              })
            }
          },
        }
      )
    })
  }

  const handleStopStrategy = (processName: string, overrideLiveGuard?: true) => {
    runIfAllowed([Permission.STOP_STRATEGIES], () => {
      stopProcess.mutate(
        { name: processName, ...(overrideLiveGuard === undefined ? {} : { overrideLiveGuard }) },
        {
          onSuccess: () => {
            toast.success(t('toast.stopSuccess'), {
              duration: 3000,
              icon: '✋',
            })
            void queryClient.invalidateQueries({ queryKey: ['strategies'] })
          },
          onError: (error: Error) => {
            if (promptLiveGuard(error, processName, () => handleStopStrategy(processName, true))) {
              return
            }

            const errorMessage = error.message.toLowerCase()

            if (errorMessage.includes('not running')) {
              toast.error(t('toast.notRunning'), {
                duration: 4000,
                icon: '⚠️',
              })
            } else if (errorMessage.includes('network') || errorMessage.includes('timeout')) {
              toast.error(t('toast.networkError'), {
                duration: 5000,
                icon: '🌐',
              })
            } else {
              toast.error(t('toast.stopFailed', { message: error.message }), {
                duration: 5000,
                icon: '⚠️',
              })
            }
          },
        }
      )
    })
  }

  if (isLoading) {
    return (
      <div className='p-4'>
        <StrategiesSkeleton />
      </div>
    )
  }

  const filteredStrategies = strategies.filter(s => {
    const nameMatch = searchTerm === '' || s.name.toLowerCase().includes(searchTerm.toLowerCase())
    const statusMatch =
      statusFilter === 'all' || (statusFilter === 'running' ? s.running : !s.running)

    return nameMatch && statusMatch
  })

  const handleToggleShowBuiltin = (currentShowBuiltin: boolean): void => {
    runIfAllowed([Permission.CONFIGURE_STRATEGIES], () => {
      setStrategyVisibility.mutate(!currentShowBuiltin, {
        onError: (error: Error) => {
          toast.error(t('page.visibilityUpdateFailed', { message: error.message }), {
            duration: 5000,
          })
        },
      })
    })
  }

  return (
    <div className='space-y-6'>
      <LiveOnlyNotice />
      <div className='space-y-2'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <h2 className='text-xl font-bold text-alpine-900'>{t('page.title')}</h2>
          {canConfigure && (
            <button
              type='button'
              onClick={() => setStrategyModalOpen(true)}
              disabled={createProcessConfig.isPending || startProcess.isPending || readOnly}
              className='px-4 py-2 bg-primary-600 text-white text-sm font-medium rounded-md hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed'
            >
              {createProcessConfig.isPending ? t('page.saving') : t('page.register')}
            </button>
          )}
        </div>
        <p className='text-xs text-muted-500'>
          {canConfigure || canControl
            ? t('page.descriptionCanManage')
            : t('page.descriptionViewer')}
        </p>
      </div>
      {}
      <div className='flex items-center gap-3'>
        <div className='flex-1'>
          <input
            id='strategies-search'
            name='strategies-search'
            type='text'
            placeholder={t('page.searchPlaceholder')}
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className='input'
          />
        </div>
        <ThemeSelect
          value={statusFilter}
          onChange={value => setStatusFilter(value as 'all' | 'running' | 'stopped')}
          options={[
            { value: 'all', label: t('page.filter.all') },
            { value: 'running', label: t('page.filter.running') },
            { value: 'stopped', label: t('page.filter.stopped') },
          ]}
          className='max-w-48'
        />
        {canConfigure && showBuiltin !== null && (
          <button
            type='button'
            role='switch'
            aria-checked={showBuiltin}
            data-testid='toggle-show-builtin-strategies'
            onClick={() => handleToggleShowBuiltin(showBuiltin)}
            disabled={readOnly || setStrategyVisibility.isPending}
            className='flex shrink-0 items-center gap-2 rounded-lg border border-dark-600 bg-alpine-50 px-3 py-2 text-xs font-medium text-alpine-900 transition-colors hover:bg-dark-700 disabled:cursor-not-allowed disabled:opacity-50'
          >
            <span
              aria-hidden='true'
              className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                showBuiltin ? 'bg-primary-600' : 'bg-dark-600'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                  showBuiltin ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span>
              {!showBuiltin && hiddenBuiltinCount > 0
                ? t('page.showBuiltinHiddenCount', { count: hiddenBuiltinCount })
                : t('page.showBuiltin')}
            </span>
          </button>
        )}
      </div>
      {}
      <div className='space-y-4'>
        <h3 className='text-lg font-medium text-alpine-900'>{t('page.configuredHeading')}</h3>
        {filteredStrategies.length > 0 && (
          <div className='grid grid-cols-1 lg:grid-cols-2 gap-4'>
            {filteredStrategies.map(strategy =>
              renderStrategyCard({
                strategy,
                canConfigure,
                canStart,
                canStop,
                canBacktest,
                readOnly,
                health: healthStatuses[strategy.name],
                startingNames,
                stoppingNames,
                remotePending,
                requestRemoteEnable,
                requestStartStrategy,
                requestRemoteDisable,
                requestStopStrategy,
                requestRemoteRestart,
                setBacktestStrategyClass,
                config: configByName.get(strategy.name),
                requestEditScope,
              })
            )}
          </div>
        )}
        {filteredStrategies.length === 0 && strategies.length > 0 && (
          <div className='bg-alpine-50 border border-dark-600 rounded-2xl p-6 text-center'>
            <p className='text-muted-500'>{t('page.noMatches')}</p>
            <button
              type='button'
              onClick={() => {
                setSearchTerm('')
                setStatusFilter('all')
              }}
              className='mt-2 text-sm text-brand-600 hover:text-brand-700'
            >
              {t('page.clearFilters')}
            </button>
          </div>
        )}
        {filteredStrategies.length === 0 && strategies.length === 0 && (
          <div className='bg-alpine-50 border border-dark-600 rounded-2xl p-8 text-center'>
            <div className='mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-dark-700'>
              <Gauge className='text-muted-500' size={24} />
            </div>
            <p className='text-muted-500 font-medium'>{t('page.emptyTitle')}</p>
            <p className='text-sm text-muted-500 mt-1'>
              {canConfigure || canControl ? t('page.emptyCanManage') : t('page.emptyViewer')}
            </p>
            {canConfigure && (
              <button
                type='button'
                onClick={() => setStrategyModalOpen(true)}
                disabled={readOnly}
                className='mt-3 px-4 py-2 bg-primary-600 text-white text-sm font-medium rounded-md hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed'
              >
                {t('page.register')}
              </button>
            )}
          </div>
        )}
      </div>
      {}
      <ConfirmDialog {...confirmDialogProps} />
      <StrategyLaunchModal
        open={strategyModalOpen && canConfigure && !readOnly}
        onClose={() => setStrategyModalOpen(false)}
        templates={strategyTemplates}
        onSubmit={handleStrategyLaunch}
        isSubmitting={createProcessConfig.isPending || startProcess.isPending}
      />
      <StrategyScopeEditModal
        open={editScopeTarget !== null && canConfigure && !readOnly}
        onClose={() => setEditScopeTarget(null)}
        target={editScopeTarget}
      />
      <BacktestCreateForm
        open={backtestStrategyClass !== null && canBacktest && !readOnly}
        onClose={() => setBacktestStrategyClass(null)}
        preSelectedStrategy={backtestStrategyClass ?? undefined}
        onSuccess={runPublicId => {
          navigateHash(`#backtests/${runPublicId}${currentHashQuery()}`)
        }}
      />
    </div>
  )
}
