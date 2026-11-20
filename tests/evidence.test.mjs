import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const { outputFiles } = await build({ entryPoints: ['src/model.js'], bundle: true, format: 'esm', write: false })
const { inspectCase } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

test('holding all target answers fixed changes the inference when prerequisite evidence changes', () => {
  const baseline = inspectCase('baseline')
  assert.deepEqual(baseline.results.unlike_denom_add, [true, false, false, false, false])
  assert.equal(baseline.target.prerequisite_signal, 'not_checked')
  assert.equal(baseline.target.root_cause_status, 'candidate')
  assert.equal(baseline.target.confirmatory_probe.problem_count, 6)
  assert.deepEqual(baseline.target.confirmatory_probe.subskills_to_sample, ['same_denom_add', 'fraction_compare'])

  for (const [key, incorrect, signal, status] of [
    ['intact', 0, 'passed', 'needs_confirmation'],
    ['missed', 8, 'failed', 'confirmed'],
  ]) {
    const { results, target } = inspectCase(key)
    assert.deepEqual(results.unlike_denom_add, baseline.results.unlike_denom_add)
    assert.equal(target.basis.prereq_attempts, 8)
    assert.equal(target.basis.prereq_incorrect, incorrect)
    assert.equal(target.prerequisite_signal, signal)
    assert.equal(target.root_cause_status, status)
    assert.equal(target.confirmatory_probe, undefined)
  }
})
