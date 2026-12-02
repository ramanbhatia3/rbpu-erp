import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../services/api'
import useAuth from '../context/useAuth'
import useSocketEvent from '../hooks/useSocketEvent'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import EmptyState from '../components/ui/EmptyState'
import Input from '../components/ui/Input'
import Loader from '../components/ui/Loader'
import Select from '../components/ui/Select'
import { formatClassLabel } from '../utils/classDisplay'

const ROLE_LABELS = {
  superadmin: 'Admin',
  hod: 'HOD',
  teacher: 'Teacher',
  student: 'Student',
}

const ADMIN_AUDIENCE_OPTIONS = [
  { value: 'hod', label: 'HODs only', roles: ['hod'] },
  { value: 'hod_teacher', label: 'HOD & Teachers', roles: ['hod', 'teacher'] },
  { value: 'all', label: 'HOD, Teachers & Students', roles: ['hod', 'teacher', 'student'] },
]

const HOD_AUDIENCE_OPTIONS = [
  { value: 'teacher', label: 'Teachers only', roles: ['teacher'] },
  { value: 'student', label: 'Students only', roles: ['student'] },
  { value: 'teacher_student', label: 'Teachers & Students', roles: ['teacher', 'student'] },
]

function messageFrom(error, fallback) {
  return error.response?.data?.errors?.[0]?.msg || error.response?.data?.message || fallback
}

function audienceRolesFromPreset(role, preset) {
  if (role === 'superadmin') {
    return (ADMIN_AUDIENCE_OPTIONS.find((item) => item.value === preset) || ADMIN_AUDIENCE_OPTIONS[2]).roles
  }
  if (role === 'hod') {
    return (HOD_AUDIENCE_OPTIONS.find((item) => item.value === preset) || HOD_AUDIENCE_OPTIONS[2]).roles
  }
  return ['student']
}

function audienceBadgeLabel(announcement) {
  const roles = Array.isArray(announcement?.targetRoles) && announcement.targetRoles.length > 0
    ? announcement.targetRoles
    : ['hod', 'teacher', 'student']
  const set = new Set(roles)
  if (set.size === 3) return 'HOD · Teachers · Students'
  if (set.has('hod') && set.has('teacher')) return 'HOD & Teachers'
  if (set.has('hod') && set.size === 1) return 'HODs only'
  if (set.has('teacher') && set.has('student')) return 'Teachers & Students'
  if (set.has('teacher') && set.size === 1) return 'Teachers only'
  if (set.has('student') && set.size === 1) return 'Students only'
  return roles.map((r) => ROLE_LABELS[r] || r).join(' · ')
}

function scopeLabel(announcement) {
  if (announcement.visibility === 'university') return 'Whole ERP'
  if (announcement.visibility === 'department') {
    return announcement.department?.name
      ? `${announcement.department.name} Dept`
      : 'Department'
  }
  return announcement.class
    ? formatClassLabel(announcement.class)
    : 'Class'
}

function AnnouncementsPage() {
  const { user } = useAuth()
  const isAdmin = user.role === 'superadmin'
  const isHod = user.role === 'hod'
  const isTeacher = user.role === 'teacher'
  const canPost = isAdmin || isHod || isTeacher

  const [announcements, setAnnouncements] = useState([])
  const [departments, setDepartments] = useState([])
  const [classes, setClasses] = useState([])
  const [form, setForm] = useState(() => ({
    title: '',
    message: '',
    visibility: isAdmin ? 'university' : isHod ? 'department' : 'class',
    department: '',
    class: '',
    audiencePreset: isAdmin ? 'all' : isHod ? 'teacher_student' : 'student',
  }))
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    const requests = [api.get('/announcements')]

    if (isAdmin) {
      requests.push(api.get('/departments'), api.get('/classes'))
    } else if (isHod || isTeacher) {
      requests.push(api.get('/departments'), api.get('/classes'))
    }

    Promise.all(requests)
      .then(([announcementResponse, departmentResponse, classResponse]) => {
        if (!active) return

        setAnnouncements(announcementResponse.data.announcements || [])
        if (departmentResponse) {
          const loadedDepts = departmentResponse.data.departments || []
          setDepartments(loadedDepts)
          if (isHod && loadedDepts[0]) {
            setForm((current) => ({ ...current, department: loadedDepts[0]._id }))
          }
        }
        if (classResponse) {
          const loadedClasses = classResponse.data.classes || []
          setClasses(loadedClasses)
          if (isTeacher && loadedClasses.length === 1) {
            setForm((current) => ({ ...current, class: loadedClasses[0]._id }))
          }
        }
        setLoadError('')
      })
      .catch((error) => {
        if (active) {
          const message = messageFrom(error, 'Unable to load announcements.')
          setLoadError(message)
          toast.error(message)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [isAdmin, isHod, isTeacher])

  useSocketEvent('announcement:created', (payload) => {
    const incoming = payload?.announcement
    if (!incoming?._id) return

    setAnnouncements((current) => {
      if (current.some((item) => item._id === incoming._id)) return current
      return [incoming, ...current]
    })

    const creatorId = String(incoming.createdBy?._id || incoming.createdBy || '')
    if (creatorId && creatorId !== String(user.id)) {
      toast(`New announcement: ${incoming.title}`, { id: `ann-${incoming._id}` })
    }
  })

  const sortedAnnouncements = useMemo(
    () =>
      [...announcements].sort(
        (first, second) =>
          new Date(second.createdAt).getTime() -
          new Date(first.createdAt).getTime(),
      ),
    [announcements],
  )

  const visibilityOptions = useMemo(() => {
    if (isAdmin) {
      return [
        { value: 'university', label: 'Whole ERP' },
        { value: 'department', label: 'Particular Department' },
        { value: 'class', label: 'Particular Class' },
      ]
    }
    if (isHod) {
      return [
        { value: 'department', label: `My Department${departments[0]?.name ? ` (${departments[0].name})` : ''}` },
        { value: 'class', label: 'Particular Class (in Department)' },
      ]
    }
    return [{ value: 'class', label: 'Assigned Class' }]
  }, [isAdmin, isHod, departments])

  const filteredClasses = useMemo(() => {
    if (isAdmin && form.visibility === 'class' && form.department) {
      return classes.filter((item) => String(item.department?._id || item.department) === form.department)
    }
    return classes
  }, [classes, isAdmin, form.visibility, form.department])

  function updateForm(event) {
    const { name, value } = event.target
    setForm((current) => ({
      ...current,
      [name]: value,
      ...(name === 'visibility'
        ? {
            department: isHod ? (departments[0]?._id || '') : '',
            class: isTeacher && classes.length === 1 ? classes[0]._id : '',
          }
        : {}),
      ...(name === 'department' && current.visibility === 'class'
        ? { class: '' }
        : {}),
    }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)

    const targetRoles = audienceRolesFromPreset(user.role, form.audiencePreset)
    const payload = {
      title: form.title.trim(),
      message: form.message.trim(),
      visibility: form.visibility,
      targetRoles,
    }
    if (form.visibility === 'department') {
      payload.department = isHod ? (departments[0]?._id || form.department) : form.department
    }
    if (form.visibility === 'class') {
      payload.class = form.class
    }

    try {
      const response = await api.post('/announcements', payload)
      setAnnouncements((current) => [response.data.announcement, ...current])
      setForm({
        title: '',
        message: '',
        visibility: isAdmin ? 'university' : isHod ? 'department' : 'class',
        department: isHod ? (departments[0]?._id || '') : '',
        class: isTeacher && classes.length === 1 ? classes[0]._id : '',
        audiencePreset: isAdmin ? 'all' : isHod ? 'teacher_student' : 'student',
      })
      toast.success('Announcement posted.')
    } catch (error) {
      toast.error(messageFrom(error, 'Unable to post announcement.'))
    } finally {
      setSaving(false)
    }
  }

  const departmentLocked = isHod && form.visibility === 'department'
  const departmentValue = departmentLocked ? (departments[0]?._id || form.department) : form.department

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">
          Announcements
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
          {isAdmin
            ? 'Post announcements to the whole ERP, a specific department, or a class with role-level visibility.'
            : isHod
              ? 'Post announcements within your department or to a class in your department for teachers or students.'
              : isTeacher
                ? 'Post class announcements to students in your assigned classes and view updates meant for you.'
                : 'Announcements from university administration, your department, and your classes.'}
        </p>
      </div>

      <div className={canPost ? 'grid gap-6 xl:grid-cols-[24rem_minmax(0,1fr)] xl:items-start 2xl:grid-cols-[27rem_minmax(0,1fr)]' : 'max-w-4xl'}>
        {canPost && (
          <Card className="xl:sticky xl:top-24">
            <h2 className="mb-4 text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">
              Post an announcement
            </h2>
            <form className="space-y-4" onSubmit={handleSubmit}>
              <Input
                id="announcement-title"
                label="Title"
                name="title"
                maxLength={150}
                required
                value={form.title}
                onChange={updateForm}
              />
              <label
                className="block text-sm font-medium text-slate-700 dark:text-[#d1d6e0]"
                htmlFor="announcement-message"
              >
                Message
                <textarea
                  className="mt-1.5 min-h-32 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-base outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100 sm:text-sm dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6] dark:placeholder-[#68707f] dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                  id="announcement-message"
                  name="message"
                  maxLength={5000}
                  required
                  value={form.message}
                  onChange={updateForm}
                />
              </label>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
                {!isTeacher && (
                  <Select
                    id="announcement-visibility"
                    label="Scope"
                    name="visibility"
                    options={visibilityOptions}
                    value={form.visibility}
                    onChange={updateForm}
                  />
                )}

                {isAdmin && form.visibility !== 'university' && (
                  <Select
                    id="announcement-department"
                    label={form.visibility === 'class' ? 'Filter Department (optional)' : 'Department'}
                    name="department"
                    options={[
                      { value: '', label: form.visibility === 'class' ? 'All departments' : 'Select a department' },
                      ...departments.map((item) => ({
                        value: item._id,
                        label: item.name,
                      })),
                    ]}
                    required={form.visibility === 'department'}
                    value={form.department}
                    onChange={updateForm}
                  />
                )}

                {form.visibility === 'class' && (
                  <Select
                    id="announcement-class"
                    label="Class"
                    name="class"
                    options={[
                      {
                        value: '',
                        label: filteredClasses.length
                          ? 'Select a class'
                          : 'No eligible classes available',
                      },
                      ...filteredClasses.map((item) => ({
                        value: item._id,
                        label: `${formatClassLabel(item)}${item.department?.code ? ` · ${item.department.code}` : ''}`,
                      })),
                    ]}
                    required
                    value={form.class}
                    onChange={updateForm}
                  />
                )}

                {isAdmin && (
                  <Select
                    id="announcement-audience"
                    label="Who can view"
                    name="audiencePreset"
                    options={ADMIN_AUDIENCE_OPTIONS.map((item) => ({
                      value: item.value,
                      label: item.label,
                    }))}
                    value={form.audiencePreset}
                    onChange={updateForm}
                  />
                )}

                {isHod && (
                  <Select
                    id="announcement-audience"
                    label="Who can view"
                    name="audiencePreset"
                    options={HOD_AUDIENCE_OPTIONS.map((item) => ({
                      value: item.value,
                      label: item.label,
                    }))}
                    value={form.audiencePreset}
                    onChange={updateForm}
                  />
                )}

                {isTeacher && (
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-[#242730] dark:bg-[#101216] dark:text-[#b5bcc9]">
                    Visible to <strong className="text-slate-900 dark:text-[#f1f3f6]">Students</strong> of the selected class (and university admins).
                  </div>
                )}
              </div>
              <Button
                className="w-full sm:w-auto xl:w-full"
                disabled={
                  saving ||
                  (form.visibility === 'department' && !departmentValue) ||
                  (form.visibility === 'class' && !form.class)
                }
                type="submit"
              >
                {saving ? 'Posting…' : 'Post announcement'}
              </Button>
            </form>
          </Card>
        )}

        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">
            {isAdmin ? 'All Announcements' : 'Recent announcements'}
          </h2>
          {loading ? (
            <Loader />
          ) : loadError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-300" role="alert">
              {loadError}
            </p>
          ) : sortedAnnouncements.length === 0 ? (
            <EmptyState
              title="No announcements yet"
              message="Announcements for your scope will appear here."
            />
          ) : (
            sortedAnnouncements.map((announcement) => (
              <Card key={announcement._id}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-[#f1f3f6]">
                      {announcement.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
                      Posted by {announcement.createdBy?.name || 'University'}
                      {announcement.createdBy?.role ? ` (${ROLE_LABELS[announcement.createdBy.role] || announcement.createdBy.role})` : ''}
                      {' · '}
                      <time dateTime={announcement.createdAt}>
                        {new Date(announcement.createdAt).toLocaleString()}
                      </time>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <Badge color="blue">{scopeLabel(announcement)}</Badge>
                    <Badge color="slate">{audienceBadgeLabel(announcement)}</Badge>
                  </div>
                </div>
                <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-[#d1d6e0]">
                  {announcement.message}
                </p>
              </Card>
            ))
          )}
        </section>
      </div>
    </div>
  )
}

export default AnnouncementsPage
