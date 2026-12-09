import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../services/api'
import useAuth from '../context/useAuth'
import useSocketEvent from '../hooks/useSocketEvent'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import EmptyState from '../components/ui/EmptyState'
import Input from '../components/ui/Input'
import Loader from '../components/ui/Loader'
import Modal from '../components/ui/Modal'
import Select from '../components/ui/Select'
import { MetricTile } from '../components/dashboard/DashboardWidgets'
import { formatClassLabel } from '../utils/classDisplay'

const CATEGORY_OPTIONS = [
  { value: 'academic', label: 'Academic & Syllabus' },
  { value: 'attendance', label: 'Attendance Discrepancy' },
  { value: 'classroom_facility', label: 'Classroom & Lab Facility' },
  { value: 'timetable', label: 'Timetable & Schedule Clash' },
  { value: 'faculty_teaching', label: 'Course Delivery & Teaching' },
  { value: 'hostel_transport', label: 'Hostel & Transportation' },
  { value: 'fee_accounts', label: 'Fees & Accounts' },
  { value: 'harassment_discipline', label: 'Discipline & Grievance' },
  { value: 'other', label: 'Other General Issue' },
]

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
]

const STATUS_BADGE = {
  raised: { label: 'Raised', color: 'amber' },
  fixed: { label: 'Fixed', color: 'green' },
  cancelled: { label: 'Cancelled', color: 'red' },
}

const PRIORITY_BADGE = {
  low: { label: 'Low', color: 'slate' },
  medium: { label: 'Medium', color: 'blue' },
  high: { label: 'High', color: 'amber' },
  urgent: { label: 'Urgent', color: 'red' },
}

const LEVEL_STEPS = [
  { key: 'advisor', short: 'Class Advisor', full: '1. Class Advisor' },
  { key: 'hod', short: 'HOD', full: '2. HOD' },
  { key: 'admin', short: 'Admin', full: '3. Admin' },
]

const LEVEL_INDEX = {
  advisor: 0,
  hod: 1,
  admin: 2,
}

function getCategoryLabel(value) {
  return CATEGORY_OPTIONS.find((opt) => opt.value === value)?.label || value
}

function getStageBadge(report) {
  if (report.status === 'fixed') {
    const resolver = LEVEL_STEPS.find((s) => s.key === report.currentLevel)?.short || 'Staff'
    return { label: `Fixed by ${resolver}`, color: 'green' }
  }
  if (report.status === 'cancelled') {
    const who = report.cancelledByRole === 'student' ? 'Student' : (LEVEL_STEPS.find((s) => s.key === report.currentLevel)?.short || 'Staff')
    return { label: `Cancelled by ${who}`, color: 'slate' }
  }
  if (report.currentLevel === 'advisor') return { label: 'At Class Advisor', color: 'blue' }
  if (report.currentLevel === 'hod') return { label: 'Promoted to HOD', color: 'purple' }
  return { label: 'Promoted to Admin', color: 'red' }
}

function formatDateTime(value) {
  if (!value) return '—'
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function getErrorMessage(error, fallback) {
  return error.response?.data?.errors?.[0]?.msg || error.response?.data?.message || fallback
}

function EscalationStepper({ report }) {
  const activeIdx = LEVEL_INDEX[report.currentLevel] ?? 0
  const reached = new Set(report.reachedLevels || [report.currentLevel])
  const isFixed = report.status === 'fixed'
  const isCancelled = report.status === 'cancelled'

  return (
    <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-[#242730] dark:bg-[#101216]">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
        <span>Escalation Chain: Class Advisor → HOD → Admin</span>
        <span className={isFixed ? 'text-emerald-600 dark:text-emerald-400' : isCancelled ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}>
          {isFixed ? 'Outcome: Fixed' : isCancelled ? 'Outcome: Cancelled' : 'Status: Raised (Open)'}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {LEVEL_STEPS.map((step, idx) => {
          const isCurrent = idx === activeIdx && report.status === 'raised'
          const wasPassed = (idx < activeIdx || reached.has(step.key)) && !isCurrent
          const resolvedHere = (isFixed || isCancelled) && idx === activeIdx

          let pillClass =
            'border-slate-200 bg-white text-slate-400 dark:border-[#262a34] dark:bg-[#15171c] dark:text-[#6b7280]'
          let dotClass = 'bg-slate-300 dark:bg-slate-600'
          if (resolvedHere && isFixed) {
            pillClass = 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300'
            dotClass = 'bg-emerald-500'
          } else if (resolvedHere && isCancelled) {
            pillClass = 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300'
            dotClass = 'bg-rose-500'
          } else if (isCurrent) {
            pillClass = 'border-blue-400 bg-blue-50 text-blue-800 ring-2 ring-blue-500/15 dark:border-blue-500/50 dark:bg-blue-500/15 dark:text-blue-200'
            dotClass = 'bg-blue-600 animate-pulse'
          } else if (wasPassed && idx <= activeIdx) {
            pillClass = 'border-slate-300 bg-slate-100 text-slate-700 dark:border-[#323644] dark:bg-[#1d2028] dark:text-[#cbd5e1]'
            dotClass = 'bg-slate-500 dark:bg-slate-400'
          }

          return (
            <div
              key={step.key}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${pillClass}`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
              <span className="truncate">{step.full}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ReportsPage() {
  const { user } = useAuth()
  const role = user.role
  const isStudent = role === 'student'
  const isTeacher = role === 'teacher'
  const isHod = role === 'hod'
  const isAdmin = role === 'superadmin'

  const [reports, setReports] = useState([])
  const [counts, setCounts] = useState({ total: 0, raised: 0, fixed: 0, cancelled: 0, pendingAction: 0 })
  const [advisedClasses, setAdvisedClasses] = useState([])
  const [departments, setDepartments] = useState([])
  const [studentClass, setStudentClass] = useState(null)

  const [statusFilter, setStatusFilter] = useState('')
  const [onlyPendingAction, setOnlyPendingAction] = useState(false)
  const [levelFilter, setLevelFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [deptFilter, setDeptFilter] = useState('')
  const [search, setSearch] = useState('')

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const [createOpen, setCreateOpen] = useState(false)
  const [createForm, setCreateForm] = useState({
    title: '',
    category: 'academic',
    priority: 'medium',
    description: '',
  })
  const [creating, setCreating] = useState(false)

  const [actionModal, setActionModal] = useState({
    open: false,
    type: '', // 'promote' | 'fix' | 'cancel'
    report: null,
    note: '',
    submitting: false,
  })

  const [timelineSnapshot, setTimelineSnapshot] = useState(null)

  useEffect(() => {
    let active = true
    const params = {}
    if (statusFilter) params.status = statusFilter
    if (levelFilter) params.currentLevel = levelFilter
    if (categoryFilter) params.category = categoryFilter
    if (isAdmin && deptFilter) params.department = deptFilter
    if (search.trim()) params.search = search.trim()

    api.get('/reports', { params })
      .then(({ data }) => {
        if (!active) return
        setReports(data.reports || [])
        setCounts(data.counts || { total: 0, raised: 0, fixed: 0, cancelled: 0, pendingAction: 0 })
        setAdvisedClasses(data.advisedClasses || [])
        if (data.studentClass) setStudentClass(data.studentClass)
        setLoadError('')
      })
      .catch((error) => {
        if (!active) return
        const msg = getErrorMessage(error, 'Unable to load problem reports.')
        setLoadError(msg)
        toast.error(msg)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [statusFilter, levelFilter, categoryFilter, deptFilter, search, isAdmin, reloadKey])

  useEffect(() => {
    if (!isAdmin) return undefined
    let active = true
    api.get('/departments')
      .then(({ data }) => {
        if (active) setDepartments(data.departments || [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [isAdmin])

  useSocketEvent('report:updated', () => {
    setReloadKey((k) => k + 1)
  })

  const headerCopy = useMemo(() => {
    if (isStudent) {
      return {
        eyebrow: 'Student Help & Problem Desk',
        title: 'Problem Reporting & Escalation Tracker',
        subtitle:
          'Report academic, attendance, classroom, fee, hostel, or disciplinary problems. Reports route first to your Class Advisor, can be promoted to your HOD and Admin, and show Raised, Fixed, or Cancelled status in real time.',
      }
    }
    if (isTeacher) {
      return {
        eyebrow: 'Class Advisor Portal',
        title: 'Class Advisor Student Reports',
        subtitle:
          'First-line review queue for problems raised by students in classes you advise. Mark resolved issues Fixed, Cancel invalid duplicates, or Promote to your Department HOD.',
      }
    }
    if (isHod) {
      return {
        eyebrow: 'HOD Escalation Desk',
        title: 'Department Problem Reports (HOD)',
        subtitle:
          'Handle department student problems promoted from Class Advisors. Mark resolved issues Fixed, Cancel with remarks, or Promote complex institutional issues to Admin.',
      }
    }
    return {
      eyebrow: 'University Administration',
      title: 'Admin Escalated Problem Reports',
      subtitle:
        'Final-tier resolution desk for student problems promoted through Class Advisors and Department HODs. Mark resolved reports Fixed or Cancel with administrative remarks.',
    }
  }, [isStudent, isTeacher, isHod])

  async function handleCreateSubmit(event) {
    event.preventDefault()
    if (createForm.title.trim().length < 3) {
      toast.error('Please enter a problem title (at least 3 characters).')
      return
    }
    if (createForm.description.trim().length < 10) {
      toast.error('Please provide at least 10 characters describing the problem.')
      return
    }
    setCreating(true)
    try {
      const { data } = await api.post('/reports', {
        title: createForm.title.trim(),
        category: createForm.category,
        priority: createForm.priority,
        description: createForm.description.trim(),
      })
      toast.success(`Report ${data.report?.reportCode || ''} raised successfully.`)
      setCreateOpen(false)
      setCreateForm({ title: '', category: 'academic', priority: 'medium', description: '' })
      setReloadKey((k) => k + 1)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to raise problem report.'))
    } finally {
      setCreating(false)
    }
  }

  function openActionDialog(type, report) {
    setActionModal({
      open: true,
      type,
      report,
      note: '',
      submitting: false,
    })
  }

  function closeActionDialog() {
    if (actionModal.submitting) return
    setActionModal({ open: false, type: '', report: null, note: '', submitting: false })
  }

  async function handleConfirmAction(event) {
    event.preventDefault()
    const { type, report, note } = actionModal
    if (!report?._id || !type) return

    setActionModal((cur) => ({ ...cur, submitting: true }))
    try {
      await api.patch(`/reports/${report._id}/${type}`, { note: note.trim() })
      const successMessage =
        type === 'promote'
          ? `Report ${report.reportCode} promoted to next level.`
          : type === 'fix'
            ? `Report ${report.reportCode} marked as Fixed.`
            : `Report ${report.reportCode} marked as Cancelled.`
      toast.success(successMessage)
      setActionModal({ open: false, type: '', report: null, note: '', submitting: false })
      setReloadKey((k) => k + 1)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Action could not be completed.'))
      setActionModal((cur) => ({ ...cur, submitting: false }))
    }
  }

  const advisorNameOnStudentClass = studentClass?.advisor?.name || ''
  const hodNameOnStudentDept = studentClass?.department?.hod?.name || ''

  const visibleReports = useMemo(() => {
    if (!onlyPendingAction || isStudent) return reports
    return reports.filter((item) => Boolean(item.permissions?.canFix || item.permissions?.canPromote))
  }, [reports, onlyPendingAction, isStudent])

  const timelineReport = useMemo(() => {
    if (!timelineSnapshot?._id) return null
    return reports.find((item) => item._id === timelineSnapshot._id) || timelineSnapshot
  }, [reports, timelineSnapshot])

  const hasActiveFilters = Boolean(
    statusFilter || onlyPendingAction || levelFilter || categoryFilter || (isAdmin && deptFilter) || search.trim(),
  )

  function clearAllFilters() {
    setStatusFilter('')
    setOnlyPendingAction(false)
    setCategoryFilter('')
    setLevelFilter('')
    setDeptFilter('')
    setSearch('')
  }

  return (
    <div className="space-y-6">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-400">
              {headerCopy.eyebrow}
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-[#f1f3f6]">
              {headerCopy.title}
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-[#9ca3b4]">
              {headerCopy.subtitle}
            </p>
            {(isTeacher || isHod) && advisedClasses.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-500 dark:text-[#8a919e]">
                  Advised Classes:
                </span>
                {advisedClasses.map((cls) => (
                  <Badge key={cls._id} color="blue">
                    {formatClassLabel(cls)}
                  </Badge>
                ))}
              </div>
            )}
            {isStudent && activeClassRecord && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Badge color="slate">{formatClassLabel(activeClassRecord)}</Badge>
                <Badge color={advisorNameOnStudentClass ? 'blue' : 'amber'}>
                  Class Advisor: {advisorNameOnStudentClass || 'Not assigned (Auto HOD route)'}
                </Badge>
                {hodNameOnStudentDept && (
                  <Badge color="purple">HOD: {hodNameOnStudentDept}</Badge>
                )}
              </div>
            )}
          </div>
          {isStudent && (
            <div className="shrink-0">
              <Button onClick={() => setCreateOpen(true)}>
                + Report a Problem
              </Button>
            </div>
          )}
        </div>
      </Card>

      {isTeacher && !loading && advisedClasses.length === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          You are not currently assigned as the Class Advisor for any class. Student reports arrive here once a Super Admin assigns you as a Class Advisor on a class.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          label="Total in Scope"
          value={counts.total}
          detail={isStudent ? 'Problems you reported' : 'Visible in your queue/history'}
          icon="clipboard"
          accent="blue"
        />
        <MetricTile
          label="Raised (Open)"
          value={counts.raised}
          detail={counts.pendingAction > 0 && !isStudent ? `${counts.pendingAction} awaiting your action` : 'Active reports under review'}
          icon="clock"
          accent="amber"
        />
        <MetricTile
          label="Fixed"
          value={counts.fixed}
          detail="Resolved & verified"
          icon="check"
          accent="emerald"
        />
        <MetricTile
          label="Cancelled"
          value={counts.cancelled}
          detail="Withdrawn or closed"
          icon="megaphone"
          accent="rose"
        />
      </div>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-[#242730]">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { value: '', label: 'All Statuses' },
              { value: 'raised', label: 'Raised' },
              { value: 'fixed', label: 'Fixed' },
              { value: 'cancelled', label: 'Cancelled' },
            ].map((tab) => {
              const active = statusFilter === tab.value && !onlyPendingAction
              return (
                <button
                  key={tab.value || 'all'}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.value)
                    setOnlyPendingAction(false)
                  }}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                    active
                      ? 'bg-blue-700 text-white shadow-sm dark:bg-blue-600'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#1f2229] dark:text-[#cbd5e1] dark:hover:bg-[#272b35]'
                  }`}
                >
                  {tab.label}
                </button>
              )
            })}
            {!isStudent && counts.pendingAction > 0 && (
              <button
                type="button"
                onClick={() => {
                  setOnlyPendingAction((cur) => !cur)
                  setStatusFilter('')
                }}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                  onlyPendingAction
                    ? 'bg-amber-600 text-white shadow-sm dark:bg-amber-500'
                    : 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200'
                }`}
              >
                Awaiting My Action ({counts.pendingAction})
              </button>
            )}
          </div>
          {hasActiveFilters && (
            <Button variant="secondary" size="sm" onClick={clearAllFilters}>
              Clear Filters
            </Button>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            id="report-search"
            label="Search"
            placeholder="Search by ID, title, details..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            id="report-category-filter"
            label="Category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            options={[
              { value: '', label: 'All Categories' },
              ...CATEGORY_OPTIONS,
            ]}
          />
          <Select
            id="report-stage-filter"
            label="Escalation Stage"
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            options={[
              { value: '', label: 'All Stages' },
              { value: 'advisor', label: '1. Class Advisor' },
              { value: 'hod', label: '2. HOD' },
              { value: 'admin', label: '3. Admin' },
            ]}
          />
          {isAdmin ? (
            <Select
              id="report-dept-filter"
              label="Department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              options={[
                { value: '', label: 'All Departments' },
                ...departments.map((d) => ({ value: d._id, label: `${d.code} — ${d.name}` })),
              ]}
            />
          ) : (
            <div className="flex items-end">
              <Button
                variant="secondary"
                className="w-full"
                onClick={clearAllFilters}
              >
                Clear Filters
              </Button>
            </div>
          )}
        </div>
      </Card>

      {loadError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/35 dark:bg-red-500/10 dark:text-red-300">
          {loadError}
        </div>
      )}

      {loading ? (
        <Loader message="Loading problem reports..." />
      ) : visibleReports.length === 0 ? (
        <EmptyState
          title="No problem reports match your view"
          description={
            isStudent
              ? 'If you face any academic, classroom, timetable, attendance, fee, hostel, or campus issue, raise a problem report and track it step by step.'
              : 'No student problem reports are currently queued at this level or matching the selected filters.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" onClick={clearAllFilters}>Reset Filters</Button>
            ) : isStudent ? (
              <Button onClick={() => setCreateOpen(true)}>+ Raise First Report</Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {visibleReports.map((report) => {
            const sBadge = STATUS_BADGE[report.status] || STATUS_BADGE.raised
            const stageBadge = getStageBadge(report)
            const pBadge = PRIORITY_BADGE[report.priority] || PRIORITY_BADGE.medium
            const promoteLabel = report.currentLevel === 'advisor' ? 'Promote to HOD' : 'Promote to Admin'

            return (
              <Card key={report._id} className="p-5 transition hover:shadow-md">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-700 dark:bg-[#1f2229] dark:text-[#d1d6e0]">
                        {report.reportCode}
                      </span>
                      <Badge color={sBadge.color}>{sBadge.label}</Badge>
                      <Badge color={stageBadge.color}>{stageBadge.label}</Badge>
                      <Badge color={pBadge.color}>{pBadge.label} Priority</Badge>
                      <Badge color="slate">{getCategoryLabel(report.category)}</Badge>
                    </div>
                    <h2 className="mt-2.5 text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
                      {report.title}
                    </h2>
                    <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-600 dark:text-[#b4bac6]">
                      {report.description}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    <span className="text-xs text-slate-400 dark:text-[#7c8496]">
                      Raised {formatDateTime(report.createdAt)}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setTimelineSnapshot(report)}
                    >
                      View Timeline
                    </Button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-500 dark:text-[#9ca3b4]">
                  {!isStudent && report.student && (
                    <span>
                      Student: <strong className="text-slate-800 dark:text-white">{report.student.name}</strong>
                      {report.student.rollNo ? ` (${report.student.rollNo})` : ''}
                    </span>
                  )}
                  {report.department && (
                    <span>
                      Dept: <strong className="text-slate-700 dark:text-[#e2e6ed]">{report.department.code || report.department.name}</strong>
                    </span>
                  )}
                  {report.class && (
                    <span>
                      Class: <strong className="text-slate-700 dark:text-[#e2e6ed]">{formatClassLabel(report.class)}</strong>
                    </span>
                  )}
                  <span>
                    Class Advisor: <strong className="text-slate-700 dark:text-[#e2e6ed]">{report.advisor?.name || 'Not assigned (Auto-routed)'}</strong>
                  </span>
                  {report.hod?.name && (
                    <span>
                      HOD: <strong className="text-slate-700 dark:text-[#e2e6ed]">{report.hod.name}</strong>
                    </span>
                  )}
                </div>

                <EscalationStepper report={report} />

                {report.status === 'fixed' && report.resolutionNote && (
                  <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
                    <span className="font-bold">Resolution Note:</span> {report.resolutionNote}
                    {report.resolvedBy?.name && (
                      <span className="ml-2 text-emerald-700 dark:text-emerald-300">
                        — {report.resolvedBy.name} ({formatDateTime(report.resolvedAt)})
                      </span>
                    )}
                  </div>
                )}

                {report.status === 'cancelled' && (
                  <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                    <span className="font-bold">Cancellation Details:</span>{' '}
                    {report.cancelledReason || 'Cancelled without additional remark.'}
                    {report.cancelledBy?.name && (
                      <span className="ml-2 text-rose-700 dark:text-rose-300">
                        — {report.cancelledBy.name} ({formatDateTime(report.cancelledAt)})
                      </span>
                    )}
                  </div>
                )}

                {(report.permissions?.canFix || report.permissions?.canPromote || report.permissions?.canCancel) && (
                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-[#242730]">
                    {report.permissions?.canCancel && (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => openActionDialog('cancel', report)}
                      >
                        {isStudent ? 'Cancel Report' : 'Cancel / Close'}
                      </Button>
                    )}
                    {report.permissions?.canPromote && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openActionDialog('promote', report)}
                      >
                        {promoteLabel}
                      </Button>
                    )}
                    {report.permissions?.canFix && (
                      <Button
                        size="sm"
                        onClick={() => openActionDialog('fix', report)}
                      >
                        Mark as Fixed
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {/* Student Create Problem Report Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="Report a Problem"
        className="max-w-xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
            <p className="font-semibold">Escalation Path: Class Advisor → HOD → Admin</p>
            <p className="mt-1">
              {advisorNameOnStudentClass
                ? `Your report will go first to your Class Advisor (${advisorNameOnStudentClass}), who can mark it Fixed, Cancel it, or Promote it to your HOD and Admin.`
                : 'Your report enters the official escalation chain starting with your Class Advisor (or Department HOD if no Class Advisor is currently assigned).'}
            </p>
          </div>

          <Input
            id="new-report-title"
            label="Problem Summary *"
            placeholder="e.g., Projector malfunctioning in CSE Seminar Hall"
            value={createForm.title}
            maxLength={160}
            required
            onChange={(e) => setCreateForm((cur) => ({ ...cur, title: e.target.value }))}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              id="new-report-category"
              label="Category *"
              value={createForm.category}
              options={CATEGORY_OPTIONS}
              onChange={(e) => setCreateForm((cur) => ({ ...cur, category: e.target.value }))}
            />
            <Select
              id="new-report-priority"
              label="Urgency"
              value={createForm.priority}
              options={PRIORITY_OPTIONS}
              onChange={(e) => setCreateForm((cur) => ({ ...cur, priority: e.target.value }))}
            />
          </div>

          <label className="block text-sm font-medium text-slate-700 dark:text-[#d1d6e0]" htmlFor="new-report-desc">
            Problem Details *
            <textarea
              id="new-report-desc"
              rows={4}
              maxLength={2000}
              required
              placeholder="Explain the issue clearly including dates, room/lab numbers, or subject details..."
              value={createForm.description}
              onChange={(e) => setCreateForm((cur) => ({ ...cur, description: e.target.value }))}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none transition duration-200 focus:border-blue-500 focus:ring-4 focus:ring-blue-100 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6] dark:placeholder-[#68707f] dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
            <span className="mt-1 block text-right text-[11px] text-slate-400">
              {createForm.description.length} / 2000
            </span>
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-[#242730]">
            <Button type="button" variant="secondary" disabled={creating} onClick={() => setCreateOpen(false)}>
              Close
            </Button>
            <Button type="submit" disabled={creating}>
              {creating ? 'Raising...' : 'Raise Problem Report'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Action Remark Modal (Promote / Fix / Cancel) */}
      <Modal
        isOpen={actionModal.open}
        onClose={closeActionDialog}
        title={
          actionModal.type === 'promote'
            ? actionModal.report?.currentLevel === 'advisor'
              ? `Promote ${actionModal.report?.reportCode} to HOD`
              : `Promote ${actionModal.report?.reportCode} to Admin`
            : actionModal.type === 'fix'
              ? `Mark ${actionModal.report?.reportCode} as Fixed`
              : `Cancel ${actionModal.report?.reportCode}`
        }
        className="max-w-lg"
      >
        <form onSubmit={handleConfirmAction} className="space-y-4">
          {actionModal.report && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-[#242730] dark:bg-[#101216] dark:text-[#b4bac6]">
              <p className="font-bold text-slate-900 dark:text-white">{actionModal.report.title}</p>
              <p className="mt-1">
                Category: {getCategoryLabel(actionModal.report.category)} · Current Stage:{' '}
                {LEVEL_STEPS.find((s) => s.key === actionModal.report.currentLevel)?.short}
              </p>
            </div>
          )}

          <label className="block text-sm font-medium text-slate-700 dark:text-[#d1d6e0]" htmlFor="action-note">
            {actionModal.type === 'promote'
              ? 'Escalation Note for Next Tier (Optional)'
              : actionModal.type === 'fix'
                ? 'Resolution Summary (Optional)'
                : 'Reason for Cancellation (Optional)'}
            <textarea
              id="action-note"
              rows={3}
              maxLength={1000}
              value={actionModal.note}
              onChange={(e) => setActionModal((cur) => ({ ...cur, note: e.target.value }))}
              placeholder={
                actionModal.type === 'promote'
                  ? 'Add context before forwarding to the next level...'
                  : actionModal.type === 'fix'
                    ? 'Summarize the action taken to fix this problem...'
                    : 'Explain why this report is being cancelled...'
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none transition duration-200 focus:border-blue-500 focus:ring-4 focus:ring-blue-100 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6] dark:placeholder-[#68707f]"
            />
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-[#242730]">
            <Button type="button" variant="secondary" disabled={actionModal.submitting} onClick={closeActionDialog}>
              Back
            </Button>
            <Button
              type="submit"
              variant={actionModal.type === 'cancel' ? 'danger' : 'primary'}
              disabled={actionModal.submitting}
            >
              {actionModal.submitting
                ? 'Saving...'
                : actionModal.type === 'promote'
                  ? 'Confirm Promotion'
                  : actionModal.type === 'fix'
                    ? 'Confirm Fixed'
                    : 'Confirm Cancel'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Audit Timeline Modal */}
      <Modal
        isOpen={Boolean(timelineReport)}
        onClose={() => setTimelineSnapshot(null)}
        title={`Report Timeline · ${timelineReport?.reportCode || ''}`}
        className="max-w-xl"
      >
        {timelineReport && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge color={STATUS_BADGE[timelineReport.status]?.color || 'amber'}>
                {STATUS_BADGE[timelineReport.status]?.label || 'Raised'}
              </Badge>
              <Badge color={getStageBadge(timelineReport).color}>
                {getStageBadge(timelineReport).label}
              </Badge>
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{timelineReport.title}</h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
                {getCategoryLabel(timelineReport.category)} · {PRIORITY_BADGE[timelineReport.priority]?.label || 'Medium'} Priority
              </p>
            </div>

            <div className="space-y-3 border-l-2 border-slate-200 pl-4 dark:border-[#2b2e36]">
              {(timelineReport.timeline || []).map((entry, idx) => (
                <div key={`${entry.action}-${idx}`} className="relative text-sm">
                  <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-blue-600 ring-4 ring-white dark:ring-[#15171c]" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold capitalize text-slate-900 dark:text-white">
                      {entry.action.replace('_', ' ')} ({LEVEL_STEPS.find((s) => s.key === entry.level)?.short || entry.level})
                    </span>
                    <span className="text-xs text-slate-400">{formatDateTime(entry.createdAt)}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
                    By {entry.actorName} ({entry.actorRole})
                  </p>
                  {entry.note && (
                    <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 dark:bg-[#101216] dark:text-[#d1d6e0]">
                      {entry.note}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

export default ReportsPage
