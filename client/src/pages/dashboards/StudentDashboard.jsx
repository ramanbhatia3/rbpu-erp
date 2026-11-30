import { useEffect, useState } from 'react'
import api from '../../services/api'
import StudentProfileCard from '../../components/dashboard/StudentProfileCard'
import DashboardWelcome from '../../components/dashboard/DashboardWelcome'
import { getSemesterTerm } from '../../utils/classDisplay'

function getErrorMessage(error) {
  return error.response?.data?.message || 'Class details are unavailable.'
}

function getSemesterOrdinal(value) {
  const semester = Number(value)
  const lastTwoDigits = semester % 100
  const suffix =
    lastTwoDigits >= 11 && lastTwoDigits <= 13
      ? 'th'
      : ({ 1: 'st', 2: 'nd', 3: 'rd' }[semester % 10] || 'th')
  return `${semester}${suffix}`
}

function getStudentClassLabel(classRecord, user) {
  if (!classRecord && user.academicStatus !== 'alumni') return 'Class not assigned'

  const course = classRecord?.department?.code ||
    classRecord?.department?.name ||
    classRecord?.name
  const semester = user.academicStatus === 'alumni'
    ? ' · Alumni (semester 8 completed)'
    : user.currentSemester
      ? ` · ${getSemesterOrdinal(user.currentSemester)} Semester · ${getSemesterTerm(user.currentSemester)}`
      : ''

  return `${course || 'Class'}${semester}`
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

  const fullName = user.name
  const initials = fullName
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <div className="space-y-6">
      <DashboardWelcome
        title="Student"
        user={user}
        subtitle="Your academic progress, at a glance."
      />

      <section className="relative overflow-hidden rounded-[1.5rem] bg-[#171b22] px-5 py-5 text-white shadow-[0_20px_45px_rgba(17,24,39,0.14)] sm:px-7 sm:py-6 lg:px-8 dark:border dark:border-[#242730]">
        <div aria-hidden="true" className="absolute -right-20 -top-32 h-80 w-80 rounded-full border-[42px] border-white/[0.035]" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
          <div className="flex min-w-0 flex-1 items-center gap-3.5 sm:gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-lime-300 text-base font-extrabold text-slate-950 sm:h-14 sm:w-14 sm:text-lg dark:text-neutral-900">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-lg font-bold tracking-tight sm:text-xl">{fullName}</p>
              <p className="mt-0.5 truncate text-xs text-slate-300 sm:mt-1 sm:text-sm">
                {classDetails.error
                  ? 'Class details unavailable'
                  : getStudentClassLabel(classDetails.classRecord, user)}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-white/10 pt-3 sm:block sm:min-w-28 sm:border-0 sm:pt-0 sm:text-right">
            <p className="text-xs font-medium text-slate-400">Roll no</p>
            <p className="text-sm font-semibold sm:mt-1 sm:text-base">{user.rollNo || '—'}</p>
          </div>
        </div>
        {classDetails.error && (
          <p className="relative mt-2 text-xs text-amber-200">{classDetails.error}</p>
        )}
        <div className="relative mt-4 border-t border-dashed border-white/20 pt-3.5 text-xs text-slate-300 sm:mt-5 sm:pt-4 sm:text-sm">
          Rayat Bahra Professional University
        </div>
      </section>

      <StudentProfileCard />
    </div>
  )
}

export default StudentDashboard
