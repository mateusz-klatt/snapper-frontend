import React from 'react'
import { useTranslation } from 'react-i18next'
import { deriveHaltProtectionWarning, summarizeHaltCancels } from '../lib/liveSafetyTruth'
import type { LiveHaltSweepReport } from '../types/api'

interface SweepReportDetailsProps {
  readonly report: LiveHaltSweepReport
  readonly testIdPrefix: 'stop-live' | 'stop-result' | 'release-live'
}

/**
 * Working live orders of a stop with their last cancel attempt, and what is known about
 * cancelled protective orders.
 */
export const SweepReportDetails: React.FC<SweepReportDetailsProps> = ({ report, testIdPrefix }) => {
  const { t } = useTranslation('common')
  const hasSweepError = typeof report.sweep_error === 'string' && report.sweep_error.length > 0
  const protectionWarning = deriveHaltProtectionWarning(report)
  const cancelSummary = summarizeHaltCancels(report)
  const showDetailsCard = cancelSummary.total > 0 || !hasSweepError || protectionWarning !== null

  return (
    <div className='space-y-2'>
      {hasSweepError && (
        <div
          role='alert'
          data-testid={`${testIdPrefix}-sweep-error`}
          className='rounded-xl border border-loss-200 bg-loss-50 p-3 text-xs font-medium text-loss-800'
        >
          {t('chrome.tradingSafety.sweepError')}
        </div>
      )}
      {showDetailsCard && (
        <div className='space-y-2 rounded-xl border border-dark-600 bg-dark-700 p-3 text-xs text-muted-700'>
          {cancelSummary.total > 0 ? (
            <>
              <div className='font-semibold text-alpine-900'>
                {t('chrome.tradingSafety.cancelsSummary', {
                  pending: cancelSummary.pendingCount,
                  failed: cancelSummary.failedCount,
                })}
              </div>
              <ul className='space-y-1.5' data-testid={`${testIdPrefix}-orders`}>
                {report.results.map(item => (
                  <li
                    key={`${item.exchange}:${item.instrument}:${item.attempt}:${item.outcome}:${item.target_command_public_id}`}
                    className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5'
                  >
                    <span className='font-medium text-alpine-900'>
                      {item.exchange} · {item.instrument}
                    </span>
                    <span className='tabular-nums text-muted-600'>
                      {t(`chrome.liveHaltStop.outcomes.${item.outcome}`)}
                      {item.attempt > 0
                        ? ` · ${t('chrome.liveHaltStop.attemptLabel', { attempt: item.attempt })}`
                        : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : !hasSweepError ? (
            <div className='font-semibold text-alpine-900'>
              {t('chrome.tradingSafety.cancelsNone')}
            </div>
          ) : null}
          {protectionWarning === 'unconfirmed' && (
            <p className='text-warning-700'>{t('chrome.tradingSafety.protectionUnconfirmed')}</p>
          )}
          {protectionWarning === 'cancelled_with_open_positions' && (
            <p role='alert' className='font-medium text-loss-700'>
              {t('chrome.tradingSafety.protectionCancelledWithOpenPositions')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
