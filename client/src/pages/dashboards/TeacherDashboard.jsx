import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../../services/api'
import useLiveDateTimeLabel from '../../hooks/useLiveDateTimeLabel'
import useReportCounts from '../../hooks/useReportCounts'
import useSocketEvent from '../../hooks/useSocketEvent'
import Badge from '../../components/ui/Badge'
import Card from '../../components/ui/Card'
import EmptyState from '../../components/ui/EmptyState'
import Loader from '../../components/ui/Loader'
import DashboardWelcome from '../../components/dashboard/DashboardWelcome'
import {
  CampusPulseFeeds,
  MetricTile,
  OverviewBarChart,
  ProgressMeter,
  QuickActionGrid,
  TodayScheduleTimeline,
} from '../../components/dashboard/DashboardWidgets'

const teacherQuickActions = [
  { label: 'Mark Attendance', hint: 'Today & history', to: '/dashboard/teacher/attendance', icon: 'check', accent: 'emerald' },
  { label: 'Enter Marks', hint: 'MST, Lab & Finals', to: '/dashboard/teacher/marks', icon: 'award', accent: 'violet' },
  { label: 'Syllabus Log', hint: 'Units & pacing', to: '/dashboard/teacher/syllabus', icon: 'book', accent: 'blue' },
  { label: 'My Timetable', hint: 'Weekly periods', to: '/dashboard/teacher/timetable', icon: 'calendar', accent: 'amber' },
  { label: 'Availability', hint: 'Leaves & slots', to: '/dashboard/teacher/timetable?tab=availability', icon: 'clock', accent: 'slate' },
  { label: 'Class Notice', hint: 'Alert students', to: '/dashboard/teacher/announcements', icon: 'megaphone', accent: 'rose' },
  { label: 'Student Reports', hint: 'Advisor queue', to: '/dashboard/teacher/reports', icon: 'clipboard', accent: 'amber' },
]

function TeacherDashboard({ user }) {
  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const liveDateTime = useLiveDateTimeLabel()
  const reportCounts = useReportCounts()

  const quickActions = useMemo(
    () =>
      teacherQuickActions.map((item) =>
        item.to === '/dashboard/teacher/reports'
          ? {
              ...item,
              hint: reportCounts.pendingAction > 0
                ? `${reportCounts.pendingAction} awaiting action`
                : reportCounts.total > 0
                  ? `${reportCounts.total} total in scope`
                  : item.hint,
              ...(reportCounts.pendingAction > 0 ? { badge: `${reportCounts.pendingAction} open` } : {}),
            }
          : item,
      ),
    [reportCounts.pendingAction, reportCounts.total],
  )

  useEffect(() => {
    let active = true
    api.get('/dashboard/overview')
      .then((response) => {
        if (!active) return
        setOverview(response.data)
        setError('')
      })
      .catch((requestError) => {
        if (active) {
          const message = requestError.response?.data?.message || 'Unable to load your teaching overview.'
          setError(message)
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

  const triggerReload = () => setReloadKey((k) => k + 1)
  useSocketEvent('timetable:updated', triggerReload)
  useSocketEvent('attendance:updated', triggerReload)
  useSocketEvent('marks:updated', triggerReload)
  useSocketEvent('syllabus:updated', triggerReload)
  useSocketEvent('faculty:leave-updated', triggerReload)
  useSocketEvent('announcement:created', triggerReload)
  useSocketEvent('event:updated', triggerReload)

  const weeklyDistribution = useMemo(() => overview?.weeklyDistribution || [], [overview])
  const weeklyChartData = useMemo(
    () =>
      weeklyDistribution.map((day) => ({
        label: day.shortDay || day.day,
        theory: day.theory || 0,
        labs: day.labs || 0,
      })),
    [weeklyDistribution],
  )

  const stats = overview?.stats || {}
  const syllabusSummary = overview?.syllabusSummary || {}
  const subjectProgress = overview?.subjectProgress || []
  const classOverview = overview?.classOverview || []
  const lowAttendanceStudents = overview?.lowAttendanceStudents || []
  const recentSessions = overview?.recentAttendanceSessions || []
  const myLeaves = overview?.myLeaves || []
  const threshold = overview?.attendanceThreshold ?? 75

  return (
    <div className="space-y-6">
      <DashboardWelcome
        title={overview?.department?.code ? `${overview.department.code} Faculty` : 'Teaching'}
        user={user}
        subtitle="Your live teaching schedule, pending class attendance, marks entry coverage, and syllabus pacing."
        metadata={[
          ...(overview?.academicYear ? [{ label: `Academic Year ${overview.academicYear}`, dot: 'blue' }] : []),
          ...(overview?.activeTerm
            ? [{
                label: overview.activeTerm === 'even'
                  ? 'Even Semester · 11 Jan–31 Jul'
                  : 'Odd Semester · 1 Aug–10 Jan',
                dot: 'emerald',
              }]
            : []),
          { label: liveDateTime },
          ...(stats.pendingAttendanceTodayCount > 0
            ? [{ label: `${stats.pendingAttendanceTodayCount} lectures pending attendance`, dot: 'amber' }]
            : []),
        ]}
        rightSlot={
          <>
            <Link
              to="/dashboard/teacher/attendance"
              className="inline-flex min-h-10 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-800 sm:text-sm dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Mark Attendance
            </Link>
            <Link
              to="/dashboard/teacher/announcements"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:text-sm dark:border-[#2b2e36] dark:bg-[#15171c] dark:text-[#e2e6ed] dark:hover:bg-[#1e2128]"
            >
              + Class Notice
            </Link>
          </>
        }
      />

      {loading ? (
        <Card><Loader label="Loading your teaching workspace..." /></Card>
      ) : error ? (
        <EmptyState title="Teaching overview unavailable" message={error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 2xl:grid-cols-6">
            <MetricTile
              label="My Classes"
              value={stats.classesCount ?? 0}
              detail={`${stats.subjectsCount ?? 0} subjects · ${stats.advisedClassesCount ?? 0} advisor`}
              icon="building"
              accent="blue"
            />
            <MetricTile
              label="Students Taught"
              value={stats.studentsCount ?? 0}
              detail="Active across assigned classes"
              icon="cap"
              accent="emerald"
            />
            <MetricTile
              label="Today's Lectures"
              value={stats.todayLecturesCount ?? 0}
              detail={
                stats.todayLecturesCount > 0
                  ? stats.pendingAttendanceTodayCount > 0
                    ? `${stats.pendingAttendanceTodayCount} attendance pending`
                    : 'All attendance marked'
                  : 'No classes today'
              }
              icon="clock"
              accent={stats.pendingAttendanceTodayCount > 0 ? 'amber' : 'emerald'}
            />
            <MetricTile
              label="Weekly Load"
              value={`${stats.weeklyPeriodsCount ?? 0}/${stats.maxLecturesPerWeek ?? 20}`}
              detail="Periods scheduled per week"
              icon="calendar"
              accent="violet"
            />
            <MetricTile
              label="Syllabus Done"
              value={`${syllabusSummary.averageCompletionPercentage ?? 0}%`}
              detail={`${syllabusSummary.onTrackCount ?? 0}/${syllabusSummary.totalPlans ?? 0} on pace`}
              badge={syllabusSummary.behindScheduleCount > 0 ? `${syllabusSummary.behindScheduleCount} behind` : ''}
              icon="book"
              accent={syllabusSummary.behindScheduleCount > 0 ? 'amber' : 'blue'}
            />
            <MetricTile
              label="Marks Coverage"
              value={`${stats.marksCoveragePercentage ?? 0}%`}
              detail="Students graded this term"
              icon="award"
              accent="rose"
            />
          </div>

          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
              Teaching Shortcuts
            </h2>
            <QuickActionGrid actions={quickActions} />
          </section>

          <div className="grid gap-5 xl:grid-cols-12">
            <div className="space-y-5 xl:col-span-7">
              <TodayScheduleTimeline
                schedule={overview?.todaySchedule || []}
                weekday={overview?.today?.weekday || ''}
                attendancePath="/dashboard/teacher/attendance"
                timetablePath="/dashboard/teacher/timetable"
              />

              <Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 sm:text-lg dark:text-[#f1f3f6]">
                      My Subjects · Syllabus &amp; Assessment Progress
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                      Delivered lectures, attendance sessions, and marks grading completion per subject.
                    </p>
                  </div>
                  <Link
                    to="/dashboard/teacher/syllabus"
                    className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Log lecture →
                  </Link>
                </div>

                {subjectProgress.length > 0 ? (
                  <div className="space-y-3">
                    {subjectProgress.map((sub) => (
                      <div
                        key={sub._id}
                        className="rounded-xl border border-slate-100 bg-slate-50/75 p-3.5 dark:border-[#242730] dark:bg-[#101216]"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-sm font-bold text-slate-900 dark:text-[#f1f3f6]">
                                {sub.name}
                              </p>
                              <Badge color="blue">{sub.code}</Badge>
                              <Badge color={sub.isLab ? 'amber' : 'purple'}>
                                {sub.isLab ? 'Practical / Lab' : sub.type}
                              </Badge>
                              {sub.hasPlan && (
                                <Badge color={sub.behindSchedule ? 'red' : 'green'}>
                                  {sub.behindSchedule ? `-${sub.shortfallLectures} behind` : 'On track'}
                                </Badge>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
                              {sub.classLabel} · {sub.sessionsRecorded} attendance log(s)
                              {sub.attendancePercentage !== null ? ` (${sub.attendancePercentage}% avg)` : ''}
                            </p>
                          </div>
                          <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-[#d1d6e0]">
                            Marks: {sub.marksEnteredCount}/{sub.studentsCount} ({sub.marksCoveragePercentage}%)
                          </span>
                        </div>

                        {sub.hasPlan && (
                          <div className="mt-2.5 space-y-1">
                            <div className="flex justify-between text-[11px] text-slate-500 dark:text-[#8a919e]">
                              <span>Syllabus: {sub.completedLectures}/{sub.minimumLectures} lectures</span>
                              <span className="font-semibold text-slate-700 dark:text-[#d1d6e0]">
                                {sub.completionPercentage}%
                              </span>
                            </div>
                            <ProgressMeter
                              value={sub.completionPercentage}
                              color={sub.behindSchedule ? 'amber' : 'emerald'}
                              heightClass="h-1.5"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-[#8a919e]">No teaching subjects assigned yet.</p>
                )}
              </Card>
            </div>

            <div className="space-y-5 xl:col-span-5">
              <Card className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-[#f1f3f6]">
                      Weekly Teaching Load
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                      Theory lectures and lab periods distributed across the week.
                    </p>
                  </div>
                  <Badge color="blue">{stats.weeklyPeriodsCount ?? 0} hrs/wk</Badge>
                </div>
                <OverviewBarChart
                  data={weeklyChartData}
                  height={210}
                  bars={[
                    { key: 'theory', label: 'Theory [L]', color: '#2563eb' },
                    { key: 'labs', label: 'Practical / Lab', color: '#f59e0b' },
                  ]}
                  emptyMessage="Timetable slots will appear once class schedules are generated."
                />
              </Card>

              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-[#f1f3f6]">
                      Attendance Shortage Watch (&lt; {threshold}%)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                      Students in your classes currently below threshold.
                    </p>
                  </div>
                  <Badge color={lowAttendanceStudents.length > 0 ? 'red' : 'green'}>
                    {stats.lowAttendanceStudentsCount ?? 0} flagged
                  </Badge>
                </div>

                {lowAttendanceStudents.length > 0 ? (
                  <div className="space-y-2">
                    {lowAttendanceStudents.slice(0, 5).map((item) => (
                      <div
                        key={item._id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-rose-200/70 bg-rose-50/55 px-3 py-2 text-xs dark:border-rose-500/25 dark:bg-rose-500/[0.08]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-900 dark:text-[#f1f3f6]">
                            {item.name} · <span className="font-medium text-slate-500">{item.rollNo}</span>
                          </p>
                          <p className="truncate text-[11px] text-slate-600 dark:text-[#b5bcc9]">
                            {item.classLabel} · {item.attended}/{item.total} lectures
                          </p>
                        </div>
                        <Badge color="red">{item.percentage}%</Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500 dark:border-[#242730] dark:text-[#8a919e]">
                    All students across your recorded sessions meet {threshold}% attendance.
                  </p>
                )}
              </Card>

              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-[#f1f3f6]">
                    Recent Attendance &amp; Leaves
                  </h2>
                  <Link
                    to="/dashboard/teacher/timetable?tab=availability"
                    className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Leaves →
                  </Link>
                </div>

                {recentSessions.length > 0 ? (
                  <div className="space-y-2">
                    {recentSessions.slice(0, 4).map((session) => (
                      <div
                        key={session._id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/75 px-3 py-2 text-xs dark:border-[#242730] dark:bg-[#101216]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-800 dark:text-[#f1f3f6]">
                            {session.subjectName} · Lec {session.lectureNo}
                          </p>
                          <p className="truncate text-[11px] text-slate-500 dark:text-[#8a919e]">
                            {session.classLabel} · {session.date}
                          </p>
                        </div>
                        <Badge color={session.percentage >= 75 ? 'green' : 'amber'}>
                          {session.presentCount}/{session.totalCount} ({session.percentage}%)
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-[#8a919e]">No attendance sessions recorded yet.</p>
                )}

                {myLeaves.length > 0 && (
                  <div className="space-y-1.5 border-t border-slate-100 pt-2.5 dark:border-[#242730]">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Upcoming Leave Requests
                    </p>
                    {myLeaves.map((leave) => (
                      <div key={leave._id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-slate-600 dark:text-[#b5bcc9]">
                          {leave.startDate} → {leave.endDate}
                          {leave.substituteName ? ` · Sub: ${leave.substituteName}` : ''}
                        </span>
                        <Badge color={leave.status === 'approved' ? 'green' : 'amber'} className="capitalize">
                          {leave.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>

          {classOverview.length ? (
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 sm:text-xl dark:text-[#f1f3f6]">
                    Assigned Classes
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
                    Your teaching sections, class incharge responsibilities, and quick workflows.
                  </p>
                </div>
              </div>
              <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {classOverview.map((schoolClass) => (
                  <Card className="flex flex-col justify-between space-y-3" key={schoolClass._id}>
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
                              {schoolClass.label}
                            </h3>
                            {schoolClass.isAdvisor && <Badge color="purple">Class Incharge</Badge>}
                          </div>
                          <p className="text-sm text-slate-500 dark:text-[#8a919e]">
                            {schoolClass.departmentName || schoolClass.departmentCode}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 dark:border dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-blue-300">
                          {schoolClass.studentsCount} students
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {schoolClass.subjects?.length ? (
                          schoolClass.subjects.map((sub) => (
                            <Badge key={sub._id} color="slate">
                              {sub.code || sub.name}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-xs text-slate-500 dark:text-[#8a919e]">
                            Advised section (no direct subjects)
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-[#242730]">
                      <Link
                        className="inline-flex min-h-9 items-center justify-center rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                        to="/dashboard/teacher/attendance"
                      >
                        Mark attendance
                      </Link>
                      <Link
                        className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-[#2b2e36] dark:bg-[#181b22] dark:text-[#e2e6ed] dark:hover:border-[#383c46] dark:hover:bg-[#22252c]"
                        to="/dashboard/teacher/marks"
                      >
                        Enter marks
                      </Link>
                      <Link
                        className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-[#2b2e36] dark:bg-[#181b22] dark:text-[#e2e6ed] dark:hover:border-[#383c46] dark:hover:bg-[#22252c]"
                        to="/dashboard/teacher/syllabus"
                      >
                        Syllabus
                      </Link>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          ) : (
            <EmptyState title="No classes assigned" message="Classes and subjects assigned to you will appear here." />
          )}

          <CampusPulseFeeds
            role="teacher"
            events={overview?.upcomingEvents || []}
            announcements={overview?.recentAnnouncements || []}
            eventsTitle="Upcoming Academic Events"
          />
        </>
      )}
    </div>
  )
}

export default TeacherDashboard
