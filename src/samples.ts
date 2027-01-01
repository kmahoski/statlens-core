export const examples = [
  {
    name: 'Study sessions',
    note: 'Explore session duration, topics, study formats and practice scores. Some values are missing.',
  },
  {
    name: 'Café operations',
    note: 'Compare three locations using daily orders, average order value and right-skewed service times.',
  },
  {
    name: 'Measurement quality',
    note: 'Inspect invalid readings, repeated values, a constant reference and potential outliers.',
  },
]
export function example(index: number) {
  let seed = 8192 + index
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const pick = (arr: string[]) => arr[Math.floor(rand() * arr.length)]
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
  const data: (string | number)[][] = []
  if (index === 0) {
    data.push(['Session duration (min)', 'Topic', 'Study format', 'Practice score (%)', 'Session date'])
    for (let i = 0; i < 600; i++) {
      const dur = Math.max(5, Math.round(58 + 16 * normal() + (i % 9 === 0 ? 39 : 0)))
      data.push([
        i % 60 === 14 ? '' : dur,
        pick(['Mathematics', 'Biology', 'Computer science', 'Physics', 'History']),
        pick(['Solo', 'Study group', 'Online']),
        i % 37 === 6 ? '' : Math.min(100, Math.max(24, Math.round(73 + normal() * 12))),
        new Date(Date.UTC(2025, 0, 1 + (i % 180))).toISOString().slice(0, 10),
      ])
    }
  } else if (index === 1) {
    data.push(['Daily orders', 'Order value (USD)', 'Service duration (min)', 'Weekday', 'Location'])
    for (let i = 0; i < 365; i++)
      for (const [k, loc] of ['Riverside', 'Central', 'University'].entries()) {
        data.push([
          Math.max(30, Math.round(170 + 30 * k + normal() * 32 + (i % 7 > 4 ? 42 : 0))),
          (7.4 + Math.exp(0.75 + normal() * 0.47)).toFixed(2),
          (2 + Math.exp(0.55 + 0.2 * k + normal() * 0.64)).toFixed(2),
          ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i % 7],
          loc,
        ])
      }
  } else {
    data.push(['Reading (mm)', 'Reference (mm)', 'Batch', 'Operator'])
    for (let i = 0; i < 120; i++)
      data.push([
        i % 27 === 0
          ? ''
          : i % 42 === 7
            ? 'error'
            : i === 15
              ? 103
              : i === 93
                ? 10
                : (50 + normal() * 1.4).toFixed(1),
        50,
        pick(['A', 'B', 'C']),
        pick(['North', 'East', 'West']),
      ])
  }
  return new TextEncoder().encode(data.map((r) => r.join(',')).join('\r\n'))
}
