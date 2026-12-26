import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { hasAtLeastUnicodeCodePoints, hasAtMostUnicodeCodePoints } from './unicodeLength'
import { AlertEventDataSchema } from './ws.generated.zod'

describe('unicodeLength', () => {
  it('counts ASCII and BMP characters as one code point each', () => {
    expect(hasAtLeastUnicodeCodePoints(5)('żółć!')).toBe(true)
    expect(hasAtLeastUnicodeCodePoints(6)('żółć!')).toBe(false)
    expect(hasAtMostUnicodeCodePoints(5)('żółć!')).toBe(true)
    expect(hasAtMostUnicodeCodePoints(4)('żółć!')).toBe(false)
    expect(hasAtLeastUnicodeCodePoints(0)('')).toBe(true)
    expect(hasAtLeastUnicodeCodePoints(1)('')).toBe(false)
  })

  it('counts astral emoji surrogate pairs as single code points', () => {
    const twoEmoji = '😀🚀'

    expect(twoEmoji.length).toBe(4)
    expect(hasAtLeastUnicodeCodePoints(2)(twoEmoji)).toBe(true)
    expect(hasAtLeastUnicodeCodePoints(3)(twoEmoji)).toBe(false)
    expect(hasAtMostUnicodeCodePoints(2)(twoEmoji)).toBe(true)
    expect(hasAtMostUnicodeCodePoints(1)(twoEmoji)).toBe(false)
  })

  it('handles lone surrogates and mixed strings identically to Python len()', () => {
    expect(hasAtMostUnicodeCodePoints(1)('\uD83D')).toBe(true)
    expect(hasAtLeastUnicodeCodePoints(1)('\uD83D')).toBe(true)
    const mixed = 'a😀ż\uD83Db'

    expect(hasAtLeastUnicodeCodePoints(5)(mixed)).toBe(true)
    expect(hasAtMostUnicodeCodePoints(5)(mixed)).toBe(true)
    expect(hasAtMostUnicodeCodePoints(4)(mixed)).toBe(false)
  })

  it('works with generated Zod schemas across zod and zod/v4 imports', () => {
    const apiLikeSchema = z
      .string()
      .refine(hasAtLeastUnicodeCodePoints(1))
      .refine(hasAtMostUnicodeCodePoints(256))
    const ok256Emoji = '😀'.repeat(256)

    expect(ok256Emoji.length).toBe(512)
    expect(apiLikeSchema.safeParse(ok256Emoji).success).toBe(true)
    expect(apiLikeSchema.safeParse('😀'.repeat(257)).success).toBe(false)

    const baseAlert = {
      type: 'alert_event',
      sequence_id: 1,
      public_id: '019dcaf5-0a22-7ef2-8767-9a37d05a7f68',
      timestamp: '2026-05-19T12:00:00.000Z',
      session_id: 'sess-xyz',
      user_public_id: 'user-1',
      alert_type: 'order_fill_full',
      priority: 'medium',
      is_safety_critical: false,
      title: '😀'.repeat(160),
      body: '😀'.repeat(512),
    }

    expect(baseAlert.title.length).toBe(320)
    expect(baseAlert.body.length).toBe(1024)
    expect(AlertEventDataSchema.safeParse(baseAlert).success).toBe(true)
    expect(AlertEventDataSchema.safeParse({ ...baseAlert, title: '😀'.repeat(161) }).success).toBe(
      false
    )
    expect(AlertEventDataSchema.safeParse({ ...baseAlert, body: '😀'.repeat(513) }).success).toBe(
      false
    )
  })
})
