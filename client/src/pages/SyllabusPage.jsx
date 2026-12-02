import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../services/api'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import EmptyState from '../components/ui/EmptyState'
import Input from '../components/ui/Input'
import Loader from '../components/ui/Loader'
import Modal from '../components/ui/Modal'
import Select from '../components/ui/Select'
import StatCard from '../components/ui/StatCard'
import useAuth from '../context/useAuth'
import useSocketEvent from '../hooks/useSocketEvent'
import { formatClassLabel } from '../utils/classDisplay'

function getErrorMessage(error, fallback) {
  return error.response?.data?.errors?.[0]?.msg || error.response?.data?.message || fallback
}

function isPracticalOrLabSubject(item) {
  return Boolean(
    item?.isLab ||
    item?.type === 'Lab' ||
    item?.type === 'Practical' ||
    item?.type === 'Project' ||
    item?.type === 'Training' ||
    /\b(lab|laboratory|workshop|practical|project|mp\s*lab)\b/i.test(`${item?.code || ''} ${item?.name || ''}`),
  )
}

function SyllabusPage() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const isAdmin = user.role === 'superadmin'
  const isHod = user.role === 'hod'
  const isStudent = user.role === 'student'
  const canLogProgress = isAdmin || isHod || user.role === 'teacher'
  const [activeTab, setActiveTab] = useState(isAdmin ? 'upload' : 'progress')
  const [searchQuery, setSearchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')

  const [departments, setDepartments] = useState([])
  const [classes, setClasses] = useState([])
  const [selectedDepartment, setSelectedDepartment] = useState('')
  const [selectedClassId, setSelectedClassId] = useState('')
  const [classSubjects, setClassSubjects] = useState([])

  // Upload & review state
  const [file, setFile] = useState(null)
  const [extracting, setExtracting] = useState(false)
  const [extractionMeta, setExtractionMeta] = useState(null)
  const [extractedSubjects, setExtractedSubjects] = useState([])
  const [extractionWarnings, setExtractionWarnings] = useState([])
  const [semesterStartDate, setSemesterStartDate] = useState('')
  const [semesterEndDate, setSemesterEndDate] = useState('')
  const [syncWeeklyPeriods, setSyncWeeklyPeriods] = useState(true)
  const [savingPlan, setSavingPlan] = useState(false)

  // Lecture calculation helper preview & defaults from Settings
  const [calcPreview, setCalcPreview] = useState(null)
  const [lectureDefaults, setLectureDefaults] = useState({
    minSemesterLectures: 45,
    defaultTheoryWeeklyLectures: 4,
    defaultLabWeeklyLectures: 2,
  })

  // Progress dashboard state
  const [progressDepartment, setProgressDepartment] = useState('')
  const [progressClassId, setProgressClassId] = useState(() => searchParams.get('class') || '')
  const [progressClasses, setProgressClasses] = useState([])
  const [plans, setPlans] = useState([])
  const [summary, setSummary] = useState({
    totalPlans: 0,
    behindScheduleCount: 0,
    onTrackCount: 0,
    averageCompletionPercentage: 0,
  })
  const [loadingProgress, setLoadingProgress] = useState(true)
  const [progressReloadKey, setProgressReloadKey] = useState(0)
  const [sendingAlerts, setSendingAlerts] = useState(false)

  // Teacher completion modal state
  const [completingPlan, setCompletingPlan] = useState(null)
  const [completeForm, setCompleteForm] = useState({
    lecturesCount: '1',
    topicCovered: '',
    unitTitle: '',
    date: '',
  })
  const [savingCompletion, setSavingCompletion] = useState(false)

  // Admin adjust plan modal state
  const [editingPlan, setEditingPlan] = useState(null)
  const [editPlanForm, setEditPlanForm] = useState({
    requiredHours: '',
    minimumLectures: '',
    weeklyTarget: '',
    syncWeeklyPeriods: true,
  })
  const [savingAdjustment, setSavingAdjustment] = useState(false)

  useEffect(() => {
    let active = true
    if (!isAdmin) return undefined

    api.get('/departments')
      .then((response) => {
        if (!active) return
        const list = response.data.departments || []
        setDepartments(list)
        if (list[0]) setSelectedDepartment(list[0]._id)
      })
      .catch((error) => {
        if (active) toast.error(getErrorMessage(error, 'Unable to load departments.'))
      })

    return () => {
      active = false
    }
  }, [isAdmin])

  useEffect(() => {
    if (!selectedDepartment || !isAdmin) return undefined

    let active = true
    api.get('/classes', { params: { department: selectedDepartment } })
      .then((response) => {
        if (!active) return
        const list = response.data.classes || []
        setClasses(list)
        if (list[0]) {
          setSelectedClassId(list[0]._id)
        } else {
          setSelectedClassId('')
          setClassSubjects([])
        }
      })
      .catch((error) => {
        if (active) toast.error(getErrorMessage(error, 'Unable to load classes.'))
      })

    return () => {
      active = false
    }
  }, [selectedDepartment, isAdmin])

  function toEditableUnits(rawUnits) {
    if (!Array.isArray(rawUnits) || rawUnits.length === 0) {
      return [{ title: '', topicsText: '', hours: '' }]
    }
    return rawUnits.map((unit) => ({
      title: unit.title || '',
      topicsText: Array.isArray(unit.topics) ? unit.topics.join(', ') : (unit.topicsText || ''),
      hours: unit.hours ? String(unit.hours) : '',
    }))
  }

  useEffect(() => {
    if (!selectedClassId || !isAdmin) return undefined

    let active = true
    Promise.all([
      api.get(`/classes/${selectedClassId}/subjects`),
      api.post('/syllabus/calculate', { classId: selectedClassId, requiredHours: 45 }),
      api.get('/syllabus', { params: { class: selectedClassId } }).catch(() => ({ data: { syllabi: [] } })),
    ])
      .then(([subjectResponse, calcResponse, syllabiResponse]) => {
        if (!active) return
        const subjects = subjectResponse.data.subjects || []
        setClassSubjects(subjects)
        const calc = calcResponse.data.calculation
        const defaults = calcResponse.data.lectureDefaults || {
          minSemesterLectures: 45,
          defaultTheoryWeeklyLectures: 4,
          defaultLabWeeklyLectures: 2,
        }
        setLectureDefaults(defaults)
        setSemesterStartDate(calc.semesterStartDate)
        setSemesterEndDate(calc.semesterEndDate)
        setCalcPreview({
          ...calc,
          holidayCount: calcResponse.data.holidayCount || 0,
        })

        const latestSyllabus = (syllabiResponse.data?.syllabi || [])[0]
        if (latestSyllabus?.subjects?.length) {
          setExtractionMeta({
            fileName: latestSyllabus.fileName || '',
            fileType: latestSyllabus.fileType || 'manual',
            extractionMethod: latestSyllabus.extractionMethod || 'manual',
            extractedText: latestSyllabus.extractedText || '',
          })
          setExtractedSubjects(
            latestSyllabus.subjects.map((sub) => ({
              ...sub,
              subject: sub.subject?._id || sub.subject || '',
              units: toEditableUnits(sub.units),
              needsManualReview: false,
            })),
          )
        }
      })
      .catch((error) => {
        if (active) toast.error(getErrorMessage(error, 'Unable to load class syllabus settings.'))
      })

    return () => {
      active = false
    }
  }, [selectedClassId, isAdmin])

  useEffect(() => {
    if (isAdmin && !progressDepartment) return undefined
    if (!isAdmin && !isHod) return undefined
    let active = true
    const params = isAdmin ? { department: progressDepartment } : {}
    api.get('/classes', { params })
      .then((response) => {
        if (active) setProgressClasses(response.data.classes || [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [isAdmin, isHod, progressDepartment])

  useEffect(() => {
    let active = true
    const params = {}
    if (isAdmin && progressDepartment) params.department = progressDepartment
    if ((isAdmin || isHod) && progressClassId) params.class = progressClassId

    api.get('/syllabus/progress', { params })
      .then((response) => {
        if (!active) return
        setPlans(response.data.plans || [])
        setSummary(response.data.summary || {
          totalPlans: 0,
          behindScheduleCount: 0,
          onTrackCount: 0,
          averageCompletionPercentage: 0,
        })
      })
      .catch((error) => {
        if (active) toast.error(getErrorMessage(error, 'Unable to load syllabus progress.'))
      })
      .finally(() => {
        if (active) setLoadingProgress(false)
      })

    return () => {
      active = false
    }
  }, [isAdmin, isHod, progressDepartment, progressClassId, progressReloadKey])

  useSocketEvent('syllabus:updated', () => {
    setProgressReloadKey((k) => k + 1)
  })

  async function recalculateRow(index, requiredHoursValue) {
    if (!selectedClassId) return
    const hours = Number(requiredHoursValue)
    if (!Number.isFinite(hours) || hours <= 0) {
      setExtractedSubjects((current) =>
        current.map((item, idx) =>
          idx === index
            ? { ...item, requiredHours: requiredHoursValue, needsManualReview: true }
            : item,
        ),
      )
      return
    }

    try {
      const response = await api.post('/syllabus/calculate', {
        classId: selectedClassId,
        requiredHours: hours,
        semesterStartDate,
        semesterEndDate,
      })
      const calc = response.data.calculation
      setCalcPreview({
        ...calc,
        holidayCount: response.data.holidayCount || 0,
      })
      setExtractedSubjects((current) =>
        current.map((item, idx) =>
          idx === index
            ? {
                ...item,
                requiredHours: hours,
                minimumLectures: calc.minimumLectures,
                weeklyTarget: item.weeklyTarget || calc.weeklyTarget,
                needsManualReview: false,
              }
            : item,
        ),
      )
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to recalculate lecture targets.'))
    }
  }

  function updateMinLecturesRow(index, value) {
    const mins = Number(value)
    const duration = Number(calcPreview?.lectureDurationMinutes || 50)
    setExtractedSubjects((current) =>
      current.map((item, idx) => {
        if (idx !== index) return item
        const nextHours = Number.isFinite(mins) && mins > 0
          ? Number(((mins * duration) / 60).toFixed(1))
          : item.requiredHours
        return {
          ...item,
          minimumLectures: value,
          requiredHours: nextHours,
          needsManualReview: !(Number(value) > 0),
        }
      }),
    )
  }

  async function handleExtractFile(event) {
    event.preventDefault()
    if (!selectedClassId) {
      toast.error('Select a class before uploading a syllabus.')
      return
    }
    if (!file) {
      toast.error('Select a .pdf, .txt, .md, or .csv syllabus file.')
      return
    }

    setExtracting(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('classId', selectedClassId)
      if (semesterStartDate) formData.append('semesterStartDate', semesterStartDate)
      if (semesterEndDate) formData.append('semesterEndDate', semesterEndDate)

      const response = await api.post('/syllabus/extract', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })

      setExtractionMeta({
        fileName: response.data.fileName,
        fileType: response.data.fileType,
        extractionMethod: response.data.extractionMethod,
        extractedText: response.data.extractedText,
      })
      setExtractedSubjects(
        (response.data.subjects || []).map((item) => ({
          ...item,
          units: toEditableUnits(item.units),
        })),
      )
      setExtractionWarnings(response.data.warnings || [])
      toast.success(`Extracted ${response.data.subjects?.length || 0} subject(s) for review.`)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to extract syllabus document.'))
    } finally {
      setExtracting(false)
    }
  }

  function createRowFromSubject(subjectItem) {
    const isLabItem = isPracticalOrLabSubject(subjectItem)
    const minLec = lectureDefaults.minSemesterLectures || 45
    const duration = Number(calcPreview?.lectureDurationMinutes || 50)
    const minWeeklyFloor = isLabItem ? 2 : 4
    const fallbackWeekly = isLabItem
      ? Math.max(2, lectureDefaults.defaultLabWeeklyLectures || 2)
      : Math.max(4, lectureDefaults.defaultTheoryWeeklyLectures || 4)
    const weekly = Math.max(minWeeklyFloor, subjectItem?.weeklyPeriods || fallbackWeekly)
    return {
      subject: subjectItem?._id || '',
      name: subjectItem?.name || '',
      code: subjectItem?.code || '',
      type: subjectItem?.type || 'Theory',
      requiredHours: Number(((minLec * duration) / 60).toFixed(1)),
      minimumLectures: minLec,
      weeklyTarget: weekly,
      units: [{ title: '', topicsText: '', hours: '' }],
      needsManualReview: false,
    }
  }

  function addManualSubjectRow() {
    setExtractedSubjects((current) => [
      ...current,
      createRowFromSubject(classSubjects[0] || null),
    ])
  }

  function populateAllClassSubjects() {
    if (classSubjects.length === 0) {
      toast.error('No subjects are assigned to this class yet.')
      return
    }
    const existingIds = new Set(extractedSubjects.map((item) => String(item.subject)))
    const additions = classSubjects
      .filter((sub) => !existingIds.has(String(sub._id)))
      .map((sub) => createRowFromSubject(sub))
    if (additions.length === 0) {
      toast.success('All class subjects are already listed below.')
      return
    }
    setExtractedSubjects((current) => [...current, ...additions])
  }

  function updateExtractedRow(index, field, value) {
    setExtractedSubjects((current) =>
      current.map((item, idx) => {
        if (idx !== index) return item
        if (field === 'subject') {
          const matched = classSubjects.find((sub) => sub._id === value)
          const isLabItem = isPracticalOrLabSubject(matched)
          const minWeeklyFloor = isLabItem ? 2 : 4
          const defaultWeekly = Math.max(
            minWeeklyFloor,
            matched?.weeklyPeriods || (
              isLabItem ? lectureDefaults.defaultLabWeeklyLectures : lectureDefaults.defaultTheoryWeeklyLectures
            ),
          )
          return {
            ...item,
            subject: value,
            name: matched?.name || item.name,
            code: matched?.code || item.code,
            type: matched?.type || item.type,
            weeklyTarget: defaultWeekly,
          }
        }
        return { ...item, [field]: value }
      }),
    )
  }

  function addUnitToRow(subjectIndex) {
    setExtractedSubjects((current) =>
      current.map((item, idx) =>
        idx === subjectIndex
          ? {
              ...item,
              units: [...(item.units || []), { title: '', topicsText: '', hours: '' }],
            }
          : item,
      ),
    )
  }

  function updateUnitInRow(subjectIndex, unitIndex, field, value) {
    setExtractedSubjects((current) =>
      current.map((item, idx) => {
        if (idx !== subjectIndex) return item
        const nextUnits = (item.units || []).map((unit, uIdx) =>
          uIdx === unitIndex ? { ...unit, [field]: value } : unit,
        )
        return { ...item, units: nextUnits }
      }),
    )
  }

  function removeUnitFromRow(subjectIndex, unitIndex) {
    setExtractedSubjects((current) =>
      current.map((item, idx) => {
        if (idx !== subjectIndex) return item
        const nextUnits = (item.units || []).filter((_, uIdx) => uIdx !== unitIndex)
        return { ...item, units: nextUnits }
      }),
    )
  }

  function removeExtractedRow(index) {
    setExtractedSubjects((current) => current.filter((_, idx) => idx !== index))
  }

  async function handleApproveSyllabus() {
    if (!selectedClassId) return
    if (extractedSubjects.length === 0) {
      toast.error('Add or extract at least one subject before approving.')
      return
    }

    for (const item of extractedSubjects) {
      if (!item.subject) {
        toast.error(`Map "${item.name || 'each subject'}" to an existing class subject before saving.`)
        return
      }
      const hasValidHours = Number(item.requiredHours) > 0
      const hasValidLectures = Number(item.minimumLectures) > 0
      if (!hasValidHours && !hasValidLectures) {
        toast.error(`Enter minimum semester lectures or required hours for "${item.name}".`)
        return
      }
    }

    setSavingPlan(true)
    try {
      const response = await api.post('/syllabus/approve', {
        classId: selectedClassId,
        fileName: extractionMeta?.fileName || '',
        fileType: extractionMeta?.fileType || 'manual',
        extractionMethod: extractionMeta?.extractionMethod || 'manual',
        extractedText: extractionMeta?.extractedText || '',
        semesterStartDate,
        semesterEndDate,
        syncWeeklyPeriods,
        subjects: extractedSubjects.map((item) => ({
          subject: item.subject,
          name: item.name,
          requiredHours: Number(item.requiredHours) || 0,
          minimumLectures: Number(item.minimumLectures) || undefined,
          weeklyTarget: Number(item.weeklyTarget) || undefined,
          units: (item.units || [])
            .map((unit) => ({
              title: String(unit.title || '').trim(),
              topics: String(unit.topicsText || '')
                .split(/[\r\n,;]+/)
                .map((topic) => topic.trim())
                .filter(Boolean),
              hours: Math.max(0, Number(unit.hours || 0)),
            }))
            .filter((unit) => unit.title || unit.topics.length > 0),
        })),
      })

      toast.success(response.data.message)
      setProgressReloadKey((key) => key + 1)
      setActiveTab('progress')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to approve syllabus plan.'))
    } finally {
      setSavingPlan(false)
    }
  }

  async function handleSaveCompletion(event) {
    event.preventDefault()
    if (!completingPlan) return
    setSavingCompletion(true)

    try {
      const response = await api.post(`/syllabus/plans/${completingPlan._id}/complete`, {
        lecturesCount: Number(completeForm.lecturesCount) || 1,
        topicCovered: completeForm.topicCovered.trim(),
        unitTitle: completeForm.unitTitle.trim(),
        date: completeForm.date || undefined,
      })
      toast.success(response.data.message)
      setCompletingPlan(null)
      setCompleteForm({ lecturesCount: '1', topicCovered: '', unitTitle: '', date: '' })
      setProgressReloadKey((key) => key + 1)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to record completed lecture.'))
    } finally {
      setSavingCompletion(false)
    }
  }

  function openAdjustPlan(plan) {
    setEditingPlan(plan)
    setEditPlanForm({
      requiredHours: String(plan.requiredHours || ''),
      minimumLectures: String(plan.minimumLectures || ''),
      weeklyTarget: String(plan.weeklyTarget || ''),
      syncWeeklyPeriods: true,
    })
  }

  async function handleSaveAdjustedPlan(event) {
    event.preventDefault()
    if (!editingPlan) return
    setSavingAdjustment(true)

    try {
      await api.patch(`/syllabus/plans/${editingPlan._id}`, {
        requiredHours: Number(editPlanForm.requiredHours),
        minimumLectures: Number(editPlanForm.minimumLectures),
        weeklyTarget: Number(editPlanForm.weeklyTarget),
        syncWeeklyPeriods: Boolean(editPlanForm.syncWeeklyPeriods),
      })
      toast.success('Lecture target updated.')
      setEditingPlan(null)
      setProgressReloadKey((key) => key + 1)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to adjust lecture plan.'))
    } finally {
      setSavingAdjustment(false)
    }
  }

  async function handleSendBehindAlerts() {
    setSendingAlerts(true)
    try {
      const response = await api.post('/syllabus/notify-behind', {})
      toast.success(response.data.message)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to send behind-schedule reminders.'))
    } finally {
      setSendingAlerts(false)
    }
  }

  const behindPlans = plans.filter((plan) => plan.behindSchedule)
  const filteredPlans = plans.filter((plan) => {
    const isPrac = isPracticalOrLabSubject(plan.subject)
    if (typeFilter === 'theory' && isPrac) return false
    if (typeFilter === 'practical' && !isPrac) return false
    const needle = searchQuery.trim().toLowerCase()
    if (!needle) return true
    const unitBlob = (plan.units || [])
      .map((u) => `${u.title || ''} ${(u.topics || []).join(' ')}`)
      .join(' ')
    return `${plan.subject?.name || ''} ${plan.subject?.code || ''} ${plan.class?.name || ''} ${unitBlob}`
      .toLowerCase()
      .includes(needle)
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#f1f3f6]">
            {isStudent ? 'Subject Syllabus & Study Plan' : 'Syllabus Planning & Completion'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
            {isAdmin
              ? 'Upload or enter subject syllabi, set Theory (min 4/wk) & Practical (min 2/wk) lecture targets, and monitor completion.'
              : isHod
                ? 'Monitor department-wide syllabus progress across every class, notify behind-schedule teachers, and log lectures for your own subjects.'
                : isStudent
                  ? 'View the complete syllabus units, topics, faculty, and semester lecture plan for each of your subjects.'
                  : 'Inspect your subject syllabus units and topics, track monthly targets, and log delivered lectures.'}
          </p>
        </div>
        {isAdmin && (
          <div className="flex w-full gap-2 sm:w-auto">
            <Button
              className="flex-1 sm:flex-none"
              variant={activeTab === 'upload' ? 'primary' : 'secondary'}
              onClick={() => setActiveTab('upload')}
            >
              Upload &amp; Plan
            </Button>
            <Button
              className="flex-1 sm:flex-none"
              variant={activeTab === 'progress' ? 'primary' : 'secondary'}
              onClick={() => setActiveTab('progress')}
            >
              Completion Dashboard
            </Button>
          </div>
        )}
      </div>

      {isAdmin && activeTab === 'upload' && (
        <div className="space-y-6">
          <Card className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
              1. Select Class &amp; Semester Duration
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Select
                id="syl-dept"
                label="Department"
                value={selectedDepartment}
                onChange={(event) => {
                  setSelectedDepartment(event.target.value)
                  setExtractedSubjects([])
                }}
                options={[
                  { value: '', label: 'Select department' },
                  ...departments.map((dept) => ({ value: dept._id, label: dept.name })),
                ]}
              />
              <Select
                id="syl-class"
                label="Class / Section"
                value={selectedClassId}
                onChange={(event) => {
                  setSelectedClassId(event.target.value)
                  setExtractedSubjects([])
                }}
                disabled={!classes.length}
                options={[
                  { value: '', label: classes.length ? 'Select class' : 'No classes' },
                  ...classes.map((item) => ({ value: item._id, label: formatClassLabel(item) })),
                ]}
              />
              <Input
                id="syl-start-date"
                label="Semester start date"
                type="date"
                value={semesterStartDate}
                onChange={(event) => setSemesterStartDate(event.target.value)}
              />
              <Input
                id="syl-end-date"
                label="Semester end date"
                type="date"
                value={semesterEndDate}
                onChange={(event) => setSemesterEndDate(event.target.value)}
              />
            </div>

            {calcPreview && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 dark:border-[#242730] dark:bg-[#101216] dark:text-[#b5bcc9]">
                Available teaching window: <strong>{calcPreview.availableTeachingDays}</strong> working days (<strong>{calcPreview.availableTeachingWeeks}</strong> teaching weeks), excluding <strong>{calcPreview.holidayCount}</strong> scheduled holiday/exam event(s), at <strong>{calcPreview.lectureDurationMinutes} min</strong> per lecture.
              </div>
            )}

            <form className="flex flex-col gap-3 border-t border-slate-100 pt-4 lg:flex-row lg:items-end dark:border-[#242730]" onSubmit={handleExtractFile}>
              <div className="min-w-0 flex-1">
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-[#d1d6e0]" htmlFor="syllabus-file">
                  Upload syllabus document (.pdf, .txt, .md, .csv)
                </label>
                <input
                  id="syllabus-file"
                  type="file"
                  accept=".pdf,.txt,.md,.csv"
                  onChange={(event) => setFile(event.target.files?.[0] || null)}
                  className="min-h-[2.625rem] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6]"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button className="flex-1 sm:flex-none" type="submit" disabled={extracting || !selectedClassId}>
                  {extracting ? 'Extracting...' : 'Extract syllabus'}
                </Button>
                <Button className="flex-1 sm:flex-none" type="button" variant="secondary" onClick={populateAllClassSubjects} disabled={!selectedClassId || classSubjects.length === 0}>
                  Load class subjects
                </Button>
                <Button className="flex-1 sm:flex-none" type="button" variant="secondary" onClick={addManualSubjectRow} disabled={!selectedClassId}>
                  + Add subject row
                </Button>
              </div>
            </form>
          </Card>

          {extractionWarnings.length > 0 && (
            <Card className="border-amber-200 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-500/10">
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Review notes</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-amber-800 dark:text-amber-200">
                {extractionWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </Card>
          )}

          {extractedSubjects.length > 0 && (
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
                    2. Review, Correct &amp; Approve Lecture Targets
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                    Map each extracted subject to a class subject, verify teaching hours, and approve lecture requirements.
                  </p>
                </div>
                {extractionMeta?.extractionMethod && (
                  <Badge color="purple">Extraction: {extractionMeta.extractionMethod}</Badge>
                )}
              </div>

              <div className="space-y-3">
                {extractedSubjects.map((row, index) => (
                  <div
                    key={`${row.code}-${index}`}
                    className={`space-y-2.5 rounded-xl border p-4 ${
                      row.needsManualReview
                        ? 'border-amber-300 bg-amber-50/40 dark:border-amber-500/30 dark:bg-amber-500/5'
                        : 'border-slate-200 dark:border-[#242730]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-[#d1d6e0]">
                        Extracted: {row.code ? `[${row.code}] ` : ''}{row.name || 'Manual Subject Row'}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.needsManualReview && <Badge color="yellow">Enter required hours</Badge>}
                        {row.units?.length > 0 && <Badge color="blue">{row.units.length} units</Badge>}
                      </div>
                    </div>
                    {row.units?.length > 0 && (
                      <p className="text-[11px] text-slate-500 dark:text-[#8a919e]">
                        Units: {row.units.map((u) => u.title || `Unit ${u.unitNumber || ''}`).slice(0, 5).join(' · ')}
                        {row.units.length > 5 ? ` (+${row.units.length - 5} more)` : ''}
                      </p>
                    )}
                    <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-6 md:items-end">
                      <div className="sm:col-span-2 md:col-span-2">
                        <Select
                          id={`map-subject-${index}`}
                          label="Class subject"
                          value={row.subject}
                          onChange={(event) => updateExtractedRow(index, 'subject', event.target.value)}
                          options={[
                            { value: '', label: 'Select matching subject' },
                            ...classSubjects.map((sub) => ({
                              value: sub._id,
                              label: `${sub.name} (${sub.code})`,
                            })),
                          ]}
                        />
                      </div>
                      <Input
                        id={`hours-${index}`}
                        label="Required hours"
                        type="number"
                        min="0"
                        max="500"
                        step="0.5"
                        value={row.requiredHours}
                        onChange={(event) => recalculateRow(index, event.target.value)}
                        placeholder="e.g. 45"
                      />
                      <Input
                        id={`min-lec-${index}`}
                        label="Min lectures (sem)"
                        type="number"
                        min="1"
                        max="1000"
                        value={row.minimumLectures}
                        onChange={(event) => updateMinLecturesRow(index, event.target.value)}
                        required
                      />
                      <Input
                        id={`weekly-target-${index}`}
                        label="Weekly lectures"
                        type="number"
                        min={isPracticalOrLabSubject(row) ? 2 : 4}
                        max="30"
                        value={row.weeklyTarget}
                        onChange={(event) => updateExtractedRow(index, 'weeklyTarget', event.target.value)}
                        required
                      />
                      <div className="flex items-center justify-end gap-2">
                        <Button variant="danger" className="px-3 py-2 text-xs" onClick={() => removeExtractedRow(index)}>
                          Remove
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-slate-200/70 pt-3 dark:border-[#242730]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-700 dark:text-[#d1d6e0]">
                          Syllabus Units &amp; Topics
                        </p>
                        <Button
                          type="button"
                          variant="secondary"
                          className="px-2.5 py-1 text-xs"
                          onClick={() => addUnitToRow(index)}
                        >
                          + Add Unit
                        </Button>
                      </div>
                      {(row.units || []).length > 0 ? (
                        <div className="space-y-2">
                          {(row.units || []).map((unit, uIdx) => (
                            <div
                              key={`${index}-unit-${uIdx}`}
                              className="grid gap-2 rounded-lg border border-slate-200 bg-white/70 p-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_5.5rem_auto] sm:items-end dark:border-[#242730] dark:bg-[#101216]"
                            >
                              <Input
                                id={`unit-title-${index}-${uIdx}`}
                                label={`Unit ${uIdx + 1} title`}
                                value={unit.title || ''}
                                onChange={(event) => updateUnitInRow(index, uIdx, 'title', event.target.value)}
                                placeholder={`e.g. Unit ${uIdx + 1}: Basics`}
                              />
                              <Input
                                id={`unit-topics-${index}-${uIdx}`}
                                label="Topics (comma-separated)"
                                value={unit.topicsText ?? (Array.isArray(unit.topics) ? unit.topics.join(', ') : '')}
                                onChange={(event) => updateUnitInRow(index, uIdx, 'topicsText', event.target.value)}
                                placeholder="e.g. Architecture, Models, Key Concepts"
                              />
                              <Input
                                id={`unit-hours-${index}-${uIdx}`}
                                label="Hours"
                                type="number"
                                min="0"
                                max="200"
                                value={unit.hours ?? ''}
                                onChange={(event) => updateUnitInRow(index, uIdx, 'hours', event.target.value)}
                                placeholder="8"
                              />
                              <Button
                                type="button"
                                variant="danger"
                                className="px-2.5 py-2 text-xs"
                                onClick={() => removeUnitFromRow(index, uIdx)}
                              >
                                Remove
                              </Button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400 dark:text-[#68707f]">
                          No units added yet. Click &ldquo;+ Add Unit&rdquo; to enter unit titles and topics.
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-[#242730]">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-[#d1d6e0]">
                  <input
                    type="checkbox"
                    checked={syncWeeklyPeriods}
                    onChange={(event) => setSyncWeeklyPeriods(event.target.checked)}
                  />
                  Update subject weekly periods automatically for Timetable Generator
                </label>
                <Button onClick={handleApproveSyllabus} disabled={savingPlan}>
                  {savingPlan ? 'Approving...' : 'Approve & Save Lecture Plan'}
                </Button>
              </div>
            </Card>
          )}
        </div>
      )}

      {(!isAdmin || activeTab === 'progress') && (
        <div className="space-y-6">
          {(isAdmin || isHod) && (
            <Card className={`grid gap-4 ${isAdmin ? 'sm:grid-cols-2' : 'sm:grid-cols-1'}`}>
              {isAdmin && (
                <Select
                  id="prog-dept"
                  label="Filter department"
                  value={progressDepartment}
                  onChange={(event) => {
                    setLoadingProgress(true)
                    setProgressDepartment(event.target.value)
                    setProgressClassId('')
                    setProgressClasses([])
                  }}
                  options={[
                    { value: '', label: 'All departments' },
                    ...departments.map((dept) => ({ value: dept._id, label: dept.name })),
                  ]}
                />
              )}
              <Select
                id="prog-class"
                label="Filter class / section"
                value={progressClassId}
                disabled={isAdmin ? (!progressDepartment || progressClasses.length === 0) : progressClasses.length === 0}
                onChange={(event) => {
                  setLoadingProgress(true)
                  setProgressClassId(event.target.value)
                }}
                options={[
                  {
                    value: '',
                    label: (isHod || progressDepartment)
                      ? progressClasses.length
                        ? 'All classes in department'
                        : 'No classes in department'
                      : 'Choose department first',
                  },
                  ...progressClasses.map((item) => ({
                    value: item._id,
                    label: formatClassLabel(item),
                  })),
                ]}
              />
            </Card>
          )}

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard label={isStudent ? 'My Subjects' : 'Total Subjects Planned'} value={summary.totalPlans} />
            <StatCard label="On Track" value={summary.onTrackCount} />
            <StatCard label={isStudent ? 'Total Units' : 'Behind Schedule'} value={isStudent ? plans.reduce((sum, p) => sum + (p.units?.length || 0), 0) : summary.behindScheduleCount} />
            <StatCard label="Avg Completion" value={`${summary.averageCompletionPercentage}%`} />
          </div>

          {plans.length > 0 && (
            <Card className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <Input
                id="syl-search"
                label="Search syllabus (subject, code, unit, or topic)"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="e.g. Data Structures, Neural Networks, Normalization..."
              />
              <div className="flex flex-wrap gap-1.5">
                {[
                  ['all', 'All'],
                  ['theory', 'Theory (4+/wk)'],
                  ['practical', 'Practical / Lab (2+/wk)'],
                ].map(([value, label]) => (
                  <Button
                    key={value}
                    type="button"
                    variant={typeFilter === value ? 'primary' : 'secondary'}
                    className="px-3 py-2 text-xs"
                    onClick={() => setTypeFilter(value)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </Card>
          )}

          {!isStudent && behindPlans.length > 0 && (
            <Card className="border-amber-200 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-500/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-amber-800 dark:text-amber-300">
                  Syllabus completion alert: {behindPlans.length} subject(s) behind target pace
                </p>
                {(isAdmin || isHod) && (
                  <Button
                    variant="secondary"
                    className="px-3 py-1 text-xs"
                    disabled={sendingAlerts}
                    onClick={handleSendBehindAlerts}
                  >
                    {sendingAlerts ? 'Sending alerts...' : 'Notify Behind Teachers'}
                  </Button>
                )}
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-amber-800 dark:text-amber-200">
                {behindPlans.map((plan) => (
                  <li key={plan._id}>
                    {plan.subject?.name} ({plan.class ? formatClassLabel(plan.class) : 'Class'}): completed {plan.completedLectures} vs expected {plan.expectedCompletedByToday} lectures by today ({plan.shortfallLectures} behind).
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {loadingProgress ? (
            <Card><Loader label="Loading syllabus progress..." /></Card>
          ) : plans.length === 0 ? (
            <EmptyState
              title="No syllabus plans available yet"
              message={
                isAdmin
                  ? 'Upload a syllabus or add subject lecture hours in the Upload & Plan tab to begin tracking.'
                  : isStudent
                    ? 'Your class syllabus units and lecture plan will appear here once configured by the administrator.'
                    : 'Syllabus lecture targets and units for your assigned subjects will appear here once configured.'
              }
            />
          ) : filteredPlans.length === 0 ? (
            <EmptyState
              title="No matching subjects found"
              message="Try clearing your search or switching the Theory / Practical filter."
            />
          ) : (
            <div className="space-y-4">
              {filteredPlans.map((plan) => {
                const isPractical = isPracticalOrLabSubject(plan.subject)
                const planTeacherId = plan.subject?.teacher?._id || plan.subject?.teacher || ''
                const canLogPlan = canLogProgress && (isAdmin || String(planTeacherId) === String(user.id))
                return (
                <Card key={plan._id} className="space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
                          {plan.subject?.name || 'Subject'}
                        </h3>
                        {plan.subject?.code && <Badge color="blue">{plan.subject.code}</Badge>}
                        <Badge color={isPractical ? 'amber' : 'purple'}>
                          {isPractical ? 'Practical / Lab' : 'Theory'}
                        </Badge>
                        {!isStudent && (
                          <Badge color={plan.behindSchedule ? 'red' : 'green'}>
                            {plan.behindSchedule ? `Behind by ${plan.shortfallLectures}` : 'On track'}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
                        {plan.department?.code} · {plan.class ? formatClassLabel(plan.class) : 'Class'} · Teacher: {plan.subject?.teacher?.name || 'Not assigned'} · {plan.semesterStartDate} to {plan.semesterEndDate}
                      </p>
                    </div>
                    {(canLogPlan || isAdmin) && (
                      <div className="flex flex-wrap gap-2">
                        {canLogPlan && (
                          <Button
                            variant="primary"
                            className="px-3 py-1.5 text-xs"
                            onClick={() => setCompletingPlan(plan)}
                          >
                            Log completed lecture
                          </Button>
                        )}
                        {isAdmin && (
                          <Button
                            variant="secondary"
                            className="px-3 py-1.5 text-xs"
                            onClick={() => openAdjustPlan(plan)}
                          >
                            Adjust targets
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-600 dark:text-[#b5bcc9]">
                        Syllabus completion ({plan.completedLectures} / {plan.minimumLectures} lectures)
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {plan.completionPercentage}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#1e2128]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          plan.behindSchedule ? 'bg-rose-500' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, Number(plan.completionPercentage || 0)))}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6">
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#101216]">
                      <p className="text-[11px] text-slate-500 dark:text-[#8a919e]">Required</p>
                      <p className="mt-1 text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
                        {plan.minimumLectures} <span className="text-xs font-normal">({plan.requiredHours}h)</span>
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#101216]">
                      <p className="text-[11px] text-slate-500 dark:text-[#8a919e]">Weekly target</p>
                      <p className="mt-1 text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
                        {plan.weeklyTarget} / wk
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#101216]">
                      <p className="text-[11px] text-slate-500 dark:text-[#8a919e]">Planned (Timetable)</p>
                      <p className="mt-1 text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
                        {plan.plannedTotalLectures} <span className="text-xs font-normal">({plan.plannedWeeklyLectures}/wk)</span>
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#101216]">
                      <p className="text-[11px] text-slate-500 dark:text-[#8a919e]">Completed</p>
                      <p className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-400">
                        {plan.completedLectures}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#101216]">
                      <p className="text-[11px] text-slate-500 dark:text-[#8a919e]">Remaining</p>
                      <p className="mt-1 text-lg font-bold text-slate-900 dark:text-[#f1f3f6]">
                        {plan.remainingLectures}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#101216]">
                      <p className="text-[11px] text-slate-500 dark:text-[#8a919e]">Progress</p>
                      <p className="mt-1 text-lg font-bold text-blue-700 dark:text-blue-400">
                        {plan.completionPercentage}%
                      </p>
                    </div>
                  </div>

                  {plan.units?.length > 0 && (
                    <div className="border-t border-slate-100 pt-3 dark:border-[#242730]">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8a919e]">
                        Syllabus Build · Units &amp; Topics ({plan.units.length})
                      </p>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {plan.units.map((unit, uIdx) => (
                          <div
                            key={`${plan._id}-u-${uIdx}`}
                            className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-[#242730] dark:bg-[#101216]"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-semibold text-slate-800 dark:text-[#f1f3f6]">
                                {unit.title}
                              </p>
                              {unit.hours > 0 && (
                                <span className="shrink-0 rounded-md bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-500/20 dark:text-blue-300">
                                  {unit.hours}h
                                </span>
                              )}
                            </div>
                            {unit.topics?.length > 0 && (
                              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-slate-600 dark:text-[#b5bcc9]">
                                {unit.topics.map((topic, tIdx) => (
                                  <li key={`${plan._id}-u-${uIdx}-t-${tIdx}`}>{topic}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {plan.monthlyTargets?.length > 0 && (
                    <div className="border-t border-slate-100 pt-3 dark:border-[#242730]">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8a919e]">
                        Monthly lecture targets
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {plan.monthlyTargets.map((month) => (
                          <span
                            key={month.month}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#d1d6e0]"
                          >
                            {month.label}: <strong>{month.targetLectures}</strong> ({month.workingDays}d)
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {plan.completionLogs?.length > 0 && (
                    <div className="border-t border-slate-100 pt-3 dark:border-[#242730]">
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8a919e]">
                        Recent completed lectures
                      </p>
                      <ul className="space-y-1 text-xs text-slate-600 dark:text-[#b5bcc9]">
                        {plan.completionLogs.slice(0, 3).map((entry) => (
                          <li key={entry._id}>
                            • <strong>{new Date(entry.date).toLocaleDateString('en-IN')}</strong> ({entry.lecturesCount} lec): {entry.unitTitle ? `${entry.unitTitle} — ` : ''}{entry.topicCovered}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Card>
                )
              })}
            </div>
          )}
        </div>
      )}

      <Modal
        isOpen={Boolean(completingPlan)}
        onClose={() => !savingCompletion && setCompletingPlan(null)}
        title={`Log completed lecture · ${completingPlan?.subject?.name || ''}`}
      >
        <form className="space-y-4" onSubmit={handleSaveCompletion}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              id="comp-count"
              label="Number of lectures delivered"
              type="number"
              min="1"
              max="12"
              value={completeForm.lecturesCount}
              onChange={(event) => setCompleteForm((c) => ({ ...c, lecturesCount: event.target.value }))}
              required
            />
            <Input
              id="comp-date"
              label="Date (optional)"
              type="date"
              value={completeForm.date}
              onChange={(event) => setCompleteForm((c) => ({ ...c, date: event.target.value }))}
            />
          </div>
          {completingPlan?.units?.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#242730] dark:bg-[#101216]">
              <p className="text-xs font-semibold text-slate-700 dark:text-[#d1d6e0]">
                Pick from syllabus units (optional):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {completingPlan.units.map((unit, uIdx) => (
                  <button
                    key={`${unit.title}-${uIdx}`}
                    type="button"
                    onClick={() =>
                      setCompleteForm((c) => ({
                        ...c,
                        unitTitle: unit.title || '',
                        topicCovered: unit.topics?.length ? unit.topics.join(', ').slice(0, 300) : c.topicCovered,
                      }))
                    }
                    className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 transition hover:bg-blue-50 dark:border-blue-500/30 dark:bg-[#15171c] dark:text-blue-300"
                  >
                    {unit.title}
                  </button>
                ))}
              </div>
            </div>
          )}
          <Input
            id="comp-unit"
            label="Unit / Module (optional)"
            value={completeForm.unitTitle}
            onChange={(event) => setCompleteForm((c) => ({ ...c, unitTitle: event.target.value }))}
            placeholder="e.g. Unit 2: Normalization"
          />
          <Input
            id="comp-topic"
            label="Topic covered"
            value={completeForm.topicCovered}
            onChange={(event) => setCompleteForm((c) => ({ ...c, topicCovered: event.target.value }))}
            required
            maxLength={300}
            placeholder="e.g. 3NF and BCNF decomposition examples"
          />
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setCompletingPlan(null)} disabled={savingCompletion}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingCompletion}>
              {savingCompletion ? 'Saving...' : 'Mark completed'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(editingPlan)}
        onClose={() => !savingAdjustment && setEditingPlan(null)}
        title={`Adjust targets · ${editingPlan?.subject?.name || ''}`}
      >
        <form className="space-y-4" onSubmit={handleSaveAdjustedPlan}>
          <Input
            id="adj-hours"
            label="Required teaching hours"
            type="number"
            min="1"
            max="500"
            value={editPlanForm.requiredHours}
            onChange={(event) => setEditPlanForm((c) => ({ ...c, requiredHours: event.target.value }))}
            required
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              id="adj-min-lec"
              label="Minimum semester lectures"
              type="number"
              min="1"
              max="1000"
              value={editPlanForm.minimumLectures}
              onChange={(event) => setEditPlanForm((c) => ({ ...c, minimumLectures: event.target.value }))}
              required
            />
            <Input
              id="adj-weekly"
              label="Weekly target"
              type="number"
              min={isPracticalOrLabSubject(editingPlan?.subject) ? 2 : 4}
              max="30"
              value={editPlanForm.weeklyTarget}
              onChange={(event) => setEditPlanForm((c) => ({ ...c, weeklyTarget: event.target.value }))}
              required
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-[#d1d6e0]">
            <input
              type="checkbox"
              checked={editPlanForm.syncWeeklyPeriods}
              onChange={(event) => setEditPlanForm((c) => ({ ...c, syncWeeklyPeriods: event.target.checked }))}
            />
            Sync weekly target to Subject weekly periods
          </label>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setEditingPlan(null)} disabled={savingAdjustment}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingAdjustment}>
              {savingAdjustment ? 'Saving...' : 'Save changes'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

export default SyllabusPage
