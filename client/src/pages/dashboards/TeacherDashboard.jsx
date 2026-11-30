import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../../services/api'
import Card from '../../components/ui/Card'
import EmptyState from '../../components/ui/EmptyState'
import Loader from '../../components/ui/Loader'
import StatCard from '../../components/ui/StatCard'
import DashboardWelcome from '../../components/dashboard/DashboardWelcome'

function TeacherDashboard({ user }) {
  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function loadOverview() {
      try {
        const [classResponse, subjectResponse] = await Promise.all([
          api.get('/classes'),
          api.get('/subjects'),
        ])
        const classes = classResponse.data.classes
        const subjects = subjectResponse.data.subjects
        const rosterResponses = await Promise.all(
          classes.map((schoolClass) => api.get(`/attendance/class/${schoolClass._id}/students`)),
        )
        if (!active) return
        const studentIds = new Set(
          rosterResponses.flatMap((response) =>
            response.data.students.map((student) => student._id),
          ),
        )
        setOverview({
          classes: classes.map((schoolClass, index) => ({
            ...schoolClass,
            studentsCount: rosterResponses[index].data.students.length,
          })),
          subjects,
          studentsCount: studentIds.size,
        })
        setError('')
      } catch (requestError) {
        if (active) {
          const message = requestError.response?.data?.message || 'Unable to load your teaching overview.'
          setError(message)
          toast.error(message)
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    loadOverview()
    return () => {
      active = false
    }
  }, [])

  const classes = overview?.classes || []
  const subjects = overview?.subjects || []

  return (
    <div className="space-y-6">
      <DashboardWelcome
        title="Teaching"
        user={user}
        subtitle="Your assigned classes, students, subjects, and teaching tools."
      />
      {loading ? (
        <Card><Loader label="Loading your classes..." /></Card>
      ) : error ? (
        <EmptyState title="Teaching overview unavailable" message={error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            <StatCard label="My Classes" value={classes.length} />
            <StatCard label="Students" value={overview.studentsCount} />
            <div className="col-span-2 sm:col-span-1">
              <StatCard label="Subjects" value={subjects.length} />
            </div>
          </div>
          {classes.length ? (
            <section className="space-y-4">
              <h2 className="text-lg font-bold text-slate-900 sm:text-xl dark:text-[#f1f3f6]">Assigned classes</h2>
              <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {classes.map((schoolClass) => {
                  const classSubjects = subjects.filter(
                    (subject) => subject.class?._id === schoolClass._id,
                  )
                  return (
                    <Card className="flex flex-col justify-between space-y-3" key={schoolClass._id}>
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="min-w-0">
                            <h3 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
                              {schoolClass.name}
                            </h3>
                            <p className="text-sm text-slate-500 dark:text-[#8a919e]">
                              {schoolClass.department?.name} · Semester {schoolClass.semester}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 dark:border dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-blue-300">
                            {schoolClass.studentsCount} students
                          </span>
                        </div>
                        <p className="text-sm text-slate-600 dark:text-[#b5bcc9]">
                          Subjects: {classSubjects.map((subject) => subject.name).join(', ') || 'None assigned'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Link className="inline-flex min-h-10 items-center justify-center rounded-xl bg-blue-700 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500" to="/dashboard/teacher/attendance">
                          Mark attendance
                        </Link>
                        <Link className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-[#2b2e36] dark:bg-[#181b22] dark:text-[#e2e6ed] dark:hover:border-[#383c46] dark:hover:bg-[#22252c]" to="/dashboard/teacher/marks">
                          Enter marks
                        </Link>
                        <Link className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-[#2b2e36] dark:bg-[#181b22] dark:text-[#e2e6ed] dark:hover:border-[#383c46] dark:hover:bg-[#22252c]" to="/dashboard/teacher/syllabus">
                          View syllabus
                        </Link>
                      </div>
                    </Card>
                  )
                })}
              </div>
            </section>
          ) : (
            <EmptyState title="No classes assigned" message="Classes and subjects assigned to you will appear here." />
          )}
        </>
      )}
    </div>
  )
}

export default TeacherDashboard
