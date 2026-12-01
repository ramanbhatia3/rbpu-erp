import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../services/api'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import EmptyState from '../components/ui/EmptyState'
import Loader from '../components/ui/Loader'
import Table from '../components/ui/Table'
import useAuth from '../context/useAuth'
import useSocketEvent from '../hooks/useSocketEvent'
import { formatClassLabel } from '../utils/classDisplay'

const defaultDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function getErrorMessage(error) {
  return error.response?.data?.message || 'Unable to load your timetable.'
}

function StudentTimetablePage() {
  const { user } = useAuth()
  const classId = typeof user.class === 'string' ? user.class : user.class?._id
  const [classData, setClassData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(Boolean(classId))
  const [reloadKey, setReloadKey] = useState(0)
  const [selectedDay, setSelectedDay] = useState(() => {
    const todayName = new Date().toLocaleDateString('en-US', { weekday: 'long' })
    return defaultDays.slice(0, 6).includes(todayName) ? todayName : 'Monday'
  })

  useEffect(() => {
    let active = true
    if (!classId) {
      return () => {
        active = false
      }
    }

    api.get(`/timetable/classes/${classId}/data`)
      .then(({ data }) => {
        if (active) setClassData(data)
      })
      .catch((requestError) => {
        if (!active) return
        const message = getErrorMessage(requestError)
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [classId, reloadKey])

  useSocketEvent('timetable:updated', (payload) => {
    if (!classId) return
    if (!payload?.classId || payload.classId === String(classId)) {
      setReloadKey((k) => k + 1)
    }
  })

  if (loading) {
    return <Card><Loader label="Loading your timetable..." /></Card>
  }

  if (error) {
    return <EmptyState title="Timetable unavailable" message={error} />
  }

  if (!classData?.class) {
    return (
      <EmptyState
        title="Class not assigned"
        message="Your timetable will appear here after the university assigns your class."
      />
    )
  }

  const entries = classData.existingTimetable || []
  const workingDays = classData.configuration?.workingDays?.length
    ? classData.configuration.workingDays
    : defaultDays.slice(0, 5)
  const timeline = classData.dayTimeline || []
  const activeAgendaDay = workingDays.includes(selectedDay) ? selectedDay : workingDays[0]

  const schedule = [...entries].sort((first, second) =>
    defaultDays.indexOf(first.day) - defaultDays.indexOf(second.day) ||
    first.period - second.period,
  )

  const scheduleColumns = [
    { key: 'day', label: 'Day' },
    { key: 'period', label: 'Period' },
    {
      key: 'time',
      label: 'Time',
      render: (item) => `${item.startTime || '—'} – ${item.endTime || '—'}`,
    },
    {
      key: 'subject',
      label: 'Subject',
      render: (item) => {
        if (item.entryType === 'library') {
          return <Badge color="red">{item.label || 'LIBRARY'}</Badge>
        }
        const isLab = Boolean(item.isLabBlock || item.subjectId?.isLab)
        return (
          <div className="flex flex-wrap items-center gap-2">
            <span>{item.subjectId?.name ? `${item.subjectId.name}${isLab ? '' : ' [L]'}` : '—'}</span>
            {isLab && <Badge color="amber">Lab</Badge>}
          </div>
        )
      },
    },
    {
      key: 'faculty',
      label: 'Faculty',
      render: (item) => (item.entryType === 'library' ? 'Library / Self-study' : item.teacherId?.name || 'Not assigned'),
    },
    {
      key: 'room',
      label: 'Room',
      render: (item) => item.roomId?.name || (item.entryType === 'library' ? 'Central Library' : '—'),
    },
  ]

  const subjectColumns = [
    {
      key: 'subject',
      label: 'Subject',
      render: (subject) => `${subject.name} (${subject.code || '—'})`,
    },
    {
      key: 'faculty',
      label: 'Faculty',
      render: (subject) => subject.teacher?.name || 'Not assigned',
    },
    { key: 'weeklyPeriods', label: 'Classes / week' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">My Timetable</h1>
            <Badge color="blue">{formatClassLabel(classData.class)}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
            Your published class schedule, breaks, subjects, and faculty.
          </p>
        </div>
        {entries.length > 0 && (
          <Button className="print:hidden" variant="secondary" onClick={() => window.print()}>
            Print timetable
          </Button>
        )}
      </div>

      {entries.length > 0 && timeline.length > 0 ? (
        <Card className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">Weekly schedule</h2>

          {/* Mobile day-by-day agenda (< md) */}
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
                const dayEntries = entries.filter((item) => item.day === activeAgendaDay)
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
                        <span>{slot.startTime} – {slot.endTime}</span>
                      </div>
                    )
                  }
                  const entry = dayEntries.find((item) => item.period === slot.period)
                  const isLibrary = entry?.entryType === 'library'
                  const isLab = !isLibrary && Boolean(entry?.isLabBlock || entry?.subjectId?.isLab)
                  if (entry && isLibrary) {
                    return (
                      <div
                        key={`${activeAgendaDay}-p${slot.period}`}
                        className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-3.5 text-slate-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-[#f1f3f6]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                            Lecture {slot.period} · {slot.startTime} – {slot.endTime}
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
                      </div>
                    )
                  }
                  if (entry) {
                    return (
                      <div
                        key={`${activeAgendaDay}-p${slot.period}`}
                        className={`rounded-xl border p-3.5 ${
                          isLab
                            ? 'border-amber-200 bg-amber-50 text-slate-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-[#f1f3f6]'
                            : 'border-blue-100 bg-blue-50 text-slate-800 dark:border-[#2b3548] dark:bg-[#131720] dark:text-[#f1f3f6]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                            Lecture {slot.period} · {slot.startTime} – {slot.endTime}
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
                          {entry.teacherId?.name || 'Faculty'} · {entry.roomId?.name || 'Room'}
                        </p>
                      </div>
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
                      <span>Lecture {slot.period} · {slot.startTime} – {slot.endTime}</span>
                      <span>{slot.period > lastDayPeriod && lastDayPeriod > 0 ? '—' : 'Open'}</span>
                    </div>
                  )
                })
              })()}
            </div>
          </div>

          {/* Tablet / Laptop / Desktop weekly grid (md+) */}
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
                      className="min-w-[5.75rem] pb-2 pr-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 xl:min-w-[6.75rem] 2xl:min-w-32 dark:text-[#8a919e]"
                    >
                      <div>{item.kind === 'period' ? `Lecture ${item.period}` : item.name}</div>
                      <div className="mt-0.5 text-[10px] font-medium normal-case text-slate-400 dark:text-[#68707f]">
                        {item.startTime} – {item.endTime}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {workingDays.map((day, dayIdx) => {
                  const dayEntries = entries.filter((entry) => entry.day === day)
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
                                  workingDays.length > 1 ? 'min-h-[18rem]' : 'min-h-14'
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
                              <div className="flex min-h-14 flex-col items-center justify-center rounded-xl border border-rose-200/80 bg-rose-50/70 p-2 text-center xl:p-2.5 dark:border-rose-500/30 dark:bg-rose-500/10">
                                <span className="font-bold tracking-wide text-rose-700 dark:text-rose-300">
                                  {entry.label || 'LIBRARY'}
                                </span>
                                {entry.roomId?.name && (
                                  <span className="mt-0.5 text-[10px] text-slate-500 dark:text-[#8a919e]">
                                    {entry.roomId.name}
                                  </span>
                                )}
                              </div>
                            ) : entry ? (
                              <div
                                className={`min-h-14 rounded-xl border p-2 xl:p-2.5 ${
                                  isLab
                                    ? 'border-amber-200 bg-amber-50 text-slate-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-[#f1f3f6]'
                                    : 'border-blue-100 bg-blue-50 text-slate-800 dark:border-[#2b3548] dark:bg-[#131720] dark:text-[#f1f3f6]'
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
                                  {entry.teacherId?.name || 'Faculty'}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8a919e]">
                                  {entry.roomId?.name || 'Room'}
                                </p>
                              </div>
                            ) : isTrailingOpen ? (
                              <div className="min-h-14 rounded-xl border border-slate-100/80 bg-slate-50/30 p-2 dark:border-[#1c1f26] dark:bg-[#0e1014]/50" />
                            ) : (
                              <div className="flex min-h-14 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-400 dark:border-[#242730] dark:bg-[#101216] dark:text-[#68707f]">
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
        </Card>
      ) : (
        <Card className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">Weekly schedule</h2>
          <Table
            columns={scheduleColumns}
            rows={schedule}
            getRowKey={(item) => item._id}
            emptyMessage="A timetable has not been published for your class yet."
          />
        </Card>
      )}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">Subjects and faculty</h2>
          <Link
            to="/dashboard/student/syllabus"
            className="text-sm font-medium text-blue-700 transition hover:underline dark:text-blue-400"
          >
            View subject syllabus →
          </Link>
        </div>
        <Table
          columns={subjectColumns}
          rows={classData.subjects || []}
          getRowKey={(item) => item._id}
          emptyMessage="No subjects have been assigned to your class yet."
        />
      </Card>
    </div>
  )
}

export default StudentTimetablePage
