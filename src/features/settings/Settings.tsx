import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingItem } from './SettingItem'
import { resolveSettingDescription } from './settingDescriptions'
import { AddSettingModal } from './AddSettingModal'
import { FinancialColorPreferencePicker } from './FinancialColorPreferencePicker'
import { ThemeSelect } from '../../components/ThemeSelect'
import LocaleSwitcher from '../../components/LocaleSwitcher'
import {
  useSettings,
  useSettingCategories,
  useUpdateSetting,
  useDeleteSetting,
} from '../../hooks/queries/settings'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'

export const Settings = () => {
  const { t } = useTranslation('settings')
  const isTimeTraveling = useIsReadOnly()
  const { hasPermission } = useAuth()
  const readOnly = isTimeTraveling || !hasPermission(Permission.CONFIGURE_SYSTEM)
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [searchTerm, setSearchTerm] = useState('')
  const [showAddModal, setShowAddModal] = useState(false)

  const { data: settings = [], isLoading, error: queryError } = useSettings()
  const { data: rawCategories = [] } = useSettingCategories()
  const updateMutation = useUpdateSetting()
  const deleteMutation = useDeleteSetting()

  const categories = ['all', ...rawCategories]
  const displayError = queryError ?? updateMutation.error ?? deleteMutation.error
  const error = (() => {
    if (!displayError) return null
    if (displayError instanceof Error) return displayError.message
    if (updateMutation.error) return t('errors.updateFailed')
    if (deleteMutation.error) return t('errors.deleteFailed')

    return t('errors.loadFailed')
  })()

  let savingKey: string | null = null

  if (updateMutation.isPending && updateMutation.variables) {
    savingKey = updateMutation.variables.key
  } else if (deleteMutation.isPending && deleteMutation.variables) {
    savingKey = deleteMutation.variables
  }

  const updateSetting = async (
    key: string,
    value: string,
    category: string,
    description?: string | null
  ) => {
    if (readOnly) return

    try {
      await updateMutation.mutateAsync({
        key,
        data: { value, category, description: description ?? null },
      })
    } catch {
      void 0
    }
  }

  const createSetting = async (
    key: string,
    value: string,
    category: string,
    description: string
  ) => {
    if (readOnly) return

    if (settings.some(s => s.key === key)) {
      throw new Error(t('errors.alreadyExists', { key }))
    }

    await updateMutation.mutateAsync({ key, data: { value, category, description } })
  }

  const deleteSetting = async (key: string) => {
    if (readOnly) return

    try {
      await deleteMutation.mutateAsync(key)
    } catch {
      void 0
    }
  }

  const filteredSettings = settings.filter(setting => {
    const categoryMatch = selectedCategory === 'all' || setting.category === selectedCategory
    const localizedDescription = resolveSettingDescription(setting.key, setting.description, t)
    const normalizedSearch = searchTerm.toLowerCase()
    const searchMatch =
      searchTerm === '' ||
      setting.key.toLowerCase().includes(normalizedSearch) ||
      Boolean(setting.description?.toLowerCase().includes(normalizedSearch)) ||
      Boolean(localizedDescription?.toLowerCase().includes(normalizedSearch))

    return categoryMatch && searchMatch
  })

  if (isLoading) {
    return (
      <div className='p-8'>
        <div className='animate-pulse'>
          <div className='h-8 bg-dark-700 rounded mb-4 w-48'></div>
          <div className='space-y-4'>
            {Array.from({ length: 5 }, (_, i) => (
              <div key={`loading-skeleton-${i}`} className='h-16 bg-dark-700 rounded'></div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className='space-y-0'>
      {}
      <div className='pb-4 border-b border-dark-600'>
        <div className='mb-4 flex justify-between items-start'>
          <div>
            <h1 className='text-2xl font-bold text-alpine-900 mb-1'>{t('page.title')}</h1>
            <p className='text-muted-600 text-sm'>{t('page.subtitle')}</p>
            {readOnly && (
              <p role='status' className='text-sm text-accent-600'>
                {t('page.readOnly')}
              </p>
            )}
          </div>
          <button
            type='button'
            onClick={() => setShowAddModal(true)}
            className='px-3 py-1.5 text-sm bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed'
          >
            <svg
              aria-hidden='true'
              className='w-4 h-4'
              fill='none'
              stroke='currentColor'
              viewBox='0 0 24 24'
            >
              <path
                strokeLinecap='round'
                strokeLinejoin='round'
                strokeWidth={2}
                d='M12 4v16m8-8H4'
              />
            </svg>
            {t('page.addButton')}
          </button>
        </div>
        {error && (
          <div className='mb-4 p-3 bg-loss-50 border border-loss-500 rounded-lg'>
            <p className='text-loss-700 text-sm'>{error}</p>
          </div>
        )}
        {}
        <div className='flex flex-col sm:flex-row gap-3 items-stretch sm:items-center'>
          <div className='flex-1'>
            <input
              id='settings-search'
              name='settings-search'
              type='text'
              placeholder={t('page.searchPlaceholder')}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className='input text-sm'
            />
          </div>
          <div>
            <LocaleSwitcher />
          </div>
          <div>
            <ThemeSelect
              ariaLabel={t('page.categoryFilterAriaLabel')}
              value={selectedCategory}
              onChange={setSelectedCategory}
              options={categories.map(category => ({
                value: category,
                label:
                  category === 'all'
                    ? t('page.allCategories')
                    : category.charAt(0).toUpperCase() + category.slice(1),
              }))}
            />
          </div>
        </div>
      </div>
      {}
      <div className='pt-4 pb-4 border-b border-dark-600'>
        <FinancialColorPreferencePicker />
      </div>
      {}
      <div className='pt-4'>
        <div className='grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3'>
          {filteredSettings.length === 0 ? (
            <div className='col-span-full text-center py-12 text-muted-500'>
              <p>{t('page.noResults')}</p>
            </div>
          ) : (
            filteredSettings.map(setting => (
              <SettingItem
                key={setting.key}
                setting={setting}
                onUpdate={updateSetting}
                onDelete={deleteSetting}
                isSaving={savingKey === setting.key}
                readOnly={readOnly}
              />
            ))
          )}
        </div>
      </div>
      {}
      <AddSettingModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        onSave={createSetting}
        existingCategories={categories.filter(c => c !== 'all')}
        readOnly={readOnly}
      />
    </div>
  )
}
