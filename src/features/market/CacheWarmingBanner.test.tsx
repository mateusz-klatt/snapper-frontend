import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CacheWarmingBanner } from './CacheWarmingBanner'

describe('CacheWarmingBanner', () => {
  it('renders nothing when the native cache is warm', () => {
    const { container } = render(
      <CacheWarmingBanner
        isWarm={true}
        sampleCount={100}
        expected={100}
        source='cache'
        timeframe='1m'
      />
    )

    expect(container).toBeEmptyDOMElement()
  })

  it('shows sample count and expected total when the native cache is cold', () => {
    render(
      <CacheWarmingBanner
        isWarm={false}
        sampleCount={40}
        expected={100}
        source='cache'
        timeframe='1m'
      />
    )

    expect(screen.getByRole('status')).toHaveTextContent('40 / 100 candles')
  })

  it.each([
    { sampleCount: 0, isWarm: false },
    { sampleCount: 3, isWarm: false },
    { sampleCount: 100, isWarm: true },
  ])('reports $sampleCount derived candles without a warm-up target', ({ sampleCount, isWarm }) => {
    render(
      <CacheWarmingBanner
        isWarm={isWarm}
        sampleCount={sampleCount}
        expected={100}
        source='derived'
        timeframe='30m'
      />
    )

    const banner = screen.getByRole('status')

    expect(banner).toHaveTextContent(`Candles in the 30m snapshot (derived from 1m) ${sampleCount}`)
    expect(banner).not.toHaveTextContent(/warming up|\/ 100/)
    expect(banner).not.toHaveClass('bg-amber-50')
  })

  it('annotates db fallback with the "from DB" hint', () => {
    render(
      <CacheWarmingBanner isWarm={false} sampleCount={5} expected={24} source='db' timeframe='1h' />
    )

    expect(screen.getByRole('status')).toHaveTextContent('(from DB)')
  })
})
