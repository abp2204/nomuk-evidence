import { evidencePatterns } from "../engine/evidencePatterns.ts";
import baseline from "../fixtures/baseline.json";
import intact from "../fixtures/intact.json";
import missed from "../fixtures/missed.json";

export const records = { baseline, intact, missed };
export const labels = {
  unlike_denom_add: "Add fractions with unlike denominators",
  same_denom_add: "Add fractions with like denominators",
  fraction_compare: "Compare fractions",
};

export function inspectCase(key) {
  const { attempts, problems, sessions } = records[key];
  const report = evidencePatterns(attempts, problems, sessions);
  const target = report.patterns.find(
    (pattern) => pattern.subskill === "unlike_denom_add",
  );
  const skillByProblem = new Map(
    problems.map((problem) => [problem.id, problem.subskill]),
  );
  const results = Object.fromEntries(
    Object.keys(labels).map((skill) => [
      skill,
      attempts
        .filter((row) => skillByProblem.get(row.problem_id) === skill)
        .map((row) => row.is_correct),
    ]),
  );
  return { target, results };
}
