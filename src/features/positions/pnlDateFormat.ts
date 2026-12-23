import { TickMarkType, type Time, type UTCTimestamp } from 'lightweight-charts'
import { getIntlLocale } from '../../i18n/countryLanguages'
import { LOCALES } from '../../i18n/locales'
import type { AppLocale } from '../../i18n/types'
import { formatDateTime } from '../../lib/dateFormat'

const DAY: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
const FULL_DATE: Intl.DateTimeFormatOptions = { year: 'numeric', ...DAY }
const CLOCK: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }

export const formatPnlDateTime = (date: Date, locale: AppLocale): string =>
  formatDateTime(date, locale, { ...FULL_DATE, ...CLOCK, timeZoneName: 'shortOffset' })

const dateFromChartTime = (time: Time): Date => new Date((time as UTCTimestamp) * 1000)

export const createPnlTimeFormatters = (locale: AppLocale, dailyPoints: boolean) => {
  const intlLocale = getIntlLocale(locale)
  const rtl = LOCALES[locale].dir === 'rtl'
  const canvasLabel = (label: string): string => (rtl ? `\u2067${label}\u2069` : label)
  const fullDate = new Intl.DateTimeFormat(intlLocale, FULL_DATE)
  const day = new Intl.DateTimeFormat(intlLocale, DAY)
  const clock = new Intl.DateTimeFormat(intlLocale, CLOCK)
  const clockWithSeconds = new Intl.DateTimeFormat(intlLocale, { ...CLOCK, second: '2-digit' })
  const dayAndClock = new Intl.DateTimeFormat(intlLocale, { ...DAY, ...CLOCK })
  const localParts = new Intl.DateTimeFormat(intlLocale, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    numberingSystem: 'latn',
  })

  const tickMarkFormatter = (time: Time, type: TickMarkType): string => {
    const date = dateFromChartTime(time)

    if (dailyPoints) return canvasLabel(fullDate.format(date))

    /** Tick weights follow the UTC Gregorian calendar. Use the displayed calendar for boundaries. */
    const {
      hour,
      minute,
      second,
      month,
      day: dayOfMonth,
    } = Object.fromEntries(
      localParts.formatToParts(date).map(({ type, value }) => [type, value] as const)
    )

    if (`${hour}:${minute}:${second}` === '00:00:00') {
      const startOfYear = Number(month) === 1 && Number(dayOfMonth) === 1

      return canvasLabel((startOfYear ? fullDate : day).format(date))
    }

    if (type === TickMarkType.Time) return canvasLabel(clock.format(date))
    if (type === TickMarkType.TimeWithSeconds) return canvasLabel(clockWithSeconds.format(date))

    return canvasLabel(dayAndClock.format(date))
  }

  return {
    tickMarkFormatter,
    timeFormatter: (time: Time): string =>
      canvasLabel(formatPnlDateTime(dateFromChartTime(time), locale)),
  }
}
