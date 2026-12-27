import { renderHook, act } from '@testing-library/react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { NEXT_CONFIRM_DELAY_MS, useConfirmDialog } from './useConfirmDialog'

describe('useConfirmDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts closed with empty title and message', () => {
    const { result } = renderHook(() => useConfirmDialog())

    expect(result.current.dialogProps.open).toBe(false)
    expect(result.current.dialogProps.title).toBe('')
    expect(result.current.dialogProps.message).toBe('')
    expect(result.current.dialogProps.variant).toBe('default')
  })

  it('openConfirm opens dialog with correct title and message', () => {
    const { result } = renderHook(() => useConfirmDialog())

    act(() => {
      result.current.openConfirm({
        title: 'Delete item',
        message: 'Are you sure?',
        onConfirm: vi.fn(),
      })
    })

    expect(result.current.dialogProps.open).toBe(true)
    expect(result.current.dialogProps.title).toBe('Delete item')
    expect(result.current.dialogProps.message).toBe('Are you sure?')
  })

  it('openConfirm defaults variant to default', () => {
    const { result } = renderHook(() => useConfirmDialog())

    act(() => {
      result.current.openConfirm({ title: 'T', message: 'M', onConfirm: vi.fn() })
    })

    expect(result.current.dialogProps.variant).toBe('default')
  })

  it('openConfirm accepts danger variant', () => {
    const { result } = renderHook(() => useConfirmDialog())

    act(() => {
      result.current.openConfirm({
        title: 'T',
        message: 'M',
        onConfirm: vi.fn(),
        variant: 'danger',
      })
    })

    expect(result.current.dialogProps.variant).toBe('danger')
  })

  it('onConfirm calls the registered callback', () => {
    const { result } = renderHook(() => useConfirmDialog())
    const onConfirm = vi.fn()

    act(() => {
      result.current.openConfirm({ title: 'T', message: 'M', onConfirm })
    })

    act(() => {
      result.current.dialogProps.onConfirm()
    })

    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('onConfirm closes the dialog', () => {
    const { result } = renderHook(() => useConfirmDialog())

    act(() => {
      result.current.openConfirm({ title: 'T', message: 'M', onConfirm: vi.fn() })
    })

    act(() => {
      result.current.dialogProps.onConfirm()
    })

    expect(result.current.dialogProps.open).toBe(false)
  })

  it('onCancel closes the dialog', () => {
    const { result } = renderHook(() => useConfirmDialog())

    act(() => {
      result.current.openConfirm({ title: 'T', message: 'M', onConfirm: vi.fn() })
    })

    act(() => {
      result.current.dialogProps.onCancel()
    })

    expect(result.current.dialogProps.open).toBe(false)
  })

  it('onCancel does not call the registered callback', () => {
    const { result } = renderHook(() => useConfirmDialog())
    const onConfirm = vi.fn()

    act(() => {
      result.current.openConfirm({ title: 'T', message: 'M', onConfirm })
    })

    act(() => {
      result.current.dialogProps.onCancel()
    })

    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('openConfirm keeps an open question and asks the next one after it', () => {
    const { result } = renderHook(() => useConfirmDialog())
    const first = vi.fn()
    const second = vi.fn()

    act(() => {
      result.current.openConfirm({ title: 'T', message: 'M', onConfirm: first })
    })

    act(() => {
      result.current.openConfirm({ title: 'T2', message: 'M2', onConfirm: second })
    })
    expect(result.current.dialogProps.title).toBe('T')

    act(() => {
      result.current.dialogProps.onConfirm()
    })

    expect(first).toHaveBeenCalledOnce()
    expect(second).not.toHaveBeenCalled()
    expect(result.current.dialogProps.open).toBe(false)

    act(() => {
      vi.advanceTimersByTime(NEXT_CONFIRM_DELAY_MS)
    })
    expect(result.current.dialogProps).toMatchObject({ open: true, title: 'T2', message: 'M2' })

    act(() => {
      result.current.dialogProps.onConfirm()
    })
    expect(second).toHaveBeenCalledOnce()
  })

  it('lets no question open right after an answer, not even a new one', () => {
    const { result } = renderHook(() => useConfirmDialog())
    const ask = (title: string) =>
      act(() => result.current.openConfirm({ title, message: 'M', onConfirm: vi.fn() }))

    ask('answered')
    act(() => result.current.dialogProps.onConfirm())
    ask('refused')
    act(() => {
      vi.advanceTimersByTime(NEXT_CONFIRM_DELAY_MS - 1)
    })
    expect(result.current.dialogProps.open).toBe(false)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current.dialogProps).toMatchObject({ open: true, title: 'refused' })
  })

  it('opens a question at once when the pause is over', () => {
    const { result } = renderHook(() => useConfirmDialog())
    const ask = (title: string) =>
      act(() => result.current.openConfirm({ title, message: 'M', onConfirm: vi.fn() }))

    ask('answered')
    act(() => result.current.dialogProps.onCancel())
    act(() => {
      vi.advanceTimersByTime(NEXT_CONFIRM_DELAY_MS)
    })
    ask('next')
    expect(result.current.dialogProps).toMatchObject({ open: true, title: 'next' })
  })

  it('asks in the order of arrival, also in the moment the pause ends', () => {
    const { result } = renderHook(() => useConfirmDialog())
    const options = (title: string) => ({ title, message: 'M', onConfirm: vi.fn() })

    act(() => result.current.openConfirm(options('open')))
    act(() => result.current.openConfirm(options('waiting')))
    act(() => result.current.dialogProps.onCancel())
    act(() => {
      result.current.openConfirm(options('asked at the end'))
      vi.advanceTimersByTime(NEXT_CONFIRM_DELAY_MS)
    })
    expect(result.current.dialogProps).toMatchObject({ open: true, title: 'waiting' })
    act(() => result.current.dialogProps.onCancel())
    act(() => {
      vi.advanceTimersByTime(NEXT_CONFIRM_DELAY_MS)
    })
    expect(result.current.dialogProps).toMatchObject({ open: true, title: 'asked at the end' })
  })
})
