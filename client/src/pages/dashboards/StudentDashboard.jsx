import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../../services/api'
import StudentIdCard from '../../components/dashboard/StudentIdCard'
import StudentProfileCard from '../../components/dashboard/StudentProfileCard'
import DashboardWelcome from '../../components/dashboard/DashboardWelcome'
import useReportCounts from '../../hooks/useReportCounts'

function getErrorMessage(error) {
  return error.response?.data?.message || 'Class details are unavailable.'
}

function StudentDashboard({ user }) {
  const classId = typeof user.class === 'string' ? user.class : user.class?._id
  const reportCounts = useReportCounts()
  const [classDetails, setClassDetails] = useState({
    classRecord: typeof user.class === 'object' ? user.class : null,
    error: '',
  })

  useEffect(() => {
    if (!classId) return undefined

    let active = true
    api.get(`/timetable/classes/${classId}/data`)
      .then(({ data }) => {
        if (active) setClassDetails({ classRecord: data.class, error: '' })
      })
      .catch((error) => {
        if (active) {
          setClassDetails({ classRecord: null, error: getErrorMessage(error) })
        }
      })

    return () => {
      active = false
    }
  }, [classId])

  return (
    <div className="space-y-6">
      <DashboardWelcome
        title="Student"
        user={user}
        subtitle="Your academic progress, at a glance."
      />

      <StudentIdCard
        user={user}
        classRecord={classDetails.classRecord}
        classError={classDetails.error}
      />

      <div className="flex flex-wrap gap-3">
        <Link
          to="/dashboard/student/syllabus"
          className="inline-flex min-h-10 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
        >
          View Subject Syllabus
        </Link>
        <Link
          to="/dashboard/student/timetable"
          className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-[#2b2e36] dark:bg-[#15171c] dark:text-[#e2e6ed] dark:hover:bg-[#1e2128]"
        >
          View Class Timetable
        </Link>
        <Link
          to="/dashboard/student/reports"
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 transition hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25"
        >
          <span>Report a Problem</span>
          {reportCounts.total > 0 && (
            <span className="rounded-full bg-amber-600/15 px-2 py-0.5 text-xs font-bold text-amber-900 dark:bg-amber-400/20 dark:text-amber-100">
              {reportCounts.raised > 0 ? `${reportCounts.raised} raised` : `${reportCounts.total} total`}
            </span>
          )}
        </Link>
      </div>

      <StudentProfileCard />
    </div>
  )
}

export default StudentDashboard
