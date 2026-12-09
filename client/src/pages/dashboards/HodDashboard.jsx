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

const hodQuickActions = [
  { label: 'Dept Faculty', hint: 'Directory & roles', to: '/dashboard/hod/teachers', icon: 'users', accent: 'violet' },
  { label: 'Dept Students', hint: 'Profiles & strength', to: '/dashboard/hod/students', icon: 'cap', accent: 'emerald' },
  { label: 'Timetables', hint: 'Dept classes & diff', to: '/dashboard/hod/timetable', icon: 'calendar', accent: 'amber' },
  { label: 'Syllabus Status', hint: 'Remind & log', to: '/dashboard/hod/syllabus', icon: 'book', accent: 'blue' },
  { label: 'Attendance', hint: 'Mark & history', to: '/dashboard/hod/attendance', icon: 'check', accent: 'emerald' },
  { label: 'Announcements', hint: 'Dept & class notice', to: '/dashboard/hod/announcements', icon: 'megaphone', accent: 'rose' },
  { label: 'Student Reports', hint: 'HOD escalations', to: '/dashboard/hod/reports', icon: 'clipboard', accent: 'amber' },
]

const ttStatusBadges = {
  published: { label: 'Published TT', color: 'green' },
  draft: { label: 'Draft TT', color: 'blue' },
  none: { label: 'No TT', color: 'slate' },
}

function HodDashboard({ user }) {
  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const liveDateTime = useLiveDateTimeLabel()
  const reportCounts = useReportCounts()

  const quickActions = useMemo(
    () =>
      hodQuickActions.map((item) =>
        item.to === '/dashboard/hod/reports'
          ? {
              ...item,
              hint: reportCounts.pendingAction > 0
                ? `${reportCounts.pendingAction} awaiting action`
                : reportCounts.total > 0
                  ? `${reportCounts.total} dept reports`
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
          const message = requestError.response?.data?.message || 'Unable to load your department overview.'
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
  useSocketEvent('faculty:leave-updated', triggerReload)
  useSocketEvent('timetable:updated', triggerReload)
  useSocketEvent('syllabus:updated', triggerReload)
  useSocketEvent('attendance:updated', triggerReload)
  useSocketEvent('marks:updated', triggerReload)
  useSocketEvent('announcement:created', triggerReload)
  useSocketEvent('event:updated', triggerReload)

  const classOverview = useMemo(() => overview?.classOverview || [], [overview])
  const classChartData = useMemo(
    () =>
      classOverview.map((cls) => ({
        label: cls.shortLabel || cls.label,
        attendance: cls.attendancePercentage ?? 0,
        syllabus: cls.avgSyllabusCompletion ?? 0,
        marks: cls.marksCoveragePercentage ?? 0,
      })),
    [classOverview],
  )

  const department = overview?.department
  const stats = overview?.stats || {}
  const syllabusSummary = overview?.syllabusSummary || {}
  const facultyWorkload = overview?.facultyWorkload || []
  const lowAttendanceAlerts = overview?.lowAttendanceAlerts || []
  const behindPlans = overview?.behindSyllabusPlans || []
  const deptLeaves = overview?.deptLeaves || []
  const myTeaching = overview?.myTeaching || { subjectsCount: 0, subjects: [], todaySchedule: [] }
  const threshold = overview?.attendanceThreshold ?? 75

  return (
    <div className="space-y-6">
      <DashboardWelcome
        title={department?.name ? `${department.name} · HOD` : 'Head of Department'}
        user={user}
        subtitle={
          department?.name
            ? `Department governance for ${department.name} (${department.code}), academic health across every section, and your personal teaching schedule.`
            : 'Department classes, syllabus completion, students, timetables, and teaching tools.'
        }
        metadata={[
          ...(department?.code ? [{ label: `Dept ${department.code}`, dot: 'blue' }] : []),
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
          ...(stats.lowAttendanceStudentsCount > 0
            ? [{ label: `${stats.lowAttendanceStudentsCount} attendance alerts`, dot: 'amber' }]
            : []),
        ]}
        rightSlot={
          <>
            <Link
              to="/dashboard/hod/announcements"
              className="inline-flex min-h-10 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-800 sm:text-sm dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              + Post Dept Notice
            </Link>
            <Link
              to="/dashboard/hod/timetable"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:text-sm dark:border-[#2b2e36] dark:bg-[#15171c] dark:text-[#e2e6ed] dark:hover:bg-[#1e2128]"
            >
              Class Timetables
            </Link>
          </>
        }
      />

      {loading ? (
        <Card><Loader label="Loading department overview..." /></Card>
      ) : error ? (
        <EmptyState title="Department overview unavailable" message={error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 2xl:grid-cols-6">
            <MetricTile
              label="Dept Classes"
              value={stats.classesCount ?? 0}
              detail={`${stats.publishedClassesCount ?? 0} published timetables`}
              icon="building"
              accent="blue"
            />
            <MetricTile
              label="Faculty Team"
              value={stats.facultyCount ?? 0}
              detail={`${stats.subjectsCount ?? 0} dept subjects`}
              badge={stats.onLeaveTodayCount > 0 ? `${stats.onLeaveTodayCount} on leave` : ''}
              icon="users"
              accent="violet"
            />
            <MetricTile
              label="Dept Students"
              value={stats.studentsCount ?? 0}
              detail={`Active in ${overview?.activeTerm === 'even' ? 'Even' : 'Odd'} term`}
              icon="cap"
              accent="emerald"
            />
            <MetricTile
              label="Avg Attendance"
              value={`${stats.avgAttendancePercentage ?? 0}%`}
              detail={`${stats.lowAttendanceStudentsCount ?? 0} below ${threshold}%`}
              icon="check"
              accent={stats.lowAttendanceStudentsCount > 0 ? 'amber' : 'emerald'}
            />
            <MetricTile
              label="Syllabus Done"
              value={`${syllabusSummary.averageCompletionPercentage ?? 0}%`}
              detail={`${syllabusSummary.onTrackCount ?? 0}/${syllabusSummary.totalPlans ?? 0} on track`}
              badge={syllabusSummary.behindScheduleCount > 0 ? `${syllabusSummary.behindScheduleCount} behind` : ''}
              icon="book"
              accent={syllabusSummary.behindScheduleCount > 0 ? 'amber' : 'blue'}
            />
            <MetricTile
              label="My Lectures Today"
              value={myTeaching.todaySchedule?.length ?? 0}
              detail={`${myTeaching.subjectsCount ?? 0} personal subjects`}
              icon="clock"
              accent="rose"
            />
          </div>

          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
              Department Shortcuts
            </h2>
            <QuickActionGrid actions={quickActions} />
          </section>

          <div className="grid gap-5 xl:grid-cols-12">
            <div className="space-y-5 xl:col-span-7">
              <Card className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 sm:text-lg dark:text-[#f1f3f6]">
                      Class-wise Academic Progress
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                      Attendance percentage, syllabus completion, and marks entry coverage per class.
                    </p>
                  </div>
                  <Badge color="blue">{classOverview.length} sections</Badge>
                </div>
                <OverviewBarChart
                  data={classChartData}
                  yDomain={[0, 100]}
                  bars={[
                    { key: 'attendance', label: 'Attendance', color: '#10b981', unit: '%' },
                    { key: 'syllabus', label: 'Syllabus Done', color: '#2563eb', unit: '%' },
                    { key: 'marks', label: 'Marks Coverage', color: '#8b5cf6', unit: '%' },
                  ]}
                  emptyMessage="No department classes configured yet."
                />
              </Card>

              <TodayScheduleTimeline
                schedule={myTeaching.todaySchedule || []}
                weekday={overview?.today?.weekday || ''}
                attendancePath="/dashboard/hod/attendance"
                timetablePath="/dashboard/hod/timetable?tab=my-schedule"
              />
            </div>

            <div className="space-y-5 xl:col-span-5">
              <Card className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-[#f1f3f6]">
                      Faculty Workload &amp; Leaves
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                      Weekly teaching load vs quota across department faculty.
                    </p>
                  </div>
                  <Link
                    to="/dashboard/hod/teachers"
                    className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Directory →
                  </Link>
                </div>

                {facultyWorkload.length > 0 ? (
                  <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                    {facultyWorkload.map((member) => (
                      <div
                        key={member._id}
                        className="rounded-xl border border-slate-100 bg-slate-50/75 p-3 dark:border-[#242730] dark:bg-[#101216]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-[#f1f3f6]">
                            <span>{member.name}</span>
                            {member.role === 'hod' && <Badge color="purple">HOD</Badge>}
                            {member.onLeaveToday && <Badge color="red">On leave</Badge>}
                            {!member.onLeaveToday && member.pendingLeaveCount > 0 && (
                              <Badge color="amber">Leave pending</Badge>
                            )}
                          </div>
                          <span className="font-semibold tabular-nums text-slate-600 dark:text-[#b5bcc9]">
                            {member.weeklyAssigned}/{member.maxLecturesPerWeek} hrs · {member.subjectsCount} subj
                          </span>
                        </div>
                        <div className="mt-2">
                          <ProgressMeter
                            value={member.utilizationPercentage}
                            color={
                              member.utilizationPercentage >= 95
                                ? 'amber'
                                : member.utilizationPercentage >= 60
                                  ? 'blue'
                                  : 'emerald'
                            }
                            heightClass="h-1.5"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-[#8a919e]">No faculty members in department.</p>
                )}

                {deptLeaves.length > 0 && (
                  <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-[#242730]">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Upcoming / Pending Department Leaves
                    </p>
                    {deptLeaves.slice(0, 3).map((leave) => (
                      <div key={leave._id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-slate-700 dark:text-[#d1d6e0]">
                          {leave.teacherName} ({leave.startDate} → {leave.endDate})
                        </span>
                        <Badge color={leave.status === 'approved' ? 'green' : 'amber'} className="capitalize">
                          {leave.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-[#f1f3f6]">
                      Attendance Shortage Watch (&lt; {threshold}%)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                      Students at risk of attendance shortage across department classes.
                    </p>
                  </div>
                  <Badge color={lowAttendanceAlerts.length > 0 ? 'red' : 'green'}>
                    {stats.lowAttendanceStudentsCount ?? 0} flagged
                  </Badge>
                </div>

                {lowAttendanceAlerts.length > 0 ? (
                  <div className="space-y-2">
                    {lowAttendanceAlerts.slice(0, 5).map((item) => (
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
                    No department students below the {threshold}% attendance threshold.
                  </p>
                )}
              </Card>
            </div>
          </div>

          {behindPlans.length > 0 && (
            <Card className="space-y-3 border-amber-200/90 bg-amber-50/40 dark:border-amber-500/30 dark:bg-amber-500/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-amber-900 dark:text-amber-300">
                    Syllabus Lag Alerts ({syllabusSummary.behindScheduleCount} behind pace)
                  </h2>
                  <p className="text-xs text-amber-800/80 dark:text-amber-200/80">
                    Department subjects trailing expected lecture progress.
                  </p>
                </div>
                <Link
                  to="/dashboard/hod/syllabus"
                  className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-200 hover:bg-amber-50 dark:bg-[#181b22] dark:text-amber-300 dark:ring-amber-500/30"
                >
                  Send Reminders →
                </Link>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {behindPlans.map((plan) => (
                  <div
                    key={plan._id}
                    className="rounded-xl border border-amber-200/70 bg-white/85 p-3 text-xs dark:border-amber-500/25 dark:bg-[#15171c]/90"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-slate-900 dark:text-[#f1f3f6]">
                        {plan.subjectName} {plan.subjectCode ? `(${plan.subjectCode})` : ''}
                      </p>
                      <Badge color="red">-{plan.shortfallLectures} lec</Badge>
                    </div>
                    <p className="mt-1 text-slate-500 dark:text-[#8a919e]">
                      {plan.classLabel} · {plan.teacherName} ({plan.completionPercentage}%)
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900 sm:text-xl dark:text-[#f1f3f6]">
                  Department Classes &amp; Academic Readiness
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
                  Timetable status, attendance health, marks coverage, and syllabus completion per section.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/dashboard/hod/syllabus"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-[#2b2e36] dark:bg-[#15171c] dark:text-[#d1d6e0] dark:hover:bg-[#1d2028]"
                >
                  Full Syllabus Tracker
                </Link>
                <Link
                  to="/dashboard/hod/timetable"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-[#2b2e36] dark:bg-[#15171c] dark:text-[#d1d6e0] dark:hover:bg-[#1d2028]"
                >
                  All Class Timetables
                </Link>
              </div>
            </div>

            {classOverview.length ? (
              <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {classOverview.map((schoolClass) => {
                  const ttMeta = ttStatusBadges[schoolClass.timetableStatus] || ttStatusBadges.none
                  return (
                    <Card className="flex flex-col justify-between space-y-4" key={schoolClass._id}>
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-slate-900 dark:text-[#f1f3f6]">
                              {schoolClass.label}
                            </h3>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
                              Advisor: {schoolClass.advisorName}
                            </p>
                          </div>
                          <div className="flex flex-wrap justify-end gap-1">
                            <Badge color={ttMeta.color}>{ttMeta.label}</Badge>
                            {schoolClass.behindPlansCount > 0 && (
                              <Badge color="yellow">{schoolClass.behindPlansCount} behind</Badge>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-4 gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs dark:bg-[#101216]">
                          <div>
                            <span className="block text-[10px] uppercase text-slate-400">Students</span>
                            <strong className="text-slate-800 dark:text-[#f1f3f6]">{schoolClass.studentsCount}</strong>
                          </div>
                          <div>
                            <span className="block text-[10px] uppercase text-slate-400">Att. Avg</span>
                            <strong className="text-slate-800 dark:text-[#f1f3f6]">
                              {schoolClass.hasAttendanceData ? `${schoolClass.attendancePercentage}%` : '—'}
                            </strong>
                          </div>
                          <div>
                            <span className="block text-[10px] uppercase text-slate-400">Syllabus</span>
                            <strong className="text-slate-800 dark:text-[#f1f3f6]">
                              {schoolClass.hasSyllabusPlans ? `${schoolClass.avgSyllabusCompletion}%` : '—'}
                            </strong>
                          </div>
                          <div>
                            <span className="block text-[10px] uppercase text-slate-400">Marks</span>
                            <strong className="text-slate-800 dark:text-[#f1f3f6]">
                              {schoolClass.marksCoveragePercentage}%
                            </strong>
                          </div>
                        </div>

                        {schoolClass.hasSyllabusPlans && (
                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] text-slate-500 dark:text-[#8a919e]">
                              <span>Syllabus Pace ({schoolClass.subjectsCount} subjects)</span>
                              <span className="font-semibold text-slate-700 dark:text-[#d1d6e0]">
                                {schoolClass.avgSyllabusCompletion}%
                              </span>
                            </div>
                            <ProgressMeter
                              value={schoolClass.avgSyllabusCompletion}
                              color={schoolClass.behindPlansCount > 0 ? 'amber' : 'emerald'}
                              heightClass="h-1.5"
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 text-xs font-semibold dark:border-[#242730]">
                        <Link
                          className="text-blue-700 hover:underline dark:text-blue-400"
                          to={`/dashboard/hod/timetable?class=${schoolClass._id}`}
                        >
                          Timetable
                        </Link>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <Link
                          className="text-blue-700 hover:underline dark:text-blue-400"
                          to={`/dashboard/hod/syllabus?class=${schoolClass._id}`}
                        >
                          Syllabus
                        </Link>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <Link
                          className="text-blue-700 hover:underline dark:text-blue-400"
                          to={`/dashboard/hod/students?class=${schoolClass._id}`}
                        >
                          Students ({schoolClass.studentsCount})
                        </Link>
                      </div>
                    </Card>
                  )
                })}
              </div>
            ) : (
              <EmptyState
                title="No classes in department"
                message="Classes assigned to your department will appear here."
              />
            )}
          </section>

          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 sm:text-xl dark:text-[#f1f3f6]">
                Subjects I Teach ({myTeaching.subjects?.length || 0})
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
                Your direct teaching assignments for attendance, marks entry, and syllabus progress logging.
              </p>
            </div>
            {myTeaching.subjects?.length ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {myTeaching.subjects.map((subject) => (
                  <Card key={subject._id} className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-[#f1f3f6]">{subject.name}</p>
                        <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                          {subject.code} · {subject.classLabel}
                        </p>
                      </div>
                      <Badge color={subject.isLab ? 'amber' : 'blue'}>
                        {subject.isLab ? 'Lab' : subject.type || 'Theory'}
                      </Badge>
                    </div>
                    <ProgressMeter
                      value={subject.completionPercentage}
                      color={subject.behindSchedule ? 'amber' : 'blue'}
                      heightClass="h-1.5"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-semibold text-blue-700 dark:text-blue-400">
                      <div className="flex gap-3">
                        <Link className="hover:underline" to="/dashboard/hod/attendance">Attendance</Link>
                        <Link className="hover:underline" to="/dashboard/hod/marks">Marks</Link>
                        <Link className="hover:underline" to="/dashboard/hod/syllabus">Syllabus</Link>
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-[#8a919e]">
                        {subject.completionPercentage}% done
                      </span>
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <Card>
                <p className="text-sm text-slate-500 dark:text-[#8a919e]">
                  No subjects are directly assigned to you yet. Department classes, students, and timetables remain available above.
                </p>
              </Card>
            )}
          </section>

          <CampusPulseFeeds
            role="hod"
            events={overview?.upcomingEvents || []}
            announcements={overview?.recentAnnouncements || []}
            eventsTitle="Upcoming Department & Campus Events"
          />
        </>
      )}
    </div>
  )
}

export default HodDashboard
