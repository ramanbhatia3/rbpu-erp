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
  minSemesterLectures: 45,
  defaultTheoryWeeklyLectures: 4,
  defaultLabWeeklyLectures: 2,
}

const defaultTimetableConfig = {
  startTime: '09:00',
  endTime: '16:30',
  lectureDuration: 50,
  slotGapMinutes: 1,
  numberOfPeriods: 8,
  minDailyPeriodsPerClass: 4,
  maxDailyPeriodsPerClass: 9,
  maxDailyPeriodsPerTeacher: 6,
  workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  breakName: 'Break',
  breakStart: '12:21',
  breakEnd: '13:10',
  autoFillLibraryGaps: true,
  customRules: '',
}

const allWeekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const durationPresets = [30, 40, 45, 50, 60]

const theoryMarksFormula = [
  { name: 'MST average', detail: 'Average of MST 1 and MST 2; rounded up', maxMarks: 24 },
  { name: 'Assignment average', detail: 'Average of 3 assignments; rounded up', maxMarks: 10 },
  { name: 'Attendance', detail: 'Attendance score; rounded up', maxMarks: 6 },
  { name: 'Final exam', detail: 'External exam score; rounded up', maxMarks: 60 },
]

const labMarksFormula = [
  { name: 'Practical', detail: 'Continuous practical assessment', maxMarks: 10 },
  { name: 'Viva 1', detail: 'Internal viva assessment 1', maxMarks: 10 },
  { name: 'Viva 2', detail: 'Internal viva assessment 2', maxMarks: 10 },
  { name: 'Final exam', detail: 'External practical exam score', maxMarks: 20 },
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

// Compute live preview of lectures and single break timings matching backend scheduler.
function computeDynamicTimeline(config) {
  const startMinutes = timeToMinutes(config.startTime)
  const endMinutes = timeToMinutes(config.endTime)
  const duration = Math.max(15, Number(config.lectureDuration || 50))
  const totalPeriods = Math.max(1, Number(config.numberOfPeriods || 8))
  const slotGap = Math.max(0, Number(config.slotGapMinutes ?? 1))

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

  intervals.sort((a, b) => a.startMinutes - b.startMinutes)

  const periods = []
  let nominalCursor = startMinutes

  for (let period = 1; period <= totalPeriods; period += 1) {
    let shifted = true
    let displayStart = nominalCursor === startMinutes ? nominalCursor : nominalCursor + slotGap
    let slotEnd = nominalCursor + duration

    while (shifted) {
      shifted = false
      displayStart = nominalCursor === startMinutes ? nominalCursor : nominalCursor + slotGap
      slotEnd = nominalCursor + duration
      for (const interval of intervals) {
        const overlaps = displayStart < interval.endMinutes && slotEnd > interval.startMinutes
        if (overlaps) {
          nominalCursor = Math.max(nominalCursor, interval.endMinutes)
          shifted = true
        }
      }
    }

    if (slotEnd > endMinutes) break

    periods.push({
      kind: 'period',
      period,
      label: `Lecture ${period}`,
      startTime: minutesToTime(displayStart),
      endTime: minutesToTime(slotEnd),
      startMinutes: displayStart,
      endMinutes: slotEnd,
    })
    nominalCursor = slotEnd
  }

  const visibleBreaks = intervals.filter(
    (item) => item.startMinutes >= startMinutes && item.endMinutes <= endMinutes,
  )

  return [...periods, ...visibleBreaks].sort((a, b) => a.startMinutes - b.startMinutes)
}

function mapServerTimetableConfig(config) {
  if (!config) return defaultTimetableConfig
  const firstBreak = Array.isArray(config.breaks) && config.breaks[0] ? config.breaks[0] : null
  const legacyLunch = !firstBreak && config.lunch?.startTime ? config.lunch : null
  const activeBreak = firstBreak || (legacyLunch ? { name: 'Break', ...legacyLunch } : null)
  return {
    startTime: config.startTime || '09:00',
    endTime: config.endTime || '16:30',
    lectureDuration: config.lectureDuration || 50,
    slotGapMinutes: config.slotGapMinutes ?? 1,
    numberOfPeriods: config.numberOfPeriods || 8,
    minDailyPeriodsPerClass: config.minDailyPeriodsPerClass ?? 4,
    maxDailyPeriodsPerClass: config.maxDailyPeriodsPerClass ?? 9,
    maxDailyPeriodsPerTeacher: config.maxDailyPeriodsPerTeacher || 6,
    workingDays: Array.isArray(config.workingDays) && config.workingDays.length > 0
      ? config.workingDays
      : defaultTimetableConfig.workingDays,
    breakName: activeBreak?.name || 'Break',
    breakStart: activeBreak?.startTime || '12:21',
    breakEnd: activeBreak?.endTime || '13:10',
    autoFillLibraryGaps: config.autoFillLibraryGaps !== false,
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
        setSettings({
          ...defaultSettings,
          ...settingsResponse.data.settings,
        })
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

  function applyStandardBellPreset() {
    setTimetableConfig((current) => ({
      ...defaultTimetableConfig,
      workingDays: current.workingDays,
      maxDailyPeriodsPerTeacher: current.maxDailyPeriodsPerTeacher,
      customRules: current.customRules,
    }))
    toast.success('Loaded 9:00 AM – 4:30 PM (8 lectures + 50m break) preset. Click Save to apply.')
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

    const minClassDaily = Number(timetableConfig.minDailyPeriodsPerClass)
    const maxClassDaily = Number(timetableConfig.maxDailyPeriodsPerClass)
    if (maxClassDaily < minClassDaily) {
      toast.error('Max daily lectures per class must be greater than or equal to min daily lectures.')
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
        minSemesterLectures: Number(settings.minSemesterLectures) || 45,
        defaultTheoryWeeklyLectures: Math.max(4, Number(settings.defaultTheoryWeeklyLectures) || 4),
        defaultLabWeeklyLectures: Math.max(2, Number(settings.defaultLabWeeklyLectures) || 2),
      }
      const breaksPayload = timetableConfig.breakStart && timetableConfig.breakEnd
        ? [{
            name: timetableConfig.breakName.trim() || 'Break',
            startTime: timetableConfig.breakStart,
            endTime: timetableConfig.breakEnd,
          }]
        : []

      const timetablePayload = {
        startTime: timetableConfig.startTime,
        endTime: timetableConfig.endTime,
        lectureDuration: duration,
        slotGapMinutes: Number(timetableConfig.slotGapMinutes ?? 1),
        numberOfPeriods: Number(timetableConfig.numberOfPeriods),
        minDailyPeriodsPerClass: minClassDaily,
        maxDailyPeriodsPerClass: maxClassDaily,
        maxDailyPeriodsPerTeacher: Number(timetableConfig.maxDailyPeriodsPerTeacher),
        workingDays: timetableConfig.workingDays,
        breaks: breaksPayload,
        lunch: { startTime: '', endTime: '' },
        autoFillLibraryGaps: timetableConfig.autoFillLibraryGaps !== false,
        customRules: timetableConfig.customRules.trim(),
      }

      const [settingsResponse, configResponse] = await Promise.all([
        api.put('/settings', settingsPayload),
        api.put('/timetable/config', timetablePayload),
      ])

      setSettings({
        ...defaultSettings,
        ...settingsResponse.data.settings,
      })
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
          Configure academic settings, syllabus lecture defaults, daily schedule slots, and theory/lab marking formulas.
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
                  Calculated automatically for the August–July academic cycle (Odd: 1 Aug–10 Jan · Even: 11 Jan–31 Jul).
                </p>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4 dark:border-[#242730]">
              <p className="mb-3 text-sm font-semibold text-slate-800 dark:text-[#f1f3f6]">
                Syllabus &amp; lecture count defaults
              </p>
              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  id="min-sem-lectures"
                  name="minSemesterLectures"
                  label="Min semester lectures"
                  type="number"
                  min="1"
                  max="500"
                  value={settings.minSemesterLectures ?? 45}
                  onChange={updateField}
                  required
                />
                <Input
                  id="default-theory-weekly"
                  name="defaultTheoryWeeklyLectures"
                  label="Theory weekly min/default"
                  type="number"
                  min="4"
                  max="12"
                  value={settings.defaultTheoryWeeklyLectures ?? 4}
                  onChange={updateField}
                  required
                />
                <Input
                  id="default-lab-weekly"
                  name="defaultLabWeeklyLectures"
                  label="Practical / Lab weekly min/default"
                  type="number"
                  min="2"
                  max="12"
                  value={settings.defaultLabWeeklyLectures ?? 2}
                  onChange={updateField}
                  required
                />
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-[#8a919e]">
                Sets the minimum lectures required across a whole semester and default weekly lectures when adding Theory (min 4) or Practical / Lab (min 2) subjects.
              </p>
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
                Standard evaluation weights for Theory (100 marks) and Lab / Practical (50 marks) subjects.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                  Theory Subjects
                </p>
                <Badge color="blue">100 marks</Badge>
              </div>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5 dark:divide-[#242730] dark:border-[#242730]">
                {theoryMarksFormula.map((item) => (
                  <div className="flex items-center justify-between gap-4 py-2.5" key={item.name}>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 dark:text-[#f1f3f6]">{item.name}</p>
                      <p className="text-xs text-slate-500 dark:text-[#8a919e]">{item.detail}</p>
                    </div>
                    <p className="whitespace-nowrap text-sm font-semibold text-slate-900 dark:text-[#f1f3f6]">
                      {item.maxMarks} marks
                    </p>
                  </div>
                ))}
                <div className="flex items-center justify-between py-2.5 text-sm font-bold text-slate-900 dark:text-[#f1f3f6]">
                  <p>Theory Total</p>
                  <p>100 marks</p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Labs &amp; Practicals
                </p>
                <Badge color="green">50 marks</Badge>
              </div>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3.5 dark:divide-[#242730] dark:border-[#242730]">
                {labMarksFormula.map((item) => (
                  <div className="flex items-center justify-between gap-4 py-2.5" key={item.name}>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 dark:text-[#f1f3f6]">{item.name}</p>
                      <p className="text-xs text-slate-500 dark:text-[#8a919e]">{item.detail}</p>
                    </div>
                    <p className="whitespace-nowrap text-sm font-semibold text-slate-900 dark:text-[#f1f3f6]">
                      {item.maxMarks} marks
                    </p>
                  </div>
                ))}
                <div className="flex items-center justify-between py-2.5 text-sm font-bold text-slate-900 dark:text-[#f1f3f6]">
                  <p>Lab Total</p>
                  <p>50 marks</p>
                </div>
              </div>
            </div>
          </Card>
        </div>

        <Card className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">Academic timetable settings</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
                50-minute lectures, one single 50-minute break (no separate lunch), and class daily lecture limits (4 min – 9 max, not daily peak).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" className="px-3 py-1.5 text-xs" onClick={applyStandardBellPreset}>
                Apply 9:00–4:30 Preset
              </Button>
              {affectedTimetablesCount > 0 && (
                <Badge color="amber">
                  {affectedTimetablesCount} active timetable{affectedTimetablesCount === 1 ? '' : 's'}
                </Badge>
              )}
            </div>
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

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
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
              label="Lecture slots / day"
              type="number"
              min="1"
              max="12"
              value={timetableConfig.numberOfPeriods}
              onChange={updateTimetableField}
              required
            />
            <Input
              id="tt-min-class-daily"
              name="minDailyPeriodsPerClass"
              label="Min lectures / day (class)"
              type="number"
              min="1"
              max="12"
              value={timetableConfig.minDailyPeriodsPerClass}
              onChange={updateTimetableField}
              required
            />
            <Input
              id="tt-max-class-daily"
              name="maxDailyPeriodsPerClass"
              label="Max lectures / day (class)"
              type="number"
              min="1"
              max="12"
              value={timetableConfig.maxDailyPeriodsPerClass}
              onChange={updateTimetableField}
              required
            />
            <Input
              id="tt-max-teacher-daily"
              name="maxDailyPeriodsPerTeacher"
              label="Max daily / teacher"
              type="number"
              min="1"
              max="12"
              value={timetableConfig.maxDailyPeriodsPerTeacher}
              onChange={updateTimetableField}
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2 sm:col-span-2">
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-3">
                <div className="w-full sm:w-40">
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
                <div className="w-full sm:w-36">
                  <Input
                    id="tt-slot-gap"
                    name="slotGapMinutes"
                    label="Transition offset (m)"
                    type="number"
                    min="0"
                    max="10"
                    value={timetableConfig.slotGapMinutes}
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

            <Input
              id="tt-break-start"
              name="breakStart"
              label="Single break start"
              type="time"
              value={timetableConfig.breakStart}
              onChange={updateTimetableField}
            />
            <Input
              id="tt-break-end"
              name="breakEnd"
              label="Single break end"
              type="time"
              value={timetableConfig.breakEnd}
              onChange={updateTimetableField}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              id="tt-break-name"
              name="breakName"
              label="Break label (one combined break)"
              value={timetableConfig.breakName}
              onChange={updateTimetableField}
              placeholder="Break"
            />
            <Input
              id="tt-custom-rules"
              name="customRules"
              label="Custom scheduling notes (optional)"
              maxLength={500}
              value={timetableConfig.customRules}
              onChange={updateTimetableField}
              placeholder="e.g. Balance 4 to 8 lectures per day across the week"
            />
          </div>

          <label
            htmlFor="tt-auto-fill-library"
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm transition hover:border-blue-300 dark:border-[#242730] dark:bg-[#101216] dark:hover:border-blue-500/40"
          >
            <input
              id="tt-auto-fill-library"
              name="autoFillLibraryGaps"
              type="checkbox"
              checked={timetableConfig.autoFillLibraryGaps !== false}
              onChange={(event) =>
                setTimetableConfig((current) => ({
                  ...current,
                  autoFillLibraryGaps: event.target.checked,
                }))
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-[#363b47] dark:bg-[#15171c]"
            />
            <div>
              <span className="font-semibold text-slate-800 dark:text-[#f1f3f6]">
                Automatically fill internal mid-day gaps with Library
              </span>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
                Follows the RBPU timetable format: keeps Lecture 1 through the day&apos;s final class contiguous by filling empty mid-day gaps with LIBRARY while leaving light-day trailing afternoon hours open.
              </p>
            </div>
          </label>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#242730] dark:bg-[#101216]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-800 dark:text-[#f1f3f6]">
                Daily lecture &amp; break schedule preview
              </p>
              <Badge color={previewPeriodCount === Number(timetableConfig.numberOfPeriods) ? 'green' : 'amber'}>
                {previewPeriodCount} of {timetableConfig.numberOfPeriods} lectures fit in operating hours
              </Badge>
            </div>
            {previewTimeline.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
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
                No valid lecture slots fit within the selected start and end time.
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
