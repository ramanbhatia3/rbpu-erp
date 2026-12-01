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

const emptyForm = { title: '', message: '', visibility: 'university', department: '', class: '' }
const visibilityOptions = [
  { value: 'university', label: 'University' },
  { value: 'department', label: 'Department' },
  { value: 'class', label: 'Class' },
]

function messageFrom(error, fallback) {
  return error.response?.data?.message || fallback
}

function AnnouncementsPage() {
  const { user } = useAuth()
  const canPost = user.role === 'superadmin'
  const [announcements, setAnnouncements] = useState([])
  const [departments, setDepartments] = useState([])
  const [classes, setClasses] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    const requests = [api.get('/announcements')]

    if (canPost) {
      requests.push(api.get('/departments'), api.get('/classes'))
    }

    Promise.all(requests)
      .then(([announcementResponse, departmentResponse, classResponse]) => {
        if (!active) return

        setAnnouncements(announcementResponse.data.announcements)
        if (canPost) {
          setDepartments(departmentResponse.data.departments)
          setClasses(classResponse.data.classes)
        }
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
  }, [canPost])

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

  function updateForm(event) {
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
      ...(event.target.name === 'visibility'
        ? { department: '', class: '' }
        : {}),
    }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)

    const payload = {
      title: form.title.trim(),
      message: form.message.trim(),
      visibility: form.visibility,
    }
    if (form.visibility === 'department') payload.department = form.department
    if (form.visibility === 'class') payload.class = form.class

    try {
      const response = await api.post('/announcements', payload)
      setAnnouncements((current) => [response.data.announcement, ...current])
      setForm(emptyForm)
      toast.success('Announcement posted.')
    } catch (error) {
      toast.error(messageFrom(error, 'Unable to post announcement.'))
    } finally {
      setSaving(false)
    }
  }

  function scopeLabel(announcement) {
    if (announcement.visibility === 'university') return 'University'
    if (announcement.visibility === 'department') {
      return announcement.department?.name || 'Department'
    }
    const className = announcement.class
      ? `${announcement.class.name} · Semester ${announcement.class.semester}`
      : 'Class'
    return className
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">
          Announcements
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
          {canPost
            ? 'Share updates with the right university community.'
            : 'Announcements relevant to you.'}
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
                <Select
                  id="announcement-visibility"
                  label="Visibility"
                  name="visibility"
                  options={visibilityOptions}
                  value={form.visibility}
                  onChange={updateForm}
                />
                {form.visibility === 'department' && (
                  <Select
                    id="announcement-department"
                    label="Department"
                    name="department"
                    options={[
                      { value: '', label: 'Select a department' },
                      ...departments.map((item) => ({
                        value: item._id,
                        label: item.name,
                      })),
                    ]}
                    required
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
                        label: classes.length
                          ? 'Select a class'
                          : 'No eligible classes available',
                      },
                      ...classes.map((item) => ({
                        value: item._id,
                        label: `${item.name} · Semester ${item.semester} · ${item.department?.name || ''}`,
                      })),
                    ]}
                    required
                    value={form.class}
                    onChange={updateForm}
                  />
                )}
              </div>
              <Button
                className="w-full sm:w-auto xl:w-full"
                disabled={
                  saving ||
                  (form.visibility === 'department' && !form.department) ||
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
            Recent announcements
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
              message="Announcements for your university, department, or class will appear here."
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
                      {' · '}
                      <time dateTime={announcement.createdAt}>
                        {new Date(announcement.createdAt).toLocaleString()}
                      </time>
                    </p>
                  </div>
                  <Badge className="w-fit shrink-0" color="blue">{scopeLabel(announcement)}</Badge>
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
