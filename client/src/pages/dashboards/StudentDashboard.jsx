import { useEffect, useState } from 'react'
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

      <StudentProfileCard />
    </div>
  )
}

export default StudentDashboard
