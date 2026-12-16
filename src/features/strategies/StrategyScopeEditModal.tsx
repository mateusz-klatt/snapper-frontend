import React, { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle } from 'lucide-react'
import { Modal } from '../../components/ui/Modal'
import type { OperatorInfo, UserDirectoryProfile, WalletInfo } from '../../types/api'
import { useProcessSchema, useUpdateProcessConfig } from '../../hooks/queries/processes'
import { useOperators, useWallets } from '../../hooks/queries/wallets'
import { useUsers } from '../../hooks/queries/users'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'
import { ScopeFields } from './ScopeFields'

const LABEL_PREFIX = 'label:'

export interface StrategyScopeEditTarget {
  processName: string
  template: string | null
  parameters: Readonly<Record<string, unknown>>
}

interface StrategyScopeEditModalProps {
  open: boolean
  onClose: () => void
  target: StrategyScopeEditTarget | null
}

const readString = (value: unknown): string => (typeof value === 'string' ? value : '')

/**
 * Resolve a persisted scope value to the matching select option value.
 *
 * Configs store operator / wallet scope as ``label:<name>`` references; the
 * operator / wallet `<select>`s carry `public_id` option values, so a label is
 * mapped to the public_id of the entity whose ``label`` matches. A concrete
 * public_id (or an empty clear) passes through unchanged. This keeps the picker
 * pre-filled with the current scope; on save the concrete public_id is stored.
 */
const resolveScopeOptionValue = (
  rawValue: unknown,
  byLabel: ReadonlyMap<string, string>
): string => {
  const value = readString(rawValue)

  if (value.startsWith(LABEL_PREFIX)) {
    return byLabel.get(value.slice(LABEL_PREFIX.length)) ?? ''
  }

  return value
}

export const StrategyScopeEditModal: React.FC<Readonly<StrategyScopeEditModalProps>> = ({
  open,
  onClose,
  target,
}) => {
  const readOnly = useIsReadOnly()
  const { hasPermission } = useAuth()

  if (!open || target === null || !hasPermission(Permission.CONFIGURE_STRATEGIES)) return null

  return (
    <StrategyScopeEditor
      key={JSON.stringify([target.processName, target.template])}
      onClose={onClose}
      target={target}
      canConfigure={!readOnly}
    />
  )
}

interface StrategyScopeEditorProps {
  onClose: () => void
  target: StrategyScopeEditTarget
  canConfigure: boolean
}

const StrategyScopeEditor: React.FC<Readonly<StrategyScopeEditorProps>> = ({
  onClose,
  target,
  canConfigure,
}) => {
  const { t } = useTranslation(['strategies', 'common'])
  const { hasPermission } = useAuth()
  const { data: operatorsData } = useOperators()
  const { data: walletsData } = useWallets()
  const { data: usersData } = useUsers(false)
  const operators = useMemo<OperatorInfo[]>(
    () => operatorsData?.payload ?? [],
    [operatorsData?.payload]
  )
  const wallets = useMemo<WalletInfo[]>(() => walletsData?.payload ?? [], [walletsData?.payload])
  const users = useMemo<UserDirectoryProfile[]>(
    () => usersData?.payload ?? [],
    [usersData?.payload]
  )
  const template = target.template ?? ''
  const processSchema = useProcessSchema(template, {
    enabled: template.length > 0,
    refetchOnMount: 'always',
  })
  const schema = processSchema.data?.payload
  const schemaMatches = template.length > 0 && schema?.name === template
  const schemaReady =
    processSchema.isSuccess && processSchema.fetchStatus === 'idle' && schemaMatches
  const schemaUnavailable =
    template.length === 0 || processSchema.isError || (processSchema.isSuccess && !schemaMatches)
  const referenceEntries = Object.entries(schemaMatches ? schema.reference_identity_params : {})
  const operatorByLabel = useMemo(
    () => new Map(operators.map(operator => [operator.label, operator.public_id])),
    [operators]
  )
  const walletByLabel = useMemo(
    () => new Map(wallets.map(wallet => [wallet.label, wallet.public_id])),
    [wallets]
  )

  const [operatorEdit, setOperatorEdit] = useState<string>()
  const [walletEdit, setWalletEdit] = useState<string>()
  const [referenceEdits, setReferenceEdits] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)
  const update = useUpdateProcessConfig({ retry: false })

  const operatorId =
    operatorEdit ??
    resolveScopeOptionValue(target.parameters['operator_public_id'], operatorByLabel)
  const walletId =
    walletEdit ?? resolveScopeOptionValue(target.parameters['wallet_public_id'], walletByLabel)
  const nested = target.parameters['params']
  const savedReferences =
    nested !== null && typeof nested === 'object' ? (nested as Record<string, unknown>) : {}
  const referenceValues = Object.fromEntries(
    referenceEntries.map(([name]) => [
      name,
      referenceEdits[name] ?? readString(savedReferences[name]),
    ])
  )
  const scopeBlocked = operators.length === 0
  const referenceComplete = referenceEntries.every(([name]) => Boolean(referenceValues[name]))
  const scopeComplete = Boolean(operatorId) && Boolean(walletId) && referenceComplete
  const canSave = canConfigure && schemaReady && !update.isPending && !scopeBlocked && scopeComplete

  const handleSave = (): void => {
    if (!canSave || !hasPermission(Permission.CONFIGURE_STRATEGIES)) return

    update.mutate(
      {
        name: target.processName,
        body: {
          operator_public_id: operatorId,
          wallet_public_id: walletId,
          reference_identity_params: referenceValues,
        },
      },
      { onSuccess: () => setSaved(true) }
    )
  }

  return (
    <Modal open onClose={onClose} title={t('editScopeModal.title')} size='lg'>
      <div className='space-y-5'>
        <p className='text-sm text-muted-600'>
          {t('editScopeModal.subtitle', { name: target.processName })}
        </p>
        {saved ? (
          <output className='flex items-start gap-2 rounded-md border border-warning-200 bg-warning-50 p-3 text-sm text-warning-800'>
            <AlertTriangle className='w-4 h-4 shrink-0 mt-0.5' />
            <span>{t('editScopeModal.restartRequiredBanner')}</span>
          </output>
        ) : (
          <>
            <div className='space-y-4 rounded-md border border-dark-600 p-4'>
              <p className='text-sm font-medium text-muted-700'>
                {t('launchModal.scopeSectionLabel')}
              </p>
              <ScopeFields
                referenceEntries={referenceEntries}
                operators={operators}
                wallets={wallets}
                users={users}
                operatorId={operatorId}
                walletId={walletId}
                referenceValues={referenceValues}
                onOperatorChange={setOperatorEdit}
                onWalletChange={setWalletEdit}
                onReferenceChange={(name, value) =>
                  setReferenceEdits(prev => ({ ...prev, [name]: value }))
                }
                scopeBlocked={scopeBlocked}
              />
            </div>
            {schemaUnavailable ? (
              <div className='flex flex-wrap items-center gap-2'>
                <p role='alert' className='text-sm text-loss-700'>
                  {t('launchModal.loadDefaultsError')}
                </p>
                {template.length > 0 && (
                  <button
                    type='button'
                    disabled={processSchema.fetchStatus !== 'idle'}
                    onClick={() => void processSchema.refetch()}
                    className='px-2 py-1 text-sm font-medium text-info-600 hover:underline disabled:opacity-50'
                  >
                    {t('common:retry')}
                  </button>
                )}
              </div>
            ) : (
              !schemaReady && (
                <p role='status' className='text-sm text-muted-600'>
                  {t('launchModal.loadingDefaults')}
                </p>
              )
            )}
            <p className='text-xs text-muted-400'>{t('editScopeModal.help')}</p>
            {update.isError && (
              <p role='alert' className='text-xs text-loss-700'>
                {t('editScopeModal.saveError', { message: update.error.message })}
              </p>
            )}
          </>
        )}
        <div className='flex justify-end gap-3 pt-2'>
          <button
            type='button'
            onClick={onClose}
            className='px-4 py-2 text-sm text-muted-600 hover:text-alpine-900'
          >
            {saved ? t('editScopeModal.close') : t('editScopeModal.cancel')}
          </button>
          {!saved && (
            <button
              type='button'
              onClick={handleSave}
              disabled={!canSave}
              className='px-4 py-2 bg-info-600 text-info-50 text-sm font-medium rounded-md hover:bg-info-700 disabled:opacity-50 disabled:cursor-not-allowed'
            >
              {update.isPending ? t('editScopeModal.saving') : t('editScopeModal.save')}
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
