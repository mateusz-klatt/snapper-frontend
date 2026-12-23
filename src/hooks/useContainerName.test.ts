import { afterEach, describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import i18n from '../i18n/config'
import { useContainerName } from './useContainerName'

describe('useContainerName', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('translates the container that is called like a page and keeps other names', async () => {
    await i18n.changeLanguage('pl')
    const { result } = renderHook(() => useContainerName())

    expect(result.current('Strategies')).toBe('Strategie')
    expect(result.current('Feed')).toBe('Feed')
  })
})
