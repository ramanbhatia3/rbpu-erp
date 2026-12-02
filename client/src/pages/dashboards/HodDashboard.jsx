import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../../services/api'
import Badge from '../../components/ui/Badge'
import Card from '../../components/ui/Card'
import EmptyState from '../../components/ui/EmptyState'
import Loader from '../../components/ui/Loader'
import StatCard from '../../components/ui/StatCard'
import DashboardWelcome from '../../components/dashboard/DashboardWelcome'
import { formatClassLabel, sortClassesBySemester } from '../../utils/classDisplay'

function getId(value) {
  return String(value?._id || value || '')
}

function HodDashboard({ user }) {
  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      api.get('/departments'),
      api.get('/classes'),
      api.get('/users', { params: { role: 'faculty', active: 'true' } }),
      api.get('/users', { params: { role: 'student', active: 'true' } }),
      api.get('/subjects'),
      api.get('/syllabus/progress').catch(() => ({ data: { plans: [], summary: { averageCompletionPercentage: 0 } } })),
    ])
      .then(([deptRes, classRes, facultyRes, studentRes, subjectRes, progressRes]) => {
        if (!active) return
        setOverview({
          department: (deptRes.data.departments || [])[0] || null,
          classes: sortClassesBySemester(classRes.data.classes || []),
          faculty: facultyRes.data.users || [],
          students: studentRes.data.users || [],
          subjects: subjectRes.data.subjects || [],
          plans: progressRes.data?.plans || [],
          syllabusSummary: progressRes.data?.summary || { averageCompletionPercentage: 0 },
        })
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
  }, [])

  const department = overview?.department
  const classes = overview?.classes || []
  const faculty = overview?.faculty || []
  const students = overview?.students || []
  const subjects = overview?.subjects || []
  const plans = overview?.plans || []

  const mySubjects = subjects.filter((subject) => getId(subject.teacher) === getId(user.id))

  return (
    <div className="space-y-6">
      <DashboardWelcome
        title={department ? `${department.name} · HOD` : 'Head of Department'}
        user={user}
        subtitle={
          department
            ? `Department oversight for ${department.name} (${department.code}), plus your teaching subjects and schedules.`
            : 'Department classes, syllabus completion, students, timetables, and teaching tools.'
        }
      />

      {loading ? (
        <Card><Loader label="Loading department overview..." /></Card>
      ) : error ? (
        <EmptyState title="Department overview unavailable" message={error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard label="Department Classes" value={classes.length} />
            <StatCard label="Faculty Members" value={faculty.length} />
            <StatCard label="Department Students" value={students.length} />
            <StatCard label="Avg Syllabus Done" value={`${overview.syllabusSummary?.averageCompletionPercentage ?? 0}%`} />
          </div>

          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900 sm:text-xl dark:text-[#f1f3f6]">
                  Department Classes &amp; Syllabus Status
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
                  Classes within {department?.name || 'your department'}, their enrolled strength, syllabus completion, and quick actions.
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

            {classes.length ? (
              <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {classes.map((schoolClass) => {
                  const classSubjects = subjects.filter((s) => getId(s.class) === getId(schoolClass._id))
                  const classStudentsCount = students.filter((st) => getId(st.class) === getId(schoolClass._id)).length
                  const classPlans = plans.filter((p) => getId(p.class) === getId(schoolClass._id))
                  const avgCompletion = classPlans.length
                    ? Math.round(
                        classPlans.reduce((sum, p) => sum + Number(p.completionPercentage || 0), 0) /
                        classPlans.length,
                      )
                    : 0
                  const behindCount = classPlans.filter((p) => p.behindSchedule).length

                  return (
                    <Card className="flex flex-col justify-between space-y-4" key={schoolClass._id}>
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-slate-900 dark:text-[#f1f3f6]">
                              {formatClassLabel(schoolClass)}
                            </h3>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
                              Advisor: {schoolClass.advisor?.name || 'Not assigned'}
                            </p>
                          </div>
                          {behindCount > 0 ? (
                            <Badge color="yellow">{behindCount} behind</Badge>
                          ) : classPlans.length > 0 ? (
                            <Badge color="green">On track</Badge>
                          ) : (
                            <Badge color="slate">No plan</Badge>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-[#101216]">
                          <div>
                            <span className="block text-[10px] uppercase text-slate-400">Subjects</span>
                            <strong className="text-slate-800 dark:text-[#f1f3f6]">{classSubjects.length}</strong>
                          </div>
                          <div>
                            <span className="block text-[10px] uppercase text-slate-400">Students</span>
                            <strong className="text-slate-800 dark:text-[#f1f3f6]">{classStudentsCount}</strong>
                          </div>
                          <div>
                            <span className="block text-[10px] uppercase text-slate-400">Syllabus</span>
                            <strong className="text-slate-800 dark:text-[#f1f3f6]">{avgCompletion}%</strong>
                          </div>
                        </div>

                        {classPlans.length > 0 && (
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-[#242730]">
                            <div
                              className={`h-full rounded-full transition-all ${
                                behindCount > 0 ? 'bg-amber-500' : 'bg-emerald-500'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, avgCompletion))}%` }}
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
                          Students ({classStudentsCount})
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
                Subjects I Teach ({mySubjects.length})
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
                Your direct teaching assignments for attendance, marks entry, and syllabus progress logging.
              </p>
            </div>
            {mySubjects.length ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {mySubjects.map((subject) => (
                  <Card key={subject._id} className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-[#f1f3f6]">{subject.name}</p>
                        <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                          {subject.code} · {subject.class ? formatClassLabel(subject.class) : 'Class'}
                        </p>
                      </div>
                      <Badge color={subject.isLab ? 'green' : 'blue'}>
                        {subject.isLab ? 'Lab' : subject.type || 'Theory'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-3 pt-1 text-xs font-semibold text-blue-700 dark:text-blue-400">
                      <Link className="hover:underline" to="/dashboard/hod/attendance">Attendance</Link>
                      <Link className="hover:underline" to="/dashboard/hod/marks">Marks</Link>
                      <Link className="hover:underline" to="/dashboard/hod/timetable?tab=my-schedule">My Schedule</Link>
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <Card>
                <p className="text-sm text-slate-500 dark:text-[#8a919e]">
                  No direct teaching subjects are currently assigned to you. Department oversight tools remain active above.
                </p>
              </Card>
            )}
          </section>
        </>
      )}
    </div>
  )
}

export default HodDashboard
