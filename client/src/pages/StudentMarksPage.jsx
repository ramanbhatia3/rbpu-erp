import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../services/api'
import useAuth from '../context/useAuth'
import useSocketEvent from '../hooks/useSocketEvent'
import Badge from '../components/ui/Badge'
import Card from '../components/ui/Card'
import EmptyState from '../components/ui/EmptyState'
import Loader from '../components/ui/Loader'
import Table from '../components/ui/Table'

function getErrorMessage(error) {
  return error.response?.data?.message || 'Unable to load your marks.'
}

function formatMarks(value) {
  return Number.isInteger(value) ? value : Number(value).toFixed(2)
}

function isExternalComponent(component) {
  const name = String(component?.name || '')
  return (
    name.includes('Final Exam') ||
    name.includes('External') ||
    component?.group === 'final' ||
    component?.group === 'lab_external'
  )
}

function isLabSubjectMark(mark) {
  if (
    mark.calculation?.maxTotal === 100 ||
    (mark.components || []).some((c) => c.name?.startsWith('MST')) ||
    (mark.calculation?.components || []).some((c) => c.name?.startsWith('MST'))
  ) {
    return false
  }

  return Boolean(
    mark.calculation?.maxTotal === 50 ||
    mark.subject?.isLab === true ||
    mark.subject?.type === 'Lab' ||
    mark.subject?.type === 'Practical' ||
    (mark.components || []).some(
      (c) =>
        c.name === 'Practical' ||
        c.name?.startsWith('Viva') ||
        c.name?.includes('Lab Record') ||
        c.group === 'lab_internal' ||
        c.group === 'lab_external',
    ) ||
    (mark.calculation?.components || []).some(
      (c) =>
        c.name === 'Practical' ||
        c.name?.startsWith('Viva') ||
        c.name?.includes('Lab Record') ||
        c.group === 'lab_internal' ||
        c.group === 'lab_external',
    ) ||
    (typeof mark.subject?.name === 'string' &&
      /\b(lab|laboratory|practical|workshop)\b/i.test(mark.subject.name)) ||
    (typeof mark.subject?.code === 'string' && /lab/i.test(mark.subject.code)),
  )
}

function getSubjectBreakdown(mark, isLab) {
  const comps = mark.calculation?.components || []
  let internal = 0
  let external = 0
  let hasInternal = false
  let hasExternal = false

  for (const c of comps) {
    if (isExternalComponent(c)) {
      external += c.marksObtained
      hasExternal = true
    } else {
      internal += c.marksObtained
      hasInternal = true
    }
  }

  return {
    internal,
    external,
    hasInternal,
    hasExternal,
    internalMax: isLab ? 30 : 40,
    externalMax: isLab ? 20 : 60,
    total: mark.calculation?.total ?? 0,
    maxTotal: mark.calculation?.maxTotal ?? (isLab ? 50 : 100),
  }
}

function getSubjectGrade(percentage, result, passingPercentage) {
  if (result === 'incomplete') return '—'
  if (result === 'fail' || percentage < passingPercentage) return 'F'
  if (percentage >= 90) return 'O'
  if (percentage >= 80) return 'A+'
  if (percentage >= 70) return 'A'
  if (percentage >= 60) return 'B+'
  if (percentage >= 50) return 'B'
  return 'C'
}

function formatProgramBatchSubtitle(user, studentInfo, marks) {
  const classBranch = marks.find((m) => m.class?.name)?.class?.name || ''
  const deptCode = studentInfo?.department?.code || user?.department?.code || ''
  const branch =
    studentInfo?.program ||
    user?.program ||
    studentInfo?.class?.name ||
    classBranch ||
    (deptCode && deptCode !== 'AS' ? deptCode : '')

  const startYear = Number(studentInfo?.startingYear || user?.startingYear)
  const batch =
    Number.isInteger(startYear) && startYear >= 2000 && startYear <= 2100
      ? `${startYear}-${String(startYear + 4).slice(-2)}`
      : ''

  return ['BTech', branch, batch].filter(Boolean).join(' ')
}

function StudentMarksPage() {
  const { user } = useAuth()
  const [marks, setMarks] = useState([])
  const [passingPercentage, setPassingPercentage] = useState(40)
  const [studentInfo, setStudentInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedSem, setSelectedSem] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    api.get('/marks/student/me')
      .then((response) => {
        if (active) {
          setMarks(response.data.marks || [])
          setPassingPercentage(response.data.passingPercentage ?? 40)
          setStudentInfo(response.data.student || null)
          setError('')
        }
      })
      .catch((requestError) => {
        if (active) {
          const message = getErrorMessage(requestError)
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

  useSocketEvent('marks:updated', () => {
    setReloadKey((k) => k + 1)
  })

  const courseSubtitle = useMemo(
    () => formatProgramBatchSubtitle(user, studentInfo, marks),
    [user, studentInfo, marks],
  )

  const semesters = useMemo(() => {
    const uniqueSemesters = new Set(
      marks
        .map((mark) => Number(mark.semester))
        .filter((semester) => Number.isInteger(semester) && semester >= 1),
    )
    return [...uniqueSemesters].sort((a, b) => a - b)
  }, [marks])

  const activeSemester = useMemo(() => {
    const parsed = Number(selectedSem)
    if (semesters.includes(parsed)) return parsed
    return semesters.length ? semesters[semesters.length - 1] : null
  }, [semesters, selectedSem])

  const visibleMarks = useMemo(
    () =>
      marks
        .filter((mark) => Number(mark.semester) === activeSemester)
        .sort((a, b) => {
          const aLab = isLabSubjectMark(a) ? 1 : 0
          const bLab = isLabSubjectMark(b) ? 1 : 0
          if (aLab !== bLab) return aLab - bLab
          return String(a.subject?.code || a.subject?.name || '').localeCompare(
            String(b.subject?.code || b.subject?.name || ''),
          )
        }),
    [marks, activeSemester],
  )

  const totalMarks = visibleMarks.reduce(
    (sum, mark) => sum + (mark.calculation?.total ?? 0),
    0,
  )
  const maxMarks = visibleMarks.reduce(
    (sum, mark) => sum + (mark.calculation?.maxTotal ?? 0),
    0,
  )
  const percentage = maxMarks
    ? Number(((totalMarks / maxMarks) * 100).toFixed(2))
    : 0
  const cgpa = maxMarks > 0 ? (percentage / 10).toFixed(2) : '—'

  const passedCount = visibleMarks.filter(
    (mark) => mark.calculation?.result === 'pass',
  ).length
  const failedCount = visibleMarks.filter(
    (mark) => mark.calculation?.result === 'fail',
  ).length
  const incompleteCount = visibleMarks.filter(
    (mark) => mark.calculation?.result === 'incomplete',
  ).length
  const totalCredits = visibleMarks.reduce(
    (sum, m) => sum + (typeof m.subject?.credits === 'number' ? m.subject.credits : 0),
    0,
  )
  const earnedCredits = visibleMarks
    .filter((m) => m.calculation?.result === 'pass')
    .reduce(
      (sum, m) => sum + (typeof m.subject?.credits === 'number' ? m.subject.credits : 0),
      0,
    )
  const hasConfiguredCredits = visibleMarks.some(
    (m) => typeof m.subject?.credits === 'number' && m.subject.credits > 0,
  )

  const resultLabel = !visibleMarks.length
    ? 'Not published'
    : incompleteCount
      ? 'In Progress'
      : failedCount
        ? 'Reappear'
        : 'Passed'

  const columns = [
    {
      key: 'subject',
      label: 'Subject',
      render: (mark) => (
        <div className="min-w-44">
          <p className="font-bold text-slate-950 dark:text-[#f1f3f6]">{mark.subject?.name || '—'}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">{mark.subject?.code || '—'}</p>
        </div>
      ),
    },
    {
      key: 'type',
      label: 'Type',
      render: (mark) => {
        const isLab = isLabSubjectMark(mark)
        return (
          <span className="font-medium text-slate-700 dark:text-[#d1d6e0]">
            {isLab ? 'Lab' : 'Theory'}
          </span>
        )
      },
    },
    {
      key: 'credits',
      label: 'Credits',
      render: (mark) =>
        mark.subject?.credits !== undefined && mark.subject?.credits !== null
          ? mark.subject.credits
          : '—',
    },
    {
      key: 'internal',
      label: 'Internal',
      render: (mark) => {
        const isLab = isLabSubjectMark(mark)
        const { internal, internalMax, hasInternal } = getSubjectBreakdown(mark, isLab)
        if (!hasInternal) return '—'
        const belowPass = (internal / internalMax) * 100 < passingPercentage
        return (
          <span
            className={`font-semibold ${
              belowPass
                ? 'text-red-600 dark:text-rose-400'
                : 'text-slate-900 dark:text-[#f1f3f6]'
            }`}
          >
            {formatMarks(internal)} <span className="text-xs font-normal text-slate-400 dark:text-[#8a919e]">/ {internalMax}</span>
          </span>
        )
      },
    },
    {
      key: 'external',
      label: 'External',
      render: (mark) => {
        const isLab = isLabSubjectMark(mark)
        const { external, externalMax, hasExternal } = getSubjectBreakdown(mark, isLab)
        if (!hasExternal) return '—'
        return (
          <span className="font-semibold text-slate-900 dark:text-[#f1f3f6]">
            {formatMarks(external)} <span className="text-xs font-normal text-slate-400 dark:text-[#8a919e]">/ {externalMax}</span>
          </span>
        )
      },
    },
    {
      key: 'total',
      label: 'Total',
      render: (mark) => {
        const result = mark.calculation?.result
        const total = mark.calculation?.total ?? 0
        const maxTotal = mark.calculation?.maxTotal ?? 0
        if (!maxTotal) return '—'
        return (
          <span
            className={`font-bold ${
              result === 'fail'
                ? 'text-red-600 dark:text-rose-400'
                : 'text-slate-950 dark:text-white'
            }`}
          >
            {formatMarks(total)} <span className="text-xs font-normal text-slate-400 dark:text-[#8a919e]">/ {formatMarks(maxTotal)}</span>
          </span>
        )
      },
    },
    {
      key: 'grade',
      label: 'Grade',
      render: (mark) => {
        const grade = getSubjectGrade(
          mark.calculation?.percentage ?? 0,
          mark.calculation?.result,
          passingPercentage,
        )
        return (
          <span
            className={`font-bold ${
              grade === 'F'
                ? 'text-red-600 dark:text-rose-400'
                : 'text-slate-950 dark:text-white'
            }`}
          >
            {grade}
          </span>
        )
      },
    },
    {
      key: 'remarks',
      label: 'Remarks',
      render: (mark) => {
        const result = mark.calculation?.result
        return (
          <Badge
            color={
              result === 'pass'
                ? 'green'
                : result === 'incomplete'
                  ? 'yellow'
                  : 'red'
            }
          >
            {result === 'pass'
              ? 'Pass'
              : result === 'incomplete'
                ? 'Pending'
                : 'Fail'}
          </Badge>
        )
      },
    },
  ]

  if (loading) {
    return <Card><Loader label="Loading your marks..." /></Card>
  }

  if (error) {
    return <EmptyState title="Results unavailable" message={error} />
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-950 dark:text-white">Result</h1>
        <p className="mt-1 text-sm font-medium text-slate-500 dark:text-[#8a919e]">
          {courseSubtitle || 'Semester marks and academic performance'}
        </p>
      </div>

      {semesters.length > 0 && (
        <div
          aria-label="Semesters"
          className="no-scrollbar flex gap-2 overflow-x-auto pb-1 sm:flex-wrap"
          role="tablist"
        >
          {semesters.map((sem) => (
            <button
              aria-selected={activeSemester === sem}
              className={`shrink-0 rounded-full border px-4 py-2 text-xs font-semibold transition sm:px-5 sm:py-2.5 sm:text-sm ${
                activeSemester === sem
                  ? 'border-slate-950 bg-slate-950 text-white dark:border-[#2563eb] dark:bg-[#1d4ed8] dark:text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400 dark:border-[#2b2e36] dark:bg-[#181b22] dark:text-[#b5bcc9] dark:hover:border-[#3e434f]'
              }`}
              key={sem}
              onClick={() => setSelectedSem(String(sem))}
              role="tab"
              type="button"
            >
              Semester {sem}
            </button>
          ))}
        </div>
      )}

      {/* Semester Result Overview Card */}
      <Card className="overflow-hidden p-0">
        <div className="grid lg:grid-cols-[0.75fr_1.25fr]">
          <div className="border-b border-slate-200 bg-gradient-to-br from-blue-50 to-white p-5 sm:p-6 lg:border-b-0 lg:border-r lg:p-8 dark:border-[#242730] dark:from-[#13151a] dark:to-[#181b22]">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500 dark:text-[#8a919e]">
              {activeSemester ? `Semester ${activeSemester} Result` : 'Semester Result'}
            </p>
            <h2
              className={`mt-2 text-3xl font-extrabold tracking-tight ${
                resultLabel === 'Reappear'
                  ? 'text-red-700 dark:text-rose-400'
                  : resultLabel === 'Passed'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : resultLabel === 'In Progress'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-500 dark:text-[#8a919e]'
              }`}
            >
              {resultLabel}
            </h2>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-[#b5bcc9]">
              {failedCount > 0
                ? incompleteCount
                  ? `${failedCount} subject${failedCount === 1 ? '' : 's'} to clear again and ${incompleteCount} waiting for marks.`
                  : `${failedCount} subject${failedCount === 1 ? '' : 's'} to clear again.`
                : incompleteCount
                  ? `${incompleteCount} subject${incompleteCount === 1 ? ' is' : 's are'} waiting for marks.`
                  : visibleMarks.length
                    ? 'All subjects in this semester have been passed.'
                    : 'Your results will appear here after marks are published.'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 p-6 xl:grid-cols-4 sm:p-8">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-[#242730] dark:bg-[#101216]">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                Total Marks
              </p>
              <p className="mt-2 text-2xl font-extrabold text-slate-950 dark:text-white">
                {visibleMarks.length && maxMarks > 0
                  ? `${formatMarks(totalMarks)} / ${formatMarks(maxMarks)}`
                  : '—'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-[#242730] dark:bg-[#101216]">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                CGPA
              </p>
              <p className="mt-2 text-2xl font-extrabold text-slate-950 dark:text-white">
                {cgpa}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-[#242730] dark:bg-[#101216]">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                Credits
              </p>
              <p className="mt-2 text-2xl font-extrabold text-slate-950 dark:text-white">
                {hasConfiguredCredits ? `${earnedCredits}/${totalCredits}` : '—'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-[#242730] dark:bg-[#101216]">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                Cleared
              </p>
              <p className="mt-2 text-2xl font-extrabold text-slate-950 dark:text-white">
                {visibleMarks.length ? `${passedCount}/${visibleMarks.length}` : '—'}
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* Subject Results Table */}
      <Card>
        <Table
          stickyFirstCol
          columns={columns}
          rows={visibleMarks}
          getRowKey={(mark) => mark._id}
          emptyMessage="No marks recorded for this semester yet."
        />
      </Card>
    </div>
  )
}

export default StudentMarksPage
