import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../services/api'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import EmptyState from '../components/ui/EmptyState'
import Loader from '../components/ui/Loader'
import Table from '../components/ui/Table'
import useAuth from '../context/useAuth'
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
  }, [classId])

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
      render: (item) => (
        <div className="flex flex-wrap items-center gap-2">
          <span>{item.subjectId?.name || '—'}</span>
          {(item.isLabBlock || item.subjectId?.isLab) && <Badge color="amber">Lab</Badge>}
        </div>
      ),
    },
    {
      key: 'faculty',
      label: 'Faculty',
      render: (item) => item.teacherId?.name || 'Not assigned',
    },
    {
      key: 'room',
      label: 'Room',
      render: (item) => item.roomId?.name || '—',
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
          <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">Weekly grid</h2>
          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-1.5 text-left text-xs">
              <thead>
                <tr>
                  <th className="pb-2 pr-3 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                    Day
                  </th>
                  {timeline.map((item) => (
                    <th
                      key={`${item.kind}-${item.period || item.name}-${item.startTime}`}
                      className="min-w-28 pb-2 pr-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]"
                    >
                      <div>{item.kind === 'period' ? `Period ${item.period}` : item.name}</div>
                      <div className="mt-0.5 text-[10px] font-medium normal-case text-slate-400 dark:text-[#68707f]">
                        {item.startTime} – {item.endTime}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {workingDays.map((day) => {
                  const dayEntries = entries.filter((entry) => entry.day === day)
                  return (
                    <tr key={day} className="align-top">
                      <td className="py-2 pr-3 font-semibold text-slate-800 dark:text-[#f1f3f6]">
                        {day}
                      </td>
                      {timeline.map((slot) => {
                        if (slot.kind !== 'period') {
                          return (
                            <td key={`${day}-${slot.name}-${slot.startTime}`} className="pr-2">
                              <div className="flex min-h-14 items-center justify-center rounded-xl border border-amber-200/70 bg-amber-50/70 p-2 text-center text-[11px] font-medium text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
                                {slot.name}
                              </div>
                            </td>
                          )
                        }

                        const entry = dayEntries.find((item) => item.period === slot.period)
                        const isLab = Boolean(entry?.isLabBlock || entry?.subjectId?.isLab)
                        return (
                          <td key={`${day}-p${slot.period}`} className="pr-2">
                            {entry ? (
                              <div
                                className={`rounded-xl border p-2.5 ${
                                  isLab
                                    ? 'border-amber-200 bg-amber-50 text-slate-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-[#f1f3f6]'
                                    : 'border-blue-100 bg-blue-50 text-slate-800 dark:border-[#2b3548] dark:bg-[#131720] dark:text-[#f1f3f6]'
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
                                  {entry.teacherId?.name || 'Faculty'}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8a919e]">
                                  {entry.roomId?.name || 'Room'}
                                </p>
                              </div>
                            ) : (
                              <div className="flex min-h-14 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-400 dark:border-[#242730] dark:bg-[#101216] dark:text-[#68707f]">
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
        <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">Subjects and faculty</h2>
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
