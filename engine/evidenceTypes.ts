import type { Topic, Difficulty } from './types'

export type AttemptSource =
  | 'nomuk_attempt' //  a graded in-app Nomuk attempt (the only source captured today)
  | 'worksheet_capture' //  attempt-level capture off a printed/mapped sheet
  | 'tutor_observation' //  asserted by the tutor (not machine-captured)
  | 'parent_observation' //  asserted by the parent/guardian
  | 'external_assessment' //  result of an externally-administered assessment

// 'reported' = asserted/captured but not independently verified (the default for
// a freshly-captured Nomuk attempt).
export type VerificationStatus =
  | 'draft'
  | 'reported'
  | 'shared'
  | 'verified'
  | 'uncertain'
  | 'corrected'
  | 'disputed'
  | 'superseded'
  | 'withdrawn'

// ─── Axis 1: WHAT they struggled with (target-skill performance) ────────────
export type ObservedPatternStrength =
  | 'strong_pattern'
  | 'emerging_pattern'
  | 'mixed_evidence'
  | 'needs_more_data'
  | 'insufficient_evidence'

// ─── Prerequisite sampling status (was the WHY actually probed?) ────────────
export type PrerequisiteSignal =
  | 'passed'
  | 'failed'
  | 'not_checked'
  | 'mixed'
  | 'not_mapped'

// ─── Axis 3: the WHY — never 'confirmed' unless prereqs were sampled ────────
export type RootCauseStatus =
  | 'confirmed'
  | 'candidate'
  | 'needs_confirmation'
  | 'ambiguous'

// ─── Timing baseline — guardrail 3: engine emits only the non-'cohort' members ─
export type TimingBaselineType =
  | 'relative_to_self'
  | 'cohort' // present in EL §5 union; engine MUST NEVER emit this
  | 'not_available'

export type TimingSignalKind =
  | 'incorrect_faster_than_correct'
  | 'incorrect_slower_than_correct'
  | 'late_session_slowdown'
  | 'late_session_error_spike'
  | 'no_clear_timing_pattern'
  | 'insufficient_timing_data'

export type TimingComparisonScope =
  | 'same_topic'
  | 'same_subskill'
  | 'same_difficulty'
  | 'session'

export interface TimingSignalBasis {
  correct_median_ms?: number
  incorrect_median_ms?: number
  ratio?: number
  comparable_attempts: number
  comparison_scope: TimingComparisonScope
}

export interface TimingSignal {
  baseline_type: TimingBaselineType
  signal: TimingSignalKind
  basis: TimingSignalBasis
  // Behavioral interpretations live ONLY here — never as a label elsewhere.
  possible_interpretations: string[]
}

// How many of the target attempts under this pattern were directly captured by
// Nomuk vs reported (tutor/parent/external). Lets presentation say "based on N
// captured attempts" vs "tutor-reported" instead of laundering reported
// source breakdown for callers that need finer detail.
export interface ProvenanceBasis {
  captured_attempts: number //  source === 'nomuk_attempt' | 'worksheet_capture'
  reported_attempts: number //  tutor/parent/external-reported
  by_source: Partial<Record<AttemptSource, number>>
}

// ─── Evidence basis for a pattern (the raw counts behind the verdict) ───────
export interface EvidenceBasis {
  target_attempts: number
  target_incorrect: number
  accuracy: number
  repeated_trap?: string
  repeated_trap_count?: number
  prereq_attempts?: number
  prereq_incorrect?: number
  checked_prereqs?: string[]
  missing_prereqs?: string[]
  // Optional provenance breakdown (S2). Absent on legacy callers; when present,
  provenance?: ProvenanceBasis
}

// ─── The smallest next probe — instrumentation, not prescription ────────────
export interface ConfirmatoryProbe {
  purpose: string
  subskills_to_sample: string[]
  problem_count: number
  rationale: string
}

export interface EvidencePattern {
  pattern_key: string // `${subskill}:${pattern_type}` — deterministic, not a DB id
  topic: string
  subskill?: string
  observed_pattern_strength: ObservedPatternStrength
  prerequisite_signal: PrerequisiteSignal
  root_cause_status: RootCauseStatus
  basis: EvidenceBasis
  timing_signal: TimingSignal
  confirmatory_probe?: ConfirmatoryProbe
  possible_interpretations: string[]
}

// ─── Probe outcome — a report-time VIEW, not a stored lifecycle ─────────────
// "Confirmed vs contradicted" is computed at report time by re-reading the
// stored lifecycle"). The probe adds attempts; recompute picks them up.
export type ProbeOutcome =
  | 'confirmed'
  | 'contradicted'
  | 'inconclusive'
  | 'not_run'

export interface ProbeResult {
  pattern_key: string // the pattern this probe was meant to confirm
  session_id?: string // the tagged probe session, if one was run
  outcome: ProbeOutcome
  subskills_sampled: string[]
  prereq_attempts: number
  prereq_incorrect: number
  // The prerequisite_signal this probe's attempts resolve the pattern to.
  resolved_prerequisite_signal: PrerequisiteSignal
  // The root_cause_status the pattern upgrades to after folding in the probe.
  resolved_root_cause_status: RootCauseStatus
}

// ─── Engine top-level return ────────────────────────────────────────────────
// Pacing/global summary kept relative-to-self only — no fabricated absolutes,
// no cohort baseline, no legacy absolute pacing labels.
export interface EvidenceGlobalSummary {
  total_attempts: number
  total_incorrect: number
  overall_accuracy: number
  topics_observed: Topic[]
  difficulties_observed: Difficulty[]
  // Self-relative pacing only; absolute thresholds are forbidden.
  pacing_baseline_type: TimingBaselineType
}

export interface EvidenceReport {
  patterns: EvidencePattern[]
  probe_results: ProbeResult[]
  summary: EvidenceGlobalSummary
}
