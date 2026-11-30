import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../../services/api'
import StudentIdCard from '../../components/dashboard/StudentIdCard'
import StudentProfileCard from '../../components/dashboard/StudentProfileCard'
import DashboardWelcome from '../../components/dashboard/DashboardWelcome'

function getErrorMessage(error) {
  return error.response?.data?.message || 'Class details are unavailable.'
}

function StudentDashboard({ user }) {
  const classId = typeof user.class === 'string' ? user.class : user.class?._id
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
      </div>

      <StudentProfileCard />
    </div>
  )
}

export default StudentDashboard
