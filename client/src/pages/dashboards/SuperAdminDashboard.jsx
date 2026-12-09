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
import Input from '../../components/ui/Input'
import Loader from '../../components/ui/Loader'
import DashboardWelcome from '../../components/dashboard/DashboardWelcome'
import {
  AnnouncementsCard,
  EventsCard,
  MetricTile,
  OverviewBarChart,
  QuickActionGrid,
} from '../../components/dashboard/DashboardWidgets'
import { formatClassLabel, sortClassesBySemester } from '../../utils/classDisplay'

const adminQuickActions = [
  { label: 'Departments', hint: 'HODs & structure', to: '/dashboard/superadmin/departments', icon: 'building', accent: 'blue' },
  { label: 'Classes', hint: 'Active term sections', to: '/dashboard/superadmin/classes', icon: 'cap', accent: 'emerald' },
  { label: 'Syllabus Plan', hint: 'Lecture pacing', to: '/dashboard/superadmin/syllabus', icon: 'book', accent: 'violet' },
  { label: 'Timetables', hint: 'Generate & publish', to: '/dashboard/superadmin/timetable', icon: 'calendar', accent: 'amber' },
  { label: 'Leave Approvals', hint: 'Faculty substitutes', to: '/dashboard/superadmin/timetable?tab=faculty', icon: 'clock', accent: 'rose' },
  { label: 'Announcements', hint: 'Broadcast notices', to: '/dashboard/superadmin/announcements', icon: 'megaphone', accent: 'blue' },
  { label: 'Student Reports', hint: 'Admin escalations', to: '/dashboard/superadmin/reports', icon: 'clipboard', accent: 'amber' },
]

function getId(value) {
  return String(value?._id || value || '')
}

function getActiveTermLabel(activeTerm) {
  return activeTerm === 'even'
    ? 'Even Semester · 11 Jan–31 Jul'
    : 'Odd Semester · 1 Aug–10 Jan'
}

function SuperAdminDashboard({ user }) {
  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [chartMode, setChartMode] = useState('academic')
  const [deptSearch, setDeptSearch] = useState('')
  const liveDateTime = useLiveDateTimeLabel()
  const reportCounts = useReportCounts()

  const quickActions = useMemo(
    () =>
      adminQuickActions.map((item) =>
        item.to === '/dashboard/superadmin/reports'
          ? {
              ...item,
              hint: reportCounts.pendingAction > 0
                ? `${reportCounts.pendingAction} awaiting Admin`
                : reportCounts.total > 0
                  ? `${reportCounts.total} escalated reports`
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
          const message = requestError.response?.data?.message || 'Unable to load the university overview.'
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
  useSocketEvent('announcement:created', triggerReload)
  useSocketEvent('event:updated', triggerReload)
  useSocketEvent('attendance:updated', triggerReload)

  const departmentMetrics = useMemo(() => overview?.departmentMetrics || [], [overview])
  const departments = useMemo(() => overview?.departments || [], [overview])
  const classes = useMemo(() => overview?.classes || [], [overview])
  const subjects = useMemo(() => overview?.subjects || [], [overview])

  const chartData = useMemo(
    () =>
      departmentMetrics.map((dept) => ({
        label: dept.code || dept.name,
        avgSyllabus: dept.avgSyllabusCompletion || 0,
        attendance: dept.attendancePercentage ?? 0,
        students: dept.studentsCount || 0,
        faculty: dept.facultyCount || 0,
      })),
    [departmentMetrics],
  )

  const filteredDepartments = useMemo(() => {
    const query = deptSearch.trim().toLowerCase()
    if (!query) return departments
    return departments.filter((dept) => {
      const deptId = getId(dept._id)
      const deptClasses = classes.filter((c) => getId(c.department) === deptId)
      const haystack = [
        dept.name,
        dept.code,
        dept.hod?.name,
        ...deptClasses.map((c) => `${formatClassLabel(c)} ${c.advisor?.name || ''}`),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(query)
    })
  }, [departments, classes, deptSearch])

  const stats = overview?.stats || {}
  const ttSummary = overview?.timetableSummary || {}
  const roomsSummary = overview?.roomsSummary || {}
  const syllabusSummary = overview?.syllabusSummary || {}
  const attSummary = overview?.attendanceSummary || {}
  const pendingLeaves = overview?.pendingLeaves || []
  const behindPlans = overview?.behindSyllabusPlans || []
  const metricLookup = new Map(departmentMetrics.map((item) => [item._id, item]))
  const activeTermLabel = getActiveTermLabel(overview?.activeTerm)

  return (
    <div className="space-y-6">
      <DashboardWelcome
        title="Super Admin"
        user={user}
        subtitle="University-wide academic governance, announcements, timetable readiness, and department oversight."
        metadata={[
          ...(overview?.academicYear ? [{ label: `Academic Year ${overview.academicYear}`, dot: 'blue' }] : []),
          ...(overview?.activeTerm ? [{ label: activeTermLabel, dot: 'emerald' }] : []),
          { label: liveDateTime },
          ...(stats.pendingLeavesCount > 0 ? [{ label: `${stats.pendingLeavesCount} pending leaves`, dot: 'amber' }] : []),
        ]}
        rightSlot={
          <>
            <Link
              to="/dashboard/superadmin/announcements"
              className="inline-flex min-h-10 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-800 sm:text-sm dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              + Post Announcement
            </Link>
            <Link
              to="/dashboard/superadmin/timetable"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:text-sm dark:border-[#2b2e36] dark:bg-[#15171c] dark:text-[#e2e6ed] dark:hover:bg-[#1e2128]"
            >
              Timetable Control
            </Link>
          </>
        }
      />

      {loading ? (
        <Card><Loader label="Loading university overview..." /></Card>
      ) : error ? (
        <EmptyState title="Overview unavailable" message={error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
            <MetricTile
              label="Departments"
              value={stats.departmentsCount ?? 0}
              detail={`${stats.classesCount ?? 0} active classes · ${stats.subjectsCount ?? 0} subjects`}
              icon="building"
              accent="blue"
            />
            <MetricTile
              label="Faculty"
              value={stats.facultyCount ?? 0}
              detail={`${stats.hodCount ?? 0} HODs · ${stats.teacherCount ?? 0} teachers`}
              badge={stats.onLeaveTodayCount > 0 ? `${stats.onLeaveTodayCount} on leave` : ''}
              icon="users"
              accent="violet"
            />
            <MetricTile
              label="Students"
              value={stats.studentsCount ?? 0}
              detail={`${stats.alumniCount ?? 0} alumni records`}
              icon="cap"
              accent="emerald"
            />
            <MetricTile
              label="Timetables"
              value={`${ttSummary.publishedClasses ?? 0}/${ttSummary.totalClasses ?? 0}`}
              detail={`${ttSummary.draftClasses ?? 0} draft · ${ttSummary.unscheduledClasses ?? 0} open`}
              icon="calendar"
              accent={ttSummary.revalidationRequiredCount > 0 ? 'rose' : 'amber'}
            />
            <MetricTile
              label="Syllabus"
              value={`${syllabusSummary.averageCompletionPercentage ?? 0}%`}
              detail={`Attendance avg ${attSummary.averagePercentage ?? 0}%`}
              badge={syllabusSummary.behindScheduleCount > 0 ? `${syllabusSummary.behindScheduleCount} behind` : ''}
              icon="check"
              accent="emerald"
            />
          </div>

          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
              Quick Administration Actions
            </h2>
            <QuickActionGrid actions={quickActions} />
          </section>

          <div className="grid gap-5 xl:grid-cols-12">
            <Card className="space-y-4 xl:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 sm:text-lg dark:text-[#f1f3f6]">
                    Department Performance &amp; Strength
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                    {chartMode === 'academic'
                      ? `Average syllabus completion and attendance percentage (${overview.activeTerm === 'even' ? 'Even' : 'Odd'} semesters).`
                      : 'Active enrolled student headcount and faculty deployment per department.'}
                  </p>
                </div>
                <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold dark:border-[#2b2e36] dark:bg-[#101216]">
                  <button
                    type="button"
                    onClick={() => setChartMode('academic')}
                    className={`rounded-lg px-2.5 py-1 transition ${
                      chartMode === 'academic'
                        ? 'bg-white text-blue-700 shadow-sm dark:bg-[#1c2029] dark:text-blue-400'
                        : 'text-slate-600 dark:text-[#8a919e]'
                    }`}
                  >
                    Academic %
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('headcount')}
                    className={`rounded-lg px-2.5 py-1 transition ${
                      chartMode === 'headcount'
                        ? 'bg-white text-blue-700 shadow-sm dark:bg-[#1c2029] dark:text-blue-400'
                        : 'text-slate-600 dark:text-[#8a919e]'
                    }`}
                  >
                    Headcount
                  </button>
                </div>
              </div>

              {chartMode === 'academic' ? (
                <OverviewBarChart
                  data={chartData}
                  yDomain={[0, 100]}
                  bars={[
                    { key: 'avgSyllabus', label: 'Syllabus Done', color: '#2563eb', unit: '%' },
                    { key: 'attendance', label: 'Avg Attendance', color: '#10b981', unit: '%' },
                  ]}
                  emptyMessage="Department analytics will appear once active classes and syllabus plans exist."
                />
              ) : (
                <OverviewBarChart
                  data={chartData}
                  bars={[
                    { key: 'students', label: 'Students', color: '#3b82f6' },
                    { key: 'faculty', label: 'Faculty', color: '#8b5cf6' },
                  ]}
                  emptyMessage="Add students and faculty to visualize department distribution."
                />
              )}

              <div className="grid grid-cols-3 gap-2.5 border-t border-slate-100 pt-3 text-xs dark:border-[#242730]">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-[#242730] dark:bg-[#101216]">
                  <span className="block text-[10px] font-bold uppercase text-slate-400">Rooms Ready</span>
                  <strong className="mt-1 block text-base text-slate-900 dark:text-white">
                    {roomsSummary.availableRooms ?? 0}/{roomsSummary.totalRooms ?? 0}
                  </strong>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-[#242730] dark:bg-[#101216]">
                  <span className="block text-[10px] font-bold uppercase text-slate-400">Room Capacity</span>
                  <strong className="mt-1 block text-base text-slate-900 dark:text-white">
                    {roomsSummary.totalCapacity ?? 0} seats
                  </strong>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-[#242730] dark:bg-[#101216]">
                  <span className="block text-[10px] font-bold uppercase text-slate-400">Attendance Logs</span>
                  <strong className="mt-1 block text-base text-slate-900 dark:text-white">
                    {attSummary.totalSessionsRecorded ?? 0} sessions
                  </strong>
                </div>
              </div>
            </Card>

            <div className="space-y-5 xl:col-span-5">
              <AnnouncementsCard
                role="superadmin"
                announcements={overview?.recentAnnouncements || []}
                canPost
              />

              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-[#f1f3f6]">
                      Pending Faculty Leaves
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                      Requests awaiting approval or substitute assignment.
                    </p>
                  </div>
                  <Badge color={pendingLeaves.length > 0 ? 'amber' : 'green'}>
                    {stats.pendingLeavesCount ?? 0} pending
                  </Badge>
                </div>

                {pendingLeaves.length > 0 ? (
                  <div className="space-y-2">
                    {pendingLeaves.slice(0, 4).map((leave) => (
                      <div
                        key={leave._id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/60 px-3 py-2 text-xs dark:border-amber-500/30 dark:bg-amber-500/[0.08]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-900 dark:text-[#f1f3f6]">
                            {leave.teacherName} {leave.departmentCode ? `(${leave.departmentCode})` : ''}
                          </p>
                          <p className="truncate text-[11px] text-slate-600 dark:text-[#b5bcc9]">
                            {leave.startDate} → {leave.endDate} · {leave.affectedSlotsCount} class slot(s)
                          </p>
                        </div>
                        <Link
                          to="/dashboard/superadmin/timetable?tab=faculty"
                          className="shrink-0 rounded-lg bg-white px-2.5 py-1 font-semibold text-blue-700 ring-1 ring-slate-200 hover:bg-blue-50 dark:bg-[#181b22] dark:text-blue-400 dark:ring-[#2b2e36]"
                        >
                          Review
                        </Link>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500 dark:border-[#242730] dark:text-[#8a919e]">
                    No pending faculty leave approvals right now.
                  </p>
                )}

                {ttSummary.revalidationRequiredCount > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/75 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                    <span>{ttSummary.revalidationRequiredCount} class timetable(s) need revalidation</span>
                    <Link className="font-bold underline" to="/dashboard/superadmin/timetable">
                      Open
                    </Link>
                  </div>
                )}
              </Card>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-12">
            <div className="xl:col-span-6">
              <EventsCard role="superadmin" events={overview?.upcomingEvents || []} />
            </div>

            <Card className="space-y-3 xl:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 sm:text-lg dark:text-[#f1f3f6]">
                    Syllabus Alert Watchlist ({syllabusSummary.behindScheduleCount ?? 0} behind pace)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                    Active {overview.activeTerm === 'even' ? 'Even' : 'Odd'} semester subjects trailing expected pace.
                  </p>
                </div>
                <Link
                  to="/dashboard/superadmin/syllabus"
                  className="shrink-0 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                >
                  Open Tracker →
                </Link>
              </div>

              {behindPlans.length > 0 ? (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {behindPlans.map((plan) => (
                    <div
                      key={plan._id}
                      className="rounded-xl border border-amber-200/70 bg-amber-50/50 p-3 text-xs dark:border-amber-500/25 dark:bg-amber-500/[0.07]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-bold text-slate-900 dark:text-[#f1f3f6]">
                          {plan.subjectName} {plan.subjectCode ? `(${plan.subjectCode})` : ''}
                        </p>
                        <Badge color="red">-{plan.shortfallLectures} lec</Badge>
                      </div>
                      <p className="mt-1 text-slate-500 dark:text-[#8a919e]">
                        {plan.departmentCode} · {plan.classLabel} · {plan.teacherName}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-[#242730] dark:text-[#8a919e]">
                  All active-term syllabus plans are currently on schedule.
                </p>
              )}
            </Card>
          </div>

          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 sm:text-xl dark:text-[#f1f3f6]">
                    Departments &amp; Class Incharges
                  </h2>
                  <Badge color="blue">
                    {overview.activeTerm === 'even' ? 'Even Sems (2, 4, 6, 8)' : 'Odd Sems (1, 3, 5, 7)'}
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
                  Head of department, class advisors, timetable coverage, and subject teachers for active semesters.
                </p>
              </div>
              {departments.length > 0 && (
                <div className="w-full sm:w-72">
                  <Input
                    id="admin-dept-search"
                    placeholder="Filter dept, HOD, class, or incharge..."
                    value={deptSearch}
                    onChange={(event) => setDeptSearch(event.target.value)}
                  />
                </div>
              )}
            </div>

            {filteredDepartments.length ? (
              <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {filteredDepartments.map((department) => {
                  const deptId = getId(department._id)
                  const deptMetrics = metricLookup.get(deptId)
                  const departmentClasses = sortClassesBySemester(
                    classes.filter((schoolClass) => getId(schoolClass.department) === deptId),
                  )
                  return (
                    <Card key={department._id} className="space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <Link
                            className="text-lg font-bold text-blue-800 hover:underline dark:text-blue-400"
                            to={`/dashboard/superadmin/departments?department=${department._id}`}
                          >
                            {department.name}
                          </Link>
                          <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-[#8a919e]">
                            {department.code} · {departmentClasses.length} active classes · {deptMetrics?.studentsCount ?? 0} students
                          </p>
                        </div>
                        <div className="text-right">
                          <Badge color="blue">HOD: {department.hod?.name || 'Not assigned'}</Badge>
                          {deptMetrics && (
                            <p className="mt-1 text-[11px] font-medium text-slate-500 dark:text-[#8a919e]">
                              Syllabus {deptMetrics.avgSyllabusCompletion}% · TT {deptMetrics.publishedTimetablesCount}/{departmentClasses.length}
                            </p>
                          )}
                        </div>
                      </div>
                      {departmentClasses.length ? (
                        <div className="divide-y divide-slate-100 dark:divide-[#242730]">
                          {departmentClasses.map((schoolClass) => {
                            const classSubjects = subjects.filter(
                              (subject) => getId(subject.class) === getId(schoolClass._id),
                            )
                            const classTeachers = [...new Set(
                              classSubjects.map((subject) => subject.teacher?.name).filter(Boolean),
                            )]
                            return (
                              <div className="py-3 first:pt-0 last:pb-0" key={schoolClass._id}>
                                <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
                                  <span className="font-semibold text-slate-800 dark:text-[#f1f3f6]">
                                    {formatClassLabel(schoolClass)}
                                  </span>
                                  <span className="text-slate-600 dark:text-[#b5bcc9]">
                                    Incharge: {schoolClass.advisor?.name || 'Not assigned'}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
                                  Teachers: {classTeachers.length ? classTeachers.join(', ') : 'Not assigned'}
                                </p>
                              </div>
                            )
                          })}
                        </div>
                      ) : (
                        <p className="text-sm text-slate-500 dark:text-[#8a919e]">No active classes in this department for current term.</p>
                      )}
                    </Card>
                  )
                })}
              </div>
            ) : (
              <EmptyState
                title={departments.length ? 'No matching departments' : 'No departments yet'}
                message={
                  departments.length
                    ? 'Try clearing your filter to view all departments.'
                    : 'Create a department to begin organizing classes.'
                }
              />
            )}
          </section>
        </>
      )}
    </div>
  )
}

export default SuperAdminDashboard
