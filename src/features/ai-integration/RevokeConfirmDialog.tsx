import React, { useEffect, useRef } from 'react'
import { toast } from 'react-hot-toast'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useDeactivateAiDelegate } from '../../hooks/queries/ai-delegates'
import { useDeactivateAiResearcher } from '../../hooks/queries/ai-researchers'
import type { DelegateRead, ResearcherRead } from '../../types/api'
import { useAuth } from '../../stores/auth'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import { Permission } from '../../types/permissions.generated'

interface RevokeDialogProps {
  open: boolean
  onClose: () => void
}

export function RevokeConfirmDialog({
  delegate,
  ...props
}: Readonly<RevokeDialogProps & { delegate: DelegateRead }>): React.ReactElement {
  const deactivate = useDeactivateAiDelegate()

  return <PrincipalRevokeDialog principal={delegate} revoke={deactivate.mutateAsync} {...props} />
}

export function ResearcherRevokeConfirmDialog({
  researcher,
  ...props
}: Readonly<RevokeDialogProps & { researcher: ResearcherRead }>): React.ReactElement {
  const deactivate = useDeactivateAiResearcher()

  return (
    <PrincipalRevokeDialog
      principal={researcher}
      revoke={deactivate.mutateAsync}
      researchOnly
      {...props}
    />
  )
}

function PrincipalRevokeDialog({
  principal,
  revoke,
  researchOnly = false,
  open,
  onClose,
}: Readonly<
  RevokeDialogProps & {
    principal: Pick<DelegateRead, 'public_id' | 'label'>
    revoke: (publicId: string) => Promise<unknown>
    researchOnly?: boolean
  }
>): React.ReactElement {
  const { t } = useTranslation('aiIntegration')
  const { hasPermission } = useAuth()
  const readOnly = useIsReadOnly()
  const hasManagePermission = hasPermission(Permission.MANAGE_AI_INTEGRATION)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false
    }
  }, [])

  const handleConfirm = async (): Promise<void> => {
    if (!hasPermission(Permission.MANAGE_AI_INTEGRATION) || readOnly) return

    try {
      await revoke(principal.public_id)

      if (!mountedRef.current) return
      toast.success(
        t(researchOnly ? 'researchers.revokedToast' : 'revokeDialog.toast.delegateRevoked')
      )
      onClose()
    } catch (err) {
      if (!mountedRef.current) return
      const msg =
        err instanceof Error
          ? err.message
          : t(researchOnly ? 'researchers.revokeError' : 'revokeDialog.toast.failedToRevoke')

      toast.error(msg)
    }
  }

  return (
    <ConfirmDialog
      open={open && hasManagePermission}
      title={t(researchOnly ? 'researchers.revokeTitle' : 'revokeDialog.title', {
        label: principal.label,
      })}
      message={t(researchOnly ? 'researchers.revokeMessage' : 'revokeDialog.message')}
      confirmText={t('revokeDialog.confirm')}
      cancelText={t('revokeDialog.cancel')}
      variant='danger'
      onConfirm={handleConfirm}
      onCancel={onClose}
    />
  )
}
