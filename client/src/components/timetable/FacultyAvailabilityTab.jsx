import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../services/api'
import useSocketEvent from '../../hooks/useSocketEvent'
import AvailabilityGrid from './AvailabilityGrid'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import Card from '../ui/Card'
import EmptyState from '../ui/EmptyState'
import Input from '../ui/Input'
import Loader from '../ui/Loader'
import Modal from '../ui/Modal'
import Select from '../ui/Select'

const leaveStatusColors = {
  pending: 'yellow',
  approved: 'green',
  rejected: 'red',
}

function FacultyAvailabilityTab({ user, configuration, dayTimeline = [], departments = [] }) {
  const isAdmin = user.role === 'superadmin'

  const [facultyList, setFacultyList] = useState([])
  const [selectedTeacherId, setSelectedTeacherId] = useState(isAdmin ? '' : user.id)
  const [deptFilter, setDeptFilter] = useState('')
  const [availabilityForm, setAvailabilityForm] = useState({
    _teacherId: '',
    availability: [],
    preferredSlots: [],
    maxLecturesPerDay: 6,
    maxLecturesPerWeek: 20,
    maxConsecutivePeriods: 4,
  })
  const [leaves, setLeaves] = useState([])
  const [loading, setLoading] = useState(true)
  const [savingAvailability, setSavingAvailability] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  // Leave submission & preview state
  const [leaveForm, setLeaveForm] = useState({
    teacherId: isAdmin ? '' : user.id,
    startDate: '',
    endDate: '',
    reason: '',
    substituteTeacherId: '',
    approveImmediately: true,
  })
  const [leavePreview, setLeavePreview] = useState(null)
  const [analyzingLeave, setAnalyzingLeave] = useState(false)
  const [submittingLeave, setSubmittingLeave] = useState(false)

  // Admin review leave modal state
  const [reviewingLeave, setReviewingLeave] = useState(null)
  const [reviewAnalysis, setReviewAnalysis] = useState(null)
  const [reviewForm, setReviewForm] = useState({ substituteTeacherId: '', adminNote: '' })
  const [savingReview, setSavingReview] = useState(false)

  function syncAvailabilityForm(teacher) {
    if (!teacher) return
    setAvailabilityForm({
      _teacherId: teacher._id,
      availability: teacher.availability || [],
      preferredSlots: teacher.preferredSlots || [],
      maxLecturesPerDay: Number(teacher.maxLecturesPerDay || 6),
      maxLecturesPerWeek: Number(teacher.maxLecturesPerWeek || 20),
      maxConsecutivePeriods: Number(teacher.maxConsecutivePeriods || 4),
    })
  }

  useEffect(() => {
    let active = true
    const availParams = isAdmin && deptFilter ? { department: deptFilter } : {}

    Promise.all([
      api.get('/faculty/availability', { params: availParams }),
      api.get('/faculty/leaves'),
    ])
      .then(([availRes, leavesRes]) => {
        if (!active) return
        const loadedFaculty = availRes.data.faculty || []
        setFacultyList(loadedFaculty)
        setLeaves(leavesRes.data.leaves || [])

        if (loadedFaculty.length > 0) {
          const defaultTeacher =
            (isAdmin
              ? loadedFaculty[0]
              : loadedFaculty.find((item) => String(item._id) === String(user.id))) ||
            loadedFaculty[0]
          setSelectedTeacherId((currentId) => {
            if (!isAdmin) return defaultTeacher._id
            const match = loadedFaculty.find((item) => item._id === currentId)
            return match ? match._id : defaultTeacher._id
          })
          setAvailabilityForm((cur) => {
            const matched = isAdmin
              ? loadedFaculty.find((item) => item._id === cur._teacherId)
              : defaultTeacher
            if (matched && isAdmin) return cur
            if (matched && String(cur._teacherId) === String(matched._id)) return cur
            return {
              _teacherId: defaultTeacher._id,
              availability: defaultTeacher.availability || [],
              preferredSlots: defaultTeacher.preferredSlots || [],
              maxLecturesPerDay: Number(defaultTeacher.maxLecturesPerDay || 6),
              maxLecturesPerWeek: Number(defaultTeacher.maxLecturesPerWeek || 20),
              maxConsecutivePeriods: Number(defaultTeacher.maxConsecutivePeriods || 4),
            }
          })
          setLeaveForm((cur) => {
            const matched = loadedFaculty.find((item) => item._id === cur.teacherId)
            return matched ? cur : { ...cur, teacherId: defaultTeacher._id }
          })
        } else {
          setSelectedTeacherId('')
          setAvailabilityForm({
            _teacherId: '',
            availability: [],
            preferredSlots: [],
            maxLecturesPerDay: 6,
            maxLecturesPerWeek: 20,
            maxConsecutivePeriods: 4,
          })
        }
      })
      .catch((error) => {
        if (active) {
          toast.error(error.response?.data?.message || 'Unable to load faculty availability.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [isAdmin, deptFilter, reloadKey, user.id])

  useSocketEvent('faculty:availability-updated', () => {
    setReloadKey((k) => k + 1)
  })

  useSocketEvent('faculty:leave-updated', () => {
    setReloadKey((k) => k + 1)
  })

  const activeTeacher = facultyList.find((item) => item._id === selectedTeacherId) || facultyList[0] || null
  const workingDays = configuration?.workingDays?.length
    ? configuration.workingDays
    : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
  const numberOfPeriods = Number(configuration?.numberOfPeriods || 8)

  function handleSelectTeacher(teacherId) {
    setSelectedTeacherId(teacherId)
    const found = facultyList.find((item) => item._id === teacherId)
    syncAvailabilityForm(found)
    if (isAdmin) {
      setLeaveForm((cur) => ({ ...cur, teacherId, substituteTeacherId: '' }))
      setLeavePreview(null)
    }
  }

  async function handleSaveAvailability() {
    if (!activeTeacher) return
    setSavingAvailability(true)
    try {
      const payload = {
        availability: availabilityForm.availability,
        preferredSlots: availabilityForm.preferredSlots,
      }
      if (isAdmin) {
        payload.maxLecturesPerDay = Number(availabilityForm.maxLecturesPerDay)
        payload.maxLecturesPerWeek = Number(availabilityForm.maxLecturesPerWeek)
        payload.maxConsecutivePeriods = Number(availabilityForm.maxConsecutivePeriods)
      }
      const { data } = await api.put(`/faculty/${activeTeacher._id}/availability`, payload)
      toast.success(data.message || 'Availability updated.')
      setReloadKey((k) => k + 1)
    } catch (error) {
      toast.error(error.response?.data?.message || 'Unable to save teacher availability.')
    } finally {
      setSavingAvailability(false)
    }
  }

  async function handlePreviewLeaveImpact() {
    const teacherId = isAdmin ? (leaveForm.teacherId || activeTeacher?._id) : user.id
    if (!teacherId || !leaveForm.startDate || !leaveForm.endDate) {
      toast.error('Choose a teacher and valid start/end dates first.')
      return
    }
    setAnalyzingLeave(true)
    try {
      const { data } = await api.get(`/faculty/${teacherId}/leave-analysis`, {
        params: { startDate: leaveForm.startDate, endDate: leaveForm.endDate },
      })
      setLeavePreview(data)
    } catch (error) {
      toast.error(error.response?.data?.message || 'Unable to analyze leave conflicts.')
    } finally {
      setAnalyzingLeave(false)
    }
  }

  async function handleSubmitLeave(event) {
    event.preventDefault()
    const targetTeacherId = isAdmin ? (leaveForm.teacherId || activeTeacher?._id) : user.id
    if (!targetTeacherId) {
      toast.error('Select a teacher first.')
      return
    }
    setSubmittingLeave(true)
    try {
      const payload = {
        teacherId: targetTeacherId,
        startDate: leaveForm.startDate,
        endDate: leaveForm.endDate,
        reason: leaveForm.reason.trim(),
      }
      if (isAdmin && leaveForm.approveImmediately) {
        payload.status = 'approved'
        if (leaveForm.substituteTeacherId) {
          payload.substituteTeacherId = leaveForm.substituteTeacherId
        }
      }
      const { data } = await api.post('/faculty/leaves', payload)
      toast.success(data.message || 'Leave recorded.')
      setLeaveForm((cur) => ({
        ...cur,
        startDate: '',
        endDate: '',
        reason: '',
        substituteTeacherId: '',
      }))
      setLeavePreview(null)
      setReloadKey((k) => k + 1)
    } catch (error) {
      toast.error(error.response?.data?.message || 'Unable to save leave request.')
    } finally {
      setSubmittingLeave(false)
    }
  }

  async function openReviewModal(leave) {
    setReviewingLeave(leave)
    setReviewAnalysis(null)
    setReviewForm({
      substituteTeacherId: leave.substituteTeacher?._id || '',
      adminNote: leave.adminNote || '',
    })

    const teacherId = leave.teacher?._id || leave.teacher
    if (!teacherId) return
    try {
      const { data } = await api.get(`/faculty/${teacherId}/leave-analysis`, {
        params: { startDate: leave.startDate, endDate: leave.endDate },
      })
      setReviewAnalysis(data)
    } catch {
      // Leave can still be approved or rejected without analysis preview.
    }
  }

  async function handleProcessLeave(nextStatus) {
    if (!reviewingLeave) return
    setSavingReview(true)
    try {
      const { data } = await api.patch(`/faculty/leaves/${reviewingLeave._id}`, {
        status: nextStatus,
        substituteTeacherId: nextStatus === 'approved' ? (reviewForm.substituteTeacherId || '') : '',
        adminNote: reviewForm.adminNote.trim(),
      })
      toast.success(data.message || `Leave ${nextStatus}.`)
      setReviewingLeave(null)
      setReloadKey((k) => k + 1)
    } catch (error) {
      toast.error(error.response?.data?.message || 'Unable to update leave status.')
    } finally {
      setSavingReview(false)
    }
  }

  async function handleCancelLeave(leaveId) {
    try {
      await api.delete(`/faculty/leaves/${leaveId}`)
      toast.success('Leave record removed.')
      setReloadKey((k) => k + 1)
    } catch (error) {
      toast.error(error.response?.data?.message || 'Unable to remove leave record.')
    }
  }

  if (loading) {
    return <Card><Loader label="Loading availability and leave schedules..." /></Card>
  }

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
              {isAdmin ? 'Faculty Preferences, Workload & Availability' : 'My Preferred & Unavailable Slots'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8a919e]">
              Click timetable cells to toggle Open, Preferred (soft priority), or Blocked (hard constraint).
            </p>
          </div>
          <Button onClick={handleSaveAvailability} disabled={savingAvailability || !activeTeacher}>
            {savingAvailability ? 'Saving...' : 'Save Availability'}
          </Button>
        </div>

        {isAdmin && (
          <div className="grid gap-4 md:grid-cols-2">
            <Select
              id="avail-dept"
              label="Filter department"
              value={deptFilter}
              onChange={(event) => {
                setDeptFilter(event.target.value)
                setSelectedTeacherId('')
              }}
              options={[
                { value: '', label: 'All departments' },
                ...departments.map((dept) => ({ value: dept._id, label: dept.name })),
              ]}
            />
            <Select
              id="avail-teacher"
              label="Faculty member"
              value={selectedTeacherId}
              onChange={(event) => handleSelectTeacher(event.target.value)}
              options={
                facultyList.length > 0
                  ? facultyList.map((member) => ({
                      value: member._id,
                      label: `${member.name} (${member.department?.code || 'Dept'}) · ${member.assignedWeeklyPeriods}/${member.maxLecturesPerWeek} periods/wk`,
                    }))
                  : [{ value: '', label: 'No active teachers found' }]
              }
            />
          </div>
        )}

        {activeTeacher ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#242730] dark:bg-[#101216]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                  Assigned Load
                </p>
                <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {activeTeacher.assignedWeeklyPeriods || 0} / {availabilityForm.maxLecturesPerWeek} hrs
                </p>
              </div>
              {isAdmin ? (
                <>
                  <Input
                    id="max-day"
                    label="Max periods / day"
                    type="number"
                    min="1"
                    max="12"
                    value={availabilityForm.maxLecturesPerDay}
                    onChange={(event) => setAvailabilityForm((c) => ({ ...c, maxLecturesPerDay: event.target.value }))}
                  />
                  <Input
                    id="max-week"
                    label="Max periods / week"
                    type="number"
                    min="1"
                    max="40"
                    value={availabilityForm.maxLecturesPerWeek}
                    onChange={(event) => setAvailabilityForm((c) => ({ ...c, maxLecturesPerWeek: event.target.value }))}
                  />
                  <Input
                    id="max-consec"
                    label="Max consecutive periods"
                    type="number"
                    min="1"
                    max="12"
                    value={availabilityForm.maxConsecutivePeriods}
                    onChange={(event) => setAvailabilityForm((c) => ({ ...c, maxConsecutivePeriods: event.target.value }))}
                  />
                </>
              ) : (
                <>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#242730] dark:bg-[#101216]">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                      Max / Day
                    </p>
                    <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                      {availabilityForm.maxLecturesPerDay}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#242730] dark:bg-[#101216]">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                      Max / Week
                    </p>
                    <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                      {availabilityForm.maxLecturesPerWeek}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#242730] dark:bg-[#101216]">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                      Max Consecutive
                    </p>
                    <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                      {availabilityForm.maxConsecutivePeriods}
                    </p>
                  </div>
                </>
              )}
            </div>

            <AvailabilityGrid
              workingDays={workingDays}
              numberOfPeriods={numberOfPeriods}
              dayTimeline={dayTimeline}
              availability={availabilityForm.availability}
              preferredSlots={availabilityForm.preferredSlots}
              onChange={(updated) => setAvailabilityForm((cur) => ({ ...cur, ...updated }))}
            />
          </>
        ) : (
          <EmptyState title="No active teacher selected" message="Add a teacher account first." />
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
              {isAdmin ? 'Record Approved / Pending Leave' : 'Request Leave & Preview Impact'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8a919e]">
              Check affected classes on leave dates and assign conflict-free substitutes.
            </p>
          </div>

          <form className="space-y-3" onSubmit={handleSubmitLeave}>
            {isAdmin && (
              <Select
                id="leave-teacher"
                label="Teacher"
                value={leaveForm.teacherId}
                onChange={(event) => {
                  setLeaveForm((cur) => ({ ...cur, teacherId: event.target.value, substituteTeacherId: '' }))
                  setLeavePreview(null)
                }}
                options={[
                  { value: '', label: 'Select teacher' },
                  ...facultyList.map((member) => ({ value: member._id, label: member.name })),
                ]}
              />
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                id="leave-start"
                label="Start date"
                type="date"
                required
                value={leaveForm.startDate}
                onChange={(event) => {
                  setLeaveForm((cur) => ({ ...cur, startDate: event.target.value }))
                  setLeavePreview(null)
                }}
              />
              <Input
                id="leave-end"
                label="End date"
                type="date"
                required
                value={leaveForm.endDate}
                onChange={(event) => {
                  setLeaveForm((cur) => ({ ...cur, endDate: event.target.value }))
                  setLeavePreview(null)
                }}
              />
            </div>

            <Input
              id="leave-reason"
              label="Reason"
              maxLength={300}
              required
              placeholder="e.g. Conference travel, medical leave"
              value={leaveForm.reason}
              onChange={(event) => setLeaveForm((cur) => ({ ...cur, reason: event.target.value }))}
            />

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={handlePreviewLeaveImpact}
                disabled={analyzingLeave || !leaveForm.startDate || !leaveForm.endDate}
              >
                {analyzingLeave ? 'Checking...' : 'Check Affected Classes'}
              </Button>
              <Button type="submit" disabled={submittingLeave}>
                {submittingLeave ? 'Submitting...' : isAdmin ? 'Save Leave' : 'Submit Leave Request'}
              </Button>
            </div>

            {isAdmin && leavePreview && leavePreview.affectedSlots?.length > 0 && (
              <Select
                id="leave-sub-select"
                label="Conflict-free overall substitute (optional)"
                value={leaveForm.substituteTeacherId}
                onChange={(event) => setLeaveForm((cur) => ({ ...cur, substituteTeacherId: event.target.value }))}
                options={[
                  { value: '', label: 'Assign later / per slot' },
                  ...(leavePreview.eligibleOverallSubstitutes || []).map((sub) => ({
                    value: sub._id,
                    label: `${sub.name} (Current load: ${sub.currentWeeklyLoad} hrs)`,
                  })),
                ]}
              />
            )}

            {leavePreview && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-[#242730] dark:bg-[#101216]">
                <p className="font-semibold text-slate-800 dark:text-white">
                  {leavePreview.affectedSlots?.length || 0} scheduled slot(s) affected across {leavePreview.affectedDays?.join(', ') || 'no working days'}.
                </p>
                {leavePreview.affectedSlots?.length > 0 && (
                  <ul className="mt-2 space-y-1 text-slate-600 dark:text-[#b5bcc9]">
                    {leavePreview.affectedSlots.slice(0, 6).map((slot) => (
                      <li key={`${slot.entryId}-${slot.day}`}>
                        • {slot.day} P{slot.period} ({slot.startTime}–{slot.endTime}): {slot.subjectName} ({slot.classLabel}, {slot.roomName})
                        {slot.candidateSubstitutes?.length > 0
                          ? ` — ${slot.candidateSubstitutes.length} free substitute(s)`
                          : ' — No free substitute'}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </form>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
            Leave Schedule &amp; Substitutions ({leaves.length})
          </h2>

          {leaves.length > 0 ? (
            <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
              {leaves.map((leave) => (
                <div
                  key={leave._id}
                  className="rounded-xl border border-slate-200 p-3 text-xs dark:border-[#242730]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {leave.teacher?.name || user.name}
                      </span>
                      <Badge color={leaveStatusColors[leave.status] || 'slate'}>
                        {leave.status}
                      </Badge>
                      <Badge color="slate">
                        {leave.affectedSlotsCount || 0} affected slots
                      </Badge>
                    </div>
                    <span className="text-slate-500 dark:text-[#8a919e]">
                      {leave.startDate} → {leave.endDate}
                    </span>
                  </div>
                  <p className="mt-1.5 text-slate-700 dark:text-[#d1d6e0]">{leave.reason}</p>
                  {leave.substituteTeacher && (
                    <p className="mt-1 font-medium text-emerald-700 dark:text-emerald-300">
                      Substitute: {leave.substituteTeacher.name}
                    </p>
                  )}
                  {leave.adminNote && (
                    <p className="mt-1 text-slate-500 dark:text-[#8a919e]">
                      Note: {leave.adminNote}
                    </p>
                  )}

                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {isAdmin && leave.status === 'pending' && (
                      <Button className="px-3 py-1 text-xs" onClick={() => openReviewModal(leave)}>
                        Review / Assign Substitute
                      </Button>
                    )}
                    {(isAdmin || (leave.status === 'pending' && (!leave.teacher || String(leave.teacher?._id || leave.teacher) === String(user.id)))) && (
                      <Button
                        variant="danger"
                        className="px-3 py-1 text-xs"
                        onClick={() => handleCancelLeave(leave._id)}
                      >
                        {isAdmin ? 'Delete' : 'Cancel'}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No leave records"
              message="Submitted leave requests and approved absences appear here."
            />
          )}
        </Card>
      </div>

      <Modal
        isOpen={Boolean(reviewingLeave)}
        onClose={() => !savingReview && setReviewingLeave(null)}
        title={`Review Leave · ${reviewingLeave?.teacher?.name || ''}`}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-[#242730] dark:bg-[#101216]">
            <p className="font-semibold text-slate-800 dark:text-white">
              Dates: {reviewingLeave?.startDate} to {reviewingLeave?.endDate}
            </p>
            <p className="mt-1 text-slate-600 dark:text-[#b5bcc9]">{reviewingLeave?.reason}</p>
          </div>

          {reviewAnalysis && (
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-slate-800 dark:text-white">
                {reviewAnalysis.affectedSlots?.length || 0} class slot(s) occur during this leave:
              </p>
              {reviewAnalysis.affectedSlots?.length > 0 && (
                <ul className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2.5 text-slate-600 dark:border-[#242730] dark:text-[#b5bcc9]">
                  {reviewAnalysis.affectedSlots.map((slot) => (
                    <li key={`${slot.entryId}-${slot.day}`}>
                      {slot.day} P{slot.period} · {slot.subjectName} ({slot.classLabel}, {slot.roomName})
                    </li>
                  ))}
                </ul>
              )}
              <Select
                id="review-sub"
                label="Assign conflict-free substitute (optional)"
                value={reviewForm.substituteTeacherId}
                onChange={(event) => setReviewForm((c) => ({ ...c, substituteTeacherId: event.target.value }))}
                options={[
                  { value: '', label: 'None assigned' },
                  ...(reviewAnalysis.eligibleOverallSubstitutes || []).map((sub) => ({
                    value: sub._id,
                    label: `${sub.name} (Weekly load: ${sub.currentWeeklyLoad} hrs)`,
                  })),
                ]}
              />
            </div>
          )}

          <Input
            id="review-note"
            label="Admin note (optional)"
            maxLength={300}
            value={reviewForm.adminNote}
            onChange={(event) => setReviewForm((c) => ({ ...c, adminNote: event.target.value }))}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="danger"
              disabled={savingReview}
              onClick={() => handleProcessLeave('rejected')}
            >
              Reject
            </Button>
            <Button
              disabled={savingReview}
              onClick={() => handleProcessLeave('approved')}
            >
              {savingReview ? 'Saving...' : 'Approve Leave'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

export default FacultyAvailabilityTab
