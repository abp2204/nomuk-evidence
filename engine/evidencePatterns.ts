// ─── lib/evidencePatterns.ts ────────────────────────────────────────────────
// The stateless, mode-agnostic evidence engine.
//
// `evidencePatterns(...)` is a PURE function over attempts + problems + sessions.
// It returns computed VIEWS (EvidencePattern[]) — not DB rows. `pattern_key` is a
// deterministic string (`${subskill}:${pattern_type}`), never a stored id. The
// presentation layer decides prescription level; this engine only surfaces
// evidence + basis + interpretations + the smallest next probe.
//
// Three-axis discipline is enforced structurally here:
//   1. observed_pattern_strength  — WHAT they struggled with (target accuracy + traps)
//   2. prerequisite_signal        — whether the WHY was actually sampled
//   3. root_cause_status          — the WHY; NEVER 'confirmed' unless prereqs were sampled
//
// No fabricated absolutes: timing is RELATIVE-TO-SELF only (baseline_type is
// 'relative_to_self' | 'not_available' — the engine NEVER emits 'cohort' and
// NEVER uses an absolute time cutoff). Behavioral words ("careless", "anxious",
// "distracted") appear ONLY in possible_interpretations, never as a label.
//
// Content does not gate the engine: thin/empty data degrades gracefully to
// insufficient_evidence / not_available / not_checked / not_mapped — never
// fabricated to fill gaps.

import type { Topic, Difficulty, Attempt, Problem, ScheduledSession } from './types'
import { SKILL_PREREQ_MAP, SKILL_TRANSFER_MAP } from './drillSets'
import type {
  ObservedPatternStrength,
  PrerequisiteSignal,
  RootCauseStatus,
  TimingSignal,
  TimingSignalKind,
  TimingComparisonScope,
  EvidenceBasis,
  ProvenanceBasis,
  ConfirmatoryProbe,
  EvidencePattern,
  ProbeOutcome,
  ProbeResult,
  EvidenceGlobalSummary,
  EvidenceReport,
  AttemptSource,
} from './evidenceTypes'
import { DEFAULT_SOURCE, isCapturedSource } from './normalizationContract'

// ─── Thresholds (mirror the existing report.ts / full-report.ts contracts) ──
//
// MIN_SAMPLE mirrors api/diagnostic/report.ts: below it we will not commit to a
// strong/weak verdict — the subskill reports needs_more_data / insufficient.
const MIN_SAMPLE = 3

// Accuracy bands mirror report.ts (>=0.75 strong, >=0.5 watch, else weak). A
// "struggle" pattern fires below the watch line; a clean pattern above strong.
const STRONG_ACCURACY = 0.75
const WATCH_ACCURACY = 0.5

// Trap clustering: same trap >=2 -> emerging, >=3 -> strong; needs >=3
// trap-tagged misses overall to be a defensible cluster at all.
const TRAP_MIN_TAGGED_MISSES = 3
const TRAP_EMERGING = 2
const TRAP_STRONG = 3

// Timing relative-to-self: needs >=3 correct AND >=3 incorrect comparable
// attempts. Ratio = incorrect_median / correct_median. We treat a
// >=1.2x gap as a directional signal (no absolute time cutoff anywhere).
const TIMING_MIN_PER_SIDE = 3
const TIMING_RATIO_SLOWER = 1.2 // incorrect >= 1.2x correct -> slower-when-wrong
const TIMING_RATIO_FASTER = 1 / 1.2 // incorrect <= 0.83x correct -> faster-when-wrong

// Confirmatory probe sizing (4–6 items sampling the prerequisites).
const PROBE_MIN_ITEMS = 4
const PROBE_MAX_ITEMS = 6
const PROBE_PER_PREREQ = 3

// ─── Small numeric helpers ──────────────────────────────────────────────────
function median(nums: number[]): number {
  if (nums.length === 0) return 0
  const sorted = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// ─── Provenance breakdown ─────────────────────────────────────────
// Pure: fold a subskill's per-source attempt counts into the captured-vs-
// reported split presentation needs. Read-only — informational basis only.
function provenanceBasis(sourceCounts: Map<AttemptSource, number>): ProvenanceBasis {
  let captured = 0
  let reported = 0
  const by_source: Partial<Record<AttemptSource, number>> = {}
  for (const [source, count] of sourceCounts) {
    by_source[source] = count
    if (isCapturedSource(source)) captured += count
    else reported += count
  }
  return { captured_attempts: captured, reported_attempts: reported, by_source }
}

// ─── Internal grouping shapes ───────────────────────────────────────────────
interface SubskillBucket {
  topic: Topic
  subskill: string
  total: number
  correct: number
  // Per-correctness times for relative-to-self timing.
  correctTimes: number[]
  incorrectTimes: number[]
  // Trap clustering on incorrect MC attempts.
  trapCounts: Map<string, number>
  trapTaggedMisses: number
  // For late-session ordering (created_at, is_correct, time).
  ordered: { ts: number; correct: boolean; time: number }[]
  // Provenance breakdown of this subskill's target attempts. Read-only:
  // tallied for basis, never used to decide a verdict.
  sourceCounts: Map<AttemptSource, number>
}

// A normalized attempt joined to its problem (topic + subskill resolved).
interface EnrichedAttempt {
  topic: Topic | null
  subskill: string | null
  is_correct: boolean
  time_taken_ms: number | null
  trap_type: string | null
  session_id: string
  created_ms: number
  source: AttemptSource
}

// ─── Engine input (loosely typed so callers can pass joined rows) ───────────
// We accept the canonical shapes but only read the fields we need; callers may
// pass DB rows with extra columns. probe_meta is read-only and OPTIONAL — it is
// the field T-D2 will add to scheduled_sessions; absent -> probes are 'not_run'.
export interface ProbeMeta {
  pattern_key?: string
  subskills_to_sample?: string[]
}

// session_type is widened to include 'probe' — T-D2 will add 'probe' to the
// scheduled_sessions union + a probe_meta column; the engine reads both as
// read-only and degrades gracefully when probe_meta is absent.
export type EngineSession = Pick<ScheduledSession, 'id' | 'subskill'> & {
  session_type?: 'diagnostic' | 'practice' | 'drill' | 'probe' | null
  probe_meta?: ProbeMeta | null
}

export type EngineProblem = Pick<Problem, 'id' | 'topic' | 'subskill' | 'difficulty'>

export type EngineAttempt = Pick<
  Attempt,
  'problem_id' | 'session_id' | 'is_correct' | 'time_taken_ms' | 'trap_type' | 'event_type' | 'created_at'
> & {
  // Provenance. OPTIONAL + read-only: absent on legacy/test callers and
  // on rows from before migration 008; when absent we default to a directly-
  // captured Nomuk attempt (DEFAULT_SOURCE). The engine reads this into basis
  // only — it never gates pattern/probe resolution on provenance.
  source?: AttemptSource | null
}

// ─── Main entry ─────────────────────────────────────────────────────────────
export function evidencePatterns(
  attempts: EngineAttempt[],
  problems: EngineProblem[],
  sessions: EngineSession[],
  prereqMap: Record<string, string[]> = SKILL_PREREQ_MAP,
  transferMap: Record<string, string[]> = SKILL_TRANSFER_MAP,
): EvidenceReport {
  // Index problems by id for the topic/subskill join.
  const problemById = new Map<string, EngineProblem>()
  for (const p of problems) problemById.set(p.id, p)

  // Only graded answer attempts inform patterns (focus_pause etc. excluded).
  const enriched: EnrichedAttempt[] = []
  for (const a of attempts) {
    if (a.event_type && a.event_type !== 'answer') continue
    const prob = a.problem_id ? problemById.get(a.problem_id) ?? null : null
    if (!prob) continue // Skip any attempts with missing or unresolvable problems (such as historical null problem_id rows)
    enriched.push({
      topic: (prob.topic as Topic | undefined) ?? null,
      subskill: prob.subskill ?? null,
      is_correct: !!a.is_correct,
      time_taken_ms: typeof a.time_taken_ms === 'number' ? a.time_taken_ms : null,
      trap_type: a.trap_type ?? null,
      session_id: a.session_id,
      created_ms: a.created_at ? Date.parse(a.created_at) : 0,
      // Default unlabeled/legacy attempts to a directly-captured Nomuk attempt.
      source: (a.source as AttemptSource | null | undefined) ?? DEFAULT_SOURCE,
    })
  }

  // ── Per-subskill grouping (the unit of a pattern) ──
  const bySubskill = new Map<string, SubskillBucket>()
  // Track which subskills were attempted in-window (for prereq sampling).
  const attemptedSubskills = new Set<string>()

  let totalAttempts = 0
  let totalCorrect = 0
  const topicsObserved = new Set<Topic>()

  for (const e of enriched) {
    totalAttempts += 1
    if (e.is_correct) totalCorrect += 1
    if (e.topic) topicsObserved.add(e.topic)
    if (!e.topic || !e.subskill) continue
    attemptedSubskills.add(e.subskill)

    const key = e.subskill
    let b = bySubskill.get(key)
    if (!b) {
      b = {
        topic: e.topic,
        subskill: e.subskill,
        total: 0,
        correct: 0,
        correctTimes: [],
        incorrectTimes: [],
        trapCounts: new Map(),
        trapTaggedMisses: 0,
        ordered: [],
        sourceCounts: new Map(),
      }
      bySubskill.set(key, b)
    }
    b.total += 1
    b.sourceCounts.set(e.source, (b.sourceCounts.get(e.source) ?? 0) + 1)
    if (e.is_correct) b.correct += 1
    if (e.time_taken_ms != null) {
      if (e.is_correct) b.correctTimes.push(e.time_taken_ms)
      else b.incorrectTimes.push(e.time_taken_ms)
      b.ordered.push({ ts: e.created_ms, correct: e.is_correct, time: e.time_taken_ms })
    }
    if (!e.is_correct && e.trap_type) {
      b.trapTaggedMisses += 1
      b.trapCounts.set(e.trap_type, (b.trapCounts.get(e.trap_type) ?? 0) + 1)
    }
  }

  // Per-subskill {total, correct} index — used to resolve prereq verdicts
  // (passed/failed/mixed) without any module-level mutable state. Pure per-call.
  const subskillStats = new Map<string, { total: number; correct: number }>()
  for (const b of bySubskill.values()) {
    subskillStats.set(b.subskill, { total: b.total, correct: b.correct })
  }

  // ── Build a pattern per observed subskill ──
  const patterns: EvidencePattern[] = []
  for (const b of bySubskill.values()) {
    patterns.push(buildPattern(b, prereqMap, attemptedSubskills, subskillStats))
  }

  // ── Probe results (read-only view over tagged probe sessions) ──
  const probe_results = computeProbeResults(sessions, enriched, prereqMap, attemptedSubskills, patterns)

  // ── Global summary — self-relative pacing only, never an absolute ──
  // difficulties_observed: derive honestly from the problems referenced by the
  // attempts in this window (no fabrication if none resolve).
  const difficultiesObserved = new Set<Difficulty>()
  for (const a of attempts) {
    if (a.event_type && a.event_type !== 'answer') continue
    const prob = a.problem_id ? problemById.get(a.problem_id) : undefined
    if (!prob) continue
    if (prob.difficulty) difficultiesObserved.add(prob.difficulty)
  }
  const summary: EvidenceGlobalSummary = {
    total_attempts: totalAttempts,
    total_incorrect: totalAttempts - totalCorrect,
    overall_accuracy: totalAttempts > 0 ? totalCorrect / totalAttempts : 0,
    topics_observed: [...topicsObserved],
    difficulties_observed: [...difficultiesObserved],
    // We never assert an absolute pacing baseline. If we want a pacing verdict it
    // is relative-to-self at the pattern level; the global summary stays honest.
    pacing_baseline_type: 'not_available',
  }

  return { patterns, probe_results, summary }
}

// ─── Per-subskill pattern construction ──────────────────────────────────────
function buildPattern(
  b: SubskillBucket,
  prereqMap: Record<string, string[]>,
  attemptedSubskills: Set<string>,
  subskillStats: Map<string, { total: number; correct: number }>,
): EvidencePattern {
  const accuracy = b.total > 0 ? b.correct / b.total : 0
  const incorrect = b.total - b.correct

  // ── Axis 1: observed_pattern_strength (accuracy + min-sample + traps) ──
  const { strength, repeatedTrap, repeatedTrapCount } = observedStrength(b, accuracy)

  // ── Prerequisite sampling status ──
  const mappedPrereqs = prereqMap[b.subskill]
  const isMapped = Array.isArray(mappedPrereqs) && mappedPrereqs.length > 0

  let prerequisite_signal: PrerequisiteSignal
  let prereqAttempts = 0
  let prereqIncorrect = 0
  let checkedPrereqs: string[] = []
  let missingPrereqs: string[] = []

  if (!isMapped) {
    // No validated prereq map for this subskill yet — distinct from not_checked.
    prerequisite_signal = 'not_mapped'
  } else {
    checkedPrereqs = mappedPrereqs.filter(s => attemptedSubskills.has(s))
    missingPrereqs = mappedPrereqs.filter(s => !attemptedSubskills.has(s))
    if (checkedPrereqs.length === 0) {
      // We know what to check; we just haven't sampled it in this window.
      prerequisite_signal = 'not_checked'
    } else {
      // We sampled at least one prereq — resolve passed/failed/mixed from its
      // own per-subskill accuracy (only sampled prereqs count toward the verdict).
      prerequisite_signal = resolvePrereqVerdict(checkedPrereqs, subskillStats)
    }
  }

  // ── Axis 3: root_cause_status (HARD rule enforced) ──
  const root_cause_status = rootCause(strength, prerequisite_signal)

  // ── Timing signal: relative-to-self only ──
  const timing_signal = timingSignal(b)

  // ── Basis ──
  const basis: EvidenceBasis = {
    target_attempts: b.total,
    target_incorrect: incorrect,
    accuracy,
    // Provenance breakdown: how many of these target attempts were
    // directly captured vs reported, so presentation can say "based on N
    // captured attempts" vs "tutor-reported" rather than laundering reported
    // observations into a confident verdict. Read-only — never gates the verdict.
    provenance: provenanceBasis(b.sourceCounts),
  }
  if (repeatedTrap) {
    basis.repeated_trap = repeatedTrap
    basis.repeated_trap_count = repeatedTrapCount
  }
  if (isMapped) {
    basis.checked_prereqs = checkedPrereqs
    basis.missing_prereqs = missingPrereqs
    // prereq_attempts/incorrect aggregate the sampled prereqs (informational).
    const agg = aggregatePrereqAttempts(checkedPrereqs, subskillStats)
    if (agg) {
      basis.prereq_attempts = agg.attempts
      basis.prereq_incorrect = agg.incorrect
    }
  }

  // ── Confirmatory probe: only when mapped AND not yet sampled ──
  let confirmatory_probe: ConfirmatoryProbe | undefined
  if (isMapped && prerequisite_signal === 'not_checked') {
    confirmatory_probe = buildProbe(b.subskill, mappedPrereqs, strength)
  }

  // ── Possible interpretations (behavioral words live ONLY here) ──
  const possible_interpretations = [
    ...timing_signal.possible_interpretations,
    ...trapInterpretations(repeatedTrap, repeatedTrapCount),
  ]

  // pattern_type encodes the dominant observation for a deterministic key.
  const pattern_type = patternType(strength, repeatedTrap, timing_signal.signal)

  return {
    pattern_key: `${b.subskill}:${pattern_type}`,
    topic: b.topic,
    subskill: b.subskill,
    observed_pattern_strength: strength,
    prerequisite_signal,
    root_cause_status,
    basis,
    timing_signal,
    confirmatory_probe,
    possible_interpretations,
  }
}

// ─── Axis 1 logic ───────────────────────────────────────────────────────────
function observedStrength(
  b: SubskillBucket,
  accuracy: number,
): { strength: ObservedPatternStrength; repeatedTrap?: string; repeatedTrapCount?: number } {
  // Trap clustering can upgrade a struggle pattern, but never fabricates one on
  // thin data: needs >=TRAP_MIN_TAGGED_MISSES tagged misses overall.
  let repeatedTrap: string | undefined
  let repeatedTrapCount = 0
  if (b.trapTaggedMisses >= TRAP_MIN_TAGGED_MISSES) {
    for (const [trap, count] of b.trapCounts) {
      if (count > repeatedTrapCount) {
        repeatedTrap = trap
        repeatedTrapCount = count
      }
    }
  }

  // Below min-sample: never commit to a strong/weak verdict.
  if (b.total < MIN_SAMPLE) {
    // A repeated trap can still be an emerging signal even on a smallish sample,
    // but only if the trap-cluster threshold was met (>=2 same trap).
    if (repeatedTrap && repeatedTrapCount >= TRAP_EMERGING) {
      return { strength: 'emerging_pattern', repeatedTrap, repeatedTrapCount }
    }
    return b.total === 0
      ? { strength: 'insufficient_evidence' }
      : { strength: 'needs_more_data' }
  }

  // At/above min-sample, classify off accuracy with trap upgrades.
  if (accuracy < WATCH_ACCURACY) {
    // Clear struggle. Strong if a trap cluster reinforces it (>=3 same trap),
    // else still a strong_pattern by accuracy alone given enough sample.
    if (repeatedTrap && repeatedTrapCount >= TRAP_STRONG) {
      return { strength: 'strong_pattern', repeatedTrap, repeatedTrapCount }
    }
    return { strength: 'strong_pattern', repeatedTrap, repeatedTrapCount }
  }
  if (accuracy < STRONG_ACCURACY) {
    // Middling accuracy. A same-trap cluster (>=2) makes the struggle an
    // emerging pattern; otherwise it's genuinely mixed evidence.
    if (repeatedTrap && repeatedTrapCount >= TRAP_EMERGING) {
      return { strength: 'emerging_pattern', repeatedTrap, repeatedTrapCount }
    }
    return { strength: 'mixed_evidence', repeatedTrap, repeatedTrapCount }
  }
  // High accuracy — no struggle pattern. A lone repeated trap amid otherwise
  // strong performance is at most emerging.
  if (repeatedTrap && repeatedTrapCount >= TRAP_EMERGING) {
    return { strength: 'emerging_pattern', repeatedTrap, repeatedTrapCount }
  }
  return { strength: 'mixed_evidence', repeatedTrap, repeatedTrapCount }
}

// ─── Prerequisite verdict from sampled prereq subskills ─────────────────────
// Pure: resolves passed/failed/mixed from each sampled prereq's OWN accuracy,
// read out of the per-call subskillStats index. Only prereqs with a usable
// min-sample reading count toward the verdict.
function resolvePrereqVerdict(
  checkedPrereqs: string[],
  subskillStats: Map<string, { total: number; correct: number }>,
): PrerequisiteSignal {
  const passed: boolean[] = []
  for (const p of checkedPrereqs) {
    const stat = subskillStats.get(p)
    if (!stat || stat.total < MIN_SAMPLE) continue
    passed.push(stat.correct / stat.total >= WATCH_ACCURACY)
  }
  // Sampled, but no prereq reached min-sample -> we haven't truly checked it.
  if (passed.length === 0) return 'not_checked'
  const allPass = passed.every(Boolean)
  const allFail = passed.every(v => !v)
  if (allPass) return 'passed'
  if (allFail) return 'failed'
  return 'mixed'
}

// Pure aggregate of sampled-prereq attempt counts (informational basis only).
function aggregatePrereqAttempts(
  checkedPrereqs: string[],
  subskillStats: Map<string, { total: number; correct: number }>,
): { attempts: number; incorrect: number } | null {
  let attempts = 0
  let incorrect = 0
  let found = false
  for (const p of checkedPrereqs) {
    const stat = subskillStats.get(p)
    if (!stat) continue
    found = true
    attempts += stat.total
    incorrect += stat.total - stat.correct
  }
  return found ? { attempts, incorrect } : null
}

// ─── Axis 3: root cause (HARD rule) ─────────────────────────────────────────
function rootCause(
  strength: ObservedPatternStrength,
  prereq: PrerequisiteSignal,
): RootCauseStatus {
  // HARD rule: no 'confirmed' unless prereqs were actually sampled (passed/failed/mixed).
  const prereqsSampled = prereq === 'passed' || prereq === 'failed' || prereq === 'mixed'

  // No observable struggle yet -> the WHY question is not even on the table.
  if (strength === 'insufficient_evidence' || strength === 'needs_more_data') {
    return 'needs_confirmation'
  }

  if (!prereqsSampled) {
    // We can surface a candidate cause but cannot confirm it.
    if (strength === 'strong_pattern' || strength === 'emerging_pattern') return 'candidate'
    return 'needs_confirmation'
  }

  // Prereqs WERE sampled — only now may we approach 'confirmed'.
  if (prereq === 'failed' && strength === 'strong_pattern') return 'confirmed'
  if (prereq === 'passed' && strength === 'strong_pattern') {
    // Struggle persists despite intact prereqs -> the prereq-gap hypothesis is
    // contradicted; the real cause is still open.
    return 'needs_confirmation'
  }
  if (prereq === 'mixed') return 'ambiguous'
  // Failed prereqs but only an emerging struggle, etc.
  return 'candidate'
}

// ─── Timing signal — relative-to-self ONLY ──────────────────────────────────
function timingSignal(b: SubskillBucket): TimingSignal {
  const scope: TimingComparisonScope = 'same_subskill'
  const correct = b.correctTimes
  const incorrect = b.incorrectTimes

  // Min-sample gate: need >=3 correct AND >=3 incorrect comparable attempts.
  if (correct.length < TIMING_MIN_PER_SIDE || incorrect.length < TIMING_MIN_PER_SIDE) {
    return {
      baseline_type: 'not_available',
      signal: 'insufficient_timing_data',
      basis: {
        comparable_attempts: correct.length + incorrect.length,
        comparison_scope: scope,
      },
      possible_interpretations: [],
    }
  }

  const correctMed = median(correct)
  const incorrectMed = median(incorrect)
  const ratio = correctMed > 0 ? incorrectMed / correctMed : 0

  let signal: TimingSignalKind = 'no_clear_timing_pattern'
  const interpretations: string[] = []

  if (ratio >= TIMING_RATIO_SLOWER) {
    signal = 'incorrect_slower_than_correct'
    // Observation, not a label. Behavioral guesses stay as interpretations.
    interpretations.push(
      'errors took longer than correct answers',
      'possible interpretations: working harder on unfamiliar items, hesitation, or second-guessing',
    )
  } else if (ratio <= TIMING_RATIO_FASTER && ratio > 0) {
    signal = 'incorrect_faster_than_correct'
    interpretations.push(
      'errors came faster than correct answers',
      'possible interpretations: rushing, skipping steps, or low confidence leading to quick guesses',
    )
  }

  return {
    baseline_type: 'relative_to_self',
    signal,
    basis: {
      correct_median_ms: correctMed,
      incorrect_median_ms: incorrectMed,
      ratio,
      comparable_attempts: correct.length + incorrect.length,
      comparison_scope: scope,
    },
    possible_interpretations: interpretations,
  }
}

// ─── Trap interpretations (behavioral words live here only) ─────────────────
function trapInterpretations(trap?: string, count?: number): string[] {
  if (!trap || !count) return []
  return [
    `repeatedly selected the "${trap}" distractor (${count}x)`,
    'possible interpretation: a specific recurring misconception rather than random error',
  ]
}

// ─── Confirmatory probe ─────────────────────────────────────────────────────
function buildProbe(
  subskill: string,
  mappedPrereqs: string[],
  strength: ObservedPatternStrength,
): ConfirmatoryProbe {
  const problem_count = Math.max(
    PROBE_MIN_ITEMS,
    Math.min(PROBE_MAX_ITEMS, mappedPrereqs.length * PROBE_PER_PREREQ),
  )
  return {
    purpose: `Confirm whether the ${subskill} struggle traces to a prerequisite gap`,
    subskills_to_sample: mappedPrereqs,
    problem_count,
    rationale:
      strength === 'strong_pattern'
        ? `A strong struggle pattern is observed on ${subskill}, but its prerequisites (${mappedPrereqs.join(', ')}) were not sampled in this window. Probe them before attributing a cause.`
        : `An emerging signal on ${subskill} needs its prerequisites (${mappedPrereqs.join(', ')}) sampled to distinguish a prereq gap from a target-skill gap.`,
  }
}

// ─── Deterministic pattern_type for the key ─────────────────────────────────
function patternType(
  strength: ObservedPatternStrength,
  repeatedTrap: string | undefined,
  timing: TimingSignalKind,
): string {
  if (repeatedTrap) return 'trap_cluster'
  if (timing === 'incorrect_faster_than_correct') return 'fast_errors'
  if (timing === 'incorrect_slower_than_correct') return 'slow_errors'
  if (strength === 'strong_pattern' || strength === 'emerging_pattern') return 'accuracy_gap'
  return 'observation'
}

// ─── Probe results — read-only view over tagged probe sessions ──────────────
function computeProbeResults(
  sessions: EngineSession[],
  enriched: EnrichedAttempt[],
  prereqMap: Record<string, string[]>,
  attemptedSubskills: Set<string>,
  patterns: EvidencePattern[],
): ProbeResult[] {
  const results: ProbeResult[] = []
  const patternByKey = new Map(patterns.map(p => [p.pattern_key, p]))

  for (const s of sessions) {
    if (s.session_type !== 'probe') continue
    const meta = s.probe_meta ?? undefined

    // probe_meta absent (field not yet added / empty) -> degrade to 'not_run'.
    if (!meta || (!meta.pattern_key && !meta.subskills_to_sample)) {
      results.push({
        pattern_key: meta?.pattern_key ?? '',
        session_id: s.id,
        outcome: 'not_run',
        subskills_sampled: [],
        prereq_attempts: 0,
        prereq_incorrect: 0,
        resolved_prerequisite_signal: 'not_checked',
        resolved_root_cause_status: 'needs_confirmation',
      })
      continue
    }

    const subskillsToSample =
      meta.subskills_to_sample ??
      (meta.pattern_key ? prereqMap[meta.pattern_key.split(':')[0]] ?? [] : [])

    // Tally this probe session's own attempts on the sampled prereqs.
    let prereq_attempts = 0
    let prereq_incorrect = 0
    const sampled = new Set<string>()
    const perPrereq = new Map<string, { total: number; correct: number }>()
    for (const e of enriched) {
      if (e.session_id !== s.id || !e.subskill) continue
      if (!subskillsToSample.includes(e.subskill)) continue
      sampled.add(e.subskill)
      prereq_attempts += 1
      if (!e.is_correct) prereq_incorrect += 1
      const st = perPrereq.get(e.subskill) ?? { total: 0, correct: 0 }
      st.total += 1
      if (e.is_correct) st.correct += 1
      perPrereq.set(e.subskill, st)
    }

    // Resolve the prerequisite_signal this probe produces.
    let resolved_prerequisite_signal: PrerequisiteSignal
    if (prereq_attempts < MIN_SAMPLE) {
      resolved_prerequisite_signal = 'not_checked'
    } else {
      const verdicts: boolean[] = []
      for (const st of perPrereq.values()) {
        verdicts.push(st.correct / st.total >= WATCH_ACCURACY)
      }
      const allPass = verdicts.every(Boolean)
      const allFail = verdicts.every(v => !v)
      resolved_prerequisite_signal = allPass ? 'passed' : allFail ? 'failed' : 'mixed'
    }

    // Outcome: did the probe confirm/contradict the candidate prereq-gap cause?
    let outcome: ProbeOutcome
    if (prereq_attempts < MIN_SAMPLE) outcome = 'inconclusive'
    else if (resolved_prerequisite_signal === 'failed') outcome = 'confirmed'
    else if (resolved_prerequisite_signal === 'passed') outcome = 'contradicted'
    else outcome = 'inconclusive'

    // Fold into the original pattern's strength (read-only) to upgrade status.
    const original = meta.pattern_key ? patternByKey.get(meta.pattern_key) : undefined
    const resolved_root_cause_status = original
      ? rootCause(original.observed_pattern_strength, resolved_prerequisite_signal)
      : prereq_attempts < MIN_SAMPLE
        ? 'needs_confirmation'
        : resolved_prerequisite_signal === 'failed'
          ? 'confirmed'
          : resolved_prerequisite_signal === 'passed'
            ? 'needs_confirmation'
            : 'ambiguous'

    void attemptedSubskills

    results.push({
      pattern_key: meta.pattern_key ?? '',
      session_id: s.id,
      outcome,
      subskills_sampled: [...sampled],
      prereq_attempts,
      prereq_incorrect,
      resolved_prerequisite_signal,
      resolved_root_cause_status,
    })
  }

  return results
}
