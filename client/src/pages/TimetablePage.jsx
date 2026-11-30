import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../services/api'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import EmptyState from '../components/ui/EmptyState'
import Loader from '../components/ui/Loader'
import Modal from '../components/ui/Modal'
import Select from '../components/ui/Select'
import StatCard from '../components/ui/StatCard'
import FacultyAvailabilityTab from '../components/timetable/FacultyAvailabilityTab'
import TimetableVersionsTab from '../components/timetable/TimetableVersionsTab'
import useAuth from '../context/useAuth'
import { formatClassLabel } from '../utils/classDisplay'

const defaultDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

const statusBadgeMap = {
  published: { label: 'Published', color: 'green' },
  draft: { label: 'Draft', color: 'blue' },
  requires_revalidation: { label: 'Requires revalidation', color: 'yellow' },
  none: { label: 'Not generated', color: 'slate' },
}

function getErrorData(error, fallback) {
  return {
    message: error.response?.data?.message || fallback,
    errors: error.response?.data?.errors || [],
    suggestions: error.response?.data?.suggestions || [],
    requiresOverwriteConfirmation: Boolean(error.response?.data?.requiresOverwriteConfirmation),
  }
}

function TimetablePage() {
  const { user } = useAuth()
  const isTeacher = user.role === 'teacher'
  const [searchParams, setSearchParams] = useSearchParams()
  const urlTab = searchParams.get('tab')
  const teacherTab = urlTab === 'availability' ? 'availability' : 'schedule'
  const adminTab = ['generator', 'versions', 'faculty'].includes(urlTab) ? urlTab : 'generator'

  function selectTab(nextTab) {
    setSearchParams({ tab: nextTab }, { replace: true })
  }

  const [departments, setDepartments] = useState([])
  const [classes, setClasses] = useState([])
  const [selectedDepartment, setSelectedDepartment] = useState('')
  const [selectedClassId, setSelectedClassId] = useState('')
  const [generationScope, setGenerationScope] = useState('single')
  const [classData, setClassData] = useState(null)
  const [config, setConfig] = useState(null)
  const [facultyDayTimeline, setFacultyDayTimeline] = useState([])
  const [facultyTimetable, setFacultyTimetable] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [revalidating, setRevalidating] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [feedback, setFeedback] = useState({ errors: [], suggestions: [] })
  const [overwriteDialogOpen, setOverwriteDialogOpen] = useState(false)

  // Manual slot editing state
  const [editingEntry, setEditingEntry] = useState(null)
  const [editForm, setEditForm] = useState({ day: '', period: '1', teacherId: '', roomId: '' })
  const [savingEntry, setSavingEntry] = useState(false)
  const [teachers, setTeachers] = useState([])
  const [selectedDay, setSelectedDay] = useState(() => {
    const todayName = new Date().toLocaleDateString('en-US', { weekday: 'long' })
    return defaultDays.includes(todayName) ? todayName : 'Monday'
  })

  useEffect(() => {
    let active = true

    const request = isTeacher
      ? api.get(`/timetable/faculty/${user.id}`)
          .then((response) => {
            if (!active) return
            setFacultyTimetable(response.data.timetable || [])
            setConfig(response.data.configuration || null)
            setFacultyDayTimeline(response.data.dayTimeline || [])
          })
      : Promise.all([
          api.get('/departments'),
          api.get('/timetable/config'),
          api.get('/users/teachers'),
        ]).then(([departmentsResponse, configResponse, teachersResponse]) => {
          if (!active) return
          const loadedDepts = departmentsResponse.data.departments || []
          setDepartments(loadedDepts)
          setConfig(configResponse.data.configuration || null)
          setTeachers(teachersResponse.data.teachers || [])
          if (loadedDepts.length > 0) {
            setSelectedDepartment(loadedDepts[0]._id)
          }
        })

    request
      .catch((error) => {
        if (!active) return
        toast.error(error.response?.data?.message || 'Unable to load timetable data.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [isTeacher, user.id])

  useEffect(() => {
    if (!selectedDepartment || isTeacher) return undefined

    let active = true
    api.get('/classes', { params: { department: selectedDepartment } })
      .then((response) => {
        if (!active) return
        const loadedClasses = response.data.classes || []
        setClasses(loadedClasses)
        if (loadedClasses[0]) {
          setSelectedClassId(loadedClasses[0]._id)
        } else {
          setSelectedClassId('')
          setClassData(null)
        }
      })
      .catch((error) => {
        if (active) {
          toast.error(error.response?.data?.message || 'Unable to load classes.')
        }
      })

    return () => {
      active = false
    }
  }, [selectedDepartment, isTeacher])

  useEffect(() => {
    if (!selectedClassId || isTeacher) return undefined

    let active = true
    api.get(`/timetable/classes/${selectedClassId}/data`)
      .then((response) => {
        if (active) {
          setClassData(response.data)
          setFeedback({ errors: [], suggestions: [] })
        }
      })
      .catch((error) => {
        if (active) {
          toast.error(error.response?.data?.message || 'Unable to load timetable details.')
        }
      })

    return () => {
      active = false
    }
  }, [selectedClassId, reloadKey, isTeacher])

  const workingDays = useMemo(
    () => (config?.workingDays?.length ? config.workingDays : defaultDays),
    [config],
  )
  const activeAgendaDay = workingDays.includes(selectedDay) ? selectedDay : workingDays[0]

  const timeline = useMemo(() => {
    if (classData?.dayTimeline?.length) return classData.dayTimeline
    const periods = Number(config?.numberOfPeriods || 7)
    return Array.from({ length: periods }, (_, index) => ({
      kind: 'period',
      period: index + 1,
      startTime: '',
      endTime: '',
    }))
  }, [classData, config])

  function chooseDepartment(value) {
    setSelectedDepartment(value)
    setSelectedClassId('')
    setClasses([])
    setClassData(null)
    setFeedback({ errors: [], suggestions: [] })
  }

  function chooseClass(value) {
    setSelectedClassId(value)
    setClassData(null)
    setFeedback({ errors: [], suggestions: [] })
  }

  function buildGenerationPayload(overwritePublished = false) {
    const base = {
      academicSession: classData?.class?.academicYear,
      overwritePublished,
    }
    if (generationScope === 'department' && selectedDepartment) {
      return { ...base, departmentId: selectedDepartment }
    }
    return { ...base, classId: selectedClassId }
  }

  async function handleValidate() {
    if (!selectedClassId && generationScope === 'single') {
      toast.error('Choose a class before validating.')
      return
    }

    setFeedback({ errors: [], suggestions: [] })
    try {
      const response = await api.post('/timetable/validate', buildGenerationPayload())
      if (response.data.valid) {
        toast.success('All prerequisites passed. Ready to generate a clash-free timetable.')
      } else {
        setFeedback({
          errors: response.data.warnings || [],
          suggestions: response.data.suggestions || [],
        })
        toast.error('Validation found scheduling issues.')
      }
    } catch (error) {
      const info = getErrorData(error, 'Unable to validate timetable prerequisites.')
      setFeedback({ errors: info.errors, suggestions: info.suggestions })
      toast.error(info.message)
    }
  }

  async function runGenerate(overwritePublished = false) {
    if (generationScope === 'single' && !selectedClassId) {
      toast.error('Choose a class before generating a timetable.')
      return
    }
    if (generationScope === 'department' && !selectedDepartment) {
      toast.error('Choose a department before generating timetables.')
      return
    }

    setSaving(true)
    setFeedback({ errors: [], suggestions: [] })

    try {
      const response = await api.post('/timetable/generate', buildGenerationPayload(overwritePublished))
      setOverwriteDialogOpen(false)
      setReloadKey((key) => key + 1)
      toast.success(
        generationScope === 'department'
          ? `Generated clash-free timetables across ${response.data.classesScheduled} class(es).`
          : 'Timetable generated as a draft.',
      )
    } catch (error) {
      const info = getErrorData(error, 'Timetable generation failed.')
      if (info.requiresOverwriteConfirmation) {
        setOverwriteDialogOpen(true)
        return
      }
      setFeedback({ errors: info.errors, suggestions: info.suggestions })
      toast.error(info.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleStatusChange(nextStatus) {
    if (!selectedClassId) return
    setPublishing(true)
    setFeedback({ errors: [], suggestions: [] })

    try {
      const response = await api.patch(`/timetable/classes/${selectedClassId}/status`, {
        status: nextStatus,
      })
      toast.success(response.data.message)
      setReloadKey((key) => key + 1)
    } catch (error) {
      const info = getErrorData(error, 'Unable to update timetable status.')
      setFeedback({ errors: info.errors, suggestions: [] })
      toast.error(info.message)
    } finally {
      setPublishing(false)
    }
  }

  function openEditSlot(entry) {
    setEditingEntry(entry)
    setEditForm({
      day: entry.day,
      period: String(entry.period),
      teacherId: entry.teacherId?._id || entry.teacherId || '',
      roomId: entry.roomId?._id || entry.roomId || '',
    })
  }

  async function handleSaveSlot(event) {
    event.preventDefault()
    if (!editingEntry) return
    setSavingEntry(true)

    try {
      await api.put(`/timetable/entries/${editingEntry._id}`, {
        day: editForm.day,
        period: Number(editForm.period),
        teacherId: editForm.teacherId,
        roomId: editForm.roomId,
      })
      toast.success('Timetable slot updated.')
      setEditingEntry(null)
      setReloadKey((key) => key + 1)
    } catch (error) {
      toast.error(error.response?.data?.message || 'Conflict detected while updating slot.')
    } finally {
      setSavingEntry(false)
    }
  }

  async function handleRevalidate() {
    if (!selectedClassId) return
    setRevalidating(true)
    setFeedback({ errors: [], suggestions: [] })
    try {
      const response = await api.post('/timetable/revalidate', {
        classId: selectedClassId,
      })
      toast.success(response.data.message || 'Timetable revalidated cleanly.')
      setReloadKey((key) => key + 1)
    } catch (error) {
      const info = getErrorData(error, 'Revalidation detected scheduling issues.')
      setFeedback({ errors: info.errors, suggestions: [] })
      toast.error(info.message)
    } finally {
      setRevalidating(false)
    }
  }

  if (loading) {
    return <Card><Loader label="Loading timetable configuration..." /></Card>
  }

  if (isTeacher) {
    const entries = facultyTimetable || []
    const uniqueClasses = new Set(entries.map((entry) => entry.classId?._id).filter(Boolean)).size
    const labCount = entries.filter((entry) => entry.isLabBlock || entry.subjectId?.isLab).length

    const facultyByDay = workingDays.map((day) => ({
      day,
      periods: entries
        .filter((entry) => entry.day === day)
        .sort((a, b) => a.period - b.period),
    }))

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">
              Timetable &amp; Availability
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
              View your published weekly schedule, set preferred or unavailable slots, and manage leave requests.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button
              variant={teacherTab === 'schedule' ? 'primary' : 'secondary'}
              onClick={() => selectTab('schedule')}
            >
              My Timetable
            </Button>
            <Button
              variant={teacherTab === 'availability' ? 'primary' : 'secondary'}
              onClick={() => selectTab('availability')}
            >
              Availability &amp; Leaves
            </Button>
            {teacherTab === 'schedule' && entries.length > 0 && (
              <Button variant="secondary" onClick={() => window.print()}>
                Print schedule
              </Button>
            )}
          </div>
        </div>

        {teacherTab === 'availability' ? (
          <FacultyAvailabilityTab user={user} configuration={config} dayTimeline={facultyDayTimeline} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
              <StatCard label="Weekly Periods" value={entries.length} />
              <StatCard label="Assigned Classes" value={uniqueClasses} />
              <div className="col-span-2 sm:col-span-1">
                <StatCard label="Lab Sessions" value={labCount} />
              </div>
            </div>

            {facultyTimetable === null ? (
              <Card>
                <p className="text-sm text-red-700 dark:text-rose-400">
                  Unable to load your timetable. Refresh the page to try again.
                </p>
              </Card>
            ) : entries.length ? (
              <>
                {/* Mobile / small-tablet day-grouped cards */}
                <div className="space-y-4 md:hidden">
                  <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                    {facultyByDay.map(({ day, periods }) => (
                      <button
                        key={day}
                        type="button"
                        onClick={() => setSelectedDay(day)}
                        className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-semibold transition ${
                          activeAgendaDay === day
                            ? 'border-blue-700 bg-blue-700 text-white dark:border-blue-500 dark:bg-blue-600'
                            : 'border-slate-200 bg-white text-slate-600 dark:border-[#2b2e36] dark:bg-[#15171c] dark:text-[#b5bcc9]'
                        }`}
                      >
                        {day.slice(0, 3)} ({periods.length})
                      </button>
                    ))}
                  </div>
                  <Card className="space-y-3">
                    <h2 className="text-base font-bold text-slate-900 dark:text-[#f1f3f6]">
                      {activeAgendaDay} Schedule
                    </h2>
                    {(() => {
                      const daySlots = facultyByDay.find((item) => item.day === activeAgendaDay)?.periods || []
                      return daySlots.length > 0 ? (
                        <div className="space-y-2.5">
                          {daySlots.map((entry) => {
                            const isLab = Boolean(entry.isLabBlock || entry.subjectId?.isLab)
                            return (
                              <div
                                key={entry._id}
                                className={`rounded-xl border p-3.5 ${
                                  isLab
                                    ? 'border-amber-200 bg-amber-50/70 dark:border-amber-500/35 dark:bg-amber-500/10'
                                    : 'border-slate-200 bg-slate-50/70 dark:border-[#242730] dark:bg-[#101216]'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                                    Period {entry.period} · {entry.startTime} – {entry.endTime}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    {entry.subjectId?.code && <Badge color="blue">{entry.subjectId.code}</Badge>}
                                    {isLab && <Badge color="yellow">Lab</Badge>}
                                  </div>
                                </div>
                                <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                                  {entry.subjectId?.name || '—'}
                                </p>
                                <p className="mt-1 text-xs text-slate-600 dark:text-[#b5bcc9]">
                                  {entry.classId ? formatClassLabel(entry.classId) : '—'}
                                  {entry.classId?.department?.code ? ` (${entry.classId.department.code})` : ''}
                                  {' · '}
                                  {entry.roomId?.name || 'Room TBA'}
                                </p>
                              </div>
                            )
                          })}
                        </div>
                      ) : (
                        <p className="py-4 text-center text-sm text-slate-500 dark:text-[#8a919e]">
                          No classes scheduled on {activeAgendaDay}.
                        </p>
                      )
                    })()}
                  </Card>
                </div>

                {/* Tablet / Laptop / Desktop table */}
                <Card className="hidden overflow-x-auto md:block">
                  <table className="min-w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-500 dark:border-[#242730] dark:text-[#8a919e]">
                        <th className="px-3 py-3">Day</th>
                        <th className="px-3 py-3">Period</th>
                        <th className="px-3 py-3">Time</th>
                        <th className="px-3 py-3">Class &amp; Dept</th>
                        <th className="px-3 py-3">Subject</th>
                        <th className="px-3 py-3">Room</th>
                      </tr>
                    </thead>
                    <tbody>
                      {facultyByDay.flatMap(({ day, periods }) =>
                        periods.map((entry) => {
                          const isLab = Boolean(entry.isLabBlock || entry.subjectId?.isLab)
                          return (
                            <tr className="border-b border-slate-100 last:border-0 dark:border-[#1e2128]" key={entry._id}>
                              <td className="px-3 py-3 font-semibold text-slate-800 dark:text-[#f1f3f6]">{day}</td>
                              <td className="px-3 py-3 dark:text-[#d1d6e0]">Period {entry.period}</td>
                              <td className="px-3 py-3 whitespace-nowrap dark:text-[#d1d6e0]">
                                {entry.startTime} – {entry.endTime}
                              </td>
                              <td className="px-3 py-3 dark:text-[#d1d6e0]">
                                {entry.classId ? formatClassLabel(entry.classId) : '—'}
                                {entry.classId?.department?.code ? ` (${entry.classId.department.code})` : ''}
                              </td>
                              <td className="px-3 py-3 dark:text-[#d1d6e0]">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium">{entry.subjectId?.name || '—'}</span>
                                  {entry.subjectId?.code && <Badge color="blue">{entry.subjectId.code}</Badge>}
                                  {isLab && <Badge color="yellow">Lab</Badge>}
                                </div>
                              </td>
                              <td className="px-3 py-3 dark:text-[#d1d6e0]">{entry.roomId?.name || '—'}</td>
                            </tr>
                          )
                        }),
                      )}
                    </tbody>
                  </table>
                </Card>
              </>
            ) : (
              <EmptyState
                title="No published timetable periods yet"
                message="Your assigned periods will appear here once the administrator publishes class timetables."
              />
            )}
          </>
        )}
      </div>
    )
  }

  const timetableStatus = classData?.timetableStatus || 'none'
  const statusBadge = statusBadgeMap[timetableStatus] || statusBadgeMap.none
  const existingEntries = classData?.existingTimetable || []
  const periodTemplates = timeline.filter((item) => item.kind === 'period')

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">
            Timetable Management &amp; Generator
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
            Generate conflict-free schedules, manage faculty availability &amp; leaves, and compare or restore versions.
          </p>
        </div>
        {adminTab === 'generator' && (
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button variant="secondary" onClick={handleValidate} disabled={!selectedDepartment || saving}>
              Validate
            </Button>
            <Button onClick={() => runGenerate(false)} disabled={saving || (generationScope === 'single' && !selectedClassId)}>
              {saving ? 'Generating...' : 'Generate Timetable'}
            </Button>
            {existingEntries.length > 0 && (
              timetableStatus === 'published' ? (
                <Button variant="secondary" onClick={() => handleStatusChange('draft')} disabled={publishing}>
                  {publishing ? 'Updating...' : 'Unpublish'}
                </Button>
              ) : (
                <Button onClick={() => handleStatusChange('published')} disabled={publishing}>
                  {publishing ? 'Publishing...' : 'Publish'}
                </Button>
              )
            )}
            {existingEntries.length > 0 && (
              <Button variant="secondary" onClick={() => window.print()}>
                Print
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-slate-200 pb-3 print:hidden dark:border-[#242730]">
        <Button
          className="shrink-0"
          variant={adminTab === 'generator' ? 'primary' : 'secondary'}
          onClick={() => selectTab('generator')}
        >
          Generator &amp; Schedule
        </Button>
        <Button
          className="shrink-0"
          variant={adminTab === 'versions' ? 'primary' : 'secondary'}
          onClick={() => selectTab('versions')}
        >
          Version History &amp; Diff
        </Button>
        <Button
          className="shrink-0"
          variant={adminTab === 'faculty' ? 'primary' : 'secondary'}
          onClick={() => selectTab('faculty')}
        >
          Faculty Availability &amp; Leaves
        </Button>
      </div>

      {adminTab === 'faculty' ? (
        <FacultyAvailabilityTab user={user} configuration={config} dayTimeline={timeline} departments={departments} />
      ) : (
        <>
          <Card className={`grid gap-4 print:hidden ${adminTab === 'generator' ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
            <Select
              id="tt-dept"
              label="Department"
              value={selectedDepartment}
              onChange={(event) => chooseDepartment(event.target.value)}
              options={[
                { value: '', label: 'Select department' },
                ...departments.map((department) => ({ value: department._id, label: department.name })),
              ]}
            />

            <Select
              id="tt-class"
              label="Class / Section"
              value={selectedClassId}
              onChange={(event) => chooseClass(event.target.value)}
              disabled={!classes.length}
              options={[
                { value: '', label: classes.length ? 'Select class' : 'No classes in department' },
                ...classes.map((schoolClass) => ({
                  value: schoolClass._id,
                  label: formatClassLabel(schoolClass),
                })),
              ]}
            />

            {adminTab === 'generator' && (
              <Select
                id="tt-scope"
                label="Generation scope"
                value={generationScope}
                onChange={(event) => setGenerationScope(event.target.value)}
                options={[
                  { value: 'single', label: 'Selected class / section only' },
                  { value: 'department', label: 'All classes & sections in department' },
                ]}
              />
            )}
          </Card>

          {adminTab === 'versions' && (
            <TimetableVersionsTab
              key={selectedClassId}
              classId={selectedClassId}
              classLabel={classData?.class ? formatClassLabel(classData.class) : 'Selected class'}
              onRestored={() => setReloadKey((key) => key + 1)}
            />
          )}

          {adminTab === 'generator' && (
            <>
              {feedback.errors.length > 0 && (
                <Card className="border-red-200 bg-red-50/70 dark:border-rose-500/30 dark:bg-rose-950/20">
                  <h2 className="text-sm font-bold text-red-800 dark:text-rose-300">
                    Scheduling conflicts / prerequisites not met
                  </h2>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-red-700 dark:text-rose-200">
                    {feedback.errors.map((err) => (
                      <li key={err}>{err}</li>
                    ))}
                  </ul>
                  {feedback.suggestions.length > 0 && (
                    <div className="mt-3 border-t border-red-200/70 pt-2 dark:border-rose-500/20">
                      <p className="text-xs font-semibold uppercase tracking-wide text-red-800 dark:text-rose-300">
                        Suggested fixes
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-red-700 dark:text-rose-200">
                        {feedback.suggestions.map((tip) => (
                          <li key={tip}>{tip}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Card>
              )}

              {classData && (
                <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                  <Card className="p-3.5 sm:p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 sm:text-xs dark:text-[#8a919e]">Status</p>
                    <div className="mt-2 flex items-center gap-2">
                      <Badge color={statusBadge.color}>{statusBadge.label}</Badge>
                    </div>
                    <p className="mt-2 truncate text-xs text-slate-500 dark:text-[#8a919e]">
                      {formatClassLabel(classData.class)}
                    </p>
                  </Card>
                  <Card className="p-3.5 sm:p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 sm:text-xs dark:text-[#8a919e]">Enrolled Students</p>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                      {classData.summary?.enrolledStudents || 0}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
                      Active students in section
                    </p>
                  </Card>
                  <Card className="p-3.5 sm:p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 sm:text-xs dark:text-[#8a919e]">Subjects</p>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                      {classData.summary?.subjects || 0}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
                      Configured for this class
                    </p>
                  </Card>
                  <Card className="p-3.5 sm:p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 sm:text-xs dark:text-[#8a919e]">Available Rooms</p>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                      {classData.summary?.rooms || 0}
                    </p>
                    {classData.summary?.rooms === 0 ? (
                      <Link
                        className="mt-1 inline-block text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                        to={`/dashboard/superadmin/departments/${selectedDepartment}`}
                      >
                        Add rooms in Department →
                      </Link>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">Own &amp; shared rooms</p>
                    )}
                  </Card>
                </div>
              )}

              {classData && classData.requiresRevalidation && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  <p>
                    Settings, room availability, or teacher availability changed after this schedule was generated. Validate and republish, or regenerate.
                  </p>
                  <Button
                    variant="secondary"
                    className="shrink-0"
                    onClick={handleRevalidate}
                    disabled={revalidating}
                  >
                    {revalidating ? 'Revalidating...' : 'Revalidate Schedule'}
                  </Button>
                </div>
              )}

              {classData && (
                <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Weekly Timetable</h2>
              <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                Click any scheduled lecture cell to manually adjust day, period, room, or teacher.
              </p>
            </div>
            <Badge color="green">{existingEntries.length} scheduled periods</Badge>
          </div>

          {existingEntries.length > 0 ? (
            <>
              {/* Mobile day-by-day interactive agenda (< md) */}
              <div className="space-y-3 md:hidden">
                <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                  {workingDays.map((day) => (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setSelectedDay(day)}
                      className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-semibold transition ${
                        activeAgendaDay === day
                          ? 'border-blue-700 bg-blue-700 text-white dark:border-blue-500 dark:bg-blue-600'
                          : 'border-slate-200 bg-white text-slate-600 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#b5bcc9]'
                      }`}
                    >
                      {day.slice(0, 3)}
                    </button>
                  ))}
                </div>
                <div className="space-y-2.5">
                  {timeline.map((slot) => {
                    if (slot.kind !== 'period') {
                      return (
                        <div
                          key={`${activeAgendaDay}-${slot.name}-${slot.startTime}`}
                          className="flex items-center justify-between rounded-xl border border-amber-200/70 bg-amber-50/70 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300"
                        >
                          <span>{slot.name}</span>
                          {slot.startTime && <span>{slot.startTime} – {slot.endTime}</span>}
                        </div>
                      )
                    }
                    const entry = existingEntries.find(
                      (item) => item.day === activeAgendaDay && item.period === slot.period,
                    )
                    const isLab = Boolean(entry?.isLabBlock || entry?.subjectId?.isLab)
                    return entry ? (
                      <button
                        key={`${activeAgendaDay}-p${slot.period}`}
                        type="button"
                        onClick={() => openEditSlot(entry)}
                        className={`w-full rounded-xl border p-3.5 text-left transition ${
                          isLab
                            ? 'border-amber-200 bg-amber-50 text-slate-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-[#f1f3f6]'
                            : 'border-blue-100 bg-blue-50 text-slate-800 dark:border-[#2b3548] dark:bg-[#131720] dark:text-[#f1f3f6]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                            Period {slot.period} {slot.startTime ? `· ${slot.startTime}–${slot.endTime}` : ''}
                          </span>
                          {isLab && (
                            <span className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-500/30 dark:text-amber-200">
                              LAB
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                          {entry.subjectId?.name || 'Subject'}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-[#b5bcc9]">
                          {entry.teacherId?.name || 'Teacher'} · {entry.roomId?.name || 'Room'}
                        </p>
                      </button>
                    ) : (
                      <div
                        key={`${activeAgendaDay}-p${slot.period}`}
                        className="flex items-center justify-between rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-400 dark:border-[#242730] dark:bg-[#101216] dark:text-[#68707f]"
                      >
                        <span>Period {slot.period} {slot.startTime ? `· ${slot.startTime}–${slot.endTime}` : ''}</span>
                        <span>Free</span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Tablet / Laptop / Desktop weekly matrix (md+) */}
              <div className="content-scroll hidden overflow-x-auto md:block">
                <table className="min-w-full border-separate border-spacing-1 xl:border-spacing-1.5 text-left text-xs">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-10 bg-white pb-2 pr-3 text-xs font-bold uppercase tracking-wider text-slate-500 dark:bg-[#15171c] dark:text-[#8a919e]">
                        Day
                      </th>
                      {timeline.map((item) => (
                        <th
                          key={`${item.kind}-${item.period || item.name}-${item.startTime}`}
                          className="min-w-[6rem] pb-2 pr-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 xl:min-w-[6.75rem] 2xl:min-w-32 dark:text-[#8a919e]"
                        >
                          <div>{item.kind === 'period' ? `Period ${item.period}` : item.name}</div>
                          {item.startTime && (
                            <div className="mt-0.5 text-[10px] font-medium normal-case text-slate-400 dark:text-[#68707f]">
                              {item.startTime} – {item.endTime}
                            </div>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {workingDays.map((day) => {
                      const dayEntries = existingEntries.filter((entry) => entry.day === day)
                      return (
                        <tr key={day} className="align-top">
                          <td className="sticky left-0 z-10 bg-white py-2 pr-3 font-semibold text-slate-800 dark:bg-[#15171c] dark:text-[#f1f3f6]">
                            {day}
                          </td>
                          {timeline.map((slot) => {
                            if (slot.kind !== 'period') {
                              return (
                                <td key={`${day}-${slot.name}-${slot.startTime}`} className="pr-1.5">
                                  <div className="flex h-full min-h-16 items-center justify-center rounded-xl border border-amber-200/70 bg-amber-50/70 p-2 text-center text-[11px] font-medium text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
                                    {slot.name}
                                  </div>
                                </td>
                              )
                            }

                            const entry = dayEntries.find((item) => item.period === slot.period)
                            const isLab = Boolean(entry?.isLabBlock || entry?.subjectId?.isLab)

                            return (
                              <td key={`${day}-p${slot.period}`} className="pr-1.5">
                                {entry ? (
                                  <button
                                    type="button"
                                    onClick={() => openEditSlot(entry)}
                                    className={`w-full rounded-xl border p-2 text-left transition hover:shadow-sm xl:p-2.5 ${
                                      isLab
                                        ? 'border-amber-200 bg-amber-50 text-slate-800 hover:border-amber-400 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-[#f1f3f6]'
                                        : 'border-blue-100 bg-blue-50 text-slate-800 hover:border-blue-400 dark:border-[#2b3548] dark:bg-[#131720] dark:text-[#f1f3f6]'
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-1">
                                      <p className="font-semibold text-slate-900 dark:text-white">
                                        {entry.subjectId?.name || 'Subject'}
                                      </p>
                                      {isLab && (
                                        <span className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-500/30 dark:text-amber-200">
                                          LAB
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-1 text-slate-600 dark:text-[#b5bcc9]">
                                      {entry.teacherId?.name || 'Teacher'}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8a919e]">
                                      {entry.roomId?.name || 'Room'}
                                    </p>
                                  </button>
                                ) : (
                                  <div className="flex min-h-16 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-400 dark:border-[#242730] dark:bg-[#101216] dark:text-[#68707f]">
                                    Free
                                  </div>
                                )}
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <EmptyState
              title="No timetable generated yet"
              message="Configure subjects and department rooms, then click Validate or Generate Timetable."
            />
          )}
        </Card>
      )}

      <Modal
        isOpen={Boolean(editingEntry)}
        onClose={() => !savingEntry && setEditingEntry(null)}
        title={`Edit slot · ${editingEntry?.subjectId?.name || ''}`}
      >
        <form className="space-y-4" onSubmit={handleSaveSlot}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              id="edit-slot-day"
              label="Day"
              value={editForm.day}
              onChange={(event) => setEditForm((cur) => ({ ...cur, day: event.target.value }))}
              options={workingDays.map((day) => ({ value: day, label: day }))}
            />
            <Select
              id="edit-slot-period"
              label="Period"
              value={editForm.period}
              onChange={(event) => setEditForm((cur) => ({ ...cur, period: event.target.value }))}
              options={periodTemplates.map((slot) => ({
                value: String(slot.period),
                label: `Period ${slot.period} (${slot.startTime}–${slot.endTime})`,
              }))}
            />
          </div>
          <Select
            id="edit-slot-teacher"
            label="Teacher"
            value={editForm.teacherId}
            onChange={(event) => setEditForm((cur) => ({ ...cur, teacherId: event.target.value }))}
            options={teachers.map((teacher) => ({
              value: teacher._id,
              label: `${teacher.name} (${teacher.email})`,
            }))}
          />
          <Select
            id="edit-slot-room"
            label="Room"
            value={editForm.roomId}
            onChange={(event) => setEditForm((cur) => ({ ...cur, roomId: event.target.value }))}
            options={(classData?.rooms || []).map((room) => ({
              value: room._id,
              label: `${room.name} (${room.type}, Cap ${room.capacity})`,
            }))}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setEditingEntry(null)} disabled={savingEntry}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingEntry}>
              {savingEntry ? 'Validating...' : 'Save slot'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={overwriteDialogOpen}
        onClose={() => !saving && setOverwriteDialogOpen(false)}
        onConfirm={() => runGenerate(true)}
        title="Overwrite published timetable?"
        message="One or more selected classes already have a published timetable. Regenerating will replace it with a new draft that must be published again."
        confirmLabel="Yes, overwrite & regenerate"
        busy={saving}
      />
            </>
          )}
        </>
      )}
    </div>
  )
}

export default TimetablePage
