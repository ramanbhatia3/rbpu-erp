import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../services/api'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import EmptyState from '../components/ui/EmptyState'
import Input from '../components/ui/Input'
import Loader from '../components/ui/Loader'

const defaultSettings = {
  attendanceThreshold: 75,
  passingPercentage: 40,
  oddSemesterStart: '',
  oddSemesterEnd: '',
  evenSemesterStart: '',
  evenSemesterEnd: '',
}

const defaultTimetableConfig = {
  startTime: '09:00',
  endTime: '16:00',
  lectureDuration: 50,
  numberOfPeriods: 7,
  maxDailyPeriodsPerTeacher: 6,
  workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  breakName: 'Morning Break',
  breakStart: '11:30',
  breakEnd: '12:00',
  lunchStart: '13:40',
  lunchEnd: '14:20',
  customRules: '',
}

const allWeekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const durationPresets = [15, 20, 30, 40, 45, 50, 60]

const marksFormula = [
  { name: 'MST average', detail: 'Average of MST 1 and MST 2; rounded up', maxMarks: 24 },
  { name: 'Assignment average', detail: 'Average of 3 assignments; rounded up', maxMarks: 10 },
  { name: 'Attendance', detail: 'Attendance score; rounded up', maxMarks: 6 },
  { name: 'Final exam', detail: 'Final exam score; rounded up', maxMarks: 60 },
]

function timeToMinutes(value) {
  if (!value || typeof value !== 'string') return 0
  const [hours, minutes] = value.split(':').map(Number)
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return 0
  return hours * 60 + minutes
}

function minutesToTime(value) {
  const totalMinutes = Math.max(0, value)
  const hours = Math.floor(totalMinutes / 60) % 24
  const minutes = totalMinutes % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

// Compute live preview of period and break timings from current form inputs.
function computeDynamicTimeline(config) {
  const startMinutes = timeToMinutes(config.startTime)
  const endMinutes = timeToMinutes(config.endTime)
  const duration = Math.max(15, Number(config.lectureDuration || 50))
  const totalPeriods = Math.max(1, Number(config.numberOfPeriods || 7))

  if (endMinutes <= startMinutes) return []

  const intervals = []
  const breakStart = timeToMinutes(config.breakStart)
  const breakEnd = timeToMinutes(config.breakEnd)
  if (config.breakStart && config.breakEnd && breakEnd > breakStart) {
    intervals.push({
      kind: 'break',
      label: config.breakName.trim() || 'Break',
      startTime: minutesToTime(breakStart),
      endTime: minutesToTime(breakEnd),
      startMinutes: breakStart,
      endMinutes: breakEnd,
    })
  }

  const lunchStart = timeToMinutes(config.lunchStart)
  const lunchEnd = timeToMinutes(config.lunchEnd)
  if (config.lunchStart && config.lunchEnd && lunchEnd > lunchStart) {
    intervals.push({
      kind: 'lunch',
      label: 'Lunch Break',
      startTime: minutesToTime(lunchStart),
      endTime: minutesToTime(lunchEnd),
      startMinutes: lunchStart,
      endMinutes: lunchEnd,
    })
  }

  intervals.sort((a, b) => a.startMinutes - b.startMinutes)

  const periods = []
  let cursor = startMinutes

  for (let period = 1; period <= totalPeriods; period += 1) {
    let shifted = true
    while (shifted) {
      shifted = false
      for (const interval of intervals) {
        const overlaps = cursor < interval.endMinutes && cursor + duration > interval.startMinutes
        if (overlaps) {
          cursor = Math.max(cursor, interval.endMinutes)
          shifted = true
        }
      }
    }

    const slotEnd = cursor + duration
    if (slotEnd > endMinutes) break

    periods.push({
      kind: 'period',
      period,
      label: `Period ${period}`,
      startTime: minutesToTime(cursor),
      endTime: minutesToTime(slotEnd),
      startMinutes: cursor,
      endMinutes: slotEnd,
    })
    cursor = slotEnd
  }

  const visibleBreaks = intervals.filter(
    (item) => item.startMinutes >= startMinutes && item.endMinutes <= endMinutes,
  )

  return [...periods, ...visibleBreaks].sort((a, b) => a.startMinutes - b.startMinutes)
}

function mapServerTimetableConfig(config) {
  if (!config) return defaultTimetableConfig
  const firstBreak = Array.isArray(config.breaks) && config.breaks[0] ? config.breaks[0] : null
  return {
    startTime: config.startTime || '09:00',
    endTime: config.endTime || '16:00',
    lectureDuration: config.lectureDuration || 50,
    numberOfPeriods: config.numberOfPeriods || 7,
    maxDailyPeriodsPerTeacher: config.maxDailyPeriodsPerTeacher || 6,
    workingDays: Array.isArray(config.workingDays) && config.workingDays.length > 0
      ? config.workingDays
      : defaultTimetableConfig.workingDays,
    breakName: firstBreak?.name || 'Morning Break',
    breakStart: firstBreak?.startTime || '',
    breakEnd: firstBreak?.endTime || '',
    lunchStart: config.lunch?.startTime || '',
    lunchEnd: config.lunch?.endTime || '',
    customRules: config.customRules || '',
  }
}

function SettingsPage() {
  const [settings, setSettings] = useState(defaultSettings)
  const [timetableConfig, setTimetableConfig] = useState(defaultTimetableConfig)
  const [affectedTimetablesCount, setAffectedTimetablesCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true

    Promise.all([api.get('/settings'), api.get('/timetable/config')])
      .then(([settingsResponse, configResponse]) => {
        if (!active) return
        setSettings(settingsResponse.data.settings)
        setTimetableConfig(mapServerTimetableConfig(configResponse.data.configuration))
        setAffectedTimetablesCount(configResponse.data.affectedTimetablesCount || 0)
        setLoadError('')
      })
      .catch((error) => {
        if (active) {
          const message =
            error.response?.data?.message || 'Unable to load university settings.'
          setLoadError(message)
          toast.error(message)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [reloadKey])

  const previewTimeline = useMemo(
    () => computeDynamicTimeline(timetableConfig),
    [timetableConfig],
  )
  const previewPeriodCount = previewTimeline.filter((item) => item.kind === 'period').length

  function updateField(event) {
    const { name, value } = event.target
    setSettings((current) => ({ ...current, [name]: value }))
  }

  function updateTimetableField(event) {
    const { name, value } = event.target
    setTimetableConfig((current) => ({ ...current, [name]: value }))
  }

  function toggleWorkingDay(day) {
    setTimetableConfig((current) => {
      const exists = current.workingDays.includes(day)
      if (exists && current.workingDays.length === 1) {
        toast.error('At least one working day must be selected.')
        return current
      }
      const nextDays = exists
        ? current.workingDays.filter((item) => item !== day)
        : allWeekDays.filter((item) => item === day || current.workingDays.includes(item))
      return { ...current, workingDays: nextDays }
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()

    if (timeToMinutes(timetableConfig.endTime) <= timeToMinutes(timetableConfig.startTime)) {
      toast.error('College end time must be after start time.')
      return
    }

    const duration = Number(timetableConfig.lectureDuration)
    if (!Number.isFinite(duration) || duration < 15 || duration > 180) {
      toast.error('Lecture duration must be between 15 and 180 minutes.')
      return
    }

    if (previewPeriodCount === 0) {
      toast.error('Current timings leave no valid periods inside college hours.')
      return
    }

    setSaving(true)

    try {
      const settingsPayload = {
        attendanceThreshold: Number(settings.attendanceThreshold),
        passingPercentage: Number(settings.passingPercentage),
        oddSemesterStart: settings.oddSemesterStart || '',
        oddSemesterEnd: settings.oddSemesterEnd || '',
        evenSemesterStart: settings.evenSemesterStart || '',
        evenSemesterEnd: settings.evenSemesterEnd || '',
      }
      const breaksPayload = timetableConfig.breakStart && timetableConfig.breakEnd
        ? [{
            name: timetableConfig.breakName.trim() || 'Break',
            startTime: timetableConfig.breakStart,
            endTime: timetableConfig.breakEnd,
          }]
        : []
      const lunchPayload = timetableConfig.lunchStart && timetableConfig.lunchEnd
        ? { startTime: timetableConfig.lunchStart, endTime: timetableConfig.lunchEnd }
        : { startTime: '', endTime: '' }

      const timetablePayload = {
        startTime: timetableConfig.startTime,
        endTime: timetableConfig.endTime,
        lectureDuration: duration,
        numberOfPeriods: Number(timetableConfig.numberOfPeriods),
        maxDailyPeriodsPerTeacher: Number(timetableConfig.maxDailyPeriodsPerTeacher),
        workingDays: timetableConfig.workingDays,
        breaks: breaksPayload,
        lunch: lunchPayload,
        customRules: timetableConfig.customRules.trim(),
      }

      const [settingsResponse, configResponse] = await Promise.all([
        api.put('/settings', settingsPayload),
        api.put('/timetable/config', timetablePayload),
      ])

      setSettings(settingsResponse.data.settings)
      setTimetableConfig(mapServerTimetableConfig(configResponse.data.configuration))
      const affected = configResponse.data.affectedTimetablesCount || 0
      setAffectedTimetablesCount(affected)

      toast.success(
        affected > 0
          ? `Settings saved. ${affected} active timetable(s) marked for revalidation.`
          : 'Settings and timetable configuration saved.',
      )
    } catch (error) {
      toast.error(
        error.response?.data?.errors?.[0]?.msg ||
          error.response?.data?.message ||
          'Unable to save university settings.',
      )
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <Card>
        <Loader label="Loading settings..." />
      </Card>
    )
  }

  if (loadError) {
    return (
      <EmptyState
        title="Unable to load settings"
        message={loadError}
        action={
          <Button
            onClick={() => {
              setLoading(true)
              setLoadError('')
              setReloadKey((key) => key + 1)
            }}
          >
            Try again
          </Button>
        }
      />
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">University Settings</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
          Configure academic defaults, dynamic timetable timings, and review the 100-mark grading formula.
        </p>
      </div>

      <form className="space-y-6" onSubmit={handleSubmit}>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] xl:items-start">
          <Card className="space-y-5">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">Academic settings</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                id="attendance-threshold"
                name="attendanceThreshold"
                label="Attendance threshold (%)"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={settings.attendanceThreshold}
                onChange={updateField}
                required
              />
              <Input
                id="passing-percentage"
                name="passingPercentage"
                label="Passing percentage (%)"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={settings.passingPercentage}
                onChange={updateField}
                required
              />
              <div className="space-y-1 sm:col-span-2">
                <p className="text-sm font-medium text-slate-700 dark:text-[#d1d6e0]">Current academic year</p>
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:border-[#242730] dark:bg-[#101216] dark:text-[#f1f3f6]">
                  {settings.currentAcademicYear}
                </p>
                <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                  Calculated automatically for the July–June academic cycle.
                </p>
              </div>
            </div>
            <div className="border-t border-slate-100 pt-4 dark:border-[#242730]">
              <p className="mb-3 text-sm font-semibold text-slate-800 dark:text-[#f1f3f6]">
                Semester duration dates (used for syllabus lecture planning)
              </p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-2">
                <Input
                  id="odd-sem-start"
                  name="oddSemesterStart"
                  label="Odd semester start"
                  type="date"
                  value={settings.oddSemesterStart || ''}
                  onChange={updateField}
                />
                <Input
                  id="odd-sem-end"
                  name="oddSemesterEnd"
                  label="Odd semester end"
                  type="date"
                  value={settings.oddSemesterEnd || ''}
                  onChange={updateField}
                />
                <Input
                  id="even-sem-start"
                  name="evenSemesterStart"
                  label="Even semester start"
                  type="date"
                  value={settings.evenSemesterStart || ''}
                  onChange={updateField}
                />
                <Input
                  id="even-sem-end"
                  name="evenSemesterEnd"
                  label="Even semester end"
                  type="date"
                  value={settings.evenSemesterEnd || ''}
                  onChange={updateField}
                />
              </div>
            </div>
          </Card>

          <Card className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">Marks formula</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
                Marks are rounded up to the next whole number, including fractional scores.
              </p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#242730]">
              {marksFormula.map((item) => (
                <div className="flex items-center justify-between gap-4 py-3" key={item.name}>
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 dark:text-[#f1f3f6]">{item.name}</p>
                    <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">{item.detail}</p>
                  </div>
                  <p className="whitespace-nowrap font-semibold text-slate-900 dark:text-[#f1f3f6]">
                    {item.maxMarks} marks
                  </p>
                </div>
              ))}
              <div className="flex items-center justify-between py-3 font-semibold text-slate-900 dark:text-[#f1f3f6]">
                <p>Total</p>
                <p>100 marks</p>
              </div>
            </div>
          </Card>
        </div>

        <Card className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">Academic timetable settings</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
                Configure working days, dynamic period timings, breaks, lunch, and daily teacher limits.
              </p>
            </div>
            {affectedTimetablesCount > 0 && (
              <Badge color="amber">
                {affectedTimetablesCount} active timetable{affectedTimetablesCount === 1 ? '' : 's'}
              </Badge>
            )}
          </div>

          {affectedTimetablesCount > 0 && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              Saving changes to timetable settings will flag existing schedules for revalidation without overwriting published timetables.
            </p>
          )}

          <div>
            <p className="mb-2 text-sm font-medium text-slate-700 dark:text-[#d1d6e0]">Working days</p>
            <div className="flex flex-wrap gap-2">
              {allWeekDays.map((day) => {
                const selected = timetableConfig.workingDays.includes(day)
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleWorkingDay(day)}
                    aria-pressed={selected}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      selected
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500/50 dark:bg-blue-500/15 dark:text-blue-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#8a919e]'
                    }`}
                  >
                    {day}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              id="tt-start-time"
              name="startTime"
              label="College start time"
              type="time"
              value={timetableConfig.startTime}
              onChange={updateTimetableField}
              required
            />
            <Input
              id="tt-end-time"
              name="endTime"
              label="College end time"
              type="time"
              value={timetableConfig.endTime}
              onChange={updateTimetableField}
              required
            />
            <Input
              id="tt-periods"
              name="numberOfPeriods"
              label="Periods per day"
              type="number"
              min="1"
              max="12"
              value={timetableConfig.numberOfPeriods}
              onChange={updateTimetableField}
              required
            />
            <Input
              id="tt-max-teacher-daily"
              name="maxDailyPeriodsPerTeacher"
              label="Max daily periods / teacher"
              type="number"
              min="1"
              max="12"
              value={timetableConfig.maxDailyPeriodsPerTeacher}
              onChange={updateTimetableField}
              required
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-4">
              <div className="w-full sm:w-44">
                <Input
                  id="tt-duration"
                  name="lectureDuration"
                  label="Lecture duration (min)"
                  type="number"
                  min="15"
                  max="180"
                  value={timetableConfig.lectureDuration}
                  onChange={updateTimetableField}
                  required
                />
              </div>
              <div className="flex flex-wrap gap-1.5 sm:pb-1">
                {durationPresets.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setTimetableConfig((cur) => ({ ...cur, lectureDuration: mins }))}
                    className={`min-h-9 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      Number(timetableConfig.lectureDuration) === mins
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#d1d6e0]'
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Input
              id="tt-break-name"
              name="breakName"
              label="Break name"
              value={timetableConfig.breakName}
              onChange={updateTimetableField}
              placeholder="Morning Break"
            />
            <Input
              id="tt-break-start"
              name="breakStart"
              label="Break start"
              type="time"
              value={timetableConfig.breakStart}
              onChange={updateTimetableField}
            />
            <Input
              id="tt-break-end"
              name="breakEnd"
              label="Break end"
              type="time"
              value={timetableConfig.breakEnd}
              onChange={updateTimetableField}
            />
            <Input
              id="tt-lunch-start"
              name="lunchStart"
              label="Lunch start"
              type="time"
              value={timetableConfig.lunchStart}
              onChange={updateTimetableField}
            />
            <Input
              id="tt-lunch-end"
              name="lunchEnd"
              label="Lunch end"
              type="time"
              value={timetableConfig.lunchEnd}
              onChange={updateTimetableField}
            />
          </div>

          <Input
            id="tt-custom-rules"
            name="customRules"
            label="Custom scheduling notes (optional)"
            maxLength={500}
            value={timetableConfig.customRules}
            onChange={updateTimetableField}
            placeholder="e.g. Prefer morning hours for core theory subjects"
          />

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#242730] dark:bg-[#101216]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-800 dark:text-[#f1f3f6]">
                Dynamic daily schedule preview
              </p>
              <Badge color={previewPeriodCount === Number(timetableConfig.numberOfPeriods) ? 'green' : 'amber'}>
                {previewPeriodCount} of {timetableConfig.numberOfPeriods} periods fit in operating hours
              </Badge>
            </div>
            {previewTimeline.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                {previewTimeline.map((item) => (
                  <div
                    key={`${item.kind}-${item.label}-${item.startTime}`}
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      item.kind === 'period'
                        ? 'border-blue-100 bg-white text-slate-800 dark:border-[#2b3548] dark:bg-[#15171c] dark:text-[#f1f3f6]'
                        : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300'
                    }`}
                  >
                    <p className="font-semibold">{item.label}</p>
                    <p className="mt-0.5 opacity-80">{item.startTime} – {item.endTime}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-red-600 dark:text-rose-400">
                No valid period slots fit within the selected start and end time.
              </p>
            )}
          </div>
        </Card>

        <div className="flex justify-end">
          <Button className="w-full sm:w-auto" type="submit" disabled={saving}>
            {saving ? 'Saving settings...' : 'Save settings'}
          </Button>
        </div>
      </form>
    </div>
  )
}

export default SettingsPage
