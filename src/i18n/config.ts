import i18n from 'i18next'
import resourcesToBackend from 'i18next-resources-to-backend'
import { initReactI18next } from 'react-i18next'
import { BOOT_NAMESPACES, BOOT_RESOURCES } from './bootResources'
import { DEFAULT_LOCALE, isLocale } from './types'
import { getCatalogLanguage, resolveLanguageTag } from './countryLanguages'
import type { AppLocale, CatalogLanguage } from './types'

const STORAGE_KEY = 'snapper-locale'
const FALLBACK_LANGUAGE: CatalogLanguage = 'en'

type AccountLocaleListener = (locale: AppLocale) => void

const accountLocaleListeners = new Set<AccountLocaleListener>()

export const subscribeAccountLocale = (listener: AccountLocaleListener): (() => void) => {
  accountLocaleListeners.add(listener)

  return () => {
    accountLocaleListeners.delete(listener)
  }
}

const parseStoredLocale = (): AppLocale | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)

    return raw !== null && isLocale(raw) ? raw : null
  } catch {
    return null
  }
}

const parseNavigatorLocale = (): AppLocale | null => {
  const languages = Array.isArray(navigator.languages) ? navigator.languages : []

  for (const tag of languages) {
    const locale = resolveLanguageTag(tag)

    if (locale !== null) {
      return locale
    }
  }

  return null
}

export const detectInitialLocale = (): AppLocale =>
  parseStoredLocale() ?? parseNavigatorLocale() ?? DEFAULT_LOCALE

export const loadCatalog = async (
  language: string,
  namespace: string
): Promise<Record<string, unknown>> =>
  (await import(`../locales/${language}/${namespace}.json`)).default as Record<string, unknown>

const lazyLoader = resourcesToBackend(loadCatalog)

const initialLocale = detectInitialLocale()
const initialLanguage: CatalogLanguage = getCatalogLanguage(initialLocale)

const updateDocumentLanguage = (lng: string): void => {
  document.documentElement.lang = lng
  document.documentElement.dir = i18n.dir(lng)
}

i18n.on('languageChanged', updateDocumentLanguage)
updateDocumentLanguage(initialLanguage)

void i18n
  .use(lazyLoader)
  .use(initReactI18next)
  .init({
    resources: BOOT_RESOURCES,
    lng: initialLanguage,
    fallbackLng: FALLBACK_LANGUAGE,
    fallbackNS: 'common',
    defaultNS: 'common',
    ns: [
      ...BOOT_NAMESPACES,
      'overview',
      'orders',
      'positions',
      'accounts',
      'strategies',
      'signals',
      'backtests',
      'market',
      'processes',
      'health',
      'aiIntegration',
      'aiReviews',
      'admin',
      'alerts',
      'settings',
    ],
    supportedLngs: [
      'en',
      'pl',
      'de',
      'fr',
      'es',
      'it',
      'nl',
      'pt',
      'sv',
      'da',
      'no',
      'fi',
      'zh',
      'ja',
      'ko',
      'vi',
      'id',
      'ru',
      'uk',
      'cs',
      'sk',
      'ro',
      'hr',
      'sr',
      'bs',
      'hu',
      'sq',
      'lt',
      'lv',
      'el',
      'is',
      'hy',
      'tr',
      'ar',
      'he',
      'fa',
      'hi',
      'th',
      'bn',
      'ms',
      'ga',
      'fil',
      'my-MM',
      'sw',
      'zh-Hant',
    ],
    partialBundledLanguages: true,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  })

/**
 * Switch the language as soon as its own catalogs are there.
 *
 * i18next reads ten catalogs at a time and also waits for the English fallback, so slow catalogs of
 * other languages could hold up the switch. Both are settled while `changeLanguage` is called. The
 * start of the page keeps the limit, because more catalogs at once would delay the first API call
 * over HTTP/1.1.
 *
 * Don't load languages ahead with `i18n.loadLanguages`: every later switch would wait for them.
 */
export const switchLanguage = (language: CatalogLanguage): void => {
  i18n.services.backendConnector.maxParallelReads = Infinity
  i18n.options.fallbackLng = false
  void i18n.changeLanguage(language)
  i18n.options.fallbackLng = FALLBACK_LANGUAGE
}

const targetCatalogLanguage = (): string =>
  (i18n as typeof i18n & { isLanguageChangingTo?: string | undefined }).isLanguageChangingTo ??
  i18n.language

/**
 * Adopt the server-persisted `user.default_language` across storage, `useAppStore.locale`, and
 * `i18n` without echoing a write back to `/api/auth/me/update`.
 *
 * Backend `default_language` accepts both frontend and iOS catalog tags (including `pt-BR`, `nb`,
 * `zh-Hans`, `sr-Latn`, `my`), so tags resolve through `resolveLanguageTag` to the canonical
 * `AppLocale` first.
 */
export const adoptAccountLanguage = (defaultLanguage: string): void => {
  const locale = resolveLanguageTag(defaultLanguage)

  if (locale === null) return

  try {
    localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    void 0
  }

  for (const listener of accountLocaleListeners) {
    listener(locale)
  }

  const language = getCatalogLanguage(locale)

  if (language !== targetCatalogLanguage()) {
    switchLanguage(language)
  }
}

export { STORAGE_KEY as LOCALE_STORAGE_KEY }
export default i18n
