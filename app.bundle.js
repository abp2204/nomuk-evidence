(() => {
  // engine/drillSets.ts
  var SKILL_PREREQ_MAP = {
    // Fractions
    same_denom_add: ["fraction_compare"],
    unlike_denom_add: ["same_denom_add", "fraction_compare"],
    fraction_sub: ["same_denom_add", "fraction_compare"],
    fraction_mul: ["fraction_of_number", "fraction_compare"],
    fraction_div: ["fraction_mul", "fraction_compare"],
    mixed_numbers: ["unlike_denom_add", "fraction_sub"],
    fraction_of_number: ["fraction_compare", "multi_digit_mul"],
    // Decimals & Percents
    percent_change: ["percent_of_number", "decimal_arithmetic"],
    discount_tip: ["percent_of_number", "percent_change"],
    percent_of_number: ["decimal_arithmetic", "fraction_decimal_convert"],
    // Pre-Algebra
    one_step_eq: ["multi_digit_add", "multi_digit_mul"],
    two_step_eq: ["one_step_eq", "substitution"],
    substitution: ["order_of_operations", "one_step_eq"],
    inequalities: ["one_step_eq", "two_step_eq"],
    // Word Problems
    multi_step: ["ratio_proportion", "money_percent"],
    money_percent: ["percent_of_number", "percent_change"],
    ratio_proportion: ["fraction_of_number", "multi_digit_mul"],
    rate_time: ["multi_digit_mul", "long_division"],
    // Geometry
    area_rect: ["multi_digit_mul"],
    area_triangle: ["area_rect", "multi_digit_mul"],
    perimeter: ["multi_digit_add", "multi_digit_mul"],
    pythagorean: ["area_rect", "area_triangle"],
    area_circle: ["area_rect", "circumference"],
    // Number Theory
    lcm: ["prime_factorization", "gcf"],
    gcf: ["prime_factorization", "divisibility"]
  };
  var SKILL_TRANSFER_MAP = {
    // Fractions
    same_denom_add: ["unlike_denom_add", "fraction_of_number"],
    unlike_denom_add: ["mixed_numbers", "fraction_of_number"],
    fraction_sub: ["mixed_numbers", "unlike_denom_add"],
    fraction_mul: ["fraction_div", "fraction_of_number"],
    fraction_div: ["fraction_mul", "mixed_numbers"],
    mixed_numbers: ["unlike_denom_add", "fraction_of_number"],
    fraction_compare: ["unlike_denom_add", "fraction_of_number"],
    fraction_of_number: ["percent_of_number", "ratio_proportion"],
    // Decimals & Percents
    decimal_arithmetic: ["percent_of_number", "fraction_decimal_convert"],
    percent_change: ["discount_tip", "money_percent"],
    discount_tip: ["percent_change", "money_percent"],
    percent_of_number: ["percent_change", "discount_tip"],
    // Pre-Algebra
    two_step_eq: ["inequalities", "multi_step"],
    one_step_eq: ["two_step_eq", "substitution"],
    substitution: ["two_step_eq", "percent_as_algebra"],
    // Word Problems
    multi_step: ["money_percent", "ratio_proportion"],
    money_percent: ["discount_tip", "multi_step"],
    ratio_proportion: ["rate_time", "fraction_of_number"],
    rate_time: ["ratio_proportion", "multi_step"],
    // Geometry
    area_rect: ["area_triangle", "perimeter"],
    area_triangle: ["area_rect", "pythagorean"],
    perimeter: ["area_rect", "circumference"],
    pythagorean: ["coordinate_distance", "volume"],
    area_circle: ["circumference", "volume"],
    // Number Theory
    lcm: ["unlike_denom_add", "remainders"],
    gcf: ["lcm", "factor_count"]
  };

  // engine/normalizationContract.ts
  var DEFAULT_SOURCE = "nomuk_attempt";
  var CAPTURED_SOURCES = /* @__PURE__ */ new Set([
    "nomuk_attempt",
    "worksheet_capture"
  ]);
  function isCapturedSource(source) {
    return CAPTURED_SOURCES.has(source);
  }

  // engine/evidencePatterns.ts
  var MIN_SAMPLE = 3;
  var STRONG_ACCURACY = 0.75;
  var WATCH_ACCURACY = 0.5;
  var TRAP_MIN_TAGGED_MISSES = 3;
  var TRAP_EMERGING = 2;
  var TRAP_STRONG = 3;
  var TIMING_MIN_PER_SIDE = 3;
  var TIMING_RATIO_SLOWER = 1.2;
  var TIMING_RATIO_FASTER = 1 / 1.2;
  var PROBE_MIN_ITEMS = 4;
  var PROBE_MAX_ITEMS = 6;
  var PROBE_PER_PREREQ = 3;
  function median(nums) {
    if (nums.length === 0) return 0;
    const sorted = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }
  function provenanceBasis(sourceCounts) {
    let captured = 0;
    let reported = 0;
    const by_source = {};
    for (const [source, count] of sourceCounts) {
      by_source[source] = count;
      if (isCapturedSource(source)) captured += count;
      else reported += count;
    }
    return { captured_attempts: captured, reported_attempts: reported, by_source };
  }
  function evidencePatterns(attempts, problems, sessions, prereqMap = SKILL_PREREQ_MAP, transferMap = SKILL_TRANSFER_MAP) {
    const problemById = /* @__PURE__ */ new Map();
    for (const p of problems) problemById.set(p.id, p);
    const enriched = [];
    for (const a of attempts) {
      if (a.event_type && a.event_type !== "answer") continue;
      const prob = a.problem_id ? problemById.get(a.problem_id) ?? null : null;
      if (!prob) continue;
      enriched.push({
        topic: prob.topic ?? null,
        subskill: prob.subskill ?? null,
        is_correct: !!a.is_correct,
        time_taken_ms: typeof a.time_taken_ms === "number" ? a.time_taken_ms : null,
        trap_type: a.trap_type ?? null,
        session_id: a.session_id,
        created_ms: a.created_at ? Date.parse(a.created_at) : 0,
        // Default unlabeled/legacy attempts to a directly-captured Nomuk attempt.
        source: a.source ?? DEFAULT_SOURCE
      });
    }
    const bySubskill = /* @__PURE__ */ new Map();
    const attemptedSubskills = /* @__PURE__ */ new Set();
    let totalAttempts = 0;
    let totalCorrect = 0;
    const topicsObserved = /* @__PURE__ */ new Set();
    for (const e of enriched) {
      totalAttempts += 1;
      if (e.is_correct) totalCorrect += 1;
      if (e.topic) topicsObserved.add(e.topic);
      if (!e.topic || !e.subskill) continue;
      attemptedSubskills.add(e.subskill);
      const key = e.subskill;
      let b = bySubskill.get(key);
      if (!b) {
        b = {
          topic: e.topic,
          subskill: e.subskill,
          total: 0,
          correct: 0,
          correctTimes: [],
          incorrectTimes: [],
          trapCounts: /* @__PURE__ */ new Map(),
          trapTaggedMisses: 0,
          ordered: [],
          sourceCounts: /* @__PURE__ */ new Map()
        };
        bySubskill.set(key, b);
      }
      b.total += 1;
      b.sourceCounts.set(e.source, (b.sourceCounts.get(e.source) ?? 0) + 1);
      if (e.is_correct) b.correct += 1;
      if (e.time_taken_ms != null) {
        if (e.is_correct) b.correctTimes.push(e.time_taken_ms);
        else b.incorrectTimes.push(e.time_taken_ms);
        b.ordered.push({ ts: e.created_ms, correct: e.is_correct, time: e.time_taken_ms });
      }
      if (!e.is_correct && e.trap_type) {
        b.trapTaggedMisses += 1;
        b.trapCounts.set(e.trap_type, (b.trapCounts.get(e.trap_type) ?? 0) + 1);
      }
    }
    const subskillStats = /* @__PURE__ */ new Map();
    for (const b of bySubskill.values()) {
      subskillStats.set(b.subskill, { total: b.total, correct: b.correct });
    }
    const patterns = [];
    for (const b of bySubskill.values()) {
      patterns.push(buildPattern(b, prereqMap, attemptedSubskills, subskillStats));
    }
    const probe_results = computeProbeResults(sessions, enriched, prereqMap, attemptedSubskills, patterns);
    const difficultiesObserved = /* @__PURE__ */ new Set();
    for (const a of attempts) {
      if (a.event_type && a.event_type !== "answer") continue;
      const prob = a.problem_id ? problemById.get(a.problem_id) : void 0;
      if (!prob) continue;
      if (prob.difficulty) difficultiesObserved.add(prob.difficulty);
    }
    const summary = {
      total_attempts: totalAttempts,
      total_incorrect: totalAttempts - totalCorrect,
      overall_accuracy: totalAttempts > 0 ? totalCorrect / totalAttempts : 0,
      topics_observed: [...topicsObserved],
      difficulties_observed: [...difficultiesObserved],
      // We never assert an absolute pacing baseline. If we want a pacing verdict it
      // is relative-to-self at the pattern level; the global summary stays honest.
      pacing_baseline_type: "not_available"
    };
    return { patterns, probe_results, summary };
  }
  function buildPattern(b, prereqMap, attemptedSubskills, subskillStats) {
    const accuracy = b.total > 0 ? b.correct / b.total : 0;
    const incorrect = b.total - b.correct;
    const { strength, repeatedTrap, repeatedTrapCount } = observedStrength(b, accuracy);
    const mappedPrereqs = prereqMap[b.subskill];
    const isMapped = Array.isArray(mappedPrereqs) && mappedPrereqs.length > 0;
    let prerequisite_signal;
    let prereqAttempts = 0;
    let prereqIncorrect = 0;
    let checkedPrereqs = [];
    let missingPrereqs = [];
    if (!isMapped) {
      prerequisite_signal = "not_mapped";
    } else {
      checkedPrereqs = mappedPrereqs.filter((s) => attemptedSubskills.has(s));
      missingPrereqs = mappedPrereqs.filter((s) => !attemptedSubskills.has(s));
      if (checkedPrereqs.length === 0) {
        prerequisite_signal = "not_checked";
      } else {
        prerequisite_signal = resolvePrereqVerdict(checkedPrereqs, subskillStats);
      }
    }
    const root_cause_status = rootCause(strength, prerequisite_signal);
    const timing_signal = timingSignal(b);
    const basis = {
      target_attempts: b.total,
      target_incorrect: incorrect,
      accuracy,
      // Provenance breakdown: how many of these target attempts were
      // directly captured vs reported, so presentation can say "based on N
      // captured attempts" vs "tutor-reported" rather than laundering reported
      // observations into a confident verdict. Read-only — never gates the verdict.
      provenance: provenanceBasis(b.sourceCounts)
    };
    if (repeatedTrap) {
      basis.repeated_trap = repeatedTrap;
      basis.repeated_trap_count = repeatedTrapCount;
    }
    if (isMapped) {
      basis.checked_prereqs = checkedPrereqs;
      basis.missing_prereqs = missingPrereqs;
      const agg = aggregatePrereqAttempts(checkedPrereqs, subskillStats);
      if (agg) {
        basis.prereq_attempts = agg.attempts;
        basis.prereq_incorrect = agg.incorrect;
      }
    }
    let confirmatory_probe;
    if (isMapped && prerequisite_signal === "not_checked") {
      confirmatory_probe = buildProbe(b.subskill, mappedPrereqs, strength);
    }
    const possible_interpretations = [
      ...timing_signal.possible_interpretations,
      ...trapInterpretations(repeatedTrap, repeatedTrapCount)
    ];
    const pattern_type = patternType(strength, repeatedTrap, timing_signal.signal);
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
      possible_interpretations
    };
  }
  function observedStrength(b, accuracy) {
    let repeatedTrap;
    let repeatedTrapCount = 0;
    if (b.trapTaggedMisses >= TRAP_MIN_TAGGED_MISSES) {
      for (const [trap, count] of b.trapCounts) {
        if (count > repeatedTrapCount) {
          repeatedTrap = trap;
          repeatedTrapCount = count;
        }
      }
    }
    if (b.total < MIN_SAMPLE) {
      if (repeatedTrap && repeatedTrapCount >= TRAP_EMERGING) {
        return { strength: "emerging_pattern", repeatedTrap, repeatedTrapCount };
      }
      return b.total === 0 ? { strength: "insufficient_evidence" } : { strength: "needs_more_data" };
    }
    if (accuracy < WATCH_ACCURACY) {
      if (repeatedTrap && repeatedTrapCount >= TRAP_STRONG) {
        return { strength: "strong_pattern", repeatedTrap, repeatedTrapCount };
      }
      return { strength: "strong_pattern", repeatedTrap, repeatedTrapCount };
    }
    if (accuracy < STRONG_ACCURACY) {
      if (repeatedTrap && repeatedTrapCount >= TRAP_EMERGING) {
        return { strength: "emerging_pattern", repeatedTrap, repeatedTrapCount };
      }
      return { strength: "mixed_evidence", repeatedTrap, repeatedTrapCount };
    }
    if (repeatedTrap && repeatedTrapCount >= TRAP_EMERGING) {
      return { strength: "emerging_pattern", repeatedTrap, repeatedTrapCount };
    }
    return { strength: "mixed_evidence", repeatedTrap, repeatedTrapCount };
  }
  function resolvePrereqVerdict(checkedPrereqs, subskillStats) {
    const passed = [];
    for (const p of checkedPrereqs) {
      const stat = subskillStats.get(p);
      if (!stat || stat.total < MIN_SAMPLE) continue;
      passed.push(stat.correct / stat.total >= WATCH_ACCURACY);
    }
    if (passed.length === 0) return "not_checked";
    const allPass = passed.every(Boolean);
    const allFail = passed.every((v) => !v);
    if (allPass) return "passed";
    if (allFail) return "failed";
    return "mixed";
  }
  function aggregatePrereqAttempts(checkedPrereqs, subskillStats) {
    let attempts = 0;
    let incorrect = 0;
    let found = false;
    for (const p of checkedPrereqs) {
      const stat = subskillStats.get(p);
      if (!stat) continue;
      found = true;
      attempts += stat.total;
      incorrect += stat.total - stat.correct;
    }
    return found ? { attempts, incorrect } : null;
  }
  function rootCause(strength, prereq) {
    const prereqsSampled = prereq === "passed" || prereq === "failed" || prereq === "mixed";
    if (strength === "insufficient_evidence" || strength === "needs_more_data") {
      return "needs_confirmation";
    }
    if (!prereqsSampled) {
      if (strength === "strong_pattern" || strength === "emerging_pattern") return "candidate";
      return "needs_confirmation";
    }
    if (prereq === "failed" && strength === "strong_pattern") return "confirmed";
    if (prereq === "passed" && strength === "strong_pattern") {
      return "needs_confirmation";
    }
    if (prereq === "mixed") return "ambiguous";
    return "candidate";
  }
  function timingSignal(b) {
    const scope = "same_subskill";
    const correct = b.correctTimes;
    const incorrect = b.incorrectTimes;
    if (correct.length < TIMING_MIN_PER_SIDE || incorrect.length < TIMING_MIN_PER_SIDE) {
      return {
        baseline_type: "not_available",
        signal: "insufficient_timing_data",
        basis: {
          comparable_attempts: correct.length + incorrect.length,
          comparison_scope: scope
        },
        possible_interpretations: []
      };
    }
    const correctMed = median(correct);
    const incorrectMed = median(incorrect);
    const ratio = correctMed > 0 ? incorrectMed / correctMed : 0;
    let signal = "no_clear_timing_pattern";
    const interpretations = [];
    if (ratio >= TIMING_RATIO_SLOWER) {
      signal = "incorrect_slower_than_correct";
      interpretations.push(
        "errors took longer than correct answers",
        "possible interpretations: working harder on unfamiliar items, hesitation, or second-guessing"
      );
    } else if (ratio <= TIMING_RATIO_FASTER && ratio > 0) {
      signal = "incorrect_faster_than_correct";
      interpretations.push(
        "errors came faster than correct answers",
        "possible interpretations: rushing, skipping steps, or low confidence leading to quick guesses"
      );
    }
    return {
      baseline_type: "relative_to_self",
      signal,
      basis: {
        correct_median_ms: correctMed,
        incorrect_median_ms: incorrectMed,
        ratio,
        comparable_attempts: correct.length + incorrect.length,
        comparison_scope: scope
      },
      possible_interpretations: interpretations
    };
  }
  function trapInterpretations(trap, count) {
    if (!trap || !count) return [];
    return [
      `repeatedly selected the "${trap}" distractor (${count}x)`,
      "possible interpretation: a specific recurring misconception rather than random error"
    ];
  }
  function buildProbe(subskill, mappedPrereqs, strength) {
    const problem_count = Math.max(
      PROBE_MIN_ITEMS,
      Math.min(PROBE_MAX_ITEMS, mappedPrereqs.length * PROBE_PER_PREREQ)
    );
    return {
      purpose: `Confirm whether the ${subskill} struggle traces to a prerequisite gap`,
      subskills_to_sample: mappedPrereqs,
      problem_count,
      rationale: strength === "strong_pattern" ? `A strong struggle pattern is observed on ${subskill}, but its prerequisites (${mappedPrereqs.join(", ")}) were not sampled in this window. Probe them before attributing a cause.` : `An emerging signal on ${subskill} needs its prerequisites (${mappedPrereqs.join(", ")}) sampled to distinguish a prereq gap from a target-skill gap.`
    };
  }
  function patternType(strength, repeatedTrap, timing) {
    if (repeatedTrap) return "trap_cluster";
    if (timing === "incorrect_faster_than_correct") return "fast_errors";
    if (timing === "incorrect_slower_than_correct") return "slow_errors";
    if (strength === "strong_pattern" || strength === "emerging_pattern") return "accuracy_gap";
    return "observation";
  }
  function computeProbeResults(sessions, enriched, prereqMap, attemptedSubskills, patterns) {
    const results = [];
    const patternByKey = new Map(patterns.map((p) => [p.pattern_key, p]));
    for (const s of sessions) {
      if (s.session_type !== "probe") continue;
      const meta = s.probe_meta ?? void 0;
      if (!meta || !meta.pattern_key && !meta.subskills_to_sample) {
        results.push({
          pattern_key: meta?.pattern_key ?? "",
          session_id: s.id,
          outcome: "not_run",
          subskills_sampled: [],
          prereq_attempts: 0,
          prereq_incorrect: 0,
          resolved_prerequisite_signal: "not_checked",
          resolved_root_cause_status: "needs_confirmation"
        });
        continue;
      }
      const subskillsToSample = meta.subskills_to_sample ?? (meta.pattern_key ? prereqMap[meta.pattern_key.split(":")[0]] ?? [] : []);
      let prereq_attempts = 0;
      let prereq_incorrect = 0;
      const sampled = /* @__PURE__ */ new Set();
      const perPrereq = /* @__PURE__ */ new Map();
      for (const e of enriched) {
        if (e.session_id !== s.id || !e.subskill) continue;
        if (!subskillsToSample.includes(e.subskill)) continue;
        sampled.add(e.subskill);
        prereq_attempts += 1;
        if (!e.is_correct) prereq_incorrect += 1;
        const st = perPrereq.get(e.subskill) ?? { total: 0, correct: 0 };
        st.total += 1;
        if (e.is_correct) st.correct += 1;
        perPrereq.set(e.subskill, st);
      }
      let resolved_prerequisite_signal;
      if (prereq_attempts < MIN_SAMPLE) {
        resolved_prerequisite_signal = "not_checked";
      } else {
        const verdicts = [];
        for (const st of perPrereq.values()) {
          verdicts.push(st.correct / st.total >= WATCH_ACCURACY);
        }
        const allPass = verdicts.every(Boolean);
        const allFail = verdicts.every((v) => !v);
        resolved_prerequisite_signal = allPass ? "passed" : allFail ? "failed" : "mixed";
      }
      let outcome;
      if (prereq_attempts < MIN_SAMPLE) outcome = "inconclusive";
      else if (resolved_prerequisite_signal === "failed") outcome = "confirmed";
      else if (resolved_prerequisite_signal === "passed") outcome = "contradicted";
      else outcome = "inconclusive";
      const original = meta.pattern_key ? patternByKey.get(meta.pattern_key) : void 0;
      const resolved_root_cause_status = original ? rootCause(original.observed_pattern_strength, resolved_prerequisite_signal) : prereq_attempts < MIN_SAMPLE ? "needs_confirmation" : resolved_prerequisite_signal === "failed" ? "confirmed" : resolved_prerequisite_signal === "passed" ? "needs_confirmation" : "ambiguous";
      void attemptedSubskills;
      results.push({
        pattern_key: meta.pattern_key ?? "",
        session_id: s.id,
        outcome,
        subskills_sampled: [...sampled],
        prereq_attempts,
        prereq_incorrect,
        resolved_prerequisite_signal,
        resolved_root_cause_status
      });
    }
    return results;
  }

  // fixtures/baseline.json
  var baseline_default = {
    problems: [
      {
        id: "p1",
        topic: "fractions",
        subskill: "unlike_denom_add",
        difficulty: "medium"
      },
      {
        id: "p2",
        topic: "fractions",
        subskill: "unlike_denom_add",
        difficulty: "medium"
      }
    ],
    sessions: [
      {
        id: "s",
        session_type: "practice",
        subskill: null
      }
    ],
    attempts: [
      {
        problem_id: "p1",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.001Z"
      },
      {
        problem_id: "p2",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.002Z"
      },
      {
        problem_id: "p1",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.003Z"
      },
      {
        problem_id: "p2",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.004Z"
      },
      {
        problem_id: "p1",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.005Z"
      }
    ]
  };

  // fixtures/intact.json
  var intact_default = {
    problems: [
      {
        id: "p1",
        topic: "fractions",
        subskill: "unlike_denom_add",
        difficulty: "medium"
      },
      {
        id: "p2",
        topic: "fractions",
        subskill: "unlike_denom_add",
        difficulty: "medium"
      },
      {
        id: "p3",
        topic: "fractions",
        subskill: "same_denom_add",
        difficulty: "medium"
      },
      {
        id: "p4",
        topic: "fractions",
        subskill: "fraction_compare",
        difficulty: "medium"
      }
    ],
    sessions: [
      {
        id: "s",
        session_type: "practice",
        subskill: null
      }
    ],
    attempts: [
      {
        problem_id: "p1",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.001Z"
      },
      {
        problem_id: "p2",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.002Z"
      },
      {
        problem_id: "p1",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.003Z"
      },
      {
        problem_id: "p2",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.004Z"
      },
      {
        problem_id: "p1",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.005Z"
      },
      {
        problem_id: "p3",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.006Z"
      },
      {
        problem_id: "p3",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.007Z"
      },
      {
        problem_id: "p3",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.008Z"
      },
      {
        problem_id: "p3",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.009Z"
      },
      {
        problem_id: "p4",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.010Z"
      },
      {
        problem_id: "p4",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.011Z"
      },
      {
        problem_id: "p4",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.012Z"
      },
      {
        problem_id: "p4",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.013Z"
      }
    ]
  };

  // fixtures/missed.json
  var missed_default = {
    problems: [
      {
        id: "p1",
        topic: "fractions",
        subskill: "unlike_denom_add",
        difficulty: "medium"
      },
      {
        id: "p2",
        topic: "fractions",
        subskill: "unlike_denom_add",
        difficulty: "medium"
      },
      {
        id: "p3",
        topic: "fractions",
        subskill: "same_denom_add",
        difficulty: "medium"
      },
      {
        id: "p4",
        topic: "fractions",
        subskill: "fraction_compare",
        difficulty: "medium"
      }
    ],
    sessions: [
      {
        id: "s",
        session_type: "practice",
        subskill: null
      }
    ],
    attempts: [
      {
        problem_id: "p1",
        session_id: "s",
        is_correct: true,
        time_taken_ms: 25e3,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.001Z"
      },
      {
        problem_id: "p2",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.002Z"
      },
      {
        problem_id: "p1",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.003Z"
      },
      {
        problem_id: "p2",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.004Z"
      },
      {
        problem_id: "p1",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.005Z"
      },
      {
        problem_id: "p3",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.006Z"
      },
      {
        problem_id: "p3",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.007Z"
      },
      {
        problem_id: "p3",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.008Z"
      },
      {
        problem_id: "p3",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.009Z"
      },
      {
        problem_id: "p4",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.010Z"
      },
      {
        problem_id: "p4",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.011Z"
      },
      {
        problem_id: "p4",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.012Z"
      },
      {
        problem_id: "p4",
        session_id: "s",
        is_correct: false,
        time_taken_ms: 3e4,
        trap_type: null,
        event_type: "answer",
        created_at: "2026-06-20T14:00:00.013Z"
      }
    ]
  };

  // src/model.js
  var records = { baseline: baseline_default, intact: intact_default, missed: missed_default };
  var labels = {
    unlike_denom_add: "Add fractions with unlike denominators",
    same_denom_add: "Add fractions with like denominators",
    fraction_compare: "Compare fractions"
  };
  function inspectCase(key) {
    const { attempts, problems, sessions } = records[key];
    const report = evidencePatterns(attempts, problems, sessions);
    const target = report.patterns.find(
      (pattern) => pattern.subskill === "unlike_denom_add"
    );
    const skillByProblem = new Map(
      problems.map((problem) => [problem.id, problem.subskill])
    );
    const results = Object.fromEntries(
      Object.keys(labels).map((skill) => [
        skill,
        attempts.filter((row) => skillByProblem.get(row.problem_id) === skill).map((row) => row.is_correct)
      ])
    );
    return { target, results };
  }

  // src/app.js
  var $ = (selector) => document.querySelector(selector);
  function makeRow(skill, attempts) {
    const row = document.createElement("div");
    row.className = "row";
    const label = document.createElement("div");
    label.className = "row-name";
    label.textContent = labels[skill];
    const category = document.createElement("small");
    category.textContent = skill === "unlike_denom_add" ? "Target skill" : "Prerequisite";
    label.append(category);
    const marks = document.createElement("div");
    marks.className = "marks";
    marks.setAttribute("aria-hidden", "true");
    for (const correct of attempts.length ? attempts : [null, null, null, null]) {
      const mark = document.createElement("span");
      mark.className = "chip " + (correct === null ? "empty" : correct ? "ok" : "no");
      mark.textContent = correct === null ? "\u2013" : correct ? "\u2713" : "\xD7";
      marks.append(mark);
    }
    const score = document.createElement("span");
    score.className = "score";
    score.textContent = attempts.length ? attempts.filter(Boolean).length + "/" + attempts.length : "\u2014";
    score.setAttribute(
      "aria-label",
      attempts.length ? score.textContent + " correct" : "No attempts"
    );
    row.append(label, marks, score);
    return row;
  }
  function interpretation(target) {
    const {
      basis,
      prerequisite_signal: signal,
      confirmatory_probe: probe
    } = target;
    const checked = basis.prereq_attempts ?? 0;
    const correct = checked - (basis.prereq_incorrect ?? 0);
    if (probe) {
      return {
        title: "The cause is still open.",
        basis: "The target errors are clear. Neither prerequisite skill has been sampled yet.",
        label: "ENGINE\u2019S NEXT PROBE",
        action: "Sample " + probe.problem_count + " problems across these skills: " + probe.subskills_to_sample.map((skill) => labels[skill].toLowerCase()).join(" and ") + "."
      };
    }
    if (signal === "passed") {
      return {
        title: "The basics held up.",
        basis: correct + " of " + checked + " prerequisite checks were correct. The four original errors still need an explanation.",
        label: "TUTOR FOLLOW-UP \xB7 EXAMPLE",
        action: "Ask the learner to work through one unlike-denominator sum aloud and identify where the steps change."
      };
    }
    return {
      title: "The gap shows up earlier.",
      basis: checked - correct + " of " + checked + " prerequisite checks were missed. The engine flags a prerequisite gap in this record.",
      label: "TUTOR FOLLOW-UP \xB7 EXAMPLE",
      action: "Work through one like-denominator sum and one fraction comparison together. Use the explanation to choose where to start."
    };
  }
  function selectCase(key) {
    const { target, results } = inspectCase(key);
    const view = interpretation(target);
    $("#rows").replaceChildren(
      ...Object.entries(results).map(
        ([skill, attempts]) => makeRow(skill, attempts)
      )
    );
    $("#interpret-title").textContent = view.title;
    $("#basis").textContent = view.basis;
    $("#step-label").textContent = view.label;
    $("#action").textContent = view.action;
    $("#output").textContent = JSON.stringify(target, null, 2);
    for (const control of document.querySelectorAll("[data-case]")) {
      control.setAttribute("aria-pressed", String(control.dataset.case === key));
    }
  }
  for (const control of document.querySelectorAll("[data-case]")) {
    control.addEventListener("click", () => selectCase(control.dataset.case));
  }
  selectCase("baseline");
})();
