import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../stores/auth'
import LocaleSwitcher from '../LocaleSwitcher'

interface LoginFormProps {
  onSuccess?: () => void
  className?: string
}

const LoginForm: React.FC<Readonly<LoginFormProps>> = ({ onSuccess, className = '' }) => {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const { login, isLoading, error, clearError } = useAuth()
  const { t } = useTranslation(['auth', 'common'])
  const renderedError =
    error === 'origin_forbidden'
      ? t('login.errors.originForbidden', { origin: globalThis.location.origin })
      : error

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    clearError()

    try {
      await login({ username, password, remember_me: false })
      onSuccess?.()
    } catch (error) {
      console.error('Login failed:', error)
    }
  }

  return (
    <div
      className={`relative mx-auto w-full max-w-md rounded-2xl border border-dark-600 bg-alpine-50 p-7 shadow-sm ${className}`}
    >
      <div className='absolute right-3 top-3'>
        <LocaleSwitcher align='end' />
      </div>
      <div className='mb-7'>
        <img
          src='/logo.png'
          alt={t('login.logoAlt')}
          className='mx-auto mb-4 h-14 w-14 rounded-2xl'
        />
        <h2 className='text-center text-2xl font-semibold text-alpine-900'>{t('login.title')}</h2>
        <p className='mt-2 text-center text-sm text-muted-600'>{t('login.subtitle')}</p>
      </div>
      {renderedError && (
        <div
          role='alert'
          className='mb-4 rounded-lg border border-loss-200 bg-loss-50 p-3 text-sm text-loss-800'
        >
          {renderedError}
        </div>
      )}
      <form onSubmit={handleSubmit} className='space-y-4'>
        <div>
          <label htmlFor='username' className='block text-sm font-medium text-muted-700'>
            {t('login.usernameLabel')}
          </label>
          <input
            id='username'
            type='text'
            value={username}
            onChange={e => setUsername(e.target.value)}
            required
            disabled={isLoading}
            className='mt-1 block w-full rounded-xl border border-dark-600 bg-alpine-50 px-3 py-2 text-alpine-900 shadow-xs focus:border-brand-500 focus:outline-hidden focus:ring-2 focus:ring-brand-500 disabled:bg-dark-700'
            placeholder={t('login.usernamePlaceholder')}
          />
        </div>
        <div>
          <label htmlFor='password' className='block text-sm font-medium text-muted-700'>
            {t('login.passwordLabel')}
          </label>
          <input
            id='password'
            type='password'
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
            disabled={isLoading}
            className='mt-1 block w-full rounded-xl border border-dark-600 bg-alpine-50 px-3 py-2 text-alpine-900 shadow-xs focus:border-brand-500 focus:outline-hidden focus:ring-2 focus:ring-brand-500 disabled:bg-dark-700'
            placeholder={t('login.passwordPlaceholder')}
          />
        </div>
        <button
          type='submit'
          disabled={isLoading || !username || !password}
          className='flex w-full items-center justify-center rounded-xl border border-transparent bg-primary-600 px-4 py-2.5 text-sm font-medium text-white transition-all duration-200 hover:bg-primary-700 focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50'
        >
          {isLoading ? (
            <div className='flex items-center gap-2'>
              <div className='h-2.5 w-10 rounded-full bg-white/60 animate-pulse' />
              {t('login.submitLoading')}
            </div>
          ) : (
            t('login.submit')
          )}
        </button>
      </form>
      <p className='mt-5 text-center text-xs text-muted-600'>
        <a
          href='/snapper.pdf'
          target='_blank'
          rel='noopener noreferrer'
          className='text-brand-600 underline-offset-2 hover:text-brand-700 hover:underline focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:ring-offset-2'
        >
          {t('common:documentation')}
        </a>
      </p>
    </div>
  )
}

export default LoginForm
