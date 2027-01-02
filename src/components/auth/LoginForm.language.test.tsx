import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import arAuth from '../../locales/ar/auth.json'
import enAuth from '../../locales/en/auth.json'
import plAuth from '../../locales/pl/auth.json'
import type { AppLocale } from '../../i18n/types'
import { makeUserProfile } from '../../test/factories'
import { Permission } from '../../types/permissions.generated'

type LoadCatalog = (language: string, namespace: string) => Promise<unknown>

const late = new Promise<never>(() => undefined)

/**
 * Open the login screen like a page load does: with new modules, the real i18n config and only the
 * bundled catalogs. `replace` can put another result in the place of a single catalog.
 *
 * Returns the catalogs that i18next asks for, as `language/namespace`.
 */
const openLoginScreen = async (
  replace: (catalog: string) => Promise<unknown> | undefined = () => undefined
): Promise<string[]> => {
  const requested: string[] = []

  document.documentElement.lang = 'en'
  document.documentElement.dir = ''
  vi.resetModules()
  vi.doMock('i18next', async importOriginal => {
    const original = await importOriginal<typeof import('i18next')>()

    return { ...original, default: original.createInstance() }
  })
  vi.doMock('i18next-resources-to-backend', async importOriginal => {
    const original = await importOriginal<typeof import('i18next-resources-to-backend')>()

    return {
      default: (load: LoadCatalog) =>
        original.default((language: string, namespace: string) => {
          const catalog = `${language}/${namespace}`

          requested.push(catalog)

          return replace(catalog) ?? load(language, namespace)
        }),
    }
  })
  const { default: LoginForm } = await import('./LoginForm')

  render(<LoginForm />)

  return requested
}

const openMenu = async (): Promise<void> => {
  const user = userEvent.setup()
  const trigger = screen.getByTestId('locale-switcher-trigger')

  await user.hover(trigger)
  await user.click(trigger)
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
}

const flag = (locale: AppLocale): HTMLElement =>
  document.querySelector(`[data-locale="${locale}"]`) as HTMLElement

const choose = async (locale: AppLocale): Promise<void> => {
  await openMenu()
  await userEvent.click(flag(locale))
}

const expectForm = async (
  auth: { login: Pick<(typeof enAuth)['login'], 'usernameLabel' | 'submit'> },
  lang: string,
  dir: string
): Promise<void> => {
  expect(await screen.findByLabelText(auth.login.usernameLabel)).toBeVisible()
  expect(screen.getByRole('button', { name: auth.login.submit })).toBeVisible()
  expect(document.documentElement).toHaveAttribute('lang', lang)
  expect(document.documentElement).toHaveAttribute('dir', dir)
}

describe('choosing a language on the login screen', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.doUnmock('i18next')
    vi.doUnmock('i18next-resources-to-backend')
    vi.resetModules()
  })

  it.each([
    ['a French catalog', (c: string) => c === 'fr/orders'],
    ['an English catalog', (c: string) => c === 'en/orders'],
    ['every other catalog', (c: string) => !c.startsWith('pl/') && !c.startsWith('ar/')],
  ])('changes the visible form while %s is still on its way', async (_name, isLate) => {
    await openLoginScreen(catalog => (isLate(catalog) ? late : undefined))
    await expectForm(enAuth, 'en', 'ltr')

    await choose('pl')
    await expectForm(plAuth, 'pl', 'ltr')

    await choose('ae')
    await expectForm(arAuth, 'ar', 'rtl')
  })

  it('changes to the language of the account while an English catalog is still on its way', async () => {
    await openLoginScreen(catalog => (catalog === 'en/orders' ? late : undefined))
    const { apiClient } = await import('../../lib/apiClient')
    const user = makeUserProfile({
      username: 'anna',
      default_language: 'pl',
      effective_permissions: [Permission.MANAGE_SELF_ACCOUNT],
    })

    vi.spyOn(apiClient, 'post').mockResolvedValue(Response.json({ payload: { user } }))
    await userEvent.type(screen.getByLabelText(enAuth.login.usernameLabel), 'anna')
    await userEvent.type(screen.getByLabelText(enAuth.login.passwordLabel), 'password')
    await userEvent.click(screen.getByRole('button', { name: enAuth.login.submit }))

    await expectForm(plAuth, 'pl', 'ltr')
    expect(screen.getByTestId('locale-switcher-trigger')).toHaveTextContent('🇵🇱')
  })

  it('supersedes a pending picker switch when account adoption matches the still-active language', async () => {
    let releaseFrench: (() => void) | undefined
    const frenchGate = new Promise<void>(resolve => {
      releaseFrench = resolve
    })

    await openLoginScreen(catalog => {
      if (!catalog.startsWith('fr/')) return undefined
      const namespace = catalog.slice(3)

      return frenchGate.then(
        async () => (await import(`../../locales/fr/${namespace}.json`)).default
      )
    })
    await choose('fr')
    expect(screen.getByTestId('locale-switcher-trigger')).toHaveTextContent('🇫🇷')

    const { apiClient } = await import('../../lib/apiClient')
    const { default: i18n, LOCALE_STORAGE_KEY } = await import('../../i18n/config')
    const { useAppStore } = await import('../../stores/app')
    const user = makeUserProfile({
      username: 'english-admin',
      default_language: 'en',
      effective_permissions: [Permission.MANAGE_SELF_ACCOUNT],
    })

    vi.spyOn(apiClient, 'post').mockResolvedValue(Response.json({ payload: { user } }))
    await userEvent.type(screen.getByLabelText(enAuth.login.usernameLabel), 'english-admin')
    await userEvent.type(screen.getByLabelText(enAuth.login.passwordLabel), 'password')
    await userEvent.click(screen.getByRole('button', { name: enAuth.login.submit }))

    releaseFrench?.()
    await frenchGate
    await waitFor(() => expect(useAppStore.getState().locale).toBe('us'))
    await expectForm(enAuth, 'en', 'ltr')
    expect(i18n.language).toBe('en')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('us')
    expect(screen.getByTestId('locale-switcher-trigger')).toHaveTextContent('🇺🇸')
  })

  it('goes on to the next choice while the first one is still on its way', async () => {
    await openLoginScreen(catalog => (catalog.startsWith('fr/') ? late : undefined))

    await choose('fr')
    await choose('ae')
    await expectForm(arAuth, 'ar', 'rtl')
  })

  it('loads no language ahead, only the start language and the chosen one', async () => {
    const requested = await openLoginScreen()
    const languages = () => [...new Set(requested.map(catalog => catalog.split('/')[0]))]

    await openMenu()
    expect(languages()).toEqual(['en'])

    await userEvent.click(flag('ae'))
    await expectForm(arAuth, 'ar', 'rtl')
    expect(languages()).toEqual(['en', 'ar'])
  })

  it('keeps the choice after a reload', async () => {
    await openLoginScreen()
    await choose('ae')
    await expectForm(arAuth, 'ar', 'rtl')

    cleanup()
    await openLoginScreen()
    await expectForm(arAuth, 'ar', 'rtl')
  })

  it('stays usable in English when the chosen language does not load', async () => {
    await openLoginScreen(catalog =>
      catalog.startsWith('fr/') ? Promise.reject(new Error('offline')) : undefined
    )

    await choose('fr')
    await waitFor(() => expect(document.documentElement).toHaveAttribute('lang', 'fr'))
    await expectForm(enAuth, 'fr', 'ltr')

    await choose('pl')
    await expectForm(plAuth, 'pl', 'ltr')
    expect(screen.getByTestId('locale-switcher-trigger')).toHaveTextContent('🇵🇱')
  })
})
