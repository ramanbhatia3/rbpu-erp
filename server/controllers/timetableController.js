const mongoose = require('mongoose')
const Class = require('../models/Class')
const Department = require('../models/Department')
const Subject = require('../models/Subject')
const Room = require('../models/Room')
const Timetable = require('../models/Timetable')
const TimetableConfiguration = require('../models/TimetableConfiguration')
const TimetableVersion = require('../models/TimetableVersion')
const User = require('../models/User')
const { getActiveTermSemesters, getCurrentAcademicYear } = require('../utils/academicYear')
const {
  createNotificationsForUsers,
  getActiveStudentIdsForClass,
  getActiveSuperadminIds,
} = require('../utils/notifications')
const { emitTimetableUpdate, emitToRole } = require('../socket')
const { FACULTY_ROLES, getDeptId, isHodRole } = require('../utils/roles')
const {
  buildDayTimeline,
  buildPeriodSlots,
  diffTimetableVersions,
  generateSchedulesForClasses,
  isRoomAuthorizedForDepartment,
  timeToMinutes,
  validateManualSlotChange,
  validateScheduleEntries,
} = require('../utils/timetableScheduler')

function getId(value) {
  return String(value?._id || value || '')
}

async function createTimetableVersionSnapshot({
  classId,
  academicSession,
  action,
  status,
  note = '',
  createdBy = null,
}) {
  const activeEntries = await Timetable.find({
    classId,
    status: { $in: ['draft', 'published'] },
  })
    .populate('subjectId', 'name code')
    .populate('teacherId', 'name')
    .populate('roomId', 'name type')
    .sort({ day: 1, period: 1 })
    .lean()

  if (activeEntries.length === 0) return null

  const latest = await TimetableVersion.findOne({ classId })
    .sort({ versionNumber: -1 })
    .select('versionNumber')
    .lean()

  const versionNumber = (latest?.versionNumber || 0) + 1
  const snapshotEntries = activeEntries.map((item) => ({
    day: item.day,
    period: item.period,
    startTime: item.startTime,
    endTime: item.endTime,
    entryType: item.entryType || (item.isLabBlock ? 'lab' : 'lecture'),
    label: item.label || '',
    subjectId: item.subjectId ? (item.subjectId._id || item.subjectId) : null,
    subjectName: item.entryType === 'library' ? (item.label || 'LIBRARY') : (item.subjectId?.name || ''),
    subjectCode: item.entryType === 'library' ? 'LIB' : (item.subjectId?.code || ''),
    teacherId: item.teacherId ? (item.teacherId._id || item.teacherId) : null,
    teacherName: item.teacherId?.name || '',
    roomId: item.roomId ? (item.roomId._id || item.roomId) : null,
    roomName: item.roomId?.name || '',
    roomType: item.roomId?.type || '',
    isLabBlock: Boolean(item.isLabBlock),
    blockId: item.blockId || '',
  }))

  const derivedStatus = status || getTimetableSummaryStatus(activeEntries)
  const snapshotStatus = derivedStatus === 'none' ? 'draft' : derivedStatus

  return TimetableVersion.create({
    classId,
    academicSession: academicSession || activeEntries[0].academicSession || getCurrentAcademicYear(),
    versionNumber,
    action,
    status: snapshotStatus,
    note: String(note || '').slice(0, 250),
    createdBy,
    entries: snapshotEntries,
  })
}

async function getDefaultConfiguration() {
  const config = await TimetableConfiguration.findOneAndUpdate(
    { key: 'university' },
    { $setOnInsert: { key: 'university' } },
    { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true },
  )

  if (!config.configVersion || config.configVersion < 2) {
    config.startTime = '09:00'
    config.endTime = '16:30'
    config.lectureDuration = 50
    config.slotGapMinutes = 1
    config.numberOfPeriods = 8
    config.minDailyPeriodsPerClass = 4
    config.maxDailyPeriodsPerClass = 9
    config.breaks = [{ name: 'Break', startTime: '12:21', endTime: '13:10' }]
    config.lunch = { startTime: '', endTime: '' }
    config.autoFillLibraryGaps = true
    config.configVersion = 3
    await config.save()
  } else if (config.configVersion < 3) {
    if (config.autoFillLibraryGaps === undefined) {
      config.autoFillLibraryGaps = true
    }
    config.configVersion = 3
    await config.save()
  }

  return config
}

function getTimetableSummaryStatus(entries) {
  if (!entries || entries.length === 0) return 'none'
  if (entries.some((entry) => entry.requiresRevalidation)) return 'requires_revalidation'
  if (entries.some((entry) => entry.status === 'published')) return 'published'
  return 'draft'
}

async function getConfiguration(req, res, next) {
  try {
    const configuration = await getDefaultConfiguration()
    const [previewSlots, dayTimeline, affectedTimetablesCount] = [
      buildPeriodSlots(configuration),
      buildDayTimeline(configuration),
      await Timetable.distinct('classId', { status: { $in: ['draft', 'published'] } }),
    ]

    return res.json({
      configuration,
      previewSlots,
      dayTimeline,
      affectedTimetablesCount: affectedTimetablesCount.length,
    })
  } catch (error) {
    return next(error)
  }
}

async function updateConfiguration(req, res, next) {
  try {
    await getDefaultConfiguration()
    const startTime = req.body.startTime
    const endTime = req.body.endTime
    if (startTime && endTime && timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      return res.status(400).json({ message: 'End time must be after start time.' })
    }

    const minClass = req.body.minDailyPeriodsPerClass !== undefined
      ? Number(req.body.minDailyPeriodsPerClass)
      : undefined
    const maxClass = req.body.maxDailyPeriodsPerClass !== undefined
      ? Number(req.body.maxDailyPeriodsPerClass)
      : undefined
    if (minClass !== undefined && maxClass !== undefined && maxClass < minClass) {
      return res.status(400).json({
        message: 'Maximum daily lectures per class must be greater than or equal to minimum daily lectures.',
      })
    }

    const payload = {
      key: 'university',
      startTime: startTime || undefined,
      endTime: endTime || undefined,
      lectureDuration: req.body.lectureDuration !== undefined ? Number(req.body.lectureDuration) : undefined,
      slotGapMinutes: req.body.slotGapMinutes !== undefined ? Number(req.body.slotGapMinutes) : undefined,
      workingDays: Array.isArray(req.body.workingDays) ? req.body.workingDays : undefined,
      breaks: Array.isArray(req.body.breaks) ? req.body.breaks : undefined,
      lunch: req.body.lunch !== undefined ? req.body.lunch : undefined,
      numberOfPeriods: req.body.numberOfPeriods !== undefined ? Number(req.body.numberOfPeriods) : undefined,
      minDailyPeriodsPerClass: minClass,
      maxDailyPeriodsPerClass: maxClass,
      maxDailyPeriodsPerTeacher:
        req.body.maxDailyPeriodsPerTeacher !== undefined
          ? Number(req.body.maxDailyPeriodsPerTeacher)
          : undefined,
      autoFillLibraryGaps:
        req.body.autoFillLibraryGaps !== undefined
          ? Boolean(req.body.autoFillLibraryGaps)
          : undefined,
      customRules: req.body.customRules !== undefined ? String(req.body.customRules).trim() : undefined,
      configVersion: 3,
    }

    Object.keys(payload).forEach((key) => {
      if (payload[key] === undefined) delete payload[key]
    })

    const configuration = await TimetableConfiguration.findOneAndUpdate(
      { key: 'university' },
      { $set: payload },
      { returnDocument: 'after', upsert: true, runValidators: true },
    )

    // Flag existing timetables for revalidation without silently altering published schedules.
    await Timetable.updateMany(
      { status: { $in: ['draft', 'published'] } },
      { $set: { requiresRevalidation: true } },
    )
    const [affectedClasses, affectedTeachers, superadminIds] = await Promise.all([
      Timetable.distinct('classId', { status: { $in: ['draft', 'published'] } }),
      Timetable.distinct('teacherId', { status: { $in: ['draft', 'published'] } }),
      getActiveSuperadminIds(),
    ])

    if (affectedClasses.length > 0) {
      await Promise.all([
        createNotificationsForUsers({
          recipientIds: superadminIds,
          title: 'Timetable settings updated',
          message: `Period timings or working days changed; ${affectedClasses.length} active timetable(s) require revalidation.`,
          category: 'timetable',
          linkPath: '/dashboard/superadmin/timetable',
          metadata: { affectedTimetablesCount: affectedClasses.length },
        }),
        createNotificationsForUsers({
          recipientIds: affectedTeachers,
          title: 'University schedule settings updated',
          message: 'Academic timetable timings were updated. Administrators may revalidate or republish affected schedules.',
          category: 'timetable',
          linkPath: '/dashboard/teacher/timetable',
        }),
      ])
    }

    emitTimetableUpdate({
      action: 'config_updated',
      teacherIds: affectedTeachers,
    })

    return res.json({
      configuration,
      previewSlots: buildPeriodSlots(configuration),
      dayTimeline: buildDayTimeline(configuration),
      affectedTimetablesCount: affectedClasses.length,
    })
  } catch (error) {
    return next(error)
  }
}

async function listRooms(req, res, next) {
  try {
    const hodScoped = isHodRole(req.user.role)
    const teacherScoped = req.user.role === 'teacher'
    const userDeptId = getDeptId(req.user)

    if ((hodScoped || teacherScoped) && !userDeptId) {
      return res.status(403).json({ message: 'Your account is not assigned to a department.' })
    }
    if (
      (hodScoped || teacherScoped) &&
      req.query.department &&
      String(req.query.department) !== userDeptId
    ) {
      return res.status(403).json({
        message: 'You can only view rooms assigned to or shared with your department.',
      })
    }

    const config = await getDefaultConfiguration()
    if (!config.roomsCapacityMigrated) {
      await Room.updateMany({}, { $set: { capacity: 80 } })
      config.roomsCapacityMigrated = true
      await config.save()
    }

    const filter = {}
    if (req.query.includeInactive !== 'true') {
      filter.isAvailable = true
    }

    const effectiveDepartment = hodScoped || teacherScoped
      ? userDeptId
      : req.query.department

    if (effectiveDepartment) {
      if (req.query.includeShared === 'true' || hodScoped || teacherScoped) {
        filter.$or = [
          { department: effectiveDepartment },
          { sharedDepartments: effectiveDepartment },
        ]
      } else {
        filter.department = effectiveDepartment
      }
    }

    const rooms = await Room.find(filter)
      .populate('department', 'name code')
      .populate('sharedDepartments', 'name code')
      .sort({ type: 1, capacity: -1, name: 1 })

    return res.json({ rooms })
  } catch (error) {
    return next(error)
  }
}

async function createRoom(req, res, next) {
  try {
    const {
      name,
      roomNumber,
      building,
      floor,
      capacity,
      type,
      department,
      sharedDepartments,
      isAvailable,
      equipment,
      notes,
    } = req.body

    if (department && !(await Department.exists({ _id: department }))) {
      return res.status(400).json({ message: 'Selected department was not found.' })
    }

    const cleanedEquipment = Array.isArray(equipment)
      ? equipment.map((item) => String(item).trim()).filter(Boolean)
      : typeof equipment === 'string'
        ? equipment.split(',').map((item) => item.trim()).filter(Boolean)
        : []

    const cleanedShared = Array.isArray(sharedDepartments)
      ? [...new Set(sharedDepartments.filter((id) => id && String(id) !== String(department)))]
      : []

    const room = await Room.create({
      name: String(name).trim(),
      roomNumber: roomNumber ? String(roomNumber).trim() : '',
      building: building ? String(building).trim() : '',
      floor: floor !== undefined && floor !== '' ? Number(floor) : undefined,
      capacity: capacity !== undefined && capacity !== '' ? Number(capacity) : 80,
      type: type || 'Classroom',
      department: department || undefined,
      sharedDepartments: cleanedShared,
      isAvailable: isAvailable !== undefined ? Boolean(isAvailable) : true,
      equipment: cleanedEquipment,
      notes: notes ? String(notes).trim() : '',
    })

    await room.populate([
      { path: 'department', select: 'name code' },
      { path: 'sharedDepartments', select: 'name code' },
    ])

    emitToRole('superadmin', 'room:updated', { action: 'created', roomId: getId(room._id) })

    return res.status(201).json({ room })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'A room with this name already exists.' })
    }
    return next(error)
  }
}

async function updateRoom(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Room ID is invalid.' })
    }

    const existingRoom = await Room.findById(req.params.id)
    if (!existingRoom) {
      return res.status(404).json({ message: 'Room not found.' })
    }

    const updates = {}
    if (req.body.name !== undefined) updates.name = String(req.body.name).trim()
    if (req.body.roomNumber !== undefined) updates.roomNumber = String(req.body.roomNumber).trim()
    if (req.body.building !== undefined) updates.building = String(req.body.building).trim()
    if (req.body.floor !== undefined) {
      updates.floor = req.body.floor === '' || req.body.floor === null ? undefined : Number(req.body.floor)
    }
    if (req.body.capacity !== undefined) updates.capacity = Number(req.body.capacity)
    if (req.body.type !== undefined) updates.type = req.body.type
    if (req.body.isAvailable !== undefined) updates.isAvailable = Boolean(req.body.isAvailable)
    if (req.body.notes !== undefined) updates.notes = String(req.body.notes).trim()
    if (req.body.department !== undefined) {
      if (req.body.department && !(await Department.exists({ _id: req.body.department }))) {
        return res.status(400).json({ message: 'Selected department was not found.' })
      }
      updates.department = req.body.department || null
    }
    if (req.body.sharedDepartments !== undefined) {
      const targetDept = updates.department !== undefined ? updates.department : existingRoom.department
      updates.sharedDepartments = Array.isArray(req.body.sharedDepartments)
        ? [...new Set(req.body.sharedDepartments.filter((id) => id && String(id) !== String(targetDept)))]
        : []
    }
    if (req.body.equipment !== undefined) {
      updates.equipment = Array.isArray(req.body.equipment)
        ? req.body.equipment.map((item) => String(item).trim()).filter(Boolean)
        : typeof req.body.equipment === 'string'
          ? req.body.equipment.split(',').map((item) => item.trim()).filter(Boolean)
          : []
    }

    const room = await Room.findByIdAndUpdate(
      req.params.id,
      updates,
      { returnDocument: 'after', runValidators: true },
    ).populate([
      { path: 'department', select: 'name code' },
      { path: 'sharedDepartments', select: 'name code' },
    ])

    const affectsScheduling =
      updates.isAvailable === false ||
      (updates.capacity !== undefined && updates.capacity !== existingRoom.capacity) ||
      (updates.type !== undefined && updates.type !== existingRoom.type) ||
      updates.department !== undefined ||
      updates.sharedDepartments !== undefined

    if (affectsScheduling) {
      await Timetable.updateMany(
        { roomId: room._id, status: { $in: ['draft', 'published'] } },
        { $set: { requiresRevalidation: true } },
      )
      const [affectedTeachers, superadminIds] = await Promise.all([
        Timetable.distinct('teacherId', { roomId: room._id, status: { $in: ['draft', 'published'] } }),
        getActiveSuperadminIds(),
      ])
      if (affectedTeachers.length > 0 || updates.isAvailable === false) {
        await createNotificationsForUsers({
          recipientIds: [...affectedTeachers, ...superadminIds],
          title: 'Room availability updated',
          message: `${room.name} details or availability changed; affected class schedules require revalidation.`,
          category: 'room',
          linkPath: '/dashboard/superadmin/timetable',
          metadata: { roomId: room._id },
        })
      }
    }

    emitToRole('superadmin', 'room:updated', { action: 'updated', roomId: getId(room._id) })
    if (affectsScheduling) {
      emitTimetableUpdate({ action: 'room_updated' })
    }

    return res.json({ room })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'A room with this name already exists.' })
    }
    return next(error)
  }
}

async function deleteRoom(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Room ID is invalid.' })
    }

    const inUse = await Timetable.exists({
      roomId: req.params.id,
      status: { $in: ['draft', 'published'] },
    })
    if (inUse) {
      return res.status(409).json({
        message: 'This room is assigned in an active timetable. Mark it unavailable or regenerate affected timetables before deleting.',
      })
    }

    const deleted = await Room.findByIdAndDelete(req.params.id)
    if (!deleted) {
      return res.status(404).json({ message: 'Room not found.' })
    }

    emitToRole('superadmin', 'room:updated', { action: 'deleted', roomId: getId(deleted._id) })

    return res.status(204).send()
  } catch (error) {
    return next(error)
  }
}

async function getClassTimetableData(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.classId)) {
      return res.status(400).json({ message: 'Class ID is invalid.' })
    }

    const timetableFilter = { classId: req.params.classId }
    if (req.user.role === 'student') {
      timetableFilter.status = 'published'
    } else {
      timetableFilter.status = { $in: ['draft', 'published'] }
    }

    const [classRecord, subjects, rooms, existingTimetable, configuration, enrolledStudents] =
      await Promise.all([
        Class.findById(req.params.classId)
          .populate('department', 'name code')
          .populate('advisor', 'name email role'),
        Subject.find({ class: req.params.classId })
          .populate('teacher', 'name email department')
          .populate('department', 'name code')
          .sort({ name: 1 }),
        req.user.role === 'student'
          ? Promise.resolve([])
          : Room.find({ isAvailable: true })
              .populate('department', 'name code')
              .sort({ type: 1, capacity: -1, name: 1 }),
        Timetable.find(timetableFilter)
          .populate('subjectId', 'name code type isLab')
          .populate('teacherId', 'name email')
          .populate('roomId', 'name type capacity')
          .sort({ day: 1, period: 1 }),
        getDefaultConfiguration(),
        User.countDocuments({ class: req.params.classId, role: 'student', isActive: true }),
      ])

    if (!classRecord) {
      return res.status(404).json({ message: 'Class not found.' })
    }

    if (isHodRole(req.user.role)) {
      if (getId(classRecord.department) !== getDeptId(req.user)) {
        return res.status(403).json({ message: 'You can only access class timetables in your department.' })
      }
    } else if (req.user.role === 'teacher') {
      const hasAccess =
        String(classRecord.advisor) === String(req.user._id) ||
        await Subject.exists({ class: classRecord._id, teacher: req.user._id })
      if (!hasAccess) {
        return res.status(403).json({ message: 'You do not have access to this class timetable.' })
      }
    } else if (
      req.user.role === 'student' &&
      String(classRecord._id) !== String(req.user.class)
    ) {
      return res.status(403).json({ message: 'You do not have access to this class timetable.' })
    }

    const departmentId = getId(classRecord.department)
    const eligibleDeptRooms = rooms.filter((room) =>
      isRoomAuthorizedForDepartment(room, departmentId),
    )

    const data = {
      class: classRecord,
      subjects: subjects.map((subject) => ({
        ...subject.toObject(),
        teacher: subject.teacher
          ? { _id: subject.teacher._id, name: subject.teacher.name, email: subject.teacher.email }
          : null,
      })),
      rooms: eligibleDeptRooms,
      allAvailableRooms: rooms,
      existingTimetable,
      configuration,
      dayTimeline: buildDayTimeline(configuration),
      enrolledStudents,
      timetableStatus: getTimetableSummaryStatus(existingTimetable),
      requiresRevalidation: existingTimetable.some((item) => item.requiresRevalidation),
      summary: {
        subjects: subjects.length,
        rooms: eligibleDeptRooms.length,
        timetableEntries: existingTimetable.length,
        enrolledStudents,
      },
    }

    return res.json(data)
  } catch (error) {
    return next(error)
  }
}

async function resolveTargetClasses({ classId, classIds, departmentId }) {
  if (Array.isArray(classIds) && classIds.length > 0) {
    return Class.find({ _id: { $in: classIds } }).sort({ semester: 1, name: 1, section: 1 })
  }
  if (departmentId) {
    return Class.find({
      department: departmentId,
      semester: { $in: getActiveTermSemesters() },
    }).sort({ semester: 1, name: 1, section: 1 })
  }
  if (classId) {
    const single = await Class.findById(classId)
    return single ? [single] : []
  }
  return []
}

async function buildSchedulingContext(targetClasses) {
  const targetClassIds = targetClasses.map((item) => item._id)
  const [subjects, rooms, existingOtherEntries, studentCounts, teachers] = await Promise.all([
    Subject.find({ class: { $in: targetClassIds } })
      .populate('teacher', 'name email availability preferredSlots maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
      .sort({ name: 1 }),
    Room.find({}).sort({ capacity: 1, name: 1 }),
    Timetable.find({
      classId: { $nin: targetClassIds },
      status: { $in: ['draft', 'published'] },
    }).lean(),
    User.aggregate([
      { $match: { class: { $in: targetClassIds }, role: 'student', isActive: true } },
      { $group: { _id: '$class', count: { $sum: 1 } } },
    ]),
    User.find({ role: { $in: FACULTY_ROLES }, isActive: true })
      .select('name email availability preferredSlots maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods'),
  ])

  const subjectsByClass = new Map()
  for (const subject of subjects) {
    const cId = getId(subject.class)
    if (!subjectsByClass.has(cId)) subjectsByClass.set(cId, [])
    subjectsByClass.get(cId).push(subject)
  }

  const enrolledCountsByClass = new Map()
  for (const row of studentCounts) {
    enrolledCountsByClass.set(String(row._id), row.count)
  }

  const teachersById = new Map()
  for (const teacher of teachers) {
    teachersById.set(String(teacher._id), teacher)
  }

  return {
    subjectsByClass,
    rooms,
    existingOtherEntries,
    enrolledCountsByClass,
    teachersById,
  }
}

async function validateTimetableData(req, res, next) {
  try {
    const { classId, classIds, departmentId } = req.body
    if (isHodRole(req.user.role)) {
      const hodDeptId = getDeptId(req.user)
      if (!hodDeptId) {
        return res.status(403).json({ message: 'Your HOD account is not assigned to a department.' })
      }
      if (departmentId && String(departmentId) !== hodDeptId) {
        return res.status(403).json({ message: 'You can only validate timetables in your department.' })
      }
    }
    const targetClasses = await resolveTargetClasses({ classId, classIds, departmentId })
    if (targetClasses.length === 0) {
      return res.status(404).json({ message: 'No matching classes found to validate.' })
    }
    if (
      isHodRole(req.user.role) &&
      targetClasses.some((item) => getId(item.department) !== getDeptId(req.user))
    ) {
      return res.status(403).json({ message: 'You can only validate timetables in your department.' })
    }

    const configuration = await getDefaultConfiguration()
    const context = await buildSchedulingContext(targetClasses)
    const result = generateSchedulesForClasses({
      classes: targetClasses,
      ...context,
      existingTimetableEntries: context.existingOtherEntries,
      configuration,
      academicSession: getCurrentAcademicYear(),
    })

    return res.json({
      class: targetClasses[0],
      classCount: targetClasses.length,
      warnings: result.errors,
      notices: result.notices || [],
      suggestions: result.suggestions,
      valid: result.success,
    })
  } catch (error) {
    return next(error)
  }
}

async function generateClassTimetable(req, res, next) {
  try {
    const { classId, classIds, departmentId, academicSession, overwritePublished } = req.body
    const targetClasses = await resolveTargetClasses({ classId, classIds, departmentId })
    if (targetClasses.length === 0) {
      return res.status(404).json({ message: 'No matching classes found for timetable generation.' })
    }

    const targetClassIds = targetClasses.map((item) => item._id)
    const hasPublished = await Timetable.exists({
      classId: { $in: targetClassIds },
      status: 'published',
    })

    if (hasPublished && !overwritePublished) {
      return res.status(409).json({
        message: 'A published timetable already exists for the selected class(es). Approve overwriting to regenerate a new draft.',
        requiresOverwriteConfirmation: true,
      })
    }

    const configuration = await getDefaultConfiguration()
    const context = await buildSchedulingContext(targetClasses)
    const sessionName = academicSession || getCurrentAcademicYear()

    const result = generateSchedulesForClasses({
      classes: targetClasses,
      ...context,
      existingTimetableEntries: context.existingOtherEntries,
      configuration,
      academicSession: sessionName,
    })

    if (!result.success) {
      return res.status(400).json({
        message: result.errors[0] || 'Could not generate a conflict-free timetable.',
        errors: result.errors,
        suggestions: result.suggestions,
      })
    }

    // Preserve a backup snapshot of any existing schedule before regenerating.
    for (const tc of targetClasses) {
      await createTimetableVersionSnapshot({
        classId: tc._id,
        academicSession: sessionName,
        action: 'pre_overwrite',
        note: 'Backed up automatically before regenerating schedule',
        createdBy: req.user?._id || null,
      })
    }

    await Timetable.deleteMany({
      classId: { $in: targetClassIds },
      status: { $in: ['draft', 'published'] },
    })

    const createdEntries = await Timetable.insertMany(result.entries)

    for (const tc of targetClasses) {
      await createTimetableVersionSnapshot({
        classId: tc._id,
        academicSession: sessionName,
        action: 'generated',
        status: 'draft',
        note: `Auto-generated schedule for ${tc.name} Sem ${tc.semester}${tc.section ? `-${tc.section}` : ''}`,
        createdBy: req.user?._id || null,
      })
    }

    const notifiedTeachers = createdEntries.map((item) => getId(item.teacherId))
    await createNotificationsForUsers({
      recipientIds: notifiedTeachers,
      title: 'Draft timetable generated',
      message: `A new draft timetable was generated for ${targetClasses.length} class(es). Review will be visible once published.`,
      category: 'timetable',
      linkPath: '/dashboard/teacher/timetable',
    })

    const populatedIds = createdEntries.map((item) => item._id)
    const populatedSchedule = await Timetable.find({ _id: { $in: populatedIds } })
      .populate('classId', 'name semester section')
      .populate('subjectId', 'name code type isLab')
      .populate('teacherId', 'name email')
      .populate('roomId', 'name type capacity')
      .sort({ day: 1, period: 1 })

    const primarySchedule = classId
      ? populatedSchedule.filter((item) => getId(item.classId) === String(classId))
      : populatedSchedule

    for (const tc of targetClasses) {
      const classTeacherIds = createdEntries
        .filter((item) => getId(item.classId) === getId(tc._id) && item.teacherId)
        .map((item) => getId(item.teacherId))
      emitTimetableUpdate({
        action: 'generated',
        classId: getId(tc._id),
        status: 'draft',
        teacherIds: classTeacherIds,
      })
    }

    return res.status(201).json({
      class: targetClasses[0],
      classesScheduled: targetClasses.length,
      configuration,
      dayTimeline: buildDayTimeline(configuration),
      schedule: primarySchedule,
      allGeneratedEntries: populatedSchedule,
      warnings: [],
      notices: result.notices || [],
      generated: createdEntries.length,
    })
  } catch (error) {
    return next(error)
  }
}

async function updateTimetableEntry(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Timetable entry ID is invalid.' })
    }

    const entry = await Timetable.findById(req.params.id)
    if (!entry) {
      return res.status(404).json({ message: 'Timetable entry not found.' })
    }

    const prevTeacherId = getId(entry.teacherId)
    const targetDay = req.body.day || entry.day
    const targetPeriod = req.body.period !== undefined ? Number(req.body.period) : entry.period
    const targetEntryType = req.body.entryType || (entry.entryType === 'library' && !req.body.subjectId ? 'library' : 'lecture')
    const targetTeacherId = req.body.teacherId || entry.teacherId
    const targetRoomId = req.body.roomId || entry.roomId
    const targetSubjectId = req.body.subjectId || entry.subjectId

    if (targetEntryType === 'library') {
      const [classRecord, configuration, allEntries, rooms] = await Promise.all([
        Class.findById(entry.classId),
        getDefaultConfiguration(),
        Timetable.find({ status: { $in: ['draft', 'published'] } }).lean(),
        Room.find({ isAvailable: true, type: 'Library' }).lean(),
      ])
      if (!classRecord) return res.status(404).json({ message: 'Class not found.' })

      const targetSlot = buildPeriodSlots(configuration).find(
        (slot) => slot.day === targetDay && slot.period === targetPeriod,
      )
      if (!targetSlot) {
        return res.status(409).json({
          message: `Lecture ${targetPeriod} on ${targetDay} does not fit configured timetable hours.`,
        })
      }

      const classConflict = allEntries.some(
        (other) =>
          getId(other) !== getId(entry) &&
          getId(other.classId) === getId(classRecord) &&
          other.day === targetDay &&
          Number(other.period) === targetPeriod,
      )
      if (classConflict) {
        return res.status(409).json({
          message: `This class already has an entry scheduled on ${targetDay} Lecture ${targetPeriod}.`,
        })
      }

      const deptId = getId(classRecord.department)
      const matchedLibRoom =
        (targetRoomId && rooms.find((r) => getId(r) === getId(targetRoomId))) ||
        rooms.find((r) => getId(r.department) === deptId) ||
        rooms[0] ||
        null

      entry.day = targetDay
      entry.period = targetPeriod
      entry.startTime = targetSlot.startTime
      entry.endTime = targetSlot.endTime
      entry.entryType = 'library'
      entry.label = 'LIBRARY'
      entry.subjectId = null
      entry.teacherId = null
      entry.roomId = matchedLibRoom?._id || null
      entry.isLabBlock = false
      entry.blockId = ''
      entry.requiresRevalidation = false
      await entry.save()

      await entry.populate([
        { path: 'subjectId', select: 'name code type isLab' },
        { path: 'teacherId', select: 'name email' },
        { path: 'roomId', select: 'name type capacity' },
      ])

      emitTimetableUpdate({
        action: 'manual_edit',
        classId: entry.classId,
        status: entry.status,
        teacherIds: [prevTeacherId],
      })

      return res.json({ entry })
    }

    const [classRecord, targetRoom, targetSubject, targetTeacher, configuration, allEntries, enrolledCount] =
      await Promise.all([
        Class.findById(entry.classId),
        targetRoomId ? Room.findById(targetRoomId) : Promise.resolve(null),
        targetSubjectId ? Subject.findById(targetSubjectId) : Promise.resolve(null),
        targetTeacherId
          ? User.findById(targetTeacherId).select('name email availability preferredSlots maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
          : Promise.resolve(null),
        getDefaultConfiguration(),
        Timetable.find({ status: { $in: ['draft', 'published'] } }).lean(),
        User.countDocuments({ class: entry.classId, role: 'student', isActive: true }),
      ])

    if (!classRecord) return res.status(404).json({ message: 'Class not found.' })
    if (!targetSubject || getId(targetSubject.class) !== getId(classRecord)) {
      return res.status(400).json({ message: 'Subject must belong to this class.' })
    }

    const validation = validateManualSlotChange({
      entry,
      targetDay,
      targetPeriod,
      targetTeacherId,
      targetTeacher,
      targetRoom,
      targetSubject,
      classRecord,
      enrolledCount,
      allEntries,
      configuration,
    })

    if (!validation.valid) {
      return res.status(409).json({
        message: validation.errors[0],
        errors: validation.errors,
      })
    }

    entry.day = targetDay
    entry.period = targetPeriod
    entry.startTime = validation.slot.startTime
    entry.endTime = validation.slot.endTime
    entry.entryType = targetSubject.isLab || targetSubject.type === 'Lab' ? 'lab' : 'lecture'
    entry.label = ''
    entry.teacherId = targetTeacherId
    entry.roomId = targetRoomId
    entry.subjectId = targetSubjectId
    entry.requiresRevalidation = false
    await entry.save()

    await entry.populate([
      { path: 'subjectId', select: 'name code type isLab' },
      { path: 'teacherId', select: 'name email' },
      { path: 'roomId', select: 'name type capacity' },
    ])

    await createTimetableVersionSnapshot({
      classId: entry.classId,
      academicSession: entry.academicSession,
      action: 'manual_edit',
      status: entry.status,
      note: `Moved ${targetSubject.name} to ${targetDay} P${targetPeriod} (${targetRoom?.name || 'Room'})`,
      createdBy: req.user?._id || null,
    })

    const teacherTargets = [prevTeacherId, getId(targetTeacherId)]
    await createNotificationsForUsers({
      recipientIds: teacherTargets,
      title: 'Timetable slot updated',
      message: `${targetSubject.name} for ${classRecord.name} Sem ${classRecord.semester}${classRecord.section ? `-${classRecord.section}` : ''} is now on ${targetDay} Period ${targetPeriod} in ${targetRoom?.name || 'assigned room'}.`,
      category: 'timetable',
      linkPath: '/dashboard/teacher/timetable',
    })

    if (entry.status === 'published') {
      const studentIds = await getActiveStudentIdsForClass(entry.classId)
      await createNotificationsForUsers({
        recipientIds: studentIds,
        title: 'Class timetable updated',
        message: `${targetSubject.name} moved to ${targetDay} Period ${targetPeriod} (${entry.startTime}–${entry.endTime}) in ${targetRoom?.name || 'updated room'}.`,
        category: 'timetable',
        linkPath: '/dashboard/student/timetable',
      })
    }

    emitTimetableUpdate({
      action: 'manual_edit',
      classId: entry.classId,
      status: entry.status,
      teacherIds: teacherTargets,
    })

    return res.json({ entry })
  } catch (error) {
    return next(error)
  }
}

async function updateClassTimetableStatus(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.classId)) {
      return res.status(400).json({ message: 'Class ID is invalid.' })
    }

    const nextStatus = req.body.status
    const classEntries = await Timetable.find({
      classId: req.params.classId,
      status: { $in: ['draft', 'published'] },
    })

    if (classEntries.length === 0) {
      return res.status(404).json({ message: 'No timetable entries found for this class.' })
    }

    const classRecord = await Class.findById(req.params.classId)
    if (!classRecord) {
      return res.status(404).json({ message: 'Class not found.' })
    }

    if (nextStatus === 'published') {
      const [configuration, otherEntries, enrolledCount, rooms, subjects, teachers] =
        await Promise.all([
          getDefaultConfiguration(),
          Timetable.find({
            classId: { $ne: req.params.classId },
            status: { $in: ['draft', 'published'] },
          }).lean(),
          User.countDocuments({ class: req.params.classId, role: 'student', isActive: true }),
          Room.find({}).lean(),
          Subject.find({ class: req.params.classId }).lean(),
          User.find({ role: { $in: FACULTY_ROLES }, isActive: true })
            .select('name email availability preferredSlots maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
            .lean(),
        ])

      const validation = validateScheduleEntries({
        entries: classEntries,
        classRecord,
        enrolledCount,
        otherClassEntries: otherEntries,
        roomsById: new Map(rooms.map((room) => [String(room._id), room])),
        subjectsById: new Map(subjects.map((subject) => [String(subject._id), subject])),
        teachersById: new Map(teachers.map((teacher) => [String(teacher._id), teacher])),
        configuration,
      })

      if (!validation.valid) {
        return res.status(409).json({
          message: validation.errors[0],
          errors: validation.errors,
        })
      }
    }

    await Timetable.updateMany(
      { classId: req.params.classId, status: { $in: ['draft', 'published'] } },
      { $set: { status: nextStatus, requiresRevalidation: false } },
    )

    await createTimetableVersionSnapshot({
      classId: req.params.classId,
      academicSession: classEntries[0].academicSession,
      action: nextStatus === 'published' ? 'published' : 'unpublished',
      status: nextStatus,
      note: nextStatus === 'published' ? 'Validated and published schedule' : 'Reverted published schedule to draft',
      createdBy: req.user?._id || null,
    })

    const teacherIds = classEntries.map((item) => getId(item.teacherId))
    const classLabel = `${classRecord.name} Sem ${classRecord.semester}${classRecord.section ? `-${classRecord.section}` : ''}`
    if (nextStatus === 'published') {
      const studentIds = await getActiveStudentIdsForClass(req.params.classId)
      await Promise.all([
        createNotificationsForUsers({
          recipientIds: teacherIds,
          title: 'Class timetable published',
          message: `The timetable for ${classLabel} has been published.`,
          category: 'timetable',
          linkPath: '/dashboard/teacher/timetable',
        }),
        createNotificationsForUsers({
          recipientIds: studentIds,
          title: 'Your timetable is published',
          message: `The class schedule for ${classLabel} is now live in My Timetable.`,
          category: 'timetable',
          linkPath: '/dashboard/student/timetable',
        }),
      ])
    } else {
      await createNotificationsForUsers({
        recipientIds: teacherIds,
        title: 'Timetable reverted to draft',
        message: `The timetable for ${classLabel} was moved back to draft for updates.`,
        category: 'timetable',
        linkPath: '/dashboard/teacher/timetable',
      })
    }

    emitTimetableUpdate({
      action: nextStatus,
      classId: req.params.classId,
      status: nextStatus,
      teacherIds,
      includeStudents: true,
    })

    return res.json({
      message: nextStatus === 'published'
        ? 'Timetable validated and published.'
        : 'Timetable reverted to draft.',
      status: nextStatus,
    })
  } catch (error) {
    return next(error)
  }
}

async function listClassTimetable(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.classId)) {
      return res.status(400).json({ message: 'Class ID is invalid.' })
    }

    const classRecord = await Class.findById(req.params.classId).select('advisor department')
    if (!classRecord) {
      return res.status(404).json({ message: 'Class not found.' })
    }

    if (isHodRole(req.user.role)) {
      if (getId(classRecord.department) !== getDeptId(req.user)) {
        return res.status(403).json({ message: 'You can only access class timetables in your department.' })
      }
    } else if (req.user.role === 'teacher') {
      const hasAccess =
        String(classRecord.advisor) === String(req.user._id) ||
        await Subject.exists({ class: classRecord._id, teacher: req.user._id })
      if (!hasAccess) {
        return res.status(403).json({ message: 'You do not have access to this class timetable.' })
      }
    } else if (
      req.user.role === 'student' &&
      String(classRecord._id) !== String(req.user.class)
    ) {
      return res.status(403).json({ message: 'You do not have access to this class timetable.' })
    }

    const filter = { classId: req.params.classId }
    if (req.user.role === 'student') {
      filter.status = 'published'
    } else {
      filter.status = { $in: ['draft', 'published'] }
    }

    const entries = await Timetable.find(filter)
      .populate('subjectId', 'name code type isLab')
      .populate('teacherId', 'name email')
      .populate('roomId', 'name type capacity')
      .sort({ day: 1, period: 1 })

    return res.json({ timetable: entries })
  } catch (error) {
    return next(error)
  }
}

async function listFacultyTimetable(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.facultyId)) {
      return res.status(400).json({ message: 'Faculty ID is invalid.' })
    }

    if (req.user.role === 'teacher' && String(req.user._id) !== req.params.facultyId) {
      return res.status(403).json({ message: 'You can only view your own timetable.' })
    }
    if (isHodRole(req.user.role) && String(req.user._id) !== req.params.facultyId) {
      const targetFaculty = await User.findById(req.params.facultyId).select('department role')
      if (!targetFaculty || getId(targetFaculty.department) !== getDeptId(req.user)) {
        return res.status(403).json({ message: 'You can only view faculty timetables in your department.' })
      }
    } else if (req.user.role === 'student') {
      return res.status(403).json({ message: 'You do not have permission.' })
    }

    const filter = { teacherId: req.params.facultyId }
    if (req.user.role === 'teacher' || req.query.includeDraft !== 'true') {
      filter.status = 'published'
    } else {
      filter.status = { $in: ['draft', 'published'] }
    }

    const [entries, configuration] = await Promise.all([
      Timetable.find(filter)
        .populate({
          path: 'classId',
          select: 'name semester section academicYear department',
          populate: { path: 'department', select: 'name code' },
        })
        .populate('subjectId', 'name code type isLab')
        .populate('roomId', 'name type')
        .sort({ day: 1, period: 1 }),
      getDefaultConfiguration(),
    ])

    const activeSemesters = new Set(getActiveTermSemesters())
    const visibleEntries = req.query.term === 'all'
      ? entries
      : entries.filter((entry) => !entry.classId?.semester || activeSemesters.has(Number(entry.classId.semester)))

    return res.json({
      timetable: visibleEntries,
      configuration,
      dayTimeline: buildDayTimeline(configuration),
    })
  } catch (error) {
    return next(error)
  }
}

async function getConflicts(req, res, next) {
  try {
    const timetableEntries = await Timetable.find({
      status: { $in: ['draft', 'published'] },
    }).lean()
    const teacherConflicts = []
    const roomConflicts = []
    const classConflicts = []

    for (const entry of timetableEntries) {
      if (entry.teacherId) {
        const sameTeacher = timetableEntries.filter(
          (candidate) =>
            candidate.teacherId &&
            String(candidate.teacherId) === String(entry.teacherId) &&
            candidate.day === entry.day &&
            candidate.period === entry.period &&
            String(candidate._id) !== String(entry._id),
        )
        if (sameTeacher.length > 0) {
          teacherConflicts.push({ entry, conflicting: sameTeacher })
        }
      }

      if (entry.roomId && entry.entryType !== 'library') {
        const sameRoom = timetableEntries.filter(
          (candidate) =>
            candidate.roomId &&
            candidate.entryType !== 'library' &&
            String(candidate.roomId) === String(entry.roomId) &&
            candidate.day === entry.day &&
            candidate.period === entry.period &&
            String(candidate._id) !== String(entry._id),
        )
        if (sameRoom.length > 0) {
          roomConflicts.push({ entry, conflicting: sameRoom })
        }
      }

      const sameClass = timetableEntries.filter(
        (candidate) =>
          String(candidate.classId) === String(entry.classId) &&
          candidate.day === entry.day &&
          candidate.period === entry.period &&
          String(candidate._id) !== String(entry._id),
      )
      if (sameClass.length > 0) {
        classConflicts.push({ entry, conflicting: sameClass })
      }
    }

    return res.json({
      teacherConflicts,
      roomConflicts,
      classConflicts,
      summary: {
        teacherConflicts: teacherConflicts.length,
        roomConflicts: roomConflicts.length,
        classConflicts: classConflicts.length,
      },
    })
  } catch (error) {
    return next(error)
  }
}

async function revalidateTimetables(req, res, next) {
  try {
    const { classId, departmentId } = req.body
    const targetClasses = await resolveTargetClasses({ classId, departmentId })
    if (targetClasses.length === 0) {
      return res.status(404).json({ message: 'No matching classes found to revalidate.' })
    }

    const targetClassIds = targetClasses.map((item) => item._id)
    const [configuration, allActiveEntries, rooms, subjects, teachers, studentCounts] = await Promise.all([
      getDefaultConfiguration(),
      Timetable.find({ status: { $in: ['draft', 'published'] } }).lean(),
      Room.find({}).lean(),
      Subject.find({ class: { $in: targetClassIds } }).lean(),
      User.find({ role: { $in: FACULTY_ROLES }, isActive: true })
        .select('name email availability preferredSlots maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
        .lean(),
      User.aggregate([
        { $match: { class: { $in: targetClassIds }, role: 'student', isActive: true } },
        { $group: { _id: '$class', count: { $sum: 1 } } },
      ]),
    ])

    const roomsById = new Map(rooms.map((room) => [String(room._id), room]))
    const teachersById = new Map(teachers.map((teacher) => [String(teacher._id), teacher]))
    const enrolledMap = new Map(studentCounts.map((row) => [String(row._id), row.count]))

    const passedClassIds = []
    const failures = []

    for (const classRecord of targetClasses) {
      const cId = getId(classRecord)
      const classEntries = allActiveEntries.filter((entry) => getId(entry.classId) === cId)
      if (classEntries.length === 0) continue

      const otherClassEntries = allActiveEntries.filter((entry) => getId(entry.classId) !== cId)
      const classSubjectsMap = new Map(
        subjects.filter((sub) => getId(sub.class) === cId).map((sub) => [String(sub._id), sub]),
      )

      const validation = validateScheduleEntries({
        entries: classEntries,
        classRecord,
        enrolledCount: enrolledMap.get(cId) || 0,
        otherClassEntries,
        roomsById,
        subjectsById: classSubjectsMap,
        teachersById,
        configuration,
      })

      if (validation.valid) {
        passedClassIds.push(classRecord._id)
      } else {
        failures.push({
          classId: cId,
          className: `${classRecord.name} Sem ${classRecord.semester}${classRecord.section ? `-${classRecord.section}` : ''}`,
          errors: validation.errors,
        })
      }
    }

    if (passedClassIds.length > 0) {
      await Timetable.updateMany(
        { classId: { $in: passedClassIds }, status: { $in: ['draft', 'published'] } },
        { $set: { requiresRevalidation: false } },
      )
    }

    for (const passedClassId of passedClassIds) {
      emitTimetableUpdate({
        action: 'revalidated',
        classId: getId(passedClassId),
      })
    }

    if (failures.length > 0) {
      return res.status(409).json({
        valid: false,
        message: failures[0].errors[0],
        errors: failures.flatMap((item) => item.errors),
        failures,
        revalidatedCount: passedClassIds.length,
      })
    }

    return res.json({
      valid: true,
      revalidatedCount: passedClassIds.length,
      message: passedClassIds.length > 0
        ? `Revalidated ${passedClassIds.length} class timetable(s) with zero conflicts.`
        : 'No active timetables needed revalidation.',
    })
  } catch (error) {
    return next(error)
  }
}

async function ensureClassVersionAccess(req, classId) {
  if (!mongoose.isValidObjectId(classId)) {
    return { status: 400, message: 'Class ID is invalid.' }
  }
  const classRecord = await Class.findById(classId).populate('department', 'name code')
  if (!classRecord) {
    return { status: 404, message: 'Class not found.' }
  }
  if (isHodRole(req.user.role)) {
    if (getId(classRecord.department) !== getDeptId(req.user)) {
      return { status: 403, message: 'You can only access timetable versions in your department.' }
    }
  } else if (req.user.role === 'teacher') {
    const hasAccess =
      String(classRecord.advisor) === String(req.user._id) ||
      await Subject.exists({ class: classRecord._id, teacher: req.user._id })
    if (!hasAccess) {
      return { status: 403, message: 'You do not have access to this class timetable versions.' }
    }
  }
  return { classRecord }
}

async function listClassVersions(req, res, next) {
  try {
    const access = await ensureClassVersionAccess(req, req.params.classId)
    if (access.status) return res.status(access.status).json({ message: access.message })

    const versions = await TimetableVersion.find({ classId: req.params.classId })
      .populate('createdBy', 'name role')
      .sort({ versionNumber: -1 })
      .limit(30)

    return res.json({ versions })
  } catch (error) {
    return next(error)
  }
}

async function resolveVersionEntries(classId, versionId) {
  if (versionId === 'current') {
    const liveEntries = await Timetable.find({
      classId,
      status: { $in: ['draft', 'published'] },
    })
      .populate('subjectId', 'name code')
      .populate('teacherId', 'name')
      .populate('roomId', 'name type')
      .sort({ day: 1, period: 1 })
      .lean()
    return {
      label: 'Current Live Schedule',
      entries: liveEntries,
    }
  }

  if (!mongoose.isValidObjectId(versionId)) return null
  const ver = await TimetableVersion.findOne({ _id: versionId, classId }).lean()
  if (!ver) return null
  return {
    label: `Version ${ver.versionNumber}`,
    version: ver,
    entries: ver.entries || [],
  }
}

async function compareClassVersions(req, res, next) {
  try {
    const access = await ensureClassVersionAccess(req, req.params.classId)
    if (access.status) return res.status(access.status).json({ message: access.message })

    const [fromData, toData] = await Promise.all([
      resolveVersionEntries(req.params.classId, req.query.fromId),
      resolveVersionEntries(req.params.classId, req.query.toId),
    ])

    if (!fromData || !toData) {
      return res.status(404).json({ message: 'One or both timetable versions could not be found.' })
    }

    const diff = diffTimetableVersions(fromData.entries, toData.entries)
    return res.json({
      fromLabel: fromData.label,
      toLabel: toData.label,
      diff,
    })
  } catch (error) {
    return next(error)
  }
}

async function restoreClassVersion(req, res, next) {
  try {
    const { classId, versionId } = req.params
    if (!mongoose.isValidObjectId(classId) || !mongoose.isValidObjectId(versionId)) {
      return res.status(400).json({ message: 'Class ID or version ID is invalid.' })
    }

    const [classRecord, targetVersion] = await Promise.all([
      Class.findById(classId),
      TimetableVersion.findOne({ _id: versionId, classId }).lean(),
    ])
    if (!classRecord) return res.status(404).json({ message: 'Class not found.' })
    if (!targetVersion || !targetVersion.entries?.length) {
      return res.status(404).json({ message: 'Version snapshot was not found or contains no entries.' })
    }

    const [configuration, otherEntries, enrolledCount, rooms, subjects, teachers] =
      await Promise.all([
        getDefaultConfiguration(),
        Timetable.find({ classId: { $ne: classId }, status: { $in: ['draft', 'published'] } }).lean(),
        User.countDocuments({ class: classId, role: 'student', isActive: true }),
        Room.find({}).lean(),
        Subject.find({ class: classId }).lean(),
        User.find({ role: { $in: FACULTY_ROLES }, isActive: true })
          .select('name email availability preferredSlots maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
          .lean(),
      ])

    const validation = validateScheduleEntries({
      entries: targetVersion.entries,
      classRecord,
      enrolledCount,
      otherClassEntries: otherEntries,
      roomsById: new Map(rooms.map((room) => [String(room._id), room])),
      subjectsById: new Map(subjects.map((subject) => [String(subject._id), subject])),
      teachersById: new Map(teachers.map((teacher) => [String(teacher._id), teacher])),
      configuration,
    })

    if (!validation.valid) {
      return res.status(409).json({
        message: `Cannot restore Version ${targetVersion.versionNumber}: ${validation.errors[0]}`,
        errors: validation.errors,
      })
    }

    await createTimetableVersionSnapshot({
      classId,
      academicSession: classRecord.academicYear || getCurrentAcademicYear(),
      action: 'pre_overwrite',
      note: `Backed up before restoring Version ${targetVersion.versionNumber}`,
      createdBy: req.user?._id || null,
    })

    await Timetable.deleteMany({
      classId,
      status: { $in: ['draft', 'published'] },
    })

    const dailySlotsMap = new Map(
      buildPeriodSlots({ ...configuration.toObject(), workingDays: configuration.workingDays }).map((slot) => [
        `${slot.day}:${slot.period}`,
        slot,
      ]),
    )

    const restoredDocs = targetVersion.entries.map((item) => {
      const slot = dailySlotsMap.get(`${item.day}:${item.period}`)
      return {
        classId,
        entryType: item.entryType || (item.isLabBlock ? 'lab' : 'lecture'),
        label: item.label || '',
        subjectId: item.subjectId || null,
        teacherId: item.teacherId || null,
        roomId: item.roomId || null,
        academicSession: targetVersion.academicSession || classRecord.academicYear || getCurrentAcademicYear(),
        day: item.day,
        period: item.period,
        startTime: slot?.startTime || item.startTime,
        endTime: slot?.endTime || item.endTime,
        status: 'draft',
        requiresRevalidation: false,
        isLabBlock: Boolean(item.isLabBlock),
        blockId: item.blockId || '',
      }
    })

    await Timetable.insertMany(restoredDocs)

    const restoredSnapshot = await createTimetableVersionSnapshot({
      classId,
      academicSession: targetVersion.academicSession,
      action: 'restored',
      status: 'draft',
      note: `Restored from Version ${targetVersion.versionNumber}`,
      createdBy: req.user?._id || null,
    })

    await createNotificationsForUsers({
      recipientIds: restoredDocs.map((item) => item.teacherId),
      title: 'Timetable version restored as draft',
      message: `${classRecord.name} Sem ${classRecord.semester}${classRecord.section ? `-${classRecord.section}` : ''} was restored to Version ${targetVersion.versionNumber} (draft).`,
      category: 'timetable',
      linkPath: '/dashboard/teacher/timetable',
    })

    emitTimetableUpdate({
      action: 'restored',
      classId,
      status: 'draft',
      teacherIds: restoredDocs.map((item) => item.teacherId),
    })

    return res.json({
      message: `Restored Version ${targetVersion.versionNumber} as a conflict-free draft.`,
      version: restoredSnapshot,
      restoredEntriesCount: restoredDocs.length,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  compareClassVersions,
  getConfiguration,
  updateConfiguration,
  listRooms,
  createRoom,
  updateRoom,
  deleteRoom,
  getClassTimetableData,
  listClassVersions,
  validateTimetableData,
  generateClassTimetable,
  updateTimetableEntry,
  updateClassTimetableStatus,
  listClassTimetable,
  listFacultyTimetable,
  getConflicts,
  restoreClassVersion,
  revalidateTimetables,
}
