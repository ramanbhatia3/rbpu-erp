import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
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
import Table from '../components/ui/Table'
import { getSemesterTerm } from '../utils/classDisplay'
import { formatCurrency, getFeePlanLabel, getHostelLabel } from '../utils/studentServices'

const blankForm = {
  name: '',
  email: '',
  role: 'student',
  department: '',
  class: '',
  section: '',
  rollNo: '',
  startingYear: '',
  password: '',
  confirmPassword: '',
}

function getErrorMessage(error, fallback) {
  return error.response?.data?.message || fallback
}

function StudentUsersPage({ readOnly = false }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const isAddingFromClass = !readOnly && searchParams.get('add') === '1'
  const [departments, setDepartments] = useState([])
  const [classes, setClasses] = useState([])
  const [metaError, setMetaError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [searchResult, setSearchResult] = useState({ key: '', users: [], error: '' })
  const [search, setSearch] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState(() => searchParams.get('department') || '')
  const [classFilter, setClassFilter] = useState(() => searchParams.get('class') || '')
  const [activeFilter, setActiveFilter] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingUser, setEditingUser] = useState(null)
  const [viewingStudent, setViewingStudent] = useState(null)
  const [profileSummary, setProfileSummary] = useState(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [form, setForm] = useState(() => ({
    ...blankForm,
    role: 'student',
    department: searchParams.get('department') || '',
    class: searchParams.get('class') || '',
  }))
  const [saving, setSaving] = useState(false)
  const [createdCredentials, setCreatedCredentials] = useState(null)
  const [removingStudent, setRemovingStudent] = useState(null)
  const [removingFromClass, setRemovingFromClass] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkFile, setBulkFile] = useState(null)
  const [bulkCredentials, setBulkCredentials] = useState([])
  const [bulkError, setBulkError] = useState('')
  const [uploading, setUploading] = useState(false)

  const hasSearchOrFilter = useMemo(
    () => Boolean(search.trim() || (!readOnly && departmentFilter) || classFilter || activeFilter),
    [search, readOnly, departmentFilter, classFilter, activeFilter],
  )

  const userParams = useMemo(() => {
    const params = { role: 'student' }
    if (!readOnly && departmentFilter) params.department = departmentFilter
    if (classFilter) params.class = classFilter
    if (search.trim()) params.search = search.trim()
    if (activeFilter) params.active = activeFilter
    return params
  }, [readOnly, departmentFilter, classFilter, search, activeFilter])

  const activeRequestKey = useMemo(
    () => (hasSearchOrFilter ? JSON.stringify({ ...userParams, reloadKey }) : ''),
    [hasSearchOrFilter, userParams, reloadKey],
  )

  const loading = Boolean(activeRequestKey && searchResult.key !== activeRequestKey)
  const users = activeRequestKey && searchResult.key === activeRequestKey ? searchResult.users : []
  const loadError = metaError || (activeRequestKey && searchResult.key === activeRequestKey ? searchResult.error : '')

  useEffect(() => {
    let active = true
    Promise.all([api.get('/departments'), api.get('/classes')])
      .then(([departmentResponse, classResponse]) => {
        if (!active) return
        setDepartments(departmentResponse.data.departments)
        setClasses(classResponse.data.classes)
        setMetaError('')
      })
      .catch((error) => {
        if (!active) return
        const message = getErrorMessage(error, 'Unable to load student management data.')
        setMetaError(message)
        toast.error(message)
      })

    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!activeRequestKey) return undefined

    let active = true
    api.get('/users', { params: userParams })
      .then((response) => {
        if (active) {
          setSearchResult({ key: activeRequestKey, users: response.data.users, error: '' })
        }
      })
      .catch((error) => {
        if (active) {
          const message = getErrorMessage(error, 'Unable to load students.')
          setSearchResult({ key: activeRequestKey, users: [], error: message })
          toast.error(message)
        }
      })

    return () => { active = false }
  }, [activeRequestKey, userParams])

  function refreshUsers() {
    setMetaError('')
    if (hasSearchOrFilter) {
      setReloadKey((current) => current + 1)
    }
  }

  function updateFilter(setter, value) {
    setMetaError('')
    setter(value)
  }

  function clearFilters() {
    setSearch('')
    setDepartmentFilter('')
    setClassFilter('')
    setActiveFilter('')
    setMetaError('')
  }

  async function openViewProfile(student) {
    setViewingStudent(student)
    setProfileSummary(null)
    setProfileError('')
    setProfileLoading(true)
    try {
      const response = await api.get(`/users/${student._id}/profile-summary`)
      setProfileSummary(response.data)
    } catch (error) {
      const message = getErrorMessage(error, 'Unable to load complete student profile.')
      setProfileError(message)
      toast.error(message)
    } finally {
      setProfileLoading(false)
    }
  }

  const filteredClasses = useMemo(
    () => classes.filter((item) => !departmentFilter || item.department?._id === departmentFilter),
    [classes, departmentFilter],
  )

  const classesForForm = useMemo(
    () => classes.filter((item) => item.department?._id === form.department),
    [classes, form.department],
  )

  function openCreate() {
    setEditingUser(null)
    setCreatedCredentials(null)
    setForm({
      ...blankForm,
      role: 'student',
      department: departmentFilter,
      class: classFilter,
    })
    setModalOpen(true)
  }

  function closeUserModal() {
    if (saving) return
    setModalOpen(false)
    setCreatedCredentials(null)
    if (searchParams.has('add')) {
      const nextParams = new URLSearchParams(searchParams)
      nextParams.delete('add')
      setSearchParams(nextParams, { replace: true })
    }
  }

  function openEdit(user) {
    setEditingUser(user)
    setCreatedCredentials(null)
    setForm({
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department?._id || '',
      class: user.class?._id || '',
      section: user.section || '',
      rollNo: user.rollNo || '',
      startingYear: String(user.startingYear || ''),
      password: '',
      confirmPassword: '',
    })
    setModalOpen(true)
  }

  function updateForm(event) {
    const { name, value } = event.target
    setForm((current) => ({
      ...current,
      [name]: value,
      ...(name === 'department' ? { class: '' } : {}),
    }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const hasPasswordInput = Boolean(form.password || form.confirmPassword)
    if (editingUser ? hasPasswordInput && form.password !== form.confirmPassword : form.password !== form.confirmPassword) {
      toast.error('The passwords do not match.')
      return
    }

    if (!form.class || !form.rollNo.trim()) {
      toast.error('Select a class and enter the student roll number.')
      return
    }

    setSaving(true)
    const payload = {
      name: form.name.trim(),
      email: form.email.trim(),
      department: form.department,
      class: form.class,
      ...(form.section.trim() ? { section: form.section.trim() } : {}),
      rollNo: form.rollNo.trim(),
      startingYear: Number(form.startingYear),
      ...(editingUser && form.password ? { password: form.password } : {}),
    }

    try {
      if (editingUser) {
        const response = await api.put(`/users/${editingUser._id}`, payload)
        toast.success('Student updated.')
        setModalOpen(false)
        setSearchResult((current) => ({
          ...current,
          users: current.users.map((item) => item._id === editingUser._id ? response.data.user : item),
        }))
      } else {
        const response = await api.post('/users', {
          ...payload,
          role: 'student',
          password: form.password,
        })
        setCreatedCredentials({
          name: response.data.user.name,
          email: response.data.user.email,
          password: form.password,
        })
        toast.success('Student created.')
        refreshUsers()
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to save student.'))
    } finally {
      setSaving(false)
    }
  }

  async function handleRemoveFromClass() {
    if (!removingStudent) return
    setRemovingFromClass(true)
    try {
      const response = await api.patch(`/users/${removingStudent._id}/remove-from-class`)
      setSearchResult((current) => ({
        ...current,
        users: current.users.map((item) => item._id === removingStudent._id ? response.data.user : item),
      }))
      setRemovingStudent(null)
      toast.success('Student removed from the class.')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to remove the student from this class.'))
    } finally {
      setRemovingFromClass(false)
    }
  }

  async function handleCsvUpload(event) {
    event.preventDefault()
    if (!bulkFile) {
      setBulkError('Choose a CSV file first.')
      return
    }

    setUploading(true)
    setBulkError('')
    const data = new FormData()
    data.append('file', bulkFile)

    try {
      const response = await api.post('/users/students/upload', data)
      setBulkCredentials(response.data.users)
      toast.success(response.data.message)
      refreshUsers()
    } catch (error) {
      const message = getErrorMessage(error, 'Unable to upload student CSV.')
      setBulkError(message)
      toast.error(message)
    } finally {
      setUploading(false)
    }
  }

  const columns = [
    {
      key: 'name',
      label: 'Student Name',
      render: (user) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-[#f1f3f6]">{user.name}</p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">{user.email}</p>
        </div>
      ),
    },
    {
      key: 'rollNo',
      label: 'Roll No',
      render: (user) => (
        <span className="font-medium tabular-nums text-slate-800 dark:text-[#e2e6ed]">
          {user.rollNo || '—'}
        </span>
      ),
    },
    {
      key: 'class',
      label: 'Class',
      render: (user) => user.class?.name || user.program || '—',
    },
    {
      key: 'section',
      label: 'Section',
      render: (user) => user.section || user.class?.section || '—',
    },
    {
      key: 'semester',
      label: 'Sem',
      render: (user) => {
        if (user.academicStatus === 'alumni') {
          return <Badge color="blue">Alumni</Badge>
        }
        const sem = user.currentSemester || user.class?.semester
        return sem ? <Badge color="slate">Sem {sem}</Badge> : '—'
      },
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (user) => (
        <div className="flex flex-wrap gap-2">
          <Button className="px-3 py-1.5" variant="secondary" onClick={() => openViewProfile(user)}>
            View Profile
          </Button>
          {!readOnly && (
            <>
              <Button className="px-3 py-1.5" variant="secondary" onClick={() => openEdit(user)}>
                Edit
              </Button>
              {user.class && (
                <Button className="px-3 py-1.5" variant="danger" onClick={() => setRemovingStudent(user)}>
                  Remove
                </Button>
              )}
            </>
          )}
        </div>
      ),
    },
  ]

  const activeProfileStudent = profileSummary?.student || viewingStudent
  const feeSemesters = useMemo(() => {
    const all = profileSummary?.services?.semesters || []
    const upToSem = activeProfileStudent?.currentSemester || 8
    return all.filter((item) => item.semester <= upToSem || item.totalPaid > 0)
  }, [profileSummary, activeProfileStudent])

  const feeTotals = useMemo(
    () =>
      feeSemesters.reduce(
        (acc, item) => ({
          total: acc.total + (item.total || 0),
          paid: acc.paid + (item.totalPaid || 0),
          balance: acc.balance + (item.balance || 0),
        }),
        { total: 0, paid: 0, balance: 0 },
      ),
    [feeSemesters],
  )

  return (
    <div className="space-y-8">
      <section className="space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">
              {readOnly ? 'Department Students' : 'Student Management'}
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
              {readOnly
                ? `Complete student directory and details for ${departments[0]?.name || 'your department'}.`
                : 'Semester 1 starts in August; students advance each January and July and become alumni after semester 8.'}
            </p>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => { setBulkOpen(true); setBulkCredentials([]); setBulkError('') }}>
                Bulk upload students
              </Button>
              <Button onClick={openCreate}>Add Student</Button>
            </div>
          )}
        </div>

        <Card className="space-y-4">
          <div className={`grid gap-4 sm:grid-cols-2 ${readOnly ? 'lg:grid-cols-2' : 'lg:grid-cols-3'}`}>
            {!readOnly && (
              <Select
                id="student-department-filter"
                label="Department"
                value={departmentFilter}
                onChange={(event) => { updateFilter(setDepartmentFilter, event.target.value); setClassFilter('') }}
                options={[
                  { value: '', label: 'All departments' },
                  ...departments.map((item) => ({ value: item._id, label: item.name })),
                ]}
              />
            )}
            <Select
              id="student-class-filter"
              label="Class"
              value={classFilter}
              onChange={(event) => updateFilter(setClassFilter, event.target.value)}
              disabled={!readOnly && !departmentFilter}
              options={[
                { value: '', label: readOnly || departmentFilter ? 'All classes' : 'Choose department first' },
                ...filteredClasses.map((item) => ({
                  value: item._id,
                  label: `${item.name} · Sem ${item.semester}${item.section ? ` · Sec ${item.section}` : ''}`,
                })),
              ]}
            />
            <Select
              id="student-status-filter"
              label="Account status"
              value={activeFilter}
              onChange={(event) => updateFilter(setActiveFilter, event.target.value)}
              options={[
                { value: '', label: 'All accounts' },
                { value: 'true', label: 'Active accounts' },
                { value: 'false', label: 'Inactive accounts' },
              ]}
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Input
                id="student-search"
                label="Search by Roll No, Name, or Student ID (rollno@rbpu.in)"
                type="search"
                placeholder="e.g. 230101, 230101@rbpu.in, or student name..."
                value={search}
                onChange={(event) => updateFilter(setSearch, event.target.value)}
              />
            </div>
            {hasSearchOrFilter && (
              <Button variant="secondary" type="button" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        </Card>

        {!hasSearchOrFilter ? (
          <EmptyState
            title="Search for a student"
            message="Enter a roll number, student ID (rollno@rbpu.in), or select a department, class, or status filter above to view students."
          />
        ) : loading ? (
          <Card><Loader label="Loading students..." /></Card>
        ) : loadError ? (
          <EmptyState title="Unable to load students" message={loadError} action={<Button onClick={refreshUsers}>Try again</Button>} />
        ) : users.length ? (
          <Card className="overflow-hidden p-0">
            <Table borderless stickyFirstCol columns={columns} rows={users} getRowKey={(user) => user._id} />
          </Card>
        ) : (
          <EmptyState title="No students found" message="Try a different roll number, student ID, or filter." />
        )}
      </section>

      <Modal
        isOpen={modalOpen || isAddingFromClass}
        onClose={closeUserModal}
        title={createdCredentials ? 'Student created' : editingUser ? 'Edit Student' : 'Add Student'}
      >
        {createdCredentials ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-[#b5bcc9]">Share this password securely. Only an admin can change it later.</p>
            <div className="space-y-2 rounded-lg bg-slate-50 p-4 text-sm dark:border dark:border-[#242730] dark:bg-[#101216] dark:text-[#d1d6e0]">
              <p><span className="font-medium">Name:</span> {createdCredentials.name}</p>
              <p><span className="font-medium">Email:</span> {createdCredentials.email}</p>
              <p className="break-all"><span className="font-medium">Initial password:</span> <code className="dark:text-emerald-400">{createdCredentials.password}</code></p>
            </div>
            <div className="flex justify-end">
              <Button onClick={closeUserModal}>Done</Button>
            </div>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleSubmit}>
            <Input id="managed-student-name" label="Full name" name="name" value={form.name} onChange={updateForm} required maxLength={100} />
            <Input id="managed-student-email" label="Email" name="email" type="email" value={form.email} onChange={updateForm} required />
            {editingUser && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Input id="managed-student-edit-password" label="New password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={form.password} onChange={updateForm} placeholder="Leave blank to keep current password" />
                <Input id="managed-student-edit-confirm-password" label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={form.confirmPassword} onChange={updateForm} placeholder="Leave blank to keep current password" />
              </div>
            )}
            <Select
              id="managed-student-department"
              label="Department"
              name="department"
              value={form.department}
              onChange={updateForm}
              required
              options={[
                { value: '', label: 'Select department' },
                ...departments.map((item) => ({ value: item._id, label: item.name })),
              ]}
            />
            <Select
              id="managed-student-class"
              label="Class"
              name="class"
              value={form.class}
              onChange={updateForm}
              required={!editingUser || Boolean(editingUser.class)}
              disabled={!form.department}
              options={[
                { value: '', label: 'Select class' },
                ...classesForForm.map((item) => ({
                  value: item._id,
                  label: `${item.name} · Sem ${item.semester} · ${getSemesterTerm(item.semester)}`,
                })),
              ]}
            />
            <p className="text-sm text-slate-500">
              The selected class identifies the program. The student’s starting year determines their semester and assigned class.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="managed-student-section" label="Student section (optional)" name="section" value={form.section} onChange={updateForm} maxLength={20} />
              <Input id="managed-student-roll" label="Roll number" name="rollNo" value={form.rollNo} onChange={updateForm} required={!editingUser || Boolean(editingUser.class)} maxLength={30} />
            </div>
            <Input
              id="managed-student-starting-year"
              label="Year semester 1 starts (August)"
              name="startingYear"
              type="number"
              min="2000"
              max="2100"
              step="1"
              value={form.startingYear}
              onChange={updateForm}
              required
            />
            {!editingUser && (
              <>
                <Input id="managed-student-password" label="Initial password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={form.password} onChange={updateForm} required />
                <Input id="managed-student-confirm-password" label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={form.confirmPassword} onChange={updateForm} required />
              </>
            )}
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="secondary" onClick={closeUserModal} disabled={saving}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? 'Saving...' : editingUser ? 'Save changes' : 'Create student'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={bulkOpen}
        onClose={() => !uploading && (setBulkOpen(false), setBulkCredentials([]))}
        title={bulkCredentials.length ? 'Student accounts created' : 'Bulk upload students'}
      >
        {bulkCredentials.length ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-[#b5bcc9]">Save these generated passwords now. They are only displayed for this upload.</p>
            <div className="max-h-80 space-y-3 overflow-auto">
              {bulkCredentials.map((credential) => (
                <div className="rounded-lg bg-slate-50 p-3 text-sm dark:border dark:border-[#242730] dark:bg-[#101216]" key={credential.id}>
                  <p className="font-medium text-slate-900 dark:text-[#f1f3f6]">{credential.name}</p>
                  <p className="text-slate-600 dark:text-[#b5bcc9]">{credential.email}</p>
                  <p className="break-all text-slate-700 dark:text-[#d1d6e0]">Password: <code className="dark:text-emerald-400">{credential.defaultPassword}</code></p>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <Button onClick={() => { setBulkOpen(false); setBulkCredentials([]); setBulkFile(null) }}>Done</Button>
            </div>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleCsvUpload}>
            <div className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600 dark:border dark:border-[#242730] dark:bg-[#101216] dark:text-[#b5bcc9]">
              <p className="font-semibold text-slate-800 dark:text-[#f1f3f6]">CSV format</p>
              <p className="mt-1">Use this exact header row:</p>
              <code className="mt-2 block overflow-x-auto whitespace-nowrap text-xs dark:bg-[#181b22] dark:text-emerald-300 dark:p-2 dark:rounded">
                name,email,departmentCode,className,semester,section,academicYear,rollNo,startingYear
              </code>
              <p className="mt-2">Use an existing department code and class name. Semester must be 1–8; startingYear is the calendar year in which semester 1 begins in August. The class is matched by department, name, semester, and academic year; the student is then assigned to the class matching their starting-year semester and program. The optional section is student information. One student per row; maximum 500 rows.</p>
            </div>
            <Input id="student-csv-file" label="Student CSV file" type="file" accept=".csv,text/csv" onChange={(event) => { setBulkFile(event.target.files?.[0] || null); setBulkError('') }} required />
            {bulkError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:border dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-300" role="alert">{bulkError}</p>}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setBulkOpen(false)} disabled={uploading}>Cancel</Button>
              <Button type="submit" disabled={uploading}>{uploading ? 'Uploading...' : 'Upload students'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(removingStudent)}
        onClose={() => !removingFromClass && setRemovingStudent(null)}
        onConfirm={handleRemoveFromClass}
        title="Remove student from class?"
        message={`${removingStudent?.name || 'This student'} will be unassigned from the class. Their existing attendance and marks will be kept.`}
        confirmLabel="Remove from class"
        busy={removingFromClass}
      />

      <Modal
        isOpen={Boolean(viewingStudent)}
        onClose={() => {
          setViewingStudent(null)
          setProfileSummary(null)
          setProfileError('')
        }}
        title={`Student Profile · ${activeProfileStudent?.name || ''}`}
        className="max-w-3xl"
      >
        {activeProfileStudent && (
          <div className="space-y-5 text-sm text-slate-700 dark:text-[#d1d6e0]">
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3 dark:border-[#242730] dark:bg-[#101216]">
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-400">Roll Number</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">{activeProfileStudent.rollNo || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-400">Student ID</p>
                <p className="mt-0.5 break-all text-xs font-medium">{activeProfileStudent.email || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-400">Account Status</p>
                <div className="mt-1">
                  <Badge color={activeProfileStudent.isActive ? 'green' : 'red'}>
                    {activeProfileStudent.isActive ? 'Active' : 'Suspended'}
                  </Badge>
                </div>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-400">Department</p>
                <p className="mt-0.5 font-medium">{activeProfileStudent.department?.name || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-400">Class · Section · Sem</p>
                <p className="mt-0.5 font-medium">
                  {activeProfileStudent.class?.name || activeProfileStudent.program || '—'}
                  {activeProfileStudent.section || activeProfileStudent.class?.section
                    ? ` · Sec ${activeProfileStudent.section || activeProfileStudent.class?.section}`
                    : ''}
                  {activeProfileStudent.currentSemester
                    ? ` · Sem ${activeProfileStudent.currentSemester}`
                    : activeProfileStudent.class?.semester
                      ? ` · Sem ${activeProfileStudent.class.semester}`
                      : ''}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-400">Batch &amp; Contact</p>
                <p className="mt-0.5">
                  {activeProfileStudent.startingYear ? `Batch ${activeProfileStudent.startingYear}` : '—'}
                  {activeProfileStudent.studentProfile?.mobileNumber
                    ? ` · ${activeProfileStudent.studentProfile.mobileNumber}`
                    : ''}
                </p>
              </div>
              {(activeProfileStudent.studentProfile?.fatherName ||
                activeProfileStudent.studentProfile?.motherName ||
                activeProfileStudent.studentProfile?.guardianPhone) && (
                <div className="sm:col-span-3 border-t border-slate-200/70 pt-2 text-xs dark:border-[#242730]">
                  <span className="font-semibold text-slate-500">Family: </span>
                  {[
                    activeProfileStudent.studentProfile?.fatherName && `Father: ${activeProfileStudent.studentProfile.fatherName}`,
                    activeProfileStudent.studentProfile?.motherName && `Mother: ${activeProfileStudent.studentProfile.motherName}`,
                    activeProfileStudent.studentProfile?.guardianPhone && `Guardian Phone: ${activeProfileStudent.studentProfile.guardianPhone}`,
                  ].filter(Boolean).join(' · ')}
                </div>
              )}
              {activeProfileStudent.studentProfile?.currentAddress && (
                <div className="sm:col-span-3 text-xs">
                  <span className="font-semibold text-slate-500">Address: </span>
                  {activeProfileStudent.studentProfile.currentAddress}
                </div>
              )}
            </div>

            {profileLoading ? (
              <Loader label="Loading paid fees, result, and hostel details..." />
            ) : profileError ? (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                {profileError}
              </p>
            ) : profileSummary && (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-[#242730] dark:bg-[#15171c]">
                    <p className="text-[11px] font-bold uppercase text-slate-400">Paid Fees</p>
                    <p className="mt-1 text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(feeTotals.paid)}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
                      Assessed {formatCurrency(feeTotals.total)} · Due {formatCurrency(feeTotals.balance)}
                    </p>
                    <p className="mt-1 text-[11px] font-medium text-blue-700 dark:text-blue-400">
                      Plan: {getFeePlanLabel(profileSummary.services)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-[#242730] dark:bg-[#15171c]">
                    <p className="text-[11px] font-bold uppercase text-slate-400">Overall Result</p>
                    <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                      {profileSummary.performance?.overall?.entries > 0
                        ? `${(profileSummary.performance.overall.percentage / 10).toFixed(2)} CGPA`
                        : 'No marks'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
                      {profileSummary.performance?.overall?.entries > 0
                        ? `${profileSummary.performance.overall.percentage}% (${profileSummary.performance.overall.total}/${profileSummary.performance.overall.maxTotal})`
                        : 'No subject marks recorded'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-[#242730] dark:bg-[#15171c]">
                    <p className="text-[11px] font-bold uppercase text-slate-400">Hostel &amp; Transport</p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                      {getHostelLabel(profileSummary.services?.hostel)}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
                      {profileSummary.services?.hostelRoom ? `Room ${profileSummary.services.hostelRoom}` : 'No room'} ·{' '}
                      {profileSummary.services?.usesTransport ? 'Transport Active' : 'No Transport'}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                    Semester Fee Payments
                  </h3>
                  {feeSemesters.length > 0 ? (
                    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#242730]">
                      <table className="min-w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-[#101216] dark:text-[#8a919e]">
                          <tr>
                            <th className="px-3 py-2">Sem</th>
                            <th className="px-3 py-2">Assessed</th>
                            <th className="px-3 py-2">Paid</th>
                            <th className="px-3 py-2">Balance</th>
                            <th className="px-3 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-[#242730]">
                          {feeSemesters.map((row) => (
                            <tr key={row.semester}>
                              <td className="px-3 py-2 font-semibold">Sem {row.semester}</td>
                              <td className="px-3 py-2 tabular-nums">{formatCurrency(row.total)}</td>
                              <td className="px-3 py-2 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {formatCurrency(row.totalPaid)}
                              </td>
                              <td className="px-3 py-2 tabular-nums">{formatCurrency(row.balance)}</td>
                              <td className="px-3 py-2">
                                <Badge color={row.balance <= 0 ? 'green' : 'amber'}>
                                  {row.balance <= 0 ? 'Paid' : 'Due'}
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-[#8a919e]">No fee records available.</p>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                    Semester Results
                  </h3>
                  {profileSummary.semesterResults?.length > 0 ? (
                    <div className="space-y-2.5">
                      {profileSummary.semesterResults.map((semRes) => (
                        <div
                          key={semRes.semester}
                          className="rounded-xl border border-slate-200 bg-slate-50/75 p-3 dark:border-[#242730] dark:bg-[#101216]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                              Semester {semRes.semester}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold tabular-nums">
                                {semRes.totalObtained}/{semRes.totalMax} ({semRes.percentage}%) · CGPA {semRes.cgpa}
                              </span>
                              <Badge
                                color={
                                  semRes.status === 'pass'
                                    ? 'green'
                                    : semRes.status === 'reappear'
                                      ? 'red'
                                      : 'amber'
                                }
                                className="capitalize"
                              >
                                {semRes.status}
                              </Badge>
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {semRes.subjects.map((sub) => (
                              <span
                                key={sub._id}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-[#2b2e36] dark:bg-[#181b22]"
                              >
                                <span className="font-medium text-slate-800 dark:text-[#f1f3f6]">
                                  {sub.code || sub.name}:
                                </span>
                                <span className="font-bold tabular-nums">
                                  {sub.total}/{sub.maxTotal}
                                </span>
                                <span
                                  className={
                                    sub.result === 'pass'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : sub.result === 'fail'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-amber-600 dark:text-amber-400'
                                  }
                                >
                                  ({sub.result})
                                </span>
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-[#8a919e]">No marks recorded for this student yet.</p>
                  )}
                </div>
              </>
            )}

            <div className="flex justify-end pt-1">
              <Button
                variant="secondary"
                onClick={() => {
                  setViewingStudent(null)
                  setProfileSummary(null)
                  setProfileError('')
                }}
              >
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

export default StudentUsersPage
