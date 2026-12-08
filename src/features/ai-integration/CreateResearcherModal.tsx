import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui'
import { Modal } from '../../components/ui/Modal'
import { useCreateAiResearcher } from '../../hooks/queries/ai-researchers'
import { ConfigSnippetGenerator } from './ConfigSnippetGenerator'

export function CreateResearcherModal({
  onClose,
  readOnly,
}: Readonly<{ onClose: () => void; readOnly: boolean }>): React.ReactElement {
  const { t } = useTranslation('aiIntegration')
  const [label, setLabel] = useState('')
  const mutation = useCreateAiResearcher()
  const canSubmit = !readOnly && label.trim().length > 0 && !mutation.isPending

  const handleClose = (): void => {
    if (!mutation.isPending) onClose()
  }

  return (
    <Modal open onClose={handleClose} title={t('researchers.createTitle')} size='lg'>
      {mutation.data === undefined ? (
        <form
          className='space-y-4'
          onSubmit={event => {
            event.preventDefault()
            if (canSubmit) mutation.mutate({ label: label.trim() })
          }}
        >
          <div>
            <label htmlFor='researcher-label' className='block text-sm font-medium mb-1'>
              {t('wizard.identity.labelField')}
            </label>
            <input
              id='researcher-label'
              className='input w-full'
              value={label}
              maxLength={44}
              onChange={event => setLabel(event.target.value)}
              disabled={readOnly || mutation.isPending}
            />
          </div>
          {mutation.isError && <p role='alert'>{t('researchers.createError')}</p>}
          <div className='flex justify-end gap-2'>
            <Button variant='secondary' onClick={handleClose} disabled={mutation.isPending}>
              {t('wizard.buttons.cancel')}
            </Button>
            <Button type='submit' variant='primary' disabled={!canSubmit}>
              {t('researchers.create')}
            </Button>
          </div>
        </form>
      ) : (
        <div className='space-y-4'>
          <ConfigSnippetGenerator payload={mutation.data.payload} researcher />
          <div className='flex justify-end'>
            <Button variant='primary' onClick={handleClose}>
              {t('wizard.buttons.iSavedClose')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
