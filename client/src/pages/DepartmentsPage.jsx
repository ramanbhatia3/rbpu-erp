import { useEffect, useMemo, useState } from 'react'
import { Link, useMatch, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../services/api'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import EmptyState from '../components/ui/EmptyState'
import Input from '../components/ui/Input'
import Loader from '../components/ui/Loader'
import Modal from '../components/ui/Modal'
import Select from '../components/ui/Select'
import { formatClassLabel, sortClassesBySemester } from '../utils/classDisplay'
import { inferSubjectRoomType, normalizeRoomType, ROOM_TYPE_OPTIONS } from '../utils/roomTypes'

const emptyDepartmentForm = { name: '', code: '', hod: '' }
const emptyClassForm = { name: '', semester: '1', section: '' }
const emptyRoomForm = {
  name: '',
  roomNumber: '',
  building: '',
  type: 'Classroom',
  capacity: '80',
  equipment: '',
  isAvailable: true,
  sharedDepartments: [],
  notes: '',
}
const emptyStudentForm = {
  name: '',
  email: '',
  rollNo: '',
  startingYear: '',
  password: '',
  confirmPassword: '',
}
const emptySubjectForm = {
  name: '',
  code: '',
  teacher: '',
  type: 'Theory',
  weeklyPeriods: 3,
  roomType: 'Classroom',
  roomTypeManual: false,
}

function getErrorMessage(error, fallback) {
  return error.response?.data?.message || fallback
}

function DepartmentsPage() {
  const navigate = useNavigate()
  const departmentMatch = useMatch('/dashboard/superadmin/departments/:departmentId')
  const classMatch = useMatch('/dashboard/superadmin/departments/:departmentId/classes/:classId')
  const departmentId = classMatch?.params.departmentId || departmentMatch?.params.departmentId || ''
  const classId = classMatch?.params.classId || ''

  const [departments, setDepartments] = useState([])
  const [teachers, setTeachers] = useState([])
  const [classes, setClasses] = useState([])
  const [classDetails, setClassDetails] = useState({
    classId: '',
    reloadKey: -1,
    students: [],
    subjects: [],
    error: '',
  })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [detailReloadKey, setDetailReloadKey] = useState(0)
  const [search, setSearch] = useState('')
  const [advisorSelections, setAdvisorSelections] = useState({})
  const [savingAdvisor, setSavingAdvisor] = useState(false)

  const [departmentModalOpen, setDepartmentModalOpen] = useState(false)
  const [editingDepartment, setEditingDepartment] = useState(null)
  const [departmentForm, setDepartmentForm] = useState(emptyDepartmentForm)
  const [savingDepartment, setSavingDepartment] = useState(false)
  const [deletingDepartment, setDeletingDepartment] = useState(null)
  const [deletingDepartmentBusy, setDeletingDepartmentBusy] = useState(false)

  const [classModalOpen, setClassModalOpen] = useState(false)
  const [editingClass, setEditingClass] = useState(null)
  const [classForm, setClassForm] = useState(emptyClassForm)
  const [savingClass, setSavingClass] = useState(false)
  const [deletingClass, setDeletingClass] = useState(null)
  const [deletingClassBusy, setDeletingClassBusy] = useState(false)

  const [studentModalOpen, setStudentModalOpen] = useState(false)
  const [studentForm, setStudentForm] = useState(emptyStudentForm)
  const [studentCredentials, setStudentCredentials] = useState(null)
  const [savingStudent, setSavingStudent] = useState(false)

  const [subjectModalOpen, setSubjectModalOpen] = useState(false)
  const [editingSubject, setEditingSubject] = useState(null)
  const [subjectForm, setSubjectForm] = useState(emptySubjectForm)
  const [savingSubject, setSavingSubject] = useState(false)
  const [lectureDefaults, setLectureDefaults] = useState({ theory: 3, lab: 1 })

  const [roomsData, setRoomsData] = useState({ departmentId: '', reloadKey: -1, rooms: [] })
  const [roomReloadKey, setRoomReloadKey] = useState(0)
  const [roomModalOpen, setRoomModalOpen] = useState(false)
  const [editingRoom, setEditingRoom] = useState(null)
  const [roomForm, setRoomForm] = useState(emptyRoomForm)
  const [savingRoom, setSavingRoom] = useState(false)
  const [deletingRoom, setDeletingRoom] = useState(null)
  const [deletingRoomBusy, setDeletingRoomBusy] = useState(false)

  const selectedDepartment = departments.find((item) => item._id === departmentId)
  const selectedClass = classes.find((item) =>
    item._id === classId &&
    String(item.department?._id || item.department) === departmentId,
  )
  const advisorSelection = advisorSelections[classId] ?? selectedClass?.advisor?._id ?? ''
  const detailLoading = Boolean(
    classId && (classDetails.classId !== classId || classDetails.reloadKey !== detailReloadKey),
  )
  const students = classDetails.classId === classId ? classDetails.students : []
  const classSubjects = classDetails.classId === classId ? classDetails.subjects : []
  const detailError = classDetails.classId === classId ? classDetails.error : ''
  const departmentRooms = roomsData.departmentId === departmentId ? roomsData.rooms : []
  const roomsLoading = Boolean(
    departmentId && !classId &&
      (roomsData.departmentId !== departmentId || roomsData.reloadKey !== roomReloadKey),
  )

  async function fetchDepartmentData() {
    const [departmentResponse, teacherResponse, classResponse, settingsResponse] = await Promise.all([
      api.get('/departments'),
      api.get('/users/teachers'),
      api.get('/classes'),
      api.get('/settings').catch(() => ({ data: { settings: {} } })),
    ])
    const loadedSettings = settingsResponse?.data?.settings || {}
    setLectureDefaults({
      theory: Number(loadedSettings.defaultTheoryWeeklyLectures || 3),
      lab: Number(loadedSettings.defaultLabWeeklyLectures || 1),
    })
    setDepartments(departmentResponse.data.departments)
    setTeachers(teacherResponse.data.teachers)
    setClasses(classResponse.data.classes)
    setLoadError('')
  }

  async function loadDepartmentData() {
    try {
      await fetchDepartmentData()
    } catch (error) {
      const message = getErrorMessage(error, 'Unable to load department data.')
      setLoadError(message)
      toast.error(message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    Promise.all([
      api.get('/departments'),
      api.get('/users/teachers'),
      api.get('/classes'),
      api.get('/settings').catch(() => ({ data: { settings: {} } })),
    ])
      .then(([departmentResponse, teacherResponse, classResponse, settingsResponse]) => {
        if (!active) return
        const loadedSettings = settingsResponse?.data?.settings || {}
        setLectureDefaults({
          theory: Number(loadedSettings.defaultTheoryWeeklyLectures || 3),
          lab: Number(loadedSettings.defaultLabWeeklyLectures || 1),
        })
        setDepartments(departmentResponse.data.departments)
        setTeachers(teacherResponse.data.teachers)
        setClasses(classResponse.data.classes)
        setLoadError('')
      })
      .catch((error) => {
        if (!active) return
        const message = getErrorMessage(error, 'Unable to load department data.')
        setLoadError(message)
        toast.error(message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!classId) return undefined

    let active = true
    Promise.all([
      api.get('/users', {
        params: { role: 'student', class: classId, active: 'true' },
      }),
      api.get(`/classes/${classId}/subjects`),
    ])
      .then(([studentResponse, subjectResponse]) => {
        if (!active) return
        setClassDetails({
          classId,
          reloadKey: detailReloadKey,
          students: studentResponse.data.users,
          subjects: subjectResponse.data.subjects,
          error: '',
        })
      })
      .catch((error) => {
        if (!active) return
        const message = getErrorMessage(error, 'Unable to load class details.')
        setClassDetails({
          classId,
          reloadKey: detailReloadKey,
          students: [],
          subjects: [],
          error: message,
        })
        toast.error(message)
      })

    return () => {
      active = false
    }
  }, [classId, detailReloadKey])

  useEffect(() => {
    if (!departmentId || classId) return undefined

    let active = true
    api.get('/timetable/rooms', {
      params: { department: departmentId, includeInactive: 'true', includeShared: 'true' },
    })
      .then((response) => {
        if (!active) return
        setRoomsData({
          departmentId,
          reloadKey: roomReloadKey,
          rooms: response.data.rooms || [],
        })
      })
      .catch((error) => {
        if (active) toast.error(getErrorMessage(error, 'Unable to load department rooms.'))
      })

    return () => {
      active = false
    }
  }, [departmentId, classId, roomReloadKey])

  const filteredDepartments = useMemo(() => {
    const value = search.trim().toLowerCase()
    if (!value) return departments
    return departments.filter((department) =>
      `${department.name} ${department.code} ${department.hod?.name || ''}`
        .toLowerCase()
        .includes(value),
    )
  }, [departments, search])

  const departmentClasses = useMemo(
    () => sortClassesBySemester(classes.filter(
      (item) => String(item.department?._id || item.department) === departmentId,
    )),
    [classes, departmentId],
  )

  const departmentTeachers = useMemo(() => {
    const hodId = String(selectedDepartment?.hod?._id || selectedDepartment?.hod || '')
    return teachers.filter(
      (teacher) =>
        String(teacher.department?._id || teacher.department) === departmentId ||
        (hodId && String(teacher._id) === hodId),
    )
  }, [teachers, departmentId, selectedDepartment])

  async function handleDepartmentSubmit(event) {
    event.preventDefault()
    setSavingDepartment(true)
    const payload = {
      name: departmentForm.name.trim(),
      code: departmentForm.code.trim(),
      hod: departmentForm.hod || null,
    }

    try {
      if (editingDepartment) {
        await api.put(`/departments/${editingDepartment._id}`, payload)
        toast.success('Department updated.')
      } else {
        await api.post('/departments', payload)
        toast.success('Department created.')
      }
      setDepartmentModalOpen(false)
      setLoading(true)
      await loadDepartmentData()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to save department.'))
    } finally {
      setSavingDepartment(false)
    }
  }

  async function handleDeleteDepartment() {
    if (!deletingDepartment) return
    setDeletingDepartmentBusy(true)
    try {
      await api.delete(`/departments/${deletingDepartment._id}`)
      toast.success('Department deleted.')
      setDeletingDepartment(null)
      setLoading(true)
      await loadDepartmentData()
      navigate('/dashboard/superadmin/departments')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to delete department.'))
    } finally {
      setDeletingDepartmentBusy(false)
    }
  }

  function openCreateDepartment() {
    setEditingDepartment(null)
    setDepartmentForm(emptyDepartmentForm)
    setDepartmentModalOpen(true)
  }

  function openEditDepartment(department) {
    setEditingDepartment(department)
    setDepartmentForm({
      name: department.name,
      code: department.code,
      hod: department.hod?._id || '',
    })
    setDepartmentModalOpen(true)
  }

  function openCreateClass() {
    setEditingClass(null)
    setClassForm(emptyClassForm)
    setClassModalOpen(true)
  }

  function openEditClass(classItem) {
    setEditingClass(classItem)
    setClassForm({
      name: classItem.name,
      semester: String(classItem.semester),
      section: classItem.section || '',
    })
    setClassModalOpen(true)
  }

  async function handleClassSubmit(event) {
    event.preventDefault()
    if (!selectedDepartment) return
    setSavingClass(true)
    const payload = {
      name: classForm.name.trim(),
      department: selectedDepartment._id,
      semester: Number(classForm.semester),
      section: classForm.section.trim().toUpperCase(),
    }

    try {
      if (editingClass) {
        await api.put(`/classes/${editingClass._id}`, payload)
        toast.success('Class updated.')
      } else {
        await api.post('/classes', payload)
        toast.success('Class created.')
      }
      setClassModalOpen(false)
      setLoading(true)
      await loadDepartmentData()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to save class.'))
    } finally {
      setSavingClass(false)
    }
  }

  async function handleDeleteClass() {
    if (!deletingClass) return
    setDeletingClassBusy(true)
    try {
      await api.delete(`/classes/${deletingClass._id}`)
      toast.success('Class deleted.')
      setDeletingClass(null)
      setLoading(true)
      await loadDepartmentData()
      if (classId === deletingClass._id) {
        navigate(`/dashboard/superadmin/departments/${departmentId}`)
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to delete class.'))
    } finally {
      setDeletingClassBusy(false)
    }
  }

  async function saveAdvisor() {
    if (!selectedClass) return
    setSavingAdvisor(true)
    try {
      const response = await api.put(`/users/classes/${selectedClass._id}/advisor`, {
        advisor: advisorSelection || null,
      })
      setClasses((current) =>
        current.map((item) => item._id === selectedClass._id ? response.data.class : item),
      )
      setAdvisorSelections((current) => ({
        ...current,
        [selectedClass._id]: response.data.class.advisor?._id || '',
      }))
      toast.success('Class incharge updated.')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to update the class incharge.'))
    } finally {
      setSavingAdvisor(false)
    }
  }

  function openAddStudent() {
    setStudentForm({ ...emptyStudentForm })
    setStudentCredentials(null)
    setStudentModalOpen(true)
  }

  async function handleStudentSubmit(event) {
    event.preventDefault()
    if (!selectedDepartment || !selectedClass) return
    if (studentForm.password !== studentForm.confirmPassword) {
      toast.error('The passwords do not match.')
      return
    }

    setSavingStudent(true)
    try {
      const response = await api.post('/users', {
        name: studentForm.name.trim(),
        email: studentForm.email.trim(),
        role: 'student',
        department: selectedDepartment._id,
        class: selectedClass._id,
        rollNo: studentForm.rollNo.trim(),
        startingYear: Number(studentForm.startingYear),
        password: studentForm.password,
      })
      setStudentCredentials({
        name: response.data.user.name,
        email: response.data.user.email,
        password: studentForm.password,
      })
      setDetailReloadKey((key) => key + 1)
      toast.success('Student added to this class.')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to add student to this class.'))
    } finally {
      setSavingStudent(false)
    }
  }

  function openAddSubject() {
    setEditingSubject(null)
    setSubjectForm({
      ...emptySubjectForm,
      weeklyPeriods: lectureDefaults.theory,
    })
    setSubjectModalOpen(true)
  }

  function openEditSubject(subject) {
    const resolvedType = subject.type || (subject.isLab ? 'Lab' : 'Theory')
    const isLabType = Boolean(subject.isLab || resolvedType === 'Lab' || resolvedType === 'Practical')
    setEditingSubject(subject)
    setSubjectForm({
      name: subject.name,
      code: subject.code,
      teacher: subject.teacher?._id || '',
      type: resolvedType,
      weeklyPeriods: subject.weeklyPeriods || (isLabType ? lectureDefaults.lab : lectureDefaults.theory),
      roomType: normalizeRoomType(subject.roomType || inferSubjectRoomType(subject)),
      roomTypeManual: Boolean(subject.roomType),
    })
    setSubjectModalOpen(true)
  }

  function updateSubjectField(event) {
    const { name, value } = event.target
    setSubjectForm((current) => {
      const next = { ...current, [name]: value }
      if (name === 'roomType') {
        next.roomTypeManual = true
      } else if (name === 'type') {
        const isLabType = value === 'Lab' || value === 'Practical'
        next.weeklyPeriods = isLabType ? lectureDefaults.lab : lectureDefaults.theory
        next.roomType = inferSubjectRoomType({ ...next, isLab: value === 'Lab' })
        next.roomTypeManual = false
      } else if ((name === 'name' || name === 'code') && !current.roomTypeManual) {
        const inferred = inferSubjectRoomType({ ...next, isLab: next.type === 'Lab' })
        next.roomType = inferred
        if (inferred !== 'Classroom' && inferred !== 'Library' && inferred !== 'Seminar Hall' && next.type === 'Theory') {
          next.type = 'Lab'
          next.weeklyPeriods = lectureDefaults.lab
        }
      }
      return next
    })
  }

  async function handleSubjectSubmit(event) {
    event.preventDefault()
    if (!selectedDepartment || !selectedClass) return
    setSavingSubject(true)
    const isLabFlag = subjectForm.type === 'Lab'
    const payload = {
      name: subjectForm.name.trim(),
      code: subjectForm.code.trim(),
      department: selectedDepartment._id,
      class: selectedClass._id,
      teacher: subjectForm.teacher,
      type: subjectForm.type,
      isLab: isLabFlag,
      weeklyPeriods: Number(subjectForm.weeklyPeriods) || 1,
      roomType: normalizeRoomType(subjectForm.roomType),
    }

    try {
      if (editingSubject) {
        await api.put(`/subjects/${editingSubject._id}`, payload)
        toast.success('Subject and teacher assignment updated.')
      } else {
        await api.post('/subjects', payload)
        toast.success('Subject added to this class.')
      }
      setSubjectModalOpen(false)
      setDetailReloadKey((key) => key + 1)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to save subject.'))
    } finally {
      setSavingSubject(false)
    }
  }

  function updateForm(setter, event) {
    setter((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  function openCreateRoom() {
    setEditingRoom(null)
    setRoomForm(emptyRoomForm)
    setRoomModalOpen(true)
  }

  function openEditRoom(room) {
    setEditingRoom(room)
    setRoomForm({
      name: room.name || '',
      roomNumber: room.roomNumber || '',
      building: room.building || '',
      type: normalizeRoomType(room.type || 'Classroom'),
      capacity: String(room.capacity || 80),
      equipment: Array.isArray(room.equipment) ? room.equipment.join(', ') : '',
      isAvailable: room.isAvailable !== false,
      sharedDepartments: Array.isArray(room.sharedDepartments)
        ? room.sharedDepartments.map((item) => item._id || item)
        : [],
      notes: room.notes || '',
    })
    setRoomModalOpen(true)
  }

  function toggleSharedDepartment(deptId) {
    setRoomForm((current) => {
      const exists = current.sharedDepartments.includes(deptId)
      return {
        ...current,
        sharedDepartments: exists
          ? current.sharedDepartments.filter((id) => id !== deptId)
          : [...current.sharedDepartments, deptId],
      }
    })
  }

  async function handleRoomSubmit(event) {
    event.preventDefault()
    if (!selectedDepartment) return
    setSavingRoom(true)

    const payload = {
      name: roomForm.name.trim(),
      roomNumber: roomForm.roomNumber.trim(),
      building: roomForm.building.trim(),
      type: roomForm.type,
      capacity: Number(roomForm.capacity),
      department: selectedDepartment._id,
      equipment: roomForm.equipment,
      isAvailable: Boolean(roomForm.isAvailable),
      sharedDepartments: roomForm.sharedDepartments,
      notes: roomForm.notes.trim(),
    }

    try {
      if (editingRoom) {
        await api.put(`/timetable/rooms/${editingRoom._id}`, payload)
        toast.success('Room updated.')
      } else {
        await api.post('/timetable/rooms', payload)
        toast.success('Room added to department.')
      }
      setRoomModalOpen(false)
      setRoomReloadKey((key) => key + 1)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to save room.'))
    } finally {
      setSavingRoom(false)
    }
  }

  async function toggleRoomAvailability(room) {
    try {
      await api.put(`/timetable/rooms/${room._id}`, { isAvailable: !room.isAvailable })
      toast.success(`${room.name} marked as ${room.isAvailable ? 'unavailable' : 'available'}.`)
      setRoomReloadKey((key) => key + 1)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to update room availability.'))
    }
  }

  async function handleDeleteRoom() {
    if (!deletingRoom) return
    setDeletingRoomBusy(true)
    try {
      await api.delete(`/timetable/rooms/${deletingRoom._id}`)
      toast.success('Room deleted.')
      setDeletingRoom(null)
      setRoomReloadKey((key) => key + 1)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to delete room.'))
    } finally {
      setDeletingRoomBusy(false)
    }
  }

  const screenTitle = classId
    ? 'Class details'
    : departmentId
      ? 'Department classes'
      : 'Departments'

  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm text-slate-500 dark:text-[#8a919e]">
        <Link className="font-medium text-blue-700 hover:underline dark:text-blue-400" to="/dashboard/superadmin/departments">
          Departments
        </Link>
        {selectedDepartment && (
          <>
            <span aria-hidden="true" className="dark:text-[#68707f]">/</span>
            {selectedClass ? (
              <Link
                className="font-medium text-blue-700 hover:underline dark:text-blue-400"
                to={`/dashboard/superadmin/departments/${selectedDepartment._id}`}
              >
                {selectedDepartment.name}
              </Link>
            ) : (
              <span className="font-semibold text-slate-700 dark:text-[#f1f3f6]">{selectedDepartment.name}</span>
            )}
          </>
        )}
        {selectedClass && (
          <>
            <span aria-hidden="true" className="dark:text-[#68707f]">/</span>
            <span className="font-semibold text-slate-700 dark:text-[#f1f3f6]">{formatClassLabel(selectedClass)}</span>
          </>
        )}
      </nav>

      {loading ? (
        <Card><Loader label={`Loading ${screenTitle.toLowerCase()}...`} /></Card>
      ) : loadError ? (
        <EmptyState
          title="Unable to load department data"
          message={loadError}
          action={<Button onClick={() => { setLoading(true); loadDepartmentData() }}>Try again</Button>}
        />
      ) : classId && (!selectedDepartment || !selectedClass) ? (
        <EmptyState
          title="Class not found in this department"
          message="The selected class may have been removed or belongs to another department."
          action={<Button onClick={() => navigate('/dashboard/superadmin/departments')}>Back to departments</Button>}
        />
      ) : departmentId && !selectedDepartment ? (
        <EmptyState
          title="Department not found"
          message="This department may have been removed."
          action={<Button onClick={() => navigate('/dashboard/superadmin/departments')}>Back to departments</Button>}
        />
      ) : classId ? (
        <ClassDetail
          department={selectedDepartment}
          classItem={selectedClass}
          students={students}
          subjects={classSubjects}
          teachers={departmentTeachers}
          loading={detailLoading}
          error={detailError}
          advisor={advisorSelection}
          onAdvisorChange={(value) => setAdvisorSelections((current) => ({
            ...current,
            [classId]: value,
          }))}
          onSaveAdvisor={saveAdvisor}
          savingAdvisor={savingAdvisor}
          onAddStudent={openAddStudent}
          onAddSubject={openAddSubject}
          onEditSubject={openEditSubject}
          onEditClass={() => openEditClass(selectedClass)}
          onDeleteClass={() => setDeletingClass(selectedClass)}
          onRetry={() => setDetailReloadKey((key) => key + 1)}
        />
      ) : departmentId ? (
        <DepartmentDetail
          department={selectedDepartment}
          classes={departmentClasses}
          rooms={departmentRooms}
          roomsLoading={roomsLoading}
          onAddClass={openCreateClass}
          onEditDepartment={() => openEditDepartment(selectedDepartment)}
          onDeleteDepartment={() => setDeletingDepartment(selectedDepartment)}
          onEditClass={openEditClass}
          onDeleteClass={setDeletingClass}
          onAddRoom={openCreateRoom}
          onEditRoom={openEditRoom}
          onToggleRoomAvailability={toggleRoomAvailability}
          onDeleteRoom={setDeletingRoom}
        />
      ) : (
        <DepartmentList
          departments={filteredDepartments}
          classes={classes}
          search={search}
          onSearch={setSearch}
          onAddDepartment={openCreateDepartment}
          onEditDepartment={openEditDepartment}
          onDeleteDepartment={setDeletingDepartment}
        />
      )}

      <Modal
        isOpen={departmentModalOpen}
        onClose={() => !savingDepartment && setDepartmentModalOpen(false)}
        title={editingDepartment ? 'Edit department' : 'Add department'}
      >
        <form className="space-y-4" onSubmit={handleDepartmentSubmit}>
          <Input id="department-name" label="Department name" name="name" value={departmentForm.name} onChange={(event) => updateForm(setDepartmentForm, event)} maxLength={100} required placeholder="e.g. Computer Science" />
          <Input id="department-code" label="Department code" name="code" value={departmentForm.code} onChange={(event) => updateForm(setDepartmentForm, event)} maxLength={20} required placeholder="e.g. CSE" />
          <Select
            id="department-hod"
            label="Head of department (optional)"
            name="hod"
            value={departmentForm.hod}
            onChange={(event) => updateForm(setDepartmentForm, event)}
            options={[
              { value: '', label: 'No HOD assigned' },
              ...teachers.map((teacher) => ({
              value: teacher._id,
              label: `${teacher.name}${teacher.role === 'hod' ? ' (HOD)' : ''} (${teacher.email})`,
            })),
            ]}
          />
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setDepartmentModalOpen(false)} disabled={savingDepartment}>Cancel</Button>
            <Button type="submit" disabled={savingDepartment}>{savingDepartment ? 'Saving...' : editingDepartment ? 'Save changes' : 'Create department'}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={classModalOpen}
        onClose={() => !savingClass && setClassModalOpen(false)}
        title={editingClass ? 'Edit class' : 'Add class'}
      >
        <form className="space-y-4" onSubmit={handleClassSubmit}>
          <p className="text-sm text-slate-500">Department: {selectedDepartment?.name || '—'}</p>
          <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
            <Input id="class-name" label="Class name" name="name" value={classForm.name} onChange={(event) => updateForm(setClassForm, event)} maxLength={100} required placeholder="e.g. CSE" />
            <Input id="class-section" label="Section" name="section" value={classForm.section} onChange={(event) => updateForm(setClassForm, event)} maxLength={10} placeholder="e.g. A" />
          </div>
          <Select
            id="class-semester"
            label="Semester"
            name="semester"
            value={classForm.semester}
            onChange={(event) => updateForm(setClassForm, event)}
            options={Array.from({ length: 8 }, (_, index) => ({ value: String(index + 1), label: `Semester ${index + 1}` }))}
          />
          {!editingClass && (
            <p className="text-sm text-slate-500">
              The current academic year from Settings will be assigned automatically.
            </p>
          )}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setClassModalOpen(false)} disabled={savingClass}>Cancel</Button>
            <Button type="submit" disabled={savingClass}>{savingClass ? 'Saving...' : editingClass ? 'Save changes' : 'Create class'}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={studentModalOpen}
        onClose={() => !savingStudent && setStudentModalOpen(false)}
        title={studentCredentials ? 'Student added' : `Add student to ${selectedClass ? formatClassLabel(selectedClass) : 'class'}`}
      >
        {studentCredentials ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-[#b5bcc9]">This password was set by an admin. Only an admin can change it later.</p>
            <div className="rounded-lg bg-slate-50 p-4 text-sm dark:border dark:border-[#242730] dark:bg-[#101216] dark:text-[#d1d6e0]">
              <p><strong>Name:</strong> {studentCredentials.name}</p>
              <p><strong>Email:</strong> {studentCredentials.email}</p>
              <p className="break-all"><strong>Temporary password:</strong> <code className="dark:text-emerald-400">{studentCredentials.password}</code></p>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => { setStudentModalOpen(false); setStudentCredentials(null) }}>Done</Button>
            </div>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleStudentSubmit}>
            <Input id="student-name" label="Full name" name="name" value={studentForm.name} onChange={(event) => updateForm(setStudentForm, event)} maxLength={100} required />
            <Input id="student-email" label="Email" name="email" type="email" value={studentForm.email} onChange={(event) => updateForm(setStudentForm, event)} required />
            <Input id="student-roll" label="Roll number" name="rollNo" value={studentForm.rollNo} onChange={(event) => updateForm(setStudentForm, event)} maxLength={30} required />
            <Input id="student-starting-year" label="Year semester 1 starts (August)" name="startingYear" type="number" min="2000" max="2100" step="1" value={studentForm.startingYear} onChange={(event) => updateForm(setStudentForm, event)} required />
            <Input id="student-password" label="Initial password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={studentForm.password} onChange={(event) => updateForm(setStudentForm, event)} required />
            <Input id="student-confirm-password" label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={studentForm.confirmPassword} onChange={(event) => updateForm(setStudentForm, event)} required />
            <p className="text-sm text-slate-500">
              {selectedDepartment?.name} · {selectedClass ? formatClassLabel(selectedClass) : ''}
            </p>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setStudentModalOpen(false)} disabled={savingStudent}>Cancel</Button>
              <Button type="submit" disabled={savingStudent}>{savingStudent ? 'Adding...' : 'Add student'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={subjectModalOpen}
        onClose={() => !savingSubject && setSubjectModalOpen(false)}
        title={editingSubject ? 'Edit subject and teacher' : 'Add subject to this class'}
      >
        <form className="space-y-4" onSubmit={handleSubjectSubmit}>
          <Input id="subject-name" label="Subject name" name="name" value={subjectForm.name} onChange={updateSubjectField} maxLength={100} required placeholder="e.g. Chemistry Lab / Mathematics" />
          <Input id="subject-code" label="Subject code" name="code" value={subjectForm.code} onChange={updateSubjectField} maxLength={20} required placeholder="e.g. CHEM101" />
          <div className="grid gap-4 sm:grid-cols-3">
            <Select
              id="dept-subject-type"
              label="Subject type"
              name="type"
              value={subjectForm.type}
              onChange={updateSubjectField}
              options={[
                { value: 'Theory', label: 'Theory' },
                { value: 'Lab', label: 'Lab' },
                { value: 'Practical', label: 'Practical' },
                { value: 'Tutorial', label: 'Tutorial' },
                { value: 'Seminar', label: 'Seminar' },
                { value: 'Elective', label: 'Elective' },
                { value: 'Project', label: 'Project' },
                { value: 'Mandatory', label: 'Mandatory' },
                { value: 'Other', label: 'Other' },
              ]}
            />
            <Select
              id="dept-subject-room-type"
              label="Room type"
              name="roomType"
              value={subjectForm.roomType}
              onChange={updateSubjectField}
              options={ROOM_TYPE_OPTIONS}
            />
            <Input
              id="dept-subject-weekly"
              label="Weekly lectures"
              name="weeklyPeriods"
              type="number"
              min="1"
              max="12"
              value={subjectForm.weeklyPeriods}
              onChange={updateSubjectField}
              required
            />
          </div>
          <Select
            id="subject-teacher"
            label="Assigned teacher"
            name="teacher"
            value={subjectForm.teacher}
            onChange={updateSubjectField}
            required
            options={[
              { value: '', label: departmentTeachers.length ? 'Select teacher' : 'No active teachers in this department' },
              ...departmentTeachers.map((teacher) => ({ value: teacher._id, label: `${teacher.name} (${teacher.email})` })),
            ]}
          />
          {!departmentTeachers.length && (
            <p className="text-sm text-amber-700">Add an active teacher to this department before assigning this subject.</p>
          )}
          <p className="text-sm text-slate-500">
            {selectedDepartment?.name} · {selectedClass ? formatClassLabel(selectedClass) : ''}
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setSubjectModalOpen(false)} disabled={savingSubject}>Cancel</Button>
            <Button type="submit" disabled={savingSubject || !departmentTeachers.length}>{savingSubject ? 'Saving...' : editingSubject ? 'Save changes' : 'Add subject'}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deletingDepartment)}
        onClose={() => !deletingDepartmentBusy && setDeletingDepartment(null)}
        onConfirm={handleDeleteDepartment}
        title="Delete department?"
        message={`Delete ${deletingDepartment?.name || 'this department'}? This action cannot be undone.`}
        confirmLabel="Delete department"
        busy={deletingDepartmentBusy}
      />
      <ConfirmDialog
        isOpen={Boolean(deletingClass)}
        onClose={() => !deletingClassBusy && setDeletingClass(null)}
        onConfirm={handleDeleteClass}
        title="Delete class?"
        message={`Delete ${deletingClass ? formatClassLabel(deletingClass) : 'this class'}? Classes with students, subjects, or attendance cannot be deleted.`}
        confirmLabel="Delete class"
        busy={deletingClassBusy}
      />

      <Modal
        isOpen={roomModalOpen}
        onClose={() => !savingRoom && setRoomModalOpen(false)}
        title={editingRoom ? `Edit ${editingRoom.name}` : `Add room to ${selectedDepartment?.code || 'department'}`}
      >
        <form className="space-y-4" onSubmit={handleRoomSubmit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              id="room-name"
              label="Room name"
              name="name"
              value={roomForm.name}
              onChange={(event) => updateForm(setRoomForm, event)}
              required
              maxLength={100}
              placeholder="e.g. Room 101 / Lab 1"
            />
            <Input
              id="room-number"
              label="Room number (optional)"
              name="roomNumber"
              value={roomForm.roomNumber}
              onChange={(event) => updateForm(setRoomForm, event)}
              maxLength={30}
              placeholder="e.g. 101"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Select
              id="room-type"
              label="Room type"
              name="type"
              value={roomForm.type}
              onChange={(event) => updateForm(setRoomForm, event)}
              options={ROOM_TYPE_OPTIONS}
            />
            <Input
              id="room-capacity"
              label="Seating capacity"
              name="capacity"
              type="number"
              min="1"
              max="1000"
              value={roomForm.capacity}
              onChange={(event) => updateForm(setRoomForm, event)}
              required
            />
            <Input
              id="room-building"
              label="Building (optional)"
              name="building"
              value={roomForm.building}
              onChange={(event) => updateForm(setRoomForm, event)}
              placeholder="e.g. Block A"
            />
          </div>
          <Input
            id="room-equipment"
            label="Equipment & facilities (comma-separated)"
            name="equipment"
            value={roomForm.equipment}
            onChange={(event) => updateForm(setRoomForm, event)}
            placeholder="e.g. Projector, 40 PCs, Smart Board"
          />
          {departments.filter((dept) => dept._id !== selectedDepartment?._id).length > 0 && (
            <div>
              <p className="mb-1.5 text-sm font-medium text-slate-700 dark:text-[#d1d6e0]">
                Allow room sharing with other departments (optional)
              </p>
              <div className="flex flex-wrap gap-2">
                {departments
                  .filter((dept) => dept._id !== selectedDepartment?._id)
                  .map((dept) => {
                    const checked = roomForm.sharedDepartments.includes(dept._id)
                    return (
                      <button
                        key={dept._id}
                        type="button"
                        onClick={() => toggleSharedDepartment(dept._id)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                          checked
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-300'
                            : 'border-slate-200 text-slate-600 dark:border-[#2b2e36] dark:text-[#8a919e]'
                        }`}
                      >
                        {dept.code}
                      </button>
                    )
                  })}
              </div>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-[#d1d6e0]">
            <input
              type="checkbox"
              checked={Boolean(roomForm.isAvailable)}
              onChange={(event) =>
                setRoomForm((current) => ({ ...current, isAvailable: event.target.checked }))
              }
            />
            Room is available for scheduling
          </label>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setRoomModalOpen(false)} disabled={savingRoom}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingRoom}>
              {savingRoom ? 'Saving...' : editingRoom ? 'Save room' : 'Add room'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deletingRoom)}
        onClose={() => !deletingRoomBusy && setDeletingRoom(null)}
        onConfirm={handleDeleteRoom}
        title="Delete room?"
        message={`Delete ${deletingRoom?.name || 'this room'}? Rooms assigned to an active timetable cannot be deleted.`}
        confirmLabel="Delete room"
        busy={deletingRoomBusy}
      />
    </div>
  )
}

function DepartmentList({ departments, classes, search, onSearch, onAddDepartment, onEditDepartment, onDeleteDepartment }) {
  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">Departments</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">Choose a department to view its classes.</p>
        </div>
        <Button className="w-full sm:w-auto" onClick={onAddDepartment}>Add department</Button>
      </div>
      <Card>
        <Input id="department-search" label="Search departments" type="search" placeholder="Search by name, code, or HOD..." value={search} onChange={(event) => onSearch(event.target.value)} />
      </Card>
      {departments.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {departments.map((department) => {
            const classCount = classes.filter(
              (item) => String(item.department?._id || item.department) === department._id,
            ).length
            return (
              <Card className="flex flex-col justify-between space-y-4" key={department._id}>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">{department.name}</h2>
                  <div className="mt-2 flex items-center gap-2">
                    <Badge color="blue">{department.code}</Badge>
                    <span className="text-sm text-slate-500 dark:text-[#8a919e]">{classCount} classes</span>
                  </div>
                  <p className="mt-2 text-sm text-slate-600 dark:text-[#b5bcc9]">HOD: <span className="font-medium text-slate-800 dark:text-[#e2e6ed]">{department.hod?.name || 'Not assigned'}</span></p>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-[#242730]">
                  <Link
                    className="inline-flex min-h-[2.5rem] items-center rounded-xl bg-blue-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                    to={`/dashboard/superadmin/departments/${department._id}`}
                  >
                    Open department
                  </Link>
                  <Button variant="secondary" className="px-3" onClick={() => onEditDepartment(department)}>Edit</Button>
                  <Button variant="danger" className="px-3" onClick={() => onDeleteDepartment(department)}>Delete</Button>
                </div>
              </Card>
            )
          })}
        </div>
      ) : (
        <EmptyState
          title={search ? 'No matching departments' : 'No departments yet'}
          message={search ? 'Try another search.' : 'Add your first department to get started.'}
          action={!search && <Button onClick={onAddDepartment}>Add department</Button>}
        />
      )}
    </>
  )
}

function DepartmentDetail({
  department,
  classes,
  rooms,
  roomsLoading,
  onAddClass,
  onEditDepartment,
  onDeleteDepartment,
  onEditClass,
  onDeleteClass,
  onAddRoom,
  onEditRoom,
  onToggleRoomAvailability,
  onDeleteRoom,
}) {
  const activeRoomsCount = rooms.filter((room) => room.isAvailable).length

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">{department.name}</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
            {department.code} · HOD: {department.hod?.name || 'Not assigned'} · {classes.length} classes · {activeRoomsCount} active rooms
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={onEditDepartment}>Edit department</Button>
          <Button onClick={onAddClass}>Add class</Button>
          <Button variant="danger" onClick={onDeleteDepartment}>Delete department</Button>
        </div>
      </div>
      {classes.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {classes.map((classItem) => (
            <Card className="flex flex-col justify-between space-y-4" key={classItem._id}>
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">{formatClassLabel(classItem)}</h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">Academic year {classItem.academicYear}</p>
                <p className="mt-2 text-sm text-slate-600 dark:text-[#b5bcc9]">
                  Class incharge: <span className="font-medium text-slate-800 dark:text-[#e2e6ed]">{classItem.advisor?.name || 'Not assigned'}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-[#242730]">
                <Link
                  className="inline-flex min-h-[2.5rem] items-center rounded-xl bg-blue-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                  to={`/dashboard/superadmin/departments/${department._id}/classes/${classItem._id}`}
                >
                  Open class
                </Link>
                <Button variant="secondary" className="px-3" onClick={() => onEditClass(classItem)}>Edit</Button>
                <Button variant="danger" className="px-3" onClick={() => onDeleteClass(classItem)}>Delete</Button>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState title="No classes in this department" message="Add the first class to get started." action={<Button onClick={onAddClass}>Add class</Button>} />
      )}

      <Card className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
              Rooms &amp; Laboratories
            </h2>
            <p className="text-sm text-slate-500 dark:text-[#8a919e]">
              Configure classrooms and labs available to {department.code} before generating timetables ({activeRoomsCount} of {rooms.length} available).
            </p>
          </div>
          <Button className="w-full shrink-0 sm:w-auto" onClick={onAddRoom}>Add room</Button>
        </div>

        {roomsLoading ? (
          <Loader label="Loading rooms..." />
        ) : rooms.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {rooms.map((room) => {
              const isSharedFromOther =
                String(room.department?._id || room.department) !== department._id
              return (
                <div
                  key={room._id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 p-4 dark:border-[#242730]"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-slate-900 dark:text-[#f1f3f6]">{room.name}</p>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge color={room.isAvailable ? 'green' : 'red'}>
                          {room.isAvailable ? 'Available' : 'Maintenance'}
                        </Badge>
                        {isSharedFromOther && <Badge color="purple">Shared from {room.department?.code}</Badge>}
                      </div>
                    </div>
                    <p className="mt-1 text-xs font-medium text-slate-500 dark:text-[#8a919e]">
                      {room.type} · Capacity {room.capacity}{room.building ? ` · ${room.building}` : ''}
                    </p>
                    {room.equipment?.length > 0 && (
                      <p className="mt-2 text-xs text-slate-600 dark:text-[#b5bcc9]">
                        Equipment: {room.equipment.join(', ')}
                      </p>
                    )}
                    {!isSharedFromOther && room.sharedDepartments?.length > 0 && (
                      <p className="mt-1 text-xs text-blue-700 dark:text-blue-400">
                        Shared with: {room.sharedDepartments.map((d) => d.code || d.name).join(', ')}
                      </p>
                    )}
                  </div>
                  {!isSharedFromOther && (
                    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-[#242730]">
                      <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => onEditRoom(room)}>
                        Edit
                      </Button>
                      <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => onToggleRoomAvailability(room)}>
                        {room.isAvailable ? 'Set unavailable' : 'Set available'}
                      </Button>
                      <Button variant="danger" className="px-2.5 py-1 text-xs" onClick={() => onDeleteRoom(room)}>
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <EmptyState
            title="No rooms configured yet"
            message={`Add classrooms and laboratories for ${department.code} before generating timetables.`}
            action={<Button onClick={onAddRoom}>Add first room</Button>}
          />
        )}
      </Card>
    </>
  )
}

function ClassDetail({
  department,
  classItem,
  students,
  subjects,
  teachers,
  loading,
  error,
  advisor,
  onAdvisorChange,
  onSaveAdvisor,
  savingAdvisor,
  onAddStudent,
  onAddSubject,
  onEditSubject,
  onEditClass,
  onDeleteClass,
  onRetry,
}) {
  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">{formatClassLabel(classItem)}</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
            {department.name} · Academic year {classItem.academicYear}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={onEditClass}>Edit class</Button>
          <Button variant="danger" onClick={onDeleteClass}>Delete class</Button>
        </div>
      </div>

      <Card className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
        <Select
          id="class-incharge"
          label="Class incharge"
          value={advisor}
          onChange={(event) => onAdvisorChange(event.target.value)}
          options={[
            { value: '', label: 'No incharge assigned' },
            ...teachers.map((teacher) => ({
              value: teacher._id,
              label: `${teacher.name}${teacher.role === 'hod' ? ' (HOD)' : ''} (${teacher.email})`,
            })),
          ]}
        />
        <Button onClick={onSaveAdvisor} disabled={savingAdvisor}>
          {savingAdvisor ? 'Saving...' : 'Save incharge'}
        </Button>
      </Card>

      {loading ? (
        <Card><Loader label="Loading students, subjects, and teachers..." /></Card>
      ) : error ? (
        <EmptyState title="Unable to load class details" message={error} action={<Button onClick={onRetry}>Try again</Button>} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">Students</h2>
                <p className="text-sm text-slate-500 dark:text-[#8a919e]">{students.length} active students enrolled</p>
              </div>
              <Button onClick={onAddStudent}>Add student</Button>
            </div>
            {students.length ? (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-[#242730] dark:border-[#242730]">
                {students.map((student) => (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3" key={student._id}>
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 dark:text-[#f1f3f6]">{student.name}</p>
                      <p className="break-all text-sm text-slate-500 dark:text-[#8a919e]">{student.email}</p>
                    </div>
                    <Badge color="blue">{student.rollNo || 'No roll number'}</Badge>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No students in this class yet" message="Add a student here to enroll them directly in this class." action={<Button onClick={onAddStudent}>Add student</Button>} />
            )}
          </Card>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">Subjects and teachers</h2>
                <p className="text-sm text-slate-500 dark:text-[#8a919e]">{subjects.length} subjects assigned to this class</p>
              </div>
              <Button onClick={onAddSubject}>Add subject</Button>
            </div>
            {subjects.length ? (
              <div className="space-y-3">
                {subjects.map((subject) => (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-[#242730] p-4" key={subject._id}>
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-[#f1f3f6]">{subject.name}</p>
                      <p className="text-sm text-slate-500 dark:text-[#8a919e]">{subject.code}</p>
                    </div>
                    <div className="text-left sm:text-right">
                      <p className="text-sm font-medium text-slate-800 dark:text-[#e2e6ed]">{subject.teacher?.name || 'Teacher not assigned'}</p>
                      {subject.teacher?.email && <p className="text-xs text-slate-500 dark:text-[#8a919e]">{subject.teacher.email}</p>}
                    </div>
                    <Button variant="secondary" className="px-3 py-1.5" onClick={() => onEditSubject(subject)}>Edit</Button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No subjects assigned yet" message="Add the subjects for this class and explicitly choose each assigned teacher." action={<Button onClick={onAddSubject}>Add subject</Button>} />
            )}
          </Card>
        </div>
      )}
    </>
  )
}

export default DepartmentsPage
