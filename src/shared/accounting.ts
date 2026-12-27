export interface DayBalance {
  isComplete: boolean
  workedMinutes: number | null
  balanceMinutes: number | null
}

export function calculateDayBalance(times: number[], isWorkday: boolean, expectedMinutes: number): DayBalance {
  if (times.length !== 4) return { isComplete: false, workedMinutes: null, balanceMinutes: null }
  if (times.some((time, index) => !Number.isFinite(time) || (index > 0 && time < times[index - 1]))) {
    return { isComplete: true, workedMinutes: null, balanceMinutes: null }
  }

  const workedMinutes = Math.round(((times[1] - times[0]) + (times[3] - times[2])) / 60000)
  return {
    isComplete: true,
    workedMinutes,
    balanceMinutes: isWorkday ? workedMinutes - expectedMinutes : workedMinutes,
  }
}
