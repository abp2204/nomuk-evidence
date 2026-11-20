import type { AttemptSource } from './evidenceTypes'

export const DEFAULT_SOURCE: AttemptSource = 'nomuk_attempt'
const CAPTURED_SOURCES: ReadonlySet<AttemptSource> = new Set<AttemptSource>([
  'nomuk_attempt',
  'worksheet_capture',
])

export function isCapturedSource(source: AttemptSource): boolean {
  return CAPTURED_SOURCES.has(source)
}
