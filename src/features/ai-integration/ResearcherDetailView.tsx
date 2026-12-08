import React, { useState } from 'react'
import { ChevronLeft, PowerOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui'
import { useAiResearcher } from '../../hooks/queries/ai-researchers'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import type { AppLocale } from '../../i18n/types'
import { formatDateTime } from '../../lib/dateFormat'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'
import { DelegateTokenExpiry } from './DelegateTokenExpiry'
import { ResearcherRevokeConfirmDialog } from './RevokeConfirmDialog'

export function ResearcherDetailView({
  publicId,
  onBack,
}: Readonly<{ publicId: string; onBack: () => void }>): React.ReactElement {
  const { t, i18n } = useTranslation('aiIntegration')
  const { data, isLoading } = useAiResearcher(publicId)
  const { hasPermission } = useAuth()
  const readOnly = useIsReadOnly()
  const [revokeOpen, setRevokeOpen] = useState(false)
  const researcher = data?.payload

  return (
    <div className='p-6 space-y-4'>
      <div className='flex items-center justify-between'>
        <Button variant='secondary' onClick={onBack}>
          <ChevronLeft className='w-4 h-4 mr-1 inline' />
          {t('detail.backToList')}
        </Button>
        {researcher?.is_active && hasPermission(Permission.MANAGE_AI_INTEGRATION) && (
          <Button variant='danger' disabled={readOnly} onClick={() => setRevokeOpen(true)}>
            <PowerOff className='w-4 h-4 mr-1 inline' />
            {t('detail.revoke')}
          </Button>
        )}
      </div>
      {researcher === undefined ? (
        <p className='text-sm text-muted-600'>
          {isLoading ? t('researchers.loadingDetail') : t('researchers.notFound')}
        </p>
      ) : (
        <>
          <h1 className='text-2xl font-bold'>{researcher.label}</h1>
          <p className='font-mono text-sm text-muted-600'>{researcher.username}</p>
          <dl className='grid grid-cols-2 gap-3 text-sm'>
            <dt>{t('detail.status')}</dt>
            <dd>{researcher.is_active ? t('detail.active') : t('detail.revoked')}</dd>
            <dt>{t('detail.createdAt')}</dt>
            <dd>{formatDateTime(new Date(researcher.created_at), i18n.language as AppLocale)}</dd>
            <dt>{t('detail.createdBy')}</dt>
            <dd className='break-all'>{researcher.created_by_user_public_id}</dd>
            <dt>{t('detail.publicId')}</dt>
            <dd className='break-all'>{researcher.public_id}</dd>
            <dt>{t('list.columns.tokenExpires')}</dt>
            <dd>
              <DelegateTokenExpiry
                isActive={researcher.is_active}
                expiresAt={researcher.token_expires_at}
                researcher
              />
            </dd>
          </dl>
          <ResearcherRevokeConfirmDialog
            researcher={researcher}
            open={revokeOpen}
            onClose={() => setRevokeOpen(false)}
          />
        </>
      )}
    </div>
  )
}
