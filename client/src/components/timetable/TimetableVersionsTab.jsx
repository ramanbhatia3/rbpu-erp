import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../services/api'
import useSocketEvent from '../../hooks/useSocketEvent'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import Card from '../ui/Card'
import ConfirmDialog from '../ui/ConfirmDialog'
import EmptyState from '../ui/EmptyState'
import Loader from '../ui/Loader'
import Select from '../ui/Select'

const actionBadgeMap = {
  generated: { label: 'Generated', color: 'blue' },
  manual_edit: { label: 'Manual Edit', color: 'yellow' },
  published: { label: 'Published', color: 'green' },
  unpublished: { label: 'Unpublished', color: 'slate' },
  restored: { label: 'Restored', color: 'purple' },
  pre_overwrite: { label: 'Pre-Overwrite Backup', color: 'slate' },
}

function formatDateTime(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function TimetableVersionsTab({ classId, classLabel, onRestored, readOnly = false }) {
  const [versions, setVersions] = useState([])
  const [loading, setLoading] = useState(Boolean(classId))
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('current')
  const [diffResult, setDiffResult] = useState(null)
  const [comparing, setComparing] = useState(false)
  const [restoringVersion, setRestoringVersion] = useState(null)
  const [restoringBusy, setRestoringBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!classId) return undefined
    let active = true

    api.get(`/timetable/classes/${classId}/versions`)
      .then(({ data }) => {
        if (!active) return
        const loaded = data.versions || []
        setVersions(loaded)
        setDiffResult(null)
        if (loaded.length >= 2) {
          setFromId(loaded[1]._id)
          setToId(loaded[0]._id)
        } else if (loaded.length === 1) {
          setFromId(loaded[0]._id)
          setToId('current')
        } else {
          setFromId('')
          setToId('current')
        }
      })
      .catch((error) => {
        if (active) {
          toast.error(error.response?.data?.message || 'Unable to load version history.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [classId, reloadKey])

  useSocketEvent('timetable:updated', (payload) => {
    if (classId && (!payload?.classId || payload.classId === classId)) {
      setReloadKey((k) => k + 1)
    }
  })

  async function handleCompare() {
    if (!classId || !fromId || !toId) {
      toast.error('Select two versions to compare.')
      return
    }
    setComparing(true)
    try {
      const { data } = await api.get(`/timetable/classes/${classId}/versions/compare`, {
        params: { fromId, toId },
      })
      setDiffResult(data)
    } catch (error) {
      toast.error(error.response?.data?.message || 'Unable to compare timetable versions.')
    } finally {
      setComparing(false)
    }
  }

  async function confirmRestore() {
    if (!restoringVersion || !classId) return
    setRestoringBusy(true)
    try {
      const { data } = await api.post(
        `/timetable/classes/${classId}/versions/${restoringVersion._id}/restore`,
      )
      toast.success(data.message || 'Version restored as draft.')
      setRestoringVersion(null)
      setReloadKey((k) => k + 1)
      if (onRestored) onRestored()
    } catch (error) {
      const firstErr = error.response?.data?.errors?.[0] || error.response?.data?.message
      toast.error(firstErr || 'Unable to restore version due to current room or teacher conflicts.')
    } finally {
      setRestoringBusy(false)
    }
  }

  if (!classId) {
    return (
      <EmptyState
        title="Select a class first"
        message="Choose a department and class above to inspect timetable version history and restore snapshots."
      />
    )
  }

  if (loading) {
    return <Card><Loader label="Loading version snapshots..." /></Card>
  }

  if (versions.length === 0) {
    return (
      <EmptyState
        title="No version history yet"
        message="Snapshots are automatically saved whenever a timetable is generated, edited, published, or restored."
      />
    )
  }

  const versionOptions = [
    ...versions.map((ver) => ({
      value: ver._id,
      label: `v${ver.versionNumber} · ${(actionBadgeMap[ver.action]?.label || ver.action)} (${formatDateTime(ver.createdAt)})`,
    })),
  ]

  const diff = diffResult?.diff

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
              Compare Versions · {classLabel}
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8a919e]">
              Inspect slot, room, teacher, or subject changes between saved snapshots or the current live timetable.
            </p>
          </div>
          <Button onClick={handleCompare} disabled={comparing || !fromId || !toId}>
            {comparing ? 'Comparing...' : 'Compare'}
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Select
            id="compare-from"
            label="Baseline version"
            value={fromId}
            onChange={(event) => setFromId(event.target.value)}
            options={versionOptions}
          />
          <Select
            id="compare-to"
            label="Target version"
            value={toId}
            onChange={(event) => setToId(event.target.value)}
            options={[
              { value: 'current', label: 'Current Active Schedule (Live)' },
              ...versionOptions,
            ]}
          />
        </div>

        {diff && (
          <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-[#242730]">
            <div className="flex flex-wrap gap-2">
              <Badge color="green">+{diff.added.length} Added</Badge>
              <Badge color="red">-{diff.removed.length} Removed</Badge>
              <Badge color="yellow">{diff.modified.length} Modified</Badge>
              <Badge color="slate">{diff.unchangedCount} Unchanged</Badge>
            </div>

            {diff.totalChanges === 0 ? (
              <p className="text-sm text-slate-600 dark:text-[#b5bcc9]">
                These two timetable versions have identical period assignments.
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {diff.modified.map((item) => (
                  <div
                    key={`mod-${item.day}-${item.period}`}
                    className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-xs dark:border-amber-500/30 dark:bg-amber-500/10"
                  >
                    <p className="font-bold text-amber-900 dark:text-amber-200">
                      Modified · {item.day} Period {item.period}
                    </p>
                    <p className="mt-1 text-slate-600 dark:text-[#b5bcc9]">
                      <span className="font-semibold">From:</span> {item.from.subjectName} · {item.from.teacherName} · {item.from.roomName}
                    </p>
                    <p className="mt-0.5 text-slate-900 dark:text-white">
                      <span className="font-semibold">To:</span> {item.to.subjectName} · {item.to.teacherName} · {item.to.roomName}
                    </p>
                  </div>
                ))}
                {diff.added.map((slot) => (
                  <div
                    key={`add-${slot.day}-${slot.period}`}
                    className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs dark:border-emerald-500/30 dark:bg-emerald-500/10"
                  >
                    <p className="font-bold text-emerald-900 dark:text-emerald-200">
                      Added · {slot.day} Period {slot.period}
                    </p>
                    <p className="mt-1 text-slate-700 dark:text-[#d1d6e0]">
                      {slot.subjectName} · {slot.teacherName} · {slot.roomName}
                    </p>
                  </div>
                ))}
                {diff.removed.map((slot) => (
                  <div
                    key={`rem-${slot.day}-${slot.period}`}
                    className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs dark:border-rose-500/30 dark:bg-rose-500/10"
                  >
                    <p className="font-bold text-rose-900 dark:text-rose-200">
                      Removed · {slot.day} Period {slot.period}
                    </p>
                    <p className="mt-1 text-slate-700 dark:text-[#d1d6e0]">
                      {slot.subjectName} · {slot.teacherName} · {slot.roomName}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      <Card className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
          Saved Snapshots ({versions.length})
        </h2>
        <div className="divide-y divide-slate-100 dark:divide-[#242730]">
          {versions.map((ver) => {
            const actionMeta = actionBadgeMap[ver.action] || { label: ver.action, color: 'slate' }
            return (
              <div
                key={ver._id}
                className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      Version {ver.versionNumber}
                    </span>
                    <Badge color={actionMeta.color}>{actionMeta.label}</Badge>
                    <Badge
                      color={
                        ver.status === 'published'
                          ? 'green'
                          : ver.status === 'requires_revalidation'
                            ? 'yellow'
                            : 'blue'
                      }
                    >
                      {ver.status === 'requires_revalidation' ? 'requires revalidation' : ver.status}
                    </Badge>
                    <Badge color="slate">{ver.entries?.length || 0} slots</Badge>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#b5bcc9]">
                    {ver.note || 'Timetable snapshot saved.'}
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-[#6b7280]">
                    {formatDateTime(ver.createdAt)} {ver.createdBy?.name ? `· by ${ver.createdBy.name}` : ''}
                  </p>
                </div>
                {!readOnly && (
                  <Button
                    variant="secondary"
                    className="shrink-0"
                    onClick={() => setRestoringVersion(ver)}
                  >
                    Restore as Draft
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      </Card>

      <ConfirmDialog
        isOpen={Boolean(restoringVersion)}
        onClose={() => !restoringBusy && setRestoringVersion(null)}
        onConfirm={confirmRestore}
        title={`Restore Version ${restoringVersion?.versionNumber || ''}?`}
        message="Restoring validates every slot against current rooms, teacher availability, and active sections, then replaces the current schedule as a draft for review before publishing."
        confirmLabel="Yes, restore draft"
        busy={restoringBusy}
      />
    </div>
  )
}

export default TimetableVersionsTab
