function AvailabilityGrid({
  workingDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  numberOfPeriods = 8,
  dayTimeline = [],
  availability = [],
  preferredSlots = [],
  onChange,
  readOnly = false,
}) {
  const periodTemplates = dayTimeline.filter((item) => item.kind === 'period')
  const periods = periodTemplates.length > 0
    ? periodTemplates.map((item) => ({
        period: item.period,
        time: item.startTime && item.endTime ? `${item.startTime}–${item.endTime}` : '',
      }))
    : Array.from({ length: Math.max(1, Number(numberOfPeriods || 8)) }, (_, idx) => ({
        period: idx + 1,
        time: '',
      }))

  function getSlotState(day, period) {
    const slotKey = `${day}:${period}`
    if (availability.includes(`unavailable:${slotKey}`) || availability.includes(`unavailable:${day}`)) {
      return 'unavailable'
    }
    if (preferredSlots.includes(slotKey) || preferredSlots.includes(day)) {
      return 'preferred'
    }
    return 'open'
  }

  function toggleCell(day, period) {
    if (readOnly || !onChange) return
    const slotKey = `${day}:${period}`
    const current = getSlotState(day, period)

    const nextAvailability = availability.filter(
      (item) => item !== `unavailable:${slotKey}` && item !== `unavailable:${day}`,
    )
    const nextPreferred = preferredSlots.filter((item) => item !== slotKey && item !== day)

    if (current === 'open') {
      nextPreferred.push(slotKey)
    } else if (current === 'preferred') {
      nextAvailability.push(`unavailable:${slotKey}`)
    }

    onChange({
      availability: nextAvailability,
      preferredSlots: nextPreferred,
    })
  }

  function clearAll() {
    if (readOnly || !onChange) return
    onChange({ availability: [], preferredSlots: [] })
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-[#b5bcc9]">
            <span className="h-3 w-3 rounded border border-slate-300 bg-slate-50 dark:border-[#2b2e36] dark:bg-[#101216]" />
            Open
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
            <span className="h-3 w-3 rounded border border-emerald-400 bg-emerald-100 dark:bg-emerald-500/20" />
            Preferred
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
            <span className="h-3 w-3 rounded border border-rose-400 bg-rose-100 dark:bg-rose-500/20" />
            Unavailable (Blocked)
          </span>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={clearAll}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline dark:text-[#8a919e] dark:hover:text-white"
          >
            Reset all to Open
          </button>
        )}
      </div>

      <div className="content-scroll overflow-x-auto">
        <table className="min-w-full border-separate border-spacing-1 text-left text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-white py-1.5 pr-2 font-bold uppercase tracking-wide text-slate-500 dark:bg-[#15171c] dark:text-[#8a919e]">
                Day
              </th>
              {periods.map((item) => (
                <th
                  key={item.period}
                  className="px-2 py-1.5 text-center font-bold uppercase tracking-wide text-slate-500 dark:text-[#8a919e]"
                >
                  <div>P{item.period}</div>
                  {item.time && (
                    <div className="mt-0.5 text-[10px] font-medium normal-case text-slate-400 dark:text-[#68707f]">
                      {item.time}
                    </div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {workingDays.map((day) => (
              <tr key={day}>
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 font-semibold text-slate-800 dark:bg-[#15171c] dark:text-[#f1f3f6]">
                  {day}
                </td>
                {periods.map((item) => {
                  const state = getSlotState(day, item.period)
                  const styleClass =
                    state === 'preferred'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200'
                      : state === 'unavailable'
                        ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200'
                        : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-[#242730] dark:bg-[#101216] dark:text-[#8a919e]'
                  const label = state === 'preferred' ? 'Prefer' : state === 'unavailable' ? 'Blocked' : 'Open'

                  return (
                    <td key={`${day}-${item.period}`}>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => toggleCell(day, item.period)}
                        className={`w-full min-w-16 rounded-lg border px-2 py-2 text-center text-[11px] font-semibold transition ${styleClass} ${
                          readOnly ? 'cursor-default' : 'hover:opacity-85'
                        }`}
                      >
                        {label}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default AvailabilityGrid
