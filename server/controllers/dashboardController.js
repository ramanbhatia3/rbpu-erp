const Announcement = require('../models/Announcement')
const Attendance = require('../models/Attendance')
const Class = require('../models/Class')
const Department = require('../models/Department')
const Event = require('../models/Event')
const Marks = require('../models/Marks')
const Room = require('../models/Room')
const Settings = require('../models/Settings')
const Subject = require('../models/Subject')
const SubjectLecturePlan = require('../models/SubjectLecturePlan')
const TeacherLeave = require('../models/TeacherLeave')
const Timetable = require('../models/Timetable')
const TimetableConfiguration = require('../models/TimetableConfiguration')
const User = require('../models/User')
const { buildAnnouncementListFilter } = require('./announcementController')
const { getRelevantFilter } = require('./eventController')
const { evaluateLecturePlanProgress } = require('./syllabusController')
const {
  getActiveSemesterTerm,
  getActiveTermSemesters,
  getCurrentAcademicYear,
} = require('../utils/academicYear')
const { FACULTY_ROLES, getDeptId } = require('../utils/roles')
const { getStudentAcademicProgress } = require('../utils/studentAcademic')

const DEFAULT_WORKING_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

function getId(value) {
  return String(value?._id || value || '').trim()
}

function getIstTodayInfo(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)

  const year = parts.find((p) => p.type === 'year')?.value
  const month = parts.find((p) => p.type === 'month')?.value
  const day = parts.find((p) => p.type === 'day')?.value
  const todayIso = `${year}-${month}-${day}`

  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
  }).format(now)

  return {
    todayIso,
    weekday,
    startOfTodayUtc: new Date(`${todayIso}T00:00:00.000Z`),
  }
}

function formatClassLabel(schoolClass) {
  if (!schoolClass) return 'Class'
  const base = schoolClass.section ? `${schoolClass.name} (${schoolClass.section})` : schoolClass.name
  return schoolClass.semester ? `${base} · Sem ${schoolClass.semester}` : base
}

function resolveClassTimetableStatus(entries = []) {
  if (!entries.length) return 'none'
  if (entries.every((item) => item.status === 'published')) return 'published'
  return 'draft'
}

function summarizePlans(plans, { allHolidays, workingDays }) {
  let totalCompletion = 0
  let behindCount = 0
  const behindPlans = []
  const evaluated = []

  for (const plan of plans) {
    const metrics = evaluateLecturePlanProgress(plan, { allHolidays, workingDays })
    totalCompletion += metrics.completionPercentage
    if (metrics.behindSchedule) {
      behindCount += 1
      behindPlans.push({
        _id: getId(plan._id),
        subjectName: plan.subject?.name || 'Subject',
        subjectCode: plan.subject?.code || '',
        teacherName: plan.subject?.teacher?.name || 'Unassigned',
        classId: getId(plan.class),
        classLabel: formatClassLabel(plan.class),
        departmentCode: plan.department?.code || '',
        completedLectures: metrics.completedLectures,
        expectedCompletedByToday: metrics.expectedCompletedByToday,
        shortfallLectures: metrics.shortfallLectures,
        completionPercentage: metrics.completionPercentage,
      })
    }
    evaluated.push({ plan, metrics })
  }

  behindPlans.sort((a, b) => b.shortfallLectures - a.shortfallLectures || a.completionPercentage - b.completionPercentage)

  return {
    evaluated,
    behindPlans,
    summary: {
      totalPlans: plans.length,
      behindScheduleCount: behindCount,
      onTrackCount: plans.length - behindCount,
      averageCompletionPercentage: plans.length > 0
        ? Number((totalCompletion / plans.length).toFixed(1))
        : 0,
    },
  }
}

function formatEventItem(ev) {
  return {
    _id: getId(ev._id),
    title: ev.title,
    type: ev.type,
    date: ev.date,
    endDate: ev.endDate || null,
    visibility: ev.visibility,
    department: ev.department ? { _id: getId(ev.department), name: ev.department.name, code: ev.department.code } : null,
    class: ev.class ? { _id: getId(ev.class), label: formatClassLabel(ev.class) } : null,
  }
}

function formatAnnouncementItem(ann) {
  return {
    _id: getId(ann._id),
    title: ann.title,
    message: ann.message,
    visibility: ann.visibility,
    targetRoles: Array.isArray(ann.targetRoles) && ann.targetRoles.length > 0
      ? ann.targetRoles
      : ['hod', 'teacher', 'student'],
    department: ann.department ? { _id: getId(ann.department), name: ann.department.name, code: ann.department.code } : null,
    class: ann.class ? { _id: getId(ann.class), label: formatClassLabel(ann.class) } : null,
    createdBy: ann.createdBy ? { _id: getId(ann.createdBy), name: ann.createdBy.name, role: ann.createdBy.role } : null,
    createdAt: ann.createdAt,
  }
}

function formatTodayScheduleEntries(entries, { weekday, todayAttendanceSet }) {
  return entries
    .filter((entry) => entry.day === weekday)
    .sort((a, b) => (Number(a.period) || 0) - (Number(b.period) || 0))
    .map((entry) => {
      const classIdStr = getId(entry.classId)
      const subjectIdStr = getId(entry.subjectId)
      const isLibrary = entry.entryType === 'library'
      const isLab = !isLibrary && Boolean(entry.isLabBlock || entry.subjectId?.isLab)
      return {
        _id: getId(entry._id),
        period: entry.period,
        startTime: entry.startTime,
        endTime: entry.endTime,
        classId: classIdStr,
        classLabel: formatClassLabel(entry.classId),
        subjectId: subjectIdStr,
        subjectName: isLibrary ? (entry.label || 'LIBRARY') : (entry.subjectId?.name || 'Subject'),
        subjectCode: isLibrary ? 'LIB' : (entry.subjectId?.code || ''),
        roomName: entry.roomId?.name || 'TBA',
        roomType: entry.roomId?.type || '',
        isLab,
        isLibrary,
        status: entry.status,
        attendanceMarkedToday: Boolean(subjectIdStr && todayAttendanceSet.has(`${classIdStr}:${subjectIdStr}`)),
      }
    })
}

async function loadSharedContext(user) {
  const todayInfo = getIstTodayInfo()
  const [eventFilter, announcementFilter] = await Promise.all([
    getRelevantFilter(user),
    buildAnnouncementListFilter(user),
  ])

  const [settings, ttConfig, upcomingEventsRaw, recentAnnouncementsRaw, allHolidays] = await Promise.all([
    Settings.findOne({ key: 'university' }).lean(),
    TimetableConfiguration.findOne({ key: 'university' }).lean(),
    Event.find({
      ...eventFilter,
      $or: [
        { date: { $gte: todayInfo.startOfTodayUtc } },
        { endDate: { $gte: todayInfo.startOfTodayUtc } },
      ],
    })
      .populate('department', 'name code')
      .populate('class', 'name semester section')
      .sort({ date: 1, createdAt: -1 })
      .limit(6)
      .lean(),
    announcementFilter
      ? Announcement.find(announcementFilter)
          .populate('department', 'name code')
          .populate('class', 'name semester section')
          .populate('createdBy', 'name role')
          .sort({ createdAt: -1 })
          .limit(5)
          .lean()
      : Promise.resolve([]),
    Event.find({ type: { $in: ['holiday', 'exam'] } })
      .select('date endDate visibility department class')
      .lean(),
  ])

  const workingDays = ttConfig?.workingDays?.length ? ttConfig.workingDays : DEFAULT_WORKING_DAYS

  const activeTerm = getActiveSemesterTerm()
  const activeSemesters = getActiveTermSemesters(activeTerm)

  return {
    todayInfo,
    activeTerm,
    activeSemesters,
    settings: settings || {},
    academicYear: settings?.currentAcademicYear || getCurrentAcademicYear(),
    attendanceThreshold: Number(settings?.attendanceThreshold ?? 75),
    workingDays,
    allHolidays,
    upcomingEvents: upcomingEventsRaw.map(formatEventItem),
    recentAnnouncements: recentAnnouncementsRaw.map(formatAnnouncementItem),
  }
}

async function buildSuperadminOverview(shared) {
  const { todayInfo, activeTerm, activeSemesters, attendanceThreshold, academicYear, workingDays, allHolidays } = shared

  const [
    departments,
    rawClasses,
    faculty,
    activeStudents,
    alumniCount,
    rawSubjects,
    rooms,
    timetableSummaryRows,
    leaves,
    lecturePlans,
    attendanceClassRows,
  ] = await Promise.all([
    Department.find().populate('hod', 'name email role').sort({ name: 1 }).lean(),
    Class.find({ semester: { $in: activeSemesters } })
      .populate('department', 'name code')
      .populate('advisor', 'name email')
      .sort({ department: 1, semester: 1, name: 1, section: 1 })
      .lean(),
    User.find({ role: { $in: FACULTY_ROLES }, isActive: true })
      .select('name email role department maxLecturesPerWeek')
      .lean(),
    User.find({ role: 'student', isActive: true })
      .select('name department class startingYear')
      .lean(),
    User.countDocuments({ role: 'student', isActive: false }),
    Subject.find()
      .populate('teacher', 'name email')
      .populate('class', '_id name semester section')
      .select('name code department class teacher weeklyPeriods isLab type')
      .lean(),
    Room.find().select('name type capacity isAvailable department').lean(),
    Timetable.aggregate([
      { $match: { status: { $in: ['draft', 'published'] } } },
      {
        $group: {
          _id: '$classId',
          statuses: { $addToSet: '$status' },
          requiresRevalidation: { $max: '$requiresRevalidation' },
        },
      },
    ]),
    TeacherLeave.find({
      status: { $in: ['pending', 'approved'] },
      endDate: { $gte: todayInfo.todayIso },
    })
      .populate({
        path: 'teacher',
        select: 'name email role department',
        populate: { path: 'department', select: 'name code' },
      })
      .populate('substituteTeacher', 'name')
      .sort({ status: 1, startDate: 1 })
      .lean(),
    SubjectLecturePlan.find({ semester: { $in: activeSemesters } })
      .populate('department', 'name code')
      .populate('class', 'name semester section')
      .populate({ path: 'subject', select: 'name code teacher', populate: { path: 'teacher', select: 'name' } })
      .lean(),
    Attendance.aggregate([
      {
        $project: {
          class: 1,
          presentCount: {
            $size: {
              $filter: { input: '$records', as: 'r', cond: { $eq: ['$$r.status', 'present'] } },
            },
          },
          totalCount: { $size: '$records' },
        },
      },
      {
        $group: {
          _id: '$class',
          sessions: { $sum: 1 },
          present: { $sum: '$presentCount' },
          total: { $sum: '$totalCount' },
        },
      },
    ]),
  ])

  const classes = rawClasses.filter((cls) => activeSemesters.includes(Number(cls.semester)))
  const activeClassIdSet = new Set(classes.map((cls) => getId(cls._id)))
  const subjects = rawSubjects.filter((sub) => activeClassIdSet.has(getId(sub.class)))

  let activeAlumniCount = 0
  for (const student of activeStudents) {
    const progress = getStudentAcademicProgress(student.startingYear)
    if (progress.academicStatus === 'alumni') activeAlumniCount += 1
  }

  const ttStatusByClass = new Map()
  let revalidationRequiredCount = 0
  for (const row of timetableSummaryRows) {
    const id = getId(row._id)
    if (!activeClassIdSet.has(id)) continue
    const status = row.statuses.includes('draft') || row.statuses.length > 1
      ? 'draft'
      : 'published'
    ttStatusByClass.set(id, status)
    if (row.requiresRevalidation) revalidationRequiredCount += 1
  }

  let publishedClasses = 0
  let draftClasses = 0
  let unscheduledClasses = 0
  for (const schoolClass of classes) {
    const st = ttStatusByClass.get(getId(schoolClass._id)) || 'none'
    if (st === 'published') publishedClasses += 1
    else if (st === 'draft') draftClasses += 1
    else unscheduledClasses += 1
  }

  const attByClass = new Map()
  let campusAttPresent = 0
  let campusAttTotal = 0
  let totalSessionsRecorded = 0
  for (const row of attendanceClassRows) {
    const cId = getId(row._id)
    if (!activeClassIdSet.has(cId)) continue
    attByClass.set(cId, row)
    campusAttPresent += row.present || 0
    campusAttTotal += row.total || 0
    totalSessionsRecorded += row.sessions || 0
  }

  const { evaluated, behindPlans, summary: syllabusSummary } = summarizePlans(lecturePlans, {
    allHolidays,
    workingDays,
  })

  const departmentMetrics = departments.map((dept) => {
    const deptId = getId(dept._id)
    const deptClasses = classes.filter((c) => getId(c.department) === deptId)
    const deptFaculty = faculty.filter((f) => getId(f.department) === deptId)
    const deptStudents = activeStudents.filter((s) => getId(s.department) === deptId)
    const deptSubjects = subjects.filter((s) => getId(s.department) === deptId)
    const deptPlans = evaluated.filter(({ plan }) => getId(plan.department) === deptId)

    let deptAttPresent = 0
    let deptAttTotal = 0
    let deptPublishedTt = 0
    let deptDraftTt = 0
    for (const c of deptClasses) {
      const cId = getId(c._id)
      const ttState = ttStatusByClass.get(cId) || 'none'
      if (ttState === 'published') deptPublishedTt += 1
      else if (ttState === 'draft') deptDraftTt += 1
      const attRow = attByClass.get(cId)
      if (attRow) {
        deptAttPresent += attRow.present || 0
        deptAttTotal += attRow.total || 0
      }
    }

    const avgSyl = deptPlans.length
      ? Number(
          (
            deptPlans.reduce((sum, item) => sum + item.metrics.completionPercentage, 0) /
            deptPlans.length
          ).toFixed(1),
        )
      : 0

    return {
      _id: deptId,
      name: dept.name,
      code: dept.code,
      hodName: dept.hod?.name || 'Not assigned',
      hodEmail: dept.hod?.email || '',
      classesCount: deptClasses.length,
      hodCount: deptFaculty.filter((f) => f.role === 'hod').length,
      teacherCount: deptFaculty.filter((f) => f.role === 'teacher').length,
      facultyCount: deptFaculty.length,
      studentsCount: deptStudents.length,
      subjectsCount: deptSubjects.length,
      publishedTimetablesCount: deptPublishedTt,
      draftTimetablesCount: deptDraftTt,
      avgSyllabusCompletion: avgSyl,
      behindPlansCount: deptPlans.filter((p) => p.metrics.behindSchedule).length,
      attendancePercentage: deptAttTotal > 0 ? Number(((deptAttPresent / deptAttTotal) * 100).toFixed(1)) : null,
    }
  })

  const pendingLeaves = leaves
    .filter((l) => l.status === 'pending')
    .slice(0, 6)
    .map((l) => ({
      _id: getId(l._id),
      teacherName: l.teacher?.name || 'Faculty',
      departmentCode: l.teacher?.department?.code || '',
      startDate: l.startDate,
      endDate: l.endDate,
      reason: l.reason,
      affectedSlotsCount: l.affectedSlotsCount || 0,
    }))

  const onLeaveTodayCount = leaves.filter(
    (l) => l.status === 'approved' && l.startDate <= todayInfo.todayIso && l.endDate >= todayInfo.todayIso,
  ).length

  const hodCount = faculty.filter((f) => f.role === 'hod').length
  const teacherCount = faculty.filter((f) => f.role === 'teacher').length

  return {
    role: 'superadmin',
    academicYear,
    activeTerm,
    activeSemesters,
    today: todayInfo,
    attendanceThreshold,
    stats: {
      departmentsCount: departments.length,
      classesCount: classes.length,
      subjectsCount: subjects.length,
      facultyCount: faculty.length,
      hodCount,
      teacherCount,
      studentsCount: activeStudents.length,
      alumniCount: alumniCount + activeAlumniCount,
      onLeaveTodayCount,
      pendingLeavesCount: leaves.filter((l) => l.status === 'pending').length,
    },
    timetableSummary: {
      totalClasses: classes.length,
      publishedClasses,
      draftClasses,
      unscheduledClasses,
      revalidationRequiredCount,
    },
    roomsSummary: {
      totalRooms: rooms.length,
      availableRooms: rooms.filter((r) => r.isAvailable).length,
      unavailableRooms: rooms.filter((r) => !r.isAvailable).length,
      totalCapacity: rooms.reduce((sum, r) => sum + (Number(r.capacity) || 0), 0),
    },
    attendanceSummary: {
      averagePercentage: campusAttTotal > 0 ? Number(((campusAttPresent / campusAttTotal) * 100).toFixed(1)) : 0,
      totalSessionsRecorded,
    },
    syllabusSummary,
    departmentMetrics,
    departments,
    classes,
    subjects,
    pendingLeaves,
    behindSyllabusPlans: behindPlans.slice(0, 6),
    upcomingEvents: shared.upcomingEvents,
    recentAnnouncements: shared.recentAnnouncements,
  }
}

async function buildHodOverview(req, shared) {
  const hodDeptId = getDeptId(req.user)
  if (!hodDeptId) {
    const err = new Error('Your HOD account is not assigned to a department.')
    err.statusCode = 403
    throw err
  }

  const { todayInfo, activeTerm, activeSemesters, attendanceThreshold, academicYear, workingDays, allHolidays } = shared

  const [department, rawClasses, faculty, students, rawSubjects, lecturePlans] = await Promise.all([
    Department.findById(hodDeptId).populate('hod', 'name email role').lean(),
    Class.find({ department: hodDeptId, semester: { $in: activeSemesters } })
      .populate('department', 'name code')
      .populate('advisor', 'name email')
      .sort({ semester: 1, name: 1, section: 1 })
      .lean(),
    User.find({ department: hodDeptId, role: { $in: FACULTY_ROLES }, isActive: true })
      .select('name email role maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
      .sort({ name: 1 })
      .lean(),
    User.find({ department: hodDeptId, role: 'student', isActive: true })
      .select('name rollNo email class startingYear studentServices.hostel studentServices.usesTransport')
      .sort({ name: 1 })
      .lean(),
    Subject.find({ department: hodDeptId })
      .populate('teacher', 'name email role')
      .populate('class', '_id name semester section')
      .sort({ name: 1 })
      .lean(),
    SubjectLecturePlan.find({ department: hodDeptId, semester: { $in: activeSemesters } })
      .populate('department', 'name code')
      .populate('class', 'name semester section')
      .populate({
        path: 'subject',
        select: 'name code type isLab teacher',
        populate: { path: 'teacher', select: 'name email' },
      })
      .lean(),
  ])

  const classes = rawClasses.filter((cls) => activeSemesters.includes(Number(cls.semester)))
  const classIdSet = new Set(classes.map((cls) => getId(cls._id)))
  const subjects = rawSubjects.filter((sub) => classIdSet.has(getId(sub.class)))
  const classIds = classes.map((c) => c._id)
  const facultyIds = faculty.map((f) => f._id)

  const [timetableEntries, attendanceLogs, marksDocs, leaves] = await Promise.all([
    classIds.length
      ? Timetable.find({ classId: { $in: classIds }, status: { $in: ['draft', 'published'] } })
          .populate('classId', 'name semester section')
          .populate('subjectId', 'name code isLab type')
          .populate('roomId', 'name type')
          .lean()
      : Promise.resolve([]),
    classIds.length
      ? Attendance.find({ class: { $in: classIds } })
          .select('class subject date lectureNo markedBy records')
          .sort({ date: -1 })
          .lean()
      : Promise.resolve([]),
    classIds.length
      ? Marks.find({ class: { $in: classIds } })
          .select('class subject student')
          .lean()
      : Promise.resolve([]),
    facultyIds.length
      ? TeacherLeave.find({
          teacher: { $in: facultyIds },
          status: { $in: ['pending', 'approved'] },
          endDate: { $gte: todayInfo.todayIso },
        })
          .populate('teacher', 'name email role')
          .populate('substituteTeacher', 'name')
          .sort({ startDate: 1 })
          .lean()
      : Promise.resolve([]),
  ])

  const studentAttMap = new Map()
  const classAttMap = new Map()
  const todayAttendanceSet = new Set()

  for (const log of attendanceLogs) {
    const classIdStr = getId(log.class)
    const subjectIdStr = getId(log.subject)
    const logDateIso = log.date ? new Date(log.date).toISOString().slice(0, 10) : ''
    if (logDateIso === todayInfo.todayIso && subjectIdStr) {
      todayAttendanceSet.add(`${classIdStr}:${subjectIdStr}`)
    }

    if (!classAttMap.has(classIdStr)) classAttMap.set(classIdStr, { present: 0, total: 0, sessions: 0 })
    const cStats = classAttMap.get(classIdStr)
    cStats.sessions += 1

    for (const rec of log.records || []) {
      const stuId = getId(rec.student)
      if (!stuId) continue
      if (!studentAttMap.has(stuId)) studentAttMap.set(stuId, { present: 0, total: 0, classId: classIdStr })
      const sStats = studentAttMap.get(stuId)
      sStats.total += 1
      cStats.total += 1
      if (rec.status === 'present') {
        sStats.present += 1
        cStats.present += 1
      }
    }
  }

  const studentLookup = new Map(students.map((st) => [getId(st._id), st]))
  const classLookup = new Map(classes.map((c) => [getId(c._id), c]))
  const lowAttendanceAlerts = []
  for (const [stuId, stat] of studentAttMap.entries()) {
    if (stat.total === 0) continue
    const pct = Number(((stat.present / stat.total) * 100).toFixed(1))
    if (pct < attendanceThreshold) {
      const stu = studentLookup.get(stuId)
      const cls = classLookup.get(stat.classId)
      if (stu) {
        lowAttendanceAlerts.push({
          _id: stuId,
          name: stu.name,
          rollNo: stu.rollNo || '—',
          classId: stat.classId,
          classLabel: formatClassLabel(cls),
          attended: stat.present,
          total: stat.total,
          percentage: pct,
        })
      }
    }
  }
  lowAttendanceAlerts.sort((a, b) => a.percentage - b.percentage)

  const marksKeyByClass = new Map()
  for (const mark of marksDocs) {
    const classIdStr = getId(mark.class)
    if (!marksKeyByClass.has(classIdStr)) marksKeyByClass.set(classIdStr, new Set())
    marksKeyByClass.get(classIdStr).add(`${getId(mark.subject)}:${getId(mark.student)}`)
  }

  const ttByClass = new Map()
  const facultyLoadMap = new Map()
  const myTtEntries = []
  const myIdStr = getId(req.user._id)

  for (const entry of timetableEntries) {
    const cId = getId(entry.classId)
    if (!ttByClass.has(cId)) ttByClass.set(cId, [])
    ttByClass.get(cId).push(entry)

    const tId = getId(entry.teacherId)
    if (tId) {
      facultyLoadMap.set(tId, (facultyLoadMap.get(tId) || 0) + 1)
      if (tId === myIdStr) myTtEntries.push(entry)
    }
  }

  const { evaluated, behindPlans, summary: syllabusSummary } = summarizePlans(lecturePlans, {
    allHolidays,
    workingDays,
  })

  let totalDeptAttPresent = 0
  let totalDeptAttTotal = 0

  const classOverview = classes.map((schoolClass) => {
    const cId = getId(schoolClass._id)
    const cSubjects = subjects.filter((s) => getId(s.class) === cId)
    const cStudents = students.filter((s) => getId(s.class) === cId)
    const cEvaluated = evaluated.filter(({ plan }) => getId(plan.class) === cId)
    const cAtt = classAttMap.get(cId) || { present: 0, total: 0, sessions: 0 }
    totalDeptAttPresent += cAtt.present
    totalDeptAttTotal += cAtt.total

    const avgSyl = cEvaluated.length
      ? Math.round(cEvaluated.reduce((sum, p) => sum + p.metrics.completionPercentage, 0) / cEvaluated.length)
      : 0
    const behindCount = cEvaluated.filter((p) => p.metrics.behindSchedule).length
    const attendancePct = cAtt.total > 0 ? Number(((cAtt.present / cAtt.total) * 100).toFixed(1)) : 0
    const lowCount = lowAttendanceAlerts.filter((a) => a.classId === cId).length
    const expectedMarks = cSubjects.length * cStudents.length
    const enteredMarks = marksKeyByClass.get(cId)?.size || 0
    const marksCoveragePct = expectedMarks > 0
      ? Math.min(100, Math.round((enteredMarks / expectedMarks) * 100))
      : 0

    return {
      _id: cId,
      name: schoolClass.name,
      semester: schoolClass.semester,
      section: schoolClass.section || '',
      label: formatClassLabel(schoolClass),
      shortLabel: schoolClass.section ? `S${schoolClass.semester}·${schoolClass.section}` : `Sem ${schoolClass.semester}`,
      advisorName: schoolClass.advisor?.name || 'Not assigned',
      subjectsCount: cSubjects.length,
      studentsCount: cStudents.length,
      timetableStatus: resolveClassTimetableStatus(ttByClass.get(cId) || []),
      avgSyllabusCompletion: avgSyl,
      behindPlansCount: behindCount,
      hasSyllabusPlans: cEvaluated.length > 0,
      attendancePercentage: attendancePct,
      hasAttendanceData: cAtt.total > 0,
      attendanceSessions: cAtt.sessions,
      lowAttendanceCount: lowCount,
      marksCoveragePercentage: marksCoveragePct,
    }
  })

  const facultyWorkload = faculty.map((member) => {
    const fId = getId(member._id)
    const taughtSubjects = subjects.filter((s) => getId(s.teacher) === fId)
    const activeLeaves = leaves.filter((l) => getId(l.teacher) === fId)
    const onLeaveToday = activeLeaves.some(
      (l) => l.status === 'approved' && l.startDate <= todayInfo.todayIso && l.endDate >= todayInfo.todayIso,
    )
    const weeklyAssigned = facultyLoadMap.get(fId) || 0
    const maxWeekly = Number(member.maxLecturesPerWeek || 20)

    return {
      _id: fId,
      name: member.name,
      role: member.role,
      subjectsCount: taughtSubjects.length,
      weeklyAssigned,
      maxLecturesPerWeek: maxWeekly,
      utilizationPercentage: maxWeekly > 0 ? Math.min(100, Math.round((weeklyAssigned / maxWeekly) * 100)) : 0,
      onLeaveToday,
      pendingLeaveCount: activeLeaves.filter((l) => l.status === 'pending').length,
    }
  })

  const mySubjects = subjects
    .filter((s) => getId(s.teacher) === myIdStr)
    .map((sub) => {
      const matched = evaluated.find(({ plan }) => getId(plan.subject) === getId(sub._id))
      return {
        _id: getId(sub._id),
        name: sub.name,
        code: sub.code,
        isLab: Boolean(sub.isLab),
        type: sub.type || 'Theory',
        classId: getId(sub.class),
        classLabel: formatClassLabel(sub.class),
        completionPercentage: matched?.metrics.completionPercentage ?? 0,
        behindSchedule: matched?.metrics.behindSchedule ?? false,
      }
    })

  const publishedClassesCount = classOverview.filter((c) => c.timetableStatus === 'published').length

  return {
    role: 'hod',
    academicYear,
    activeTerm,
    activeSemesters,
    today: todayInfo,
    attendanceThreshold,
    department: department
      ? { _id: getId(department._id), name: department.name, code: department.code, hodName: department.hod?.name || req.user.name }
      : { _id: hodDeptId, name: 'Department', code: '', hodName: req.user.name },
    stats: {
      classesCount: classes.length,
      subjectsCount: subjects.length,
      facultyCount: faculty.length,
      studentsCount: students.length,
      hostelResidentsCount: students.filter((s) => s.studentServices?.hostel).length,
      transportCount: students.filter((s) => s.studentServices?.usesTransport).length,
      onLeaveTodayCount: facultyWorkload.filter((f) => f.onLeaveToday).length,
      pendingLeavesCount: leaves.filter((l) => l.status === 'pending').length,
      publishedClassesCount,
      avgAttendancePercentage: totalDeptAttTotal > 0
        ? Number(((totalDeptAttPresent / totalDeptAttTotal) * 100).toFixed(1))
        : 0,
      lowAttendanceStudentsCount: lowAttendanceAlerts.length,
    },
    syllabusSummary,
    classOverview,
    facultyWorkload,
    lowAttendanceAlerts: lowAttendanceAlerts.slice(0, 8),
    behindSyllabusPlans: behindPlans.slice(0, 6),
    deptLeaves: leaves.slice(0, 6).map((l) => ({
      _id: getId(l._id),
      teacherName: l.teacher?.name || 'Faculty',
      status: l.status,
      startDate: l.startDate,
      endDate: l.endDate,
      reason: l.reason,
      substituteName: l.substituteTeacher?.name || '',
    })),
    myTeaching: {
      subjectsCount: mySubjects.length,
      subjects: mySubjects,
      todaySchedule: formatTodayScheduleEntries(myTtEntries, {
        weekday: todayInfo.weekday,
        todayAttendanceSet,
      }),
    },
    upcomingEvents: shared.upcomingEvents,
    recentAnnouncements: shared.recentAnnouncements,
  }
}

async function buildTeacherOverview(req, shared) {
  const { todayInfo, activeTerm, activeSemesters, attendanceThreshold, academicYear, workingDays, allHolidays } = shared
  const teacherId = req.user._id
  const teacherIdStr = getId(teacherId)

  const [rawTaughtSubjects, advisedClasses, selfUser] = await Promise.all([
    Subject.find({ teacher: teacherId })
      .populate('department', 'name code')
      .populate('class', '_id name semester section academicYear advisor')
      .sort({ name: 1 })
      .lean(),
    Class.find({ advisor: teacherId, semester: { $in: activeSemesters } }).select('_id semester').lean(),
    User.findById(teacherId)
      .select('maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods department')
      .populate('department', 'name code')
      .lean(),
  ])

  const activeAdvised = advisedClasses.filter(
    (c) => !c.semester || activeSemesters.includes(Number(c.semester)),
  )
  const advisedClassIdSet = new Set(activeAdvised.map((c) => getId(c._id)))
  const taughtSubjects = rawTaughtSubjects.filter(
    (s) => !s.class?.semester || activeSemesters.includes(Number(s.class.semester)),
  )
  const assignedClassIds = [
    ...new Set([
      ...activeAdvised.map((c) => getId(c._id)),
      ...taughtSubjects.map((s) => getId(s.class)).filter(Boolean),
    ]),
  ]
  const taughtSubjectIds = taughtSubjects.map((s) => s._id)

  const [rawClasses, students, lecturePlans, rawTimetableEntries, attendanceLogs, marksDocs, myLeaves] = await Promise.all([
    assignedClassIds.length
      ? Class.find({ _id: { $in: assignedClassIds }, semester: { $in: activeSemesters } })
          .populate('department', 'name code')
          .populate('advisor', 'name email')
          .sort({ semester: 1, name: 1, section: 1 })
          .lean()
      : Promise.resolve([]),
    assignedClassIds.length
      ? User.find({ class: { $in: assignedClassIds }, role: 'student', isActive: true })
          .select('name rollNo email class')
          .sort({ name: 1 })
          .lean()
      : Promise.resolve([]),
    taughtSubjectIds.length
      ? SubjectLecturePlan.find({ subject: { $in: taughtSubjectIds }, semester: { $in: activeSemesters } })
          .populate('department', 'name code')
          .populate('class', 'name semester section')
          .populate('subject', 'name code type isLab')
          .lean()
      : Promise.resolve([]),
    Timetable.find({ teacherId, status: { $in: ['draft', 'published'] } })
      .populate('classId', 'name semester section')
      .populate('subjectId', 'name code isLab type')
      .populate('roomId', 'name type')
      .sort({ day: 1, period: 1 })
      .lean(),
    taughtSubjectIds.length
      ? Attendance.find({ subject: { $in: taughtSubjectIds } })
          .select('class subject date lectureNo records')
          .sort({ date: -1, createdAt: -1 })
          .lean()
      : Promise.resolve([]),
    taughtSubjectIds.length
      ? Marks.find({ subject: { $in: taughtSubjectIds } })
          .select('class subject student')
          .lean()
      : Promise.resolve([]),
    TeacherLeave.find({ teacher: teacherId, endDate: { $gte: todayInfo.todayIso } })
      .populate('substituteTeacher', 'name')
      .sort({ startDate: 1 })
      .lean(),
  ])

  const classes = rawClasses.filter((cls) => activeSemesters.includes(Number(cls.semester)))
  const timetableEntries = rawTimetableEntries.filter(
    (entry) => !entry.classId?.semester || activeSemesters.includes(Number(entry.classId.semester)),
  )

  const todayAttendanceSet = new Set()
  const attBySubject = new Map()
  const attByStudent = new Map()

  for (const log of attendanceLogs) {
    const classIdStr = getId(log.class)
    const subjectIdStr = getId(log.subject)
    const logDateIso = log.date ? new Date(log.date).toISOString().slice(0, 10) : ''
    if (logDateIso === todayInfo.todayIso && subjectIdStr) {
      todayAttendanceSet.add(`${classIdStr}:${subjectIdStr}`)
    }

    if (!attBySubject.has(subjectIdStr)) attBySubject.set(subjectIdStr, { sessions: 0, present: 0, total: 0 })
    const subStats = attBySubject.get(subjectIdStr)
    subStats.sessions += 1

    for (const rec of log.records || []) {
      const stuId = getId(rec.student)
      if (!stuId) continue
      if (!attByStudent.has(stuId)) attByStudent.set(stuId, { present: 0, total: 0, classId: classIdStr })
      const stuStats = attByStudent.get(stuId)
      stuStats.total += 1
      subStats.total += 1
      if (rec.status === 'present') {
        stuStats.present += 1
        subStats.present += 1
      }
    }
  }

  const studentLookup = new Map(students.map((st) => [getId(st._id), st]))
  const classLookup = new Map(classes.map((c) => [getId(c._id), c]))
  const subjectLookup = new Map(taughtSubjects.map((s) => [getId(s._id), s]))

  const lowAttendanceStudents = []
  for (const [stuId, stat] of attByStudent.entries()) {
    if (stat.total === 0) continue
    const pct = Number(((stat.present / stat.total) * 100).toFixed(1))
    if (pct < attendanceThreshold) {
      const stu = studentLookup.get(stuId)
      const cls = classLookup.get(stat.classId)
      if (stu) {
        lowAttendanceStudents.push({
          _id: stuId,
          name: stu.name,
          rollNo: stu.rollNo || '—',
          classId: stat.classId,
          classLabel: formatClassLabel(cls),
          attended: stat.present,
          total: stat.total,
          percentage: pct,
        })
      }
    }
  }
  lowAttendanceStudents.sort((a, b) => a.percentage - b.percentage)

  const marksStudentsBySubject = new Map()
  for (const mark of marksDocs) {
    const subIdStr = getId(mark.subject)
    if (!marksStudentsBySubject.has(subIdStr)) marksStudentsBySubject.set(subIdStr, new Set())
    marksStudentsBySubject.get(subIdStr).add(getId(mark.student))
  }

  const { evaluated, summary: syllabusSummary } = summarizePlans(lecturePlans, {
    allHolidays,
    workingDays,
  })
  const evaluatedBySubject = new Map(evaluated.map((item) => [getId(item.plan.subject), item]))

  let totalMarksExpected = 0
  let totalMarksEntered = 0
  const subjectProgress = taughtSubjects.map((subject) => {
    const subId = getId(subject._id)
    const classIdStr = getId(subject.class)
    const classStudentsCount = students.filter((s) => getId(s.class) === classIdStr).length
    const marksEnteredCount = Math.min(classStudentsCount, marksStudentsBySubject.get(subId)?.size || 0)
    totalMarksExpected += classStudentsCount
    totalMarksEntered += marksEnteredCount

    const evalPlan = evaluatedBySubject.get(subId)
    const subAtt = attBySubject.get(subId) || { sessions: 0, present: 0, total: 0 }

    return {
      _id: subId,
      name: subject.name,
      code: subject.code,
      isLab: Boolean(subject.isLab),
      type: subject.type || 'Theory',
      classId: classIdStr,
      classLabel: formatClassLabel(subject.class),
      studentsCount: classStudentsCount,
      marksEnteredCount,
      marksCoveragePercentage: classStudentsCount > 0 ? Math.round((marksEnteredCount / classStudentsCount) * 100) : 0,
      sessionsRecorded: subAtt.sessions,
      attendancePercentage: subAtt.total > 0 ? Number(((subAtt.present / subAtt.total) * 100).toFixed(1)) : null,
      hasPlan: Boolean(evalPlan),
      completionPercentage: evalPlan?.metrics.completionPercentage ?? 0,
      completedLectures: evalPlan?.metrics.completedLectures ?? 0,
      minimumLectures: evalPlan?.plan.minimumLectures ?? 0,
      behindSchedule: evalPlan?.metrics.behindSchedule ?? false,
      shortfallLectures: evalPlan?.metrics.shortfallLectures ?? 0,
    }
  })

  const todaySchedule = formatTodayScheduleEntries(timetableEntries, {
    weekday: todayInfo.weekday,
    todayAttendanceSet,
  })

  const weeklyDistribution = workingDays.map((day) => {
    const daySlots = timetableEntries.filter((e) => e.day === day)
    const labs = daySlots.filter((e) => e.isLabBlock || e.subjectId?.isLab).length
    return {
      day,
      shortDay: day.slice(0, 3),
      lectures: daySlots.length,
      theory: daySlots.length - labs,
      labs,
    }
  })

  const classOverview = classes.map((schoolClass) => {
    const cId = getId(schoolClass._id)
    const cStudents = students.filter((s) => getId(s.class) === cId)
    const cSubjects = subjectProgress.filter((s) => s.classId === cId)
    return {
      _id: cId,
      name: schoolClass.name,
      semester: schoolClass.semester,
      section: schoolClass.section || '',
      label: formatClassLabel(schoolClass),
      departmentName: schoolClass.department?.name || '',
      departmentCode: schoolClass.department?.code || '',
      studentsCount: cStudents.length,
      isAdvisor: advisedClassIdSet.has(cId) || getId(schoolClass.advisor) === teacherIdStr,
      subjects: cSubjects,
    }
  })

  const recentAttendanceSessions = attendanceLogs.slice(0, 5).map((log) => {
    const total = (log.records || []).length
    const present = (log.records || []).filter((r) => r.status === 'present').length
    const cls = classLookup.get(getId(log.class))
    const sub = subjectLookup.get(getId(log.subject))
    return {
      _id: getId(log._id),
      date: log.date ? new Date(log.date).toISOString().slice(0, 10) : '',
      lectureNo: log.lectureNo,
      classLabel: formatClassLabel(cls),
      subjectName: sub?.name || 'Subject',
      subjectCode: sub?.code || '',
      presentCount: present,
      totalCount: total,
      percentage: total > 0 ? Math.round((present / total) * 100) : 0,
    }
  })

  const maxWeekly = Number(selfUser?.maxLecturesPerWeek || 20)
  const pendingAttendanceTodayCount = todaySchedule.filter((s) => !s.isLibrary && !s.attendanceMarkedToday).length

  return {
    role: 'teacher',
    academicYear,
    activeTerm,
    activeSemesters,
    today: todayInfo,
    attendanceThreshold,
    department: selfUser?.department
      ? { _id: getId(selfUser.department), name: selfUser.department.name, code: selfUser.department.code }
      : null,
    stats: {
      classesCount: classes.length,
      subjectsCount: taughtSubjects.length,
      studentsCount: students.length,
      advisedClassesCount: advisedClassIdSet.size,
      todayLecturesCount: todaySchedule.length,
      pendingAttendanceTodayCount,
      weeklyPeriodsCount: timetableEntries.length,
      maxLecturesPerWeek: maxWeekly,
      marksCoveragePercentage: totalMarksExpected > 0
        ? Math.round((totalMarksEntered / totalMarksExpected) * 100)
        : 0,
      lowAttendanceStudentsCount: lowAttendanceStudents.length,
    },
    syllabusSummary,
    todaySchedule,
    weeklyDistribution,
    subjectProgress,
    classOverview,
    lowAttendanceStudents: lowAttendanceStudents.slice(0, 8),
    recentAttendanceSessions,
    myLeaves: myLeaves.slice(0, 4).map((l) => ({
      _id: getId(l._id),
      status: l.status,
      startDate: l.startDate,
      endDate: l.endDate,
      reason: l.reason,
      substituteName: l.substituteTeacher?.name || '',
      affectedSlotsCount: l.affectedSlotsCount || 0,
    })),
    upcomingEvents: shared.upcomingEvents,
    recentAnnouncements: shared.recentAnnouncements,
  }
}

async function getDashboardOverview(req, res, next) {
  try {
    const shared = await loadSharedContext(req.user)

    if (req.user.role === 'superadmin') {
      const payload = await buildSuperadminOverview(shared)
      return res.json(payload)
    }

    if (req.user.role === 'hod') {
      const payload = await buildHodOverview(req, shared)
      return res.json(payload)
    }

    if (req.user.role === 'teacher') {
      const payload = await buildTeacherOverview(req, shared)
      return res.json(payload)
    }

    return res.status(403).json({ message: 'Dashboard overview is unavailable for this role.' })
  } catch (error) {
    if (error?.statusCode) {
      return res.status(error.statusCode).json({ message: error.message })
    }
    return next(error)
  }
}

module.exports = {
  buildHodOverview,
  buildSuperadminOverview,
  buildTeacherOverview,
  getDashboardOverview,
  getIstTodayInfo,
}
