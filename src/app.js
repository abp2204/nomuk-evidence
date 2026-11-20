import { inspectCase, labels } from "./model.js";

const $ = (selector) => document.querySelector(selector);

function makeRow(skill, attempts) {
  const row = document.createElement("div");
  row.className = "row";
  const label = document.createElement("div");
  label.className = "row-name";
  label.textContent = labels[skill];
  const category = document.createElement("small");
  category.textContent =
    skill === "unlike_denom_add" ? "Target skill" : "Prerequisite";
  label.append(category);

  const marks = document.createElement("div");
  marks.className = "marks";
  marks.setAttribute("aria-hidden", "true");
  for (const correct of attempts.length ? attempts : [null, null, null, null]) {
    const mark = document.createElement("span");
    mark.className =
      "chip " + (correct === null ? "empty" : correct ? "ok" : "no");
    mark.textContent = correct === null ? "–" : correct ? "✓" : "×";
    marks.append(mark);
  }
  const score = document.createElement("span");
  score.className = "score";
  score.textContent = attempts.length
    ? attempts.filter(Boolean).length + "/" + attempts.length
    : "—";
  score.setAttribute(
    "aria-label",
    attempts.length ? score.textContent + " correct" : "No attempts",
  );
  row.append(label, marks, score);
  return row;
}

function interpretation(target) {
  const {
    basis,
    prerequisite_signal: signal,
    confirmatory_probe: probe,
  } = target;
  const checked = basis.prereq_attempts ?? 0;
  const correct = checked - (basis.prereq_incorrect ?? 0);
  if (probe) {
    return {
      title: "The cause is still open.",
      basis:
        "The target errors are clear. Neither prerequisite skill has been sampled yet.",
      label: "ENGINE’S NEXT PROBE",
      action:
        "Sample " +
        probe.problem_count +
        " problems across these skills: " +
        probe.subskills_to_sample
          .map((skill) => labels[skill].toLowerCase())
          .join(" and ") +
        ".",
    };
  }
  if (signal === "passed") {
    return {
      title: "The basics held up.",
      basis:
        correct +
        " of " +
        checked +
        " prerequisite checks were correct. The four original errors still need an explanation.",
      label: "TUTOR FOLLOW-UP · EXAMPLE",
      action:
        "Ask the learner to work through one unlike-denominator sum aloud and identify where the steps change.",
    };
  }
  return {
    title: "The gap shows up earlier.",
    basis:
      checked -
      correct +
      " of " +
      checked +
      " prerequisite checks were missed. The engine flags a prerequisite gap in this record.",
    label: "TUTOR FOLLOW-UP · EXAMPLE",
    action:
      "Work through one like-denominator sum and one fraction comparison together. Use the explanation to choose where to start.",
  };
}

function selectCase(key) {
  const { target, results } = inspectCase(key);
  const view = interpretation(target);
  $("#rows").replaceChildren(
    ...Object.entries(results).map(([skill, attempts]) =>
      makeRow(skill, attempts),
    ),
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
