import { Navigate, useParams } from 'react-router-dom'
import { useLocation } from 'react-router-dom'
import DashboardLayout from '../components/dashboard/DashboardLayout'
import useAuth from '../context/useAuth'
import DepartmentsPage from './DepartmentsPage'
import TeacherUsersPage from './TeacherUsersPage'
import StudentUsersPage from './StudentUsersPage'
import ClassesPage from './ClassesPage'
import SubjectsPage from './SubjectsPage'
import SettingsPage from './SettingsPage'
import TeacherAttendancePage from './TeacherAttendancePage'
import StudentAttendancePage from './StudentAttendancePage'
import TeacherMarksPage from './TeacherMarksPage'
import StudentMarksPage from './StudentMarksPage'
import StudentTimetablePage from './StudentTimetablePage'
import StudentServicePage from './StudentServicePage'
import FeesHostelPage from './FeesHostelPage'
import AnnouncementsPage from './AnnouncementsPage'
import EventsPage from './EventsPage'
import ReportsPage from './ReportsPage'
import TimetablePage from './TimetablePage'
import SyllabusPage from './SyllabusPage'
import HodDashboard from './dashboards/HodDashboard'
import StudentDashboard from './dashboards/StudentDashboard'
import SuperAdminDashboard from './dashboards/SuperAdminDashboard'
import TeacherDashboard from './dashboards/TeacherDashboard'
import { getDashboardPath, getDashboardRole } from '../utils/dashboardPath'

const dashboards = {
  superadmin: SuperAdminDashboard,
  hod: HodDashboard,
  teacher: TeacherDashboard,
  student: StudentDashboard,
}

function DashboardPage() {
  const { user } = useAuth()
  const { role } = useParams()
  const location = useLocation()
  const dashboardRole = getDashboardRole(user)

  if (role !== dashboardRole) {
    return <Navigate to={getDashboardPath(user)} replace />
  }

  const RoleDashboard = dashboards[dashboardRole]
  const isDepartmentsPage =
    dashboardRole === 'superadmin' &&
    (
      location.pathname === '/dashboard/superadmin/departments' ||
      location.pathname.startsWith('/dashboard/superadmin/departments/')
    )
  const isTeachersPage =
    ['superadmin', 'hod'].includes(dashboardRole) &&
    (
      location.pathname === `/dashboard/${dashboardRole}/teachers` ||
      location.pathname.startsWith(`/dashboard/${dashboardRole}/teachers/`)
    )
  const isStudentsPage =
    ['superadmin', 'hod'].includes(dashboardRole) &&
    (
      location.pathname === `/dashboard/${dashboardRole}/students` ||
      location.pathname.startsWith(`/dashboard/${dashboardRole}/students/`)
    )
  const isFeesHostelPage =
    dashboardRole === 'superadmin' &&
    location.pathname === '/dashboard/superadmin/fees-hostel'
  const isAdminMarksPage =
    dashboardRole === 'superadmin' &&
    location.pathname === '/dashboard/superadmin/marks'
  const isClassesPage = location.pathname.endsWith('/classes')
  const isSubjectsPage = location.pathname.endsWith('/subjects')
  const isSettingsPage =
    dashboardRole === 'superadmin' &&
    location.pathname === '/dashboard/superadmin/settings'
  const isTeacherAttendancePage =
    ['teacher', 'hod'].includes(dashboardRole) &&
    location.pathname === `/dashboard/${dashboardRole}/attendance`
  const isStudentAttendancePage =
    dashboardRole === 'student' &&
    location.pathname === '/dashboard/student/attendance'
  const isStudentMarksPage =
    dashboardRole === 'student' &&
    location.pathname === '/dashboard/student/results'
  const isStudentFeesPage =
    dashboardRole === 'student' &&
    location.pathname === '/dashboard/student/fees'
  const isStudentHostelPage =
    dashboardRole === 'student' &&
    location.pathname === '/dashboard/student/hostel'
  const isTeacherMarksPage =
    ['teacher', 'hod'].includes(dashboardRole) &&
    location.pathname === `/dashboard/${dashboardRole}/marks`
  const isAnnouncementsPage =
    location.pathname === `/dashboard/${dashboardRole}/announcements`
  const isReportsPage =
    location.pathname === `/dashboard/${dashboardRole}/reports`
  const isEventsPage =
    ['superadmin', 'hod', 'teacher'].includes(dashboardRole) &&
    location.pathname === `/dashboard/${dashboardRole}/events`
  const isTimetablePage =
    location.pathname === `/dashboard/${dashboardRole}/timetable`
  const isSyllabusPage =
    ['superadmin', 'hod', 'teacher', 'student'].includes(dashboardRole) &&
    location.pathname === `/dashboard/${dashboardRole}/syllabus`
  const isAdminPage =
    dashboardRole === 'superadmin' &&
    [isDepartmentsPage, isTeachersPage, isStudentsPage, isFeesHostelPage, isAdminMarksPage, isClassesPage, isSubjectsPage, isSettingsPage, isSyllabusPage, isReportsPage]
      .some(Boolean)
  const isRolePage =
    dashboardRole === 'hod'
      ? [
          isTeachersPage,
          isStudentsPage,
          isClassesPage,
          isSubjectsPage,
          isSyllabusPage,
          isTimetablePage,
          isTeacherAttendancePage,
          isTeacherMarksPage,
          isAnnouncementsPage,
          isEventsPage,
          isReportsPage,
        ].some(Boolean)
      : dashboardRole === 'teacher'
        ? [
            isClassesPage,
            isSubjectsPage,
            isSyllabusPage,
            isTimetablePage,
            isTeacherAttendancePage,
            isTeacherMarksPage,
            isAnnouncementsPage,
            isEventsPage,
            isReportsPage,
          ].some(Boolean)
        : dashboardRole === 'student'
          ? [
              isStudentAttendancePage,
              isSyllabusPage,
              isStudentMarksPage,
              isTimetablePage,
              isAnnouncementsPage,
              isStudentFeesPage,
              isStudentHostelPage,
              isReportsPage,
            ].some(Boolean)
          : dashboardRole === 'superadmin'
            ? [isAdminPage, isTimetablePage, isAnnouncementsPage, isEventsPage, isReportsPage].some(Boolean)
            : false

  if (
    location.pathname !== `/dashboard/${dashboardRole}` &&
    !isRolePage
  ) {
    return <Navigate to={getDashboardPath(user)} replace />
  }

  function renderPageContent() {
    if (isTimetablePage) {
      return dashboardRole === 'student' ? <StudentTimetablePage /> : <TimetablePage />
    }
    if (isSyllabusPage) return <SyllabusPage />
    if (isReportsPage) return <ReportsPage />
    if (isEventsPage) return <EventsPage />
    if (isAnnouncementsPage) return <AnnouncementsPage />
    if (isDepartmentsPage) return <DepartmentsPage />
    if (isTeachersPage) return <TeacherUsersPage readOnly={dashboardRole === 'hod'} />
    if (isStudentsPage) return <StudentUsersPage readOnly={dashboardRole === 'hod'} />
    if (isFeesHostelPage) return <FeesHostelPage />
    if (isAdminMarksPage) return <TeacherMarksPage isAdmin />
    if (isClassesPage) return <ClassesPage />
    if (isSubjectsPage) return <SubjectsPage />
    if (isSettingsPage) return <SettingsPage />
    if (isTeacherAttendancePage) return <TeacherAttendancePage />
    if (isStudentAttendancePage) return <StudentAttendancePage />
    if (isTeacherMarksPage) return <TeacherMarksPage />
    if (isStudentMarksPage) return <StudentMarksPage />
    if (isStudentFeesPage) return <StudentServicePage service="Fees" />
    if (isStudentHostelPage) return <StudentServicePage service="Hostel" />
    return <RoleDashboard user={user} />
  }

  return (
    <DashboardLayout user={user} role={dashboardRole}>
      {renderPageContent()}
    </DashboardLayout>
  )
}

export default DashboardPage
