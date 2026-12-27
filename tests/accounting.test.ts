import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateDayBalance } from '../src/shared/accounting.ts'

const at = (hour: number, minute = 0) => new Date(2026, 0, 5, hour, minute).getTime()

test('ignores days until all four punches exist', () => {
  assert.deepEqual(calculateDayBalance([at(9), at(12), at(13)], true, 8 * 60), {
    isComplete: false,
    workedMinutes: null,
    balanceMinutes: null,
  })
})

test('subtracts a completed workday shortfall from the balance', () => {
  assert.deepEqual(calculateDayBalance([at(9), at(12), at(13), at(17)], true, 8 * 60), {
    isComplete: true,
    workedMinutes: 7 * 60,
    balanceMinutes: -60,
  })
})

test('credits extra work and non-working-day hours to the balance', () => {
  const extraWork = calculateDayBalance([at(8), at(12), at(13), at(18)], true, 8 * 60)
  const weekendWork = calculateDayBalance([at(9), at(12), at(13), at(17)], false, 8 * 60)
  assert.equal(extraWork.balanceMinutes, 60)
  assert.equal(weekendWork.balanceMinutes, 7 * 60)
})

test('does not calculate a day with reversed punch times', () => {
  assert.deepEqual(calculateDayBalance([at(9), at(12), at(13), at(11)], true, 8 * 60), {
    isComplete: true,
    workedMinutes: null,
    balanceMinutes: null,
  })
})
