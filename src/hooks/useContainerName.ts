import { useTranslation } from 'react-i18next'

/** Translates the container label that is also the name of a page. Other labels are names. */
export const useContainerName = (): ((label: string) => string) => {
  const { t } = useTranslation('common')

  return label => (label === 'Strategies' ? t('nav.strategies') : label)
}
