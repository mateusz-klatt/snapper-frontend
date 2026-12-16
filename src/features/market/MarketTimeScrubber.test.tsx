import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MarketTimeScrubber } from './MarketTimeScrubber'
import { useAppStore } from '../../stores/app'

describe('MarketTimeScrubber', () => {
  beforeEach(() => {
    useAppStore.setState({ locale: 'us', asOf: null, isTimeTraveling: false })
    vi.clearAllMocks()
  })

  it('marks the live preset active when value is null', () => {
    render(<MarketTimeScrubber value={null} onChange={vi.fn()} />)
    const liveButton = screen.getByRole('button', { name: 'Live' })

    expect(liveButton).toBeInTheDocument()
    expect(liveButton.className).toContain('bg-brand-500')
  })

  it('shows a formatted timestamp and deactivates the live preset when replaying', () => {
    render(<MarketTimeScrubber value={Date.parse('2026-03-15T10:00:00Z')} onChange={vi.fn()} />)
    expect(screen.getByText(/2026/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Live' }).className).not.toContain('bg-brand-500')
  })

  it('rewinds to a past midpoint when a relative preset is clicked', () => {
    const onChange = vi.fn()

    render(<MarketTimeScrubber value={null} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '-1d' }))
    expect(onChange).toHaveBeenCalledTimes(1)
    const arg = onChange.mock.calls[0]?.[0] as number | null

    expect(typeof arg).toBe('number')
    expect(arg).toBeLessThan(Date.now())
  })

  it('returns to live when the live preset is clicked', () => {
    const onChange = vi.fn()

    render(<MarketTimeScrubber value={Date.parse('2026-03-15T10:00:00Z')} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Live' }))
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('commits range input immediately when there is no active pointer drag', () => {
    const onChange = vi.fn()

    render(<MarketTimeScrubber value={null} onChange={onChange} />)
    const slider = screen.getByRole('slider') as HTMLInputElement
    const past = String(Number(slider.max) - 5 * 24 * 60 * 60 * 1000)

    fireEvent.change(slider, { target: { value: past } })
    expect(onChange).toHaveBeenCalledWith(Number(past))
  })

  it('previews intermediate positions and commits only the final position after releasing the pointer', () => {
    const asOf = '2026-06-10T12:00:00Z'
    const onChange = vi.fn()

    useAppStore.setState({ asOf, isTimeTraveling: true })
    render(<MarketTimeScrubber value={null} onChange={onChange} />)
    const slider = screen.getByRole<HTMLInputElement>('slider')
    const horizon = Number(slider.max)

    fireEvent.pointerDown(slider, { pointerId: 1, isPrimary: true, button: 0 })
    expect(slider.setPointerCapture).toHaveBeenCalledWith(1)

    for (let step = 1; step <= 8; step += 1) {
      const instant = String(horizon - step * 60_000)

      fireEvent.change(slider, { target: { value: instant } })
      expect(slider).toHaveValue(instant)
    }

    expect(onChange).not.toHaveBeenCalled()
    fireEvent.pointerUp(slider, { pointerId: 2 })
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.pointerUp(slider, { pointerId: 1 })
    fireEvent.lostPointerCapture(slider, { pointerId: 1 })

    expect(onChange).toHaveBeenCalledExactlyOnceWith(horizon - 8 * 60_000)
  })

  it.each([
    { interrupt: 'pointer cancel', fire: fireEvent.pointerCancel },
    { interrupt: 'lost pointer capture', fire: fireEvent.lostPointerCapture },
  ])('discards the preview after $interrupt', ({ fire }) => {
    const onChange = vi.fn()

    render(<MarketTimeScrubber value={null} onChange={onChange} />)
    const slider = screen.getByRole<HTMLInputElement>('slider')
    const previousValue = slider.value

    fireEvent.pointerDown(slider, { pointerId: 1, isPrimary: true, button: 0 })
    fireEvent.change(slider, { target: { value: String(Number(slider.max) - 300_000) } })
    fire(slider, { pointerId: 1 })
    fireEvent.pointerUp(slider, { pointerId: 1 })

    expect(onChange).not.toHaveBeenCalled()
    expect(slider).toHaveValue(previousValue)
  })

  it('ignores a pointer click that never changed the slider', () => {
    const onChange = vi.fn()

    render(<MarketTimeScrubber value={null} onChange={onChange} />)
    const slider = screen.getByRole('slider')

    fireEvent.pointerDown(slider, { pointerId: 1, isPrimary: true, button: 0 })
    fireEvent.pointerUp(slider, { pointerId: 1 })

    expect(onChange).not.toHaveBeenCalled()
  })

  it.each([
    { isPrimary: true, button: 2 },
    { isPrimary: false, button: 0 },
  ])('does not capture an unsupported pointer button or a secondary pointer', event => {
    render(<MarketTimeScrubber value={null} onChange={vi.fn()} />)
    const slider = screen.getByRole('slider')

    fireEvent.pointerDown(slider, { pointerId: 1, ...event })

    expect(slider.setPointerCapture).not.toHaveBeenCalled()
  })

  it('does not commit a drag if the control is disabled before release', () => {
    const onChange = vi.fn()
    const { rerender } = render(<MarketTimeScrubber value={null} onChange={onChange} />)
    const slider = screen.getByRole<HTMLInputElement>('slider')

    fireEvent.pointerDown(slider, { pointerId: 1, isPrimary: true, button: 0 })
    fireEvent.change(slider, { target: { value: String(Number(slider.max) - 300_000) } })
    rerender(<MarketTimeScrubber value={null} onChange={onChange} disabled />)
    fireEvent.pointerUp(slider, { pointerId: 1 })

    expect(onChange).not.toHaveBeenCalled()
  })

  it('snaps back to live when the slider reaches the right edge', () => {
    const onChange = vi.fn()

    render(<MarketTimeScrubber value={Date.parse('2026-03-15T10:00:00Z')} onChange={onChange} />)
    const slider = screen.getByRole('slider') as HTMLInputElement

    fireEvent.change(slider, { target: { value: slider.max } })
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('disables the slider and presets when disabled', () => {
    render(<MarketTimeScrubber value={null} onChange={vi.fn()} disabled />)
    expect(screen.getByRole('slider')).toBeDisabled()
    expect(screen.getByRole('button', { name: '-1h' })).toBeDisabled()
  })

  it('advances its now reference on the refresh interval', () => {
    vi.useFakeTimers()

    try {
      render(<MarketTimeScrubber value={null} onChange={vi.fn()} />)
      const maxBefore = Number((screen.getByRole('slider') as HTMLInputElement).max)

      act(() => {
        vi.advanceTimersByTime(30_000)
      })
      const maxAfter = Number((screen.getByRole('slider') as HTMLInputElement).max)

      expect(maxAfter).toBeGreaterThan(maxBefore)
    } finally {
      vi.useRealTimers()
    }
  })
  it('bounds presets and the slider by global knowledge time and never calls it live', () => {
    const asOf = '2026-06-10T12:00:00Z'
    const horizon = Date.parse(asOf)
    const onChange = vi.fn()

    useAppStore.setState({ asOf, isTimeTraveling: true })
    render(<MarketTimeScrubber value={null} onChange={onChange} />)
    const slider = screen.getByRole('slider') as HTMLInputElement

    expect(slider.max).toBe(String(horizon))
    expect(slider.value).toBe(String(horizon))
    expect(screen.queryByText('Live')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '-1d' }))
    expect(onChange).toHaveBeenCalledWith(horizon - 24 * 60 * 60 * 1000)
    fireEvent.click(screen.getAllByRole('button')[0] as HTMLButtonElement)
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it('clamps a later business-time selection to the knowledge horizon', () => {
    const asOf = '2026-06-10T12:00:00Z'

    useAppStore.setState({ asOf, isTimeTraveling: true })
    render(<MarketTimeScrubber value={Date.parse('2026-06-11T12:00:00Z')} onChange={vi.fn()} />)
    expect((screen.getByRole('slider') as HTMLInputElement).value).toBe(String(Date.parse(asOf)))
  })
})
