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
import useSocketEvent from '../hooks/useSocketEvent'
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
    notices: error.response?.data?.notices || [],
    suggestions: error.response?.data?.suggestions || [],
    requiresOverwriteConfirmation: Boolean(error.response?.data?.requiresOverwriteConfirmation),
  }
}

function FacultyScheduleSection({ facultyTimetable, workingDays, activeAgendaDay, setSelectedDay }) {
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
                              Lecture {entry.period} · {entry.startTime} – {entry.endTime}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {entry.subjectId?.code && <Badge color="blue">{entry.subjectId.code}</Badge>}
                              {isLab && <Badge color="yellow">Lab</Badge>}
                            </div>
                          </div>
                          <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                            {entry.subjectId?.name ? `${entry.subjectId.name}${isLab ? '' : ' [L]'}` : '—'}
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
                        <td className="px-3 py-3 dark:text-[#d1d6e0]">Lecture {entry.period}</td>
                        <td className="px-3 py-3 whitespace-nowrap dark:text-[#d1d6e0]">
                          {entry.startTime} – {entry.endTime}
                        </td>
                        <td className="px-3 py-3 dark:text-[#d1d6e0]">
                          {entry.classId ? formatClassLabel(entry.classId) : '—'}
                          {entry.classId?.department?.code ? ` (${entry.classId.department.code})` : ''}
                        </td>
                        <td className="px-3 py-3 dark:text-[#d1d6e0]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">
                              {entry.subjectId?.name ? `${entry.subjectId.name}${isLab ? '' : ' [L]'}` : '—'}
                            </span>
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
  )
}

function TimetablePage() {
  const { user } = useAuth()
  const isTeacher = user.role === 'teacher'
  const isHod = user.role === 'hod'
  const isAdmin = user.role === 'superadmin'
  const [searchParams, setSearchParams] = useSearchParams()
  const urlTab = searchParams.get('tab')
  const urlClassId = searchParams.get('class') || ''
  const teacherTab = urlTab === 'availability' ? 'availability' : 'schedule'
  const hodTab = ['dept', 'versions', 'my-schedule', 'availability'].includes(urlTab) ? urlTab : 'dept'
  const adminTab = ['generator', 'versions', 'faculty'].includes(urlTab) ? urlTab : 'generator'
  const activeTab = isHod ? hodTab : adminTab

  function selectTab(nextTab) {
    setSearchParams({ tab: nextTab }, { replace: true })
  }

  const [departments, setDepartments] = useState([])
  const [classes, setClasses] = useState([])
  const [selectedDepartment, setSelectedDepartment] = useState('')
  const [selectedClassId, setSelectedClassId] = useState(() => urlClassId)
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
  const [facultyReloadKey, setFacultyReloadKey] = useState(0)
  const [feedback, setFeedback] = useState({ errors: [], notices: [], suggestions: [] })
  const [overwriteDialogOpen, setOverwriteDialogOpen] = useState(false)

  // Manual slot editing state
  const [editingEntry, setEditingEntry] = useState(null)
  const [editForm, setEditForm] = useState({
    entryType: 'lecture',
    subjectId: '',
    day: '',
    period: '1',
    teacherId: '',
    roomId: '',
  })
  const [savingEntry, setSavingEntry] = useState(false)
  const [teachers, setTeachers] = useState([])
  const [selectedDay, setSelectedDay] = useState(() => {
    const todayName = new Date().toLocaleDateString('en-US', { weekday: 'long' })
    return defaultDays.includes(todayName) ? todayName : 'Monday'
  })

  useEffect(() => {
    if (!isTeacher && !isHod) return undefined
    let active = true

    api.get(`/timetable/faculty/${user.id}`)
      .then((response) => {
        if (!active) return
        setFacultyTimetable(response.data.timetable || [])
        setConfig(response.data.configuration || null)
        setFacultyDayTimeline(response.data.dayTimeline || [])
      })
      .catch((error) => {
        if (!active) return
        toast.error(error.response?.data?.message || 'Unable to load timetable data.')
      })
      .finally(() => {
        if (active && isTeacher) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [isTeacher, isHod, user.id, facultyReloadKey])

  useEffect(() => {
    if (isTeacher) return undefined
    let active = true

    Promise.all([
      api.get('/departments'),
      api.get('/timetable/config'),
      api.get('/users/teachers'),
    ])
      .then(([departmentsResponse, configResponse, teachersResponse]) => {
        if (!active) return
        const loadedDepts = departmentsResponse.data.departments || []
        setDepartments(loadedDepts)
        setConfig(configResponse.data.configuration || null)
        setTeachers(teachersResponse.data.teachers || [])
        if (loadedDepts.length > 0) {
          setSelectedDepartment((current) => current || loadedDepts[0]._id)
        }
      })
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
  }, [isTeacher])

  useSocketEvent('timetable:updated', (payload) => {
    if (isTeacher || isHod) {
      setFacultyReloadKey((k) => k + 1)
    }
    if (!isTeacher && !saving && (!payload?.classId || payload.classId === selectedClassId)) {
      setReloadKey((k) => k + 1)
    }
  })

  useSocketEvent('room:updated', () => {
    if (!isTeacher && !saving && selectedClassId) {
      setReloadKey((k) => k + 1)
    }
  })

  useEffect(() => {
    if (!selectedDepartment || isTeacher) return undefined

    let active = true
    api.get('/classes', { params: { department: selectedDepartment } })
      .then((response) => {
        if (!active) return
        const loadedClasses = response.data.classes || []
        setClasses(loadedClasses)
        if (loadedClasses[0]) {
          setSelectedClassId((cur) => {
            if (cur && loadedClasses.some((item) => item._id === cur)) return cur
            return loadedClasses[0]._id
          })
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
          setFeedback({ errors: [], notices: [], suggestions: [] })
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
    const periods = Number(config?.numberOfPeriods || 8)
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
    setFeedback({ errors: [], notices: [], suggestions: [] })
  }

  function chooseClass(value) {
    setSelectedClassId(value)
    setClassData(null)
    setFeedback({ errors: [], notices: [], suggestions: [] })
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

    setFeedback({ errors: [], notices: [], suggestions: [] })
    try {
      const response = await api.post('/timetable/validate', buildGenerationPayload())
      if (response.data.valid) {
        setFeedback({
          errors: [],
          notices: response.data.notices || [],
          suggestions: [],
        })
        toast.success('All prerequisites passed. Ready to generate a clash-free timetable.')
      } else {
        setFeedback({
          errors: response.data.warnings || [],
          notices: response.data.notices || [],
          suggestions: response.data.suggestions || [],
        })
        toast.error('Validation found scheduling issues.')
      }
    } catch (error) {
      const info = getErrorData(error, 'Unable to validate timetable prerequisites.')
      setFeedback({ errors: info.errors, notices: info.notices, suggestions: info.suggestions })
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
    setFeedback({ errors: [], notices: [], suggestions: [] })

    try {
      const response = await api.post('/timetable/generate', buildGenerationPayload(overwritePublished))
      setOverwriteDialogOpen(false)
      setReloadKey((key) => key + 1)
      if (response.data.notices?.length > 0) {
        setFeedback({ errors: [], notices: response.data.notices, suggestions: [] })
      }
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
      setFeedback({ errors: info.errors, notices: info.notices, suggestions: info.suggestions })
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
    const isLibrary = entry.entryType === 'library'
    setEditingEntry(entry)
    setEditForm({
      entryType: isLibrary ? 'library' : (entry.isLabBlock || entry.subjectId?.isLab ? 'lab' : 'lecture'),
      subjectId: entry.subjectId?._id || entry.subjectId || '',
      day: entry.day,
      period: String(entry.period),
      teacherId: entry.teacherId?._id || entry.teacherId || '',
      roomId: entry.roomId?._id || entry.roomId || '',
    })
  }

  async function handleSaveSlot(event) {
    event.preventDefault()
    if (!editingEntry) return
    if (editForm.entryType !== 'library' && (!editForm.subjectId || !editForm.teacherId || !editForm.roomId)) {
      toast.error('Select subject, teacher, and room for a class slot.')
      return
    }
    setSavingEntry(true)

    try {
      const payload = editForm.entryType === 'library'
        ? {
            entryType: 'library',
            day: editForm.day,
            period: Number(editForm.period),
            roomId: editForm.roomId || '',
          }
        : {
            entryType: editForm.entryType === 'lab' ? 'lab' : 'lecture',
            subjectId: editForm.subjectId,
            day: editForm.day,
            period: Number(editForm.period),
            teacherId: editForm.teacherId,
            roomId: editForm.roomId,
          }

      await api.put(`/timetable/entries/${editingEntry._id}`, payload)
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
          <FacultyScheduleSection
            facultyTimetable={facultyTimetable}
            workingDays={workingDays}
            activeAgendaDay={activeAgendaDay}
            setSelectedDay={setSelectedDay}
          />
        )}
      </div>
    )
  }

  const timetableStatus = classData?.timetableStatus || 'none'
  const statusBadge = statusBadgeMap[timetableStatus] || statusBadgeMap.none
  const existingEntries = classData?.existingTimetable || []
  const periodTemplates = timeline.filter((item) => item.kind === 'period')
  const showClassSchedule = (isAdmin && activeTab === 'generator') || (isHod && activeTab === 'dept')
  const selectedDeptObj = departments.find((dept) => dept._id === selectedDepartment)
  const SlotWrapper = isAdmin ? 'button' : 'div'

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">
            {isHod ? 'Department Timetables & Schedule' : 'Timetable Management & Generator'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
            {isHod
              ? 'View every class timetable and version history in your department alongside your teaching schedule and leaves.'
              : 'Generate conflict-free schedules, manage faculty availability & leaves, and compare or restore versions.'}
          </p>
        </div>
        {isAdmin && activeTab === 'generator' && (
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
        {isHod &&
          ((activeTab === 'dept' && existingEntries.length > 0) ||
            (activeTab === 'my-schedule' && (facultyTimetable || []).length > 0)) && (
            <div className="flex flex-wrap gap-2 print:hidden">
              <Button variant="secondary" onClick={() => window.print()}>
                Print schedule
              </Button>
            </div>
          )}
      </div>

      <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-slate-200 pb-3 print:hidden dark:border-[#242730]">
        {isAdmin ? (
          <>
            <Button
              className="shrink-0"
              variant={activeTab === 'generator' ? 'primary' : 'secondary'}
              onClick={() => selectTab('generator')}
            >
              Generator &amp; Schedule
            </Button>
            <Button
              className="shrink-0"
              variant={activeTab === 'versions' ? 'primary' : 'secondary'}
              onClick={() => selectTab('versions')}
            >
              Version History &amp; Diff
            </Button>
            <Button
              className="shrink-0"
              variant={activeTab === 'faculty' ? 'primary' : 'secondary'}
              onClick={() => selectTab('faculty')}
            >
              Faculty Availability &amp; Leaves
            </Button>
          </>
        ) : (
          <>
            <Button
              className="shrink-0"
              variant={activeTab === 'dept' ? 'primary' : 'secondary'}
              onClick={() => selectTab('dept')}
            >
              Department Class Schedules
            </Button>
            <Button
              className="shrink-0"
              variant={activeTab === 'versions' ? 'primary' : 'secondary'}
              onClick={() => selectTab('versions')}
            >
              Version History &amp; Diff
            </Button>
            <Button
              className="shrink-0"
              variant={activeTab === 'my-schedule' ? 'primary' : 'secondary'}
              onClick={() => selectTab('my-schedule')}
            >
              My Teaching Timetable
            </Button>
            <Button
              className="shrink-0"
              variant={activeTab === 'availability' ? 'primary' : 'secondary'}
              onClick={() => selectTab('availability')}
            >
              My Availability &amp; Leaves
            </Button>
          </>
        )}
      </div>

      {isAdmin && activeTab === 'faculty' ? (
        <FacultyAvailabilityTab user={user} configuration={config} dayTimeline={timeline} departments={departments} />
      ) : isHod && activeTab === 'availability' ? (
        <FacultyAvailabilityTab user={user} configuration={config} dayTimeline={facultyDayTimeline} />
      ) : isHod && activeTab === 'my-schedule' ? (
        <FacultyScheduleSection
          facultyTimetable={facultyTimetable}
          workingDays={workingDays}
          activeAgendaDay={activeAgendaDay}
          setSelectedDay={setSelectedDay}
        />
      ) : (
        <>
          <Card className={`grid gap-4 print:hidden ${isAdmin && activeTab === 'generator' ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
            {isAdmin ? (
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
            ) : (
              <div>
                <p className="mb-1.5 text-sm font-medium text-slate-700 dark:text-[#b5bcc9]">Department</p>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-800 dark:border-[#242730] dark:bg-[#101216] dark:text-[#f1f3f6]">
                  {selectedDeptObj ? `${selectedDeptObj.name} (${selectedDeptObj.code})` : 'My Department'}
                </div>
              </div>
            )}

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

            {isAdmin && activeTab === 'generator' && (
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

          {activeTab === 'versions' && (
            <TimetableVersionsTab
              key={selectedClassId}
              classId={selectedClassId}
              classLabel={classData?.class ? formatClassLabel(classData.class) : 'Selected class'}
              readOnly={!isAdmin}
              onRestored={() => setReloadKey((key) => key + 1)}
            />
          )}

          {showClassSchedule && (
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

              {feedback.notices?.length > 0 && (
                <Card className="border-amber-200 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-500/10">
                  <h2 className="text-sm font-bold text-amber-800 dark:text-amber-300">
                    Schedule advisories
                  </h2>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-amber-800 dark:text-amber-200">
                    {feedback.notices.map((notice) => (
                      <li key={notice}>{notice}</li>
                    ))}
                  </ul>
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
                    {classData.summary?.rooms === 0 && isAdmin ? (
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
                  {isAdmin && (
                    <Button
                      variant="secondary"
                      className="shrink-0"
                      onClick={handleRevalidate}
                      disabled={revalidating}
                    >
                      {revalidating ? 'Revalidating...' : 'Revalidate Schedule'}
                    </Button>
                  )}
                </div>
              )}

              {classData && (
                <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Weekly Timetable</h2>
              <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                {isAdmin
                  ? 'Click any scheduled lecture cell to manually adjust day, period, room, or teacher.'
                  : 'Published and draft weekly class timetable for this department section.'}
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
                  {(() => {
                    const dayEntries = existingEntries.filter((item) => item.day === activeAgendaDay)
                    const lastDayPeriod = dayEntries.reduce(
                      (max, item) => Math.max(max, Number(item.period) || 0),
                      0,
                    )
                    return timeline.map((slot) => {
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
                      const entry = dayEntries.find((item) => item.period === slot.period)
                      const isLibrary = entry?.entryType === 'library'
                      const isLab = !isLibrary && Boolean(entry?.isLabBlock || entry?.subjectId?.isLab)
                      if (entry && isLibrary) {
                        return (
                          <SlotWrapper
                            key={`${activeAgendaDay}-p${slot.period}`}
                            type={isAdmin ? 'button' : undefined}
                            onClick={isAdmin ? () => openEditSlot(entry) : undefined}
                            className={`w-full rounded-xl border border-rose-200/80 bg-rose-50/70 p-3.5 text-left transition dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-[#f1f3f6] ${isAdmin ? 'hover:border-rose-300' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                                Lecture {slot.period} {slot.startTime ? `· ${slot.startTime}–${slot.endTime}` : ''}
                              </span>
                              <span className="rounded bg-rose-200/70 px-1.5 py-0.5 text-[10px] font-bold text-rose-900 dark:bg-rose-500/30 dark:text-rose-200">
                                LIB
                              </span>
                            </div>
                            <p className="mt-1 text-sm font-bold tracking-wide text-rose-700 dark:text-rose-300">
                              {entry.label || 'LIBRARY'}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-600 dark:text-[#b5bcc9]">
                              {entry.roomId?.name || 'Central Library'}
                            </p>
                          </SlotWrapper>
                        )
                      }
                      if (entry) {
                        return (
                          <SlotWrapper
                            key={`${activeAgendaDay}-p${slot.period}`}
                            type={isAdmin ? 'button' : undefined}
                            onClick={isAdmin ? () => openEditSlot(entry) : undefined}
                            className={`w-full rounded-xl border p-3.5 text-left transition ${
                              isLab
                                ? 'border-amber-200 bg-amber-50 text-slate-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-[#f1f3f6]'
                                : 'border-blue-100 bg-blue-50 text-slate-800 dark:border-[#2b3548] dark:bg-[#131720] dark:text-[#f1f3f6]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                                Lecture {slot.period} {slot.startTime ? `· ${slot.startTime}–${slot.endTime}` : ''}
                              </span>
                              {isLab ? (
                                <span className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-500/30 dark:text-amber-200">
                                  LAB
                                </span>
                              ) : (
                                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-500/20 dark:text-blue-300">
                                  [L]
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                              {entry.subjectId?.name ? `${entry.subjectId.name}${isLab ? '' : ' [L]'}` : 'Subject'}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-600 dark:text-[#b5bcc9]">
                              {entry.teacherId?.name || 'Teacher'} · {entry.roomId?.name || 'Room'}
                            </p>
                          </SlotWrapper>
                        )
                      }
                      return (
                        <div
                          key={`${activeAgendaDay}-p${slot.period}`}
                          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs ${
                            slot.period > lastDayPeriod && lastDayPeriod > 0
                              ? 'border-slate-100 bg-slate-50/40 text-slate-300 dark:border-[#1d2028] dark:bg-[#0d0f13] dark:text-[#4e5563]'
                              : 'border-dashed border-slate-200 bg-slate-50 text-slate-400 dark:border-[#242730] dark:bg-[#101216] dark:text-[#68707f]'
                          }`}
                        >
                          <span>Lecture {slot.period} {slot.startTime ? `· ${slot.startTime}–${slot.endTime}` : ''}</span>
                          <span>{slot.period > lastDayPeriod && lastDayPeriod > 0 ? '—' : 'Open'}</span>
                        </div>
                      )
                    })
                  })()}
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
                          <div>{item.kind === 'period' ? `Lecture ${item.period}` : item.name}</div>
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
                    {workingDays.map((day, dayIdx) => {
                      const dayEntries = existingEntries.filter((entry) => entry.day === day)
                      const lastDayPeriod = dayEntries.reduce(
                        (max, item) => Math.max(max, Number(item.period) || 0),
                        0,
                      )
                      return (
                        <tr key={day} className="align-top">
                          <td className="sticky left-0 z-10 bg-white py-2 pr-3 font-semibold text-slate-800 dark:bg-[#15171c] dark:text-[#f1f3f6]">
                            {day}
                          </td>
                          {timeline.map((slot) => {
                            if (slot.kind !== 'period') {
                              if (dayIdx > 0) return null
                              return (
                                <td
                                  key={`${day}-${slot.name}-${slot.startTime}`}
                                  rowSpan={workingDays.length}
                                  className="pr-1.5 align-middle"
                                >
                                  <div
                                    className={`flex h-full items-center justify-center rounded-xl border border-amber-200/80 bg-amber-50/70 px-2 py-4 text-center text-xs font-bold uppercase tracking-widest text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300 ${
                                      workingDays.length > 1 ? 'min-h-[18rem]' : 'min-h-16'
                                    }`}
                                  >
                                    {slot.name}
                                  </div>
                                </td>
                              )
                            }

                            const entry = dayEntries.find((item) => item.period === slot.period)
                            const isLibrary = entry?.entryType === 'library'
                            const isLab = !isLibrary && Boolean(entry?.isLabBlock || entry?.subjectId?.isLab)
                            const isTrailingOpen = !entry && lastDayPeriod > 0 && slot.period > lastDayPeriod

                            return (
                              <td key={`${day}-p${slot.period}`} className="pr-1.5">
                                {entry && isLibrary ? (
                                  <SlotWrapper
                                    type={isAdmin ? 'button' : undefined}
                                    onClick={isAdmin ? () => openEditSlot(entry) : undefined}
                                    className={`flex min-h-16 w-full flex-col items-center justify-center rounded-xl border border-rose-200/80 bg-rose-50/70 p-2 text-center transition xl:p-2.5 dark:border-rose-500/30 dark:bg-rose-500/10 ${isAdmin ? 'hover:border-rose-300 hover:shadow-sm' : ''}`}
                                  >
                                    <span className="font-bold tracking-wide text-rose-700 dark:text-rose-300">
                                      {entry.label || 'LIBRARY'}
                                    </span>
                                    {entry.roomId?.name && (
                                      <span className="mt-0.5 text-[10px] text-slate-500 dark:text-[#8a919e]">
                                        {entry.roomId.name}
                                      </span>
                                    )}
                                  </SlotWrapper>
                                ) : entry ? (
                                  <SlotWrapper
                                    type={isAdmin ? 'button' : undefined}
                                    onClick={isAdmin ? () => openEditSlot(entry) : undefined}
                                    className={`min-h-16 w-full rounded-xl border p-2 text-left transition xl:p-2.5 ${
                                      isLab
                                        ? `border-amber-200 bg-amber-50 text-slate-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-[#f1f3f6] ${isAdmin ? 'hover:border-amber-400 hover:shadow-sm' : ''}`
                                        : `border-blue-100 bg-blue-50 text-slate-800 dark:border-[#2b3548] dark:bg-[#131720] dark:text-[#f1f3f6] ${isAdmin ? 'hover:border-blue-400 hover:shadow-sm' : ''}`
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-1">
                                      <p className="font-semibold text-slate-900 dark:text-white">
                                        {entry.subjectId?.name ? `${entry.subjectId.name}${isLab ? '' : ' [L]'}` : 'Subject'}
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
                                  </SlotWrapper>
                                ) : isTrailingOpen ? (
                                  <div className="min-h-16 rounded-xl border border-slate-100/80 bg-slate-50/30 p-2 dark:border-[#1c1f26] dark:bg-[#0e1014]/50" />
                                ) : (
                                  <div className="flex min-h-16 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-400 dark:border-[#242730] dark:bg-[#101216] dark:text-[#68707f]">
                                    Open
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
              message={
                isAdmin
                  ? 'Configure subjects and department rooms, then click Validate or Generate Timetable.'
                  : 'No timetable has been generated for this class yet.'
              }
            />
          )}

          {(classData.subjects || []).length > 0 && (
            <div className="border-t border-slate-100 pt-4 dark:border-[#242730]">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                Class Subjects &amp; Required Room Allocation ({classData.subjects.length})
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {classData.subjects.map((sub) => {
                  const scheduledCount = existingEntries.filter(
                    (entry) => String(entry.subjectId?._id || entry.subjectId) === String(sub._id),
                  ).length
                  return (
                    <div
                      key={sub._id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-[#242730] dark:bg-[#101216]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-800 dark:text-[#f1f3f6]">
                          {sub.name} ({sub.code})
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-[#8a919e]">
                          {sub.teacher?.name || 'No teacher'} · {sub.roomType || 'Classroom'}
                        </p>
                      </div>
                      <Badge color={scheduledCount >= (sub.weeklyPeriods || 1) ? 'green' : 'slate'}>
                        {scheduledCount}/{sub.weeklyPeriods || 1}/wk
                      </Badge>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </Card>
      )}

      <Modal
        isOpen={isAdmin && Boolean(editingEntry)}
        onClose={() => !savingEntry && setEditingEntry(null)}
        title={`Edit slot · ${
          editingEntry?.entryType === 'library' ? 'LIBRARY' : editingEntry?.subjectId?.name || ''
        }`}
      >
        <form className="space-y-4" onSubmit={handleSaveSlot}>
          <Select
            id="edit-slot-type"
            label="Slot type"
            value={editForm.entryType === 'library' ? 'library' : 'lecture'}
            onChange={(event) => {
              const nextType = event.target.value
              if (nextType === 'library') {
                const libRoom = (classData?.rooms || []).find((room) => room.type === 'Library')
                setEditForm((cur) => ({
                  ...cur,
                  entryType: 'library',
                  roomId: libRoom?._id || '',
                }))
                return
              }
              const defaultSub =
                (classData?.subjects || []).find((sub) => String(sub._id) === String(editForm.subjectId)) ||
                (classData?.subjects || [])[0]
              setEditForm((cur) => ({
                ...cur,
                entryType: defaultSub?.isLab || defaultSub?.type === 'Lab' ? 'lab' : 'lecture',
                subjectId: cur.subjectId || defaultSub?._id || '',
                teacherId: cur.teacherId || defaultSub?.teacher?._id || defaultSub?.teacher || '',
              }))
            }}
            options={[
              { value: 'lecture', label: 'Subject Lecture / Lab' },
              { value: 'library', label: 'Library (LIBRARY)' },
            ]}
          />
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
              label="Lecture slot"
              value={editForm.period}
              onChange={(event) => setEditForm((cur) => ({ ...cur, period: event.target.value }))}
              options={periodTemplates.map((slot) => ({
                value: String(slot.period),
                label: `Lecture ${slot.period} (${slot.startTime}–${slot.endTime})`,
              }))}
            />
          </div>
          {editForm.entryType === 'library' ? (
            <Select
              id="edit-slot-room"
              label="Library room (optional)"
              value={editForm.roomId}
              onChange={(event) => setEditForm((cur) => ({ ...cur, roomId: event.target.value }))}
              options={[
                { value: '', label: 'Central Library (Auto)' },
                ...(classData?.rooms || [])
                  .filter((room) => room.type === 'Library')
                  .map((room) => ({
                    value: room._id,
                    label: `${room.name} (${room.type}, Cap ${room.capacity})`,
                  })),
              ]}
            />
          ) : (
            <>
              <Select
                id="edit-slot-subject"
                label="Subject"
                value={editForm.subjectId}
                onChange={(event) => {
                  const chosen = (classData?.subjects || []).find(
                    (sub) => String(sub._id) === String(event.target.value),
                  )
                  setEditForm((cur) => ({
                    ...cur,
                    subjectId: event.target.value,
                    entryType: chosen?.isLab || chosen?.type === 'Lab' ? 'lab' : 'lecture',
                    teacherId: chosen?.teacher?._id || chosen?.teacher || cur.teacherId,
                  }))
                }}
                options={[
                  { value: '', label: 'Select subject' },
                  ...(classData?.subjects || []).map((sub) => ({
                    value: sub._id,
                    label: `${sub.name}${sub.isLab || sub.type === 'Lab' ? ' (Lab)' : ' [L]'} (${sub.code})`,
                  })),
                ]}
              />
              <Select
                id="edit-slot-teacher"
                label="Teacher"
                value={editForm.teacherId}
                onChange={(event) => setEditForm((cur) => ({ ...cur, teacherId: event.target.value }))}
                options={[
                  { value: '', label: 'Select teacher' },
                  ...teachers.map((teacher) => ({
                    value: teacher._id,
                    label: `${teacher.name} (${teacher.email})`,
                  })),
                ]}
              />
              <Select
                id="edit-slot-room"
                label="Room"
                value={editForm.roomId}
                onChange={(event) => setEditForm((cur) => ({ ...cur, roomId: event.target.value }))}
                options={[
                  { value: '', label: 'Select room' },
                  ...(classData?.rooms || []).map((room) => ({
                    value: room._id,
                    label: `${room.name} (${room.type}, Cap ${room.capacity})`,
                  })),
                ]}
              />
            </>
          )}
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
        isOpen={isAdmin && overwriteDialogOpen}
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
