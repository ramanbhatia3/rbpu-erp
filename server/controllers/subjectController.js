const mongoose = require('mongoose')
const Class = require('../models/Class')
const Department = require('../models/Department')
const Subject = require('../models/Subject')
const User = require('../models/User')
const Attendance = require('../models/Attendance')
const Marks = require('../models/Marks')
const Settings = require('../models/Settings')
const {
  inferRoomTypeForSubject,
  normalizeRoomType,
} = require('../utils/roomTypes')
const { getActiveTermSemesters } = require('../utils/academicYear')
const { FACULTY_ROLES, getDeptId, isHodRole } = require('../utils/roles')

function getTeacherScope(req) {
  if (isHodRole(req.user.role)) {
    const hodDeptId = getDeptId(req.user)
    if (!hodDeptId) return { _id: null }
    if (req.query.mine === 'true') {
      return { teacher: req.user._id }
    }
    return { department: hodDeptId }
  }
  if (req.user.role !== 'teacher') return {}

  return { teacher: req.user._id }
}

async function validateSubjectRelations({ department, classId, teacher }) {
  const [departmentExists, classRecord, teacherRecord] = await Promise.all([
    Department.exists({ _id: department }),
    Class.findById(classId).select('department'),
    User.findOne({
      _id: teacher,
      role: { $in: FACULTY_ROLES },
      isActive: true,
    }).select('_id'),
  ])

  if (!departmentExists) {
    return 'Department was not found.'
  }
  if (!classRecord) {
    return 'Class was not found.'
  }
  if (String(classRecord.department) !== String(department)) {
    return 'The selected class must belong to the selected department.'
  }
  if (!teacherRecord) {
    return 'The assigned teacher must be an active faculty member.'
  }

  return null
}

async function listSubjects(req, res, next) {
  try {
    if (isHodRole(req.user.role)) {
      const hodDeptId = getDeptId(req.user)
      if (!hodDeptId) {
        return res.status(403).json({ message: 'Your HOD account is not assigned to a department.' })
      }
      if (req.query.department && String(req.query.department) !== hodDeptId) {
        return res.status(403).json({ message: 'You can only view subjects in your department.' })
      }
    }

    const filter = getTeacherScope(req)

    if (req.query.department && !isHodRole(req.user.role)) filter.department = req.query.department
    if (req.query.class) {
      filter.class = req.query.class
    } else if (req.query.term !== 'all') {
      const activeClassIds = await Class.find({
        semester: { $in: getActiveTermSemesters() },
      }).distinct('_id')
      filter.class = { $in: activeClassIds }
    }

    const subjects = await Subject.find(filter)
      .populate('department', 'name code')
      .populate('class', 'name semester academicYear')
      .populate('teacher', 'name email role')
      .sort({ department: 1, class: 1, name: 1 })

    return res.json({ subjects })
  } catch (error) {
    return next(error)
  }
}

async function createSubject(req, res, next) {
  try {
    const {
      name,
      code,
      department,
      class: classId,
      teacher,
      type,
      weeklyPeriods,
      roomType,
      isLab,
      credits,
      internalMax,
      externalMax,
      totalMarks,
      requiresConsecutivePeriods,
      consecutivePeriodCount,
    } = req.body
    const validationMessage = await validateSubjectRelations({
      department,
      classId,
      teacher,
    })

    if (validationMessage) {
      return res.status(400).json({ message: validationMessage })
    }

    const [classRecord, settings] = await Promise.all([
      Class.findById(classId)
        .populate('department', 'code')
        .select('department semester'),
      Settings.findOne({ key: 'university' })
        .select('defaultTheoryWeeklyLectures defaultLabWeeklyLectures')
        .lean(),
    ])
    const isSharedFoundationSubject =
      classRecord.department?.code === 'AS' &&
      [1, 2].includes(Number(classRecord.semester))
    const inferredIsLabByName = /\b(lab|laboratory|workshop|mp\s*lab)\b/i.test(`${code || ''} ${name || ''}`)
    const normalizedIsLab = Boolean(
      isLab === true ||
      type === 'Lab' ||
      (isLab === undefined && !type && inferredIsLabByName),
    )
    const resolvedType = type || (normalizedIsLab ? 'Lab' : 'Theory')
    const isPracticalOrLab = Boolean(
      normalizedIsLab ||
      resolvedType === 'Lab' ||
      resolvedType === 'Practical' ||
      resolvedType === 'Project' ||
      resolvedType === 'Training' ||
      /\b(lab|laboratory|workshop|practical|project|mp\s*lab)\b/i.test(`${code || ''} ${name || ''}`),
    )
    const minWeeklyForType = isPracticalOrLab ? 2 : 4
    const defaultTheoryWeekly = Math.max(4, Number(settings?.defaultTheoryWeeklyLectures || 4))
    const defaultLabWeekly = Math.max(2, Number(settings?.defaultLabWeeklyLectures || 2))
    const resolvedWeeklyPeriods = weeklyPeriods !== undefined
      ? Math.min(12, Math.max(minWeeklyForType, Number(weeklyPeriods)))
      : (isPracticalOrLab ? defaultLabWeekly : defaultTheoryWeekly)
    const resolvedRoomType = inferRoomTypeForSubject({
      name,
      code,
      type: resolvedType,
      isLab: normalizedIsLab,
      roomType: roomType ? normalizeRoomType(roomType) : '',
    })
    const defaultCredits = normalizedIsLab ? 1 : 3
    const defaultInternal = normalizedIsLab ? 30 : 40
    const defaultExternal = normalizedIsLab ? 20 : 60
    const defaultTotal = normalizedIsLab ? 50 : 100
    const resolvedConsec = Boolean(requiresConsecutivePeriods) && resolvedWeeklyPeriods >= 2
    const resolvedConsecCount = resolvedConsec
      ? Math.min(resolvedWeeklyPeriods, Math.max(2, Number(consecutivePeriodCount || 2)))
      : 1
    let subject

    if (isSharedFoundationSubject) {
      const peerClasses = await Class.find({
        department: classRecord.department._id,
        semester: classRecord.semester,
      }).select('_id')
      const classIds = peerClasses.map((item) => item._id)
      const duplicate = await Subject.exists({
        class: { $in: classIds },
        code,
      })
      if (duplicate) {
        return res.status(409).json({
          message: 'A subject with this code already exists in an Applied Sciences class for this semester.',
        })
      }

      const sharedGroupId = new mongoose.Types.ObjectId()
      await Subject.insertMany(classIds.map((peerClass) => ({
        name,
        code,
        department,
        class: peerClass._id,
        teacher,
        sharedGroupId,
        type: resolvedType,
        weeklyPeriods: resolvedWeeklyPeriods,
        roomType: resolvedRoomType,
        isLab: normalizedIsLab,
        credits: credits !== undefined ? Number(credits) : defaultCredits,
        internalMax: internalMax !== undefined ? Number(internalMax) : defaultInternal,
        externalMax: externalMax !== undefined ? Number(externalMax) : defaultExternal,
        totalMarks: totalMarks !== undefined ? Number(totalMarks) : defaultTotal,
        requiresConsecutivePeriods: resolvedConsec,
        consecutivePeriodCount: resolvedConsecCount,
      })))
      subject = await Subject.findOne({ sharedGroupId, class: classId })
    } else {
      subject = await Subject.create({
        name,
        code,
        department,
        class: classId,
        teacher,
        type: resolvedType,
        weeklyPeriods: resolvedWeeklyPeriods,
        roomType: resolvedRoomType,
        isLab: normalizedIsLab,
        credits: credits !== undefined ? Number(credits) : defaultCredits,
        internalMax: internalMax !== undefined ? Number(internalMax) : defaultInternal,
        externalMax: externalMax !== undefined ? Number(externalMax) : defaultExternal,
        totalMarks: totalMarks !== undefined ? Number(totalMarks) : defaultTotal,
        requiresConsecutivePeriods: resolvedConsec,
        consecutivePeriodCount: resolvedConsecCount,
      })
    }

    await subject.populate([
      { path: 'department', select: 'name code' },
      { path: 'class', select: 'name semester academicYear' },
      { path: 'teacher', select: 'name email' },
    ])

    return res.status(201).json({ subject })
  } catch (error) {
    return next(error)
  }
}

async function updateSubject(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Subject ID is invalid.' })
    }

    const currentSubject = await Subject.findById(req.params.id)
    if (!currentSubject) {
      return res.status(404).json({ message: 'Subject not found.' })
    }

    const updates = {}
    for (const field of [
      'name',
      'code',
      'department',
      'class',
      'teacher',
      'type',
      'weeklyPeriods',
      'roomType',
      'isLab',
      'credits',
      'internalMax',
      'externalMax',
      'totalMarks',
      'requiresConsecutivePeriods',
      'consecutivePeriodCount',
    ]) {
      if (req.body[field] !== undefined) updates[field] = req.body[field]
    }
    if (updates.roomType !== undefined) {
      updates.roomType = normalizeRoomType(updates.roomType)
    } else if (
      updates.type !== undefined ||
      updates.isLab !== undefined ||
      (updates.name !== undefined && currentSubject.roomType === 'Classroom')
    ) {
      updates.roomType = inferRoomTypeForSubject({
        name: updates.name ?? currentSubject.name,
        code: updates.code ?? currentSubject.code,
        type: updates.type ?? currentSubject.type,
        isLab: updates.isLab !== undefined ? updates.isLab : (updates.type ? updates.type === 'Lab' : currentSubject.isLab),
        roomType: currentSubject.roomType,
      })
    }
    if (updates.type !== undefined && updates.isLab === undefined) {
      updates.isLab = updates.type === 'Lab'
    }
    const effectiveType = updates.type ?? currentSubject.type
    const effectiveIsLab = updates.isLab !== undefined ? updates.isLab : currentSubject.isLab
    const effectiveName = updates.name ?? currentSubject.name
    const effectiveCode = updates.code ?? currentSubject.code
    const isEffectivePracticalOrLab = Boolean(
      effectiveIsLab ||
      effectiveType === 'Lab' ||
      effectiveType === 'Practical' ||
      effectiveType === 'Project' ||
      effectiveType === 'Training' ||
      /\b(lab|laboratory|workshop|practical|project|mp\s*lab)\b/i.test(`${effectiveCode || ''} ${effectiveName || ''}`),
    )
    const minWeeklyForType = isEffectivePracticalOrLab ? 2 : 4
    if (updates.weeklyPeriods !== undefined) {
      updates.weeklyPeriods = Math.min(12, Math.max(minWeeklyForType, Number(updates.weeklyPeriods)))
    } else if (updates.type !== undefined || updates.isLab !== undefined) {
      updates.weeklyPeriods = Math.min(12, Math.max(minWeeklyForType, Number(currentSubject.weeklyPeriods || minWeeklyForType)))
    }

    if (
      currentSubject.sharedGroupId &&
      (
        (updates.class && String(updates.class) !== String(currentSubject.class)) ||
        (updates.department &&
          String(updates.department) !== String(currentSubject.department))
      )
    ) {
      return res.status(409).json({
        message: 'A shared Applied Sciences subject cannot be moved to another class or department.',
      })
    }

    if (
      !currentSubject.sharedGroupId &&
      updates.class &&
      String(updates.class) !== String(currentSubject.class) &&
      (await Attendance.exists({ subject: currentSubject._id }))
    ) {
      return res.status(409).json({
        message: 'A subject with attendance history cannot be moved to another class.',
      })
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        message: 'Provide at least one subject field to update.',
      })
    }

    const relationValues = {
      department: updates.department || currentSubject.department,
      classId: updates.class || currentSubject.class,
      teacher: updates.teacher || currentSubject.teacher,
    }
    const validationMessage = await validateSubjectRelations(relationValues)

    if (validationMessage) {
      return res.status(400).json({ message: validationMessage })
    }

    if (
      currentSubject.sharedGroupId &&
      updates.code &&
      updates.code !== currentSubject.code
    ) {
      const sharedSubjects = await Subject.find({
        sharedGroupId: currentSubject.sharedGroupId,
      }).select('_id class')
      const sharedIds = sharedSubjects.map((item) => item._id)
      const duplicate = await Subject.exists({
        class: { $in: sharedSubjects.map((item) => item.class) },
        code: updates.code,
        _id: { $nin: sharedIds },
      })
      if (duplicate) {
        return res.status(409).json({
          message: 'A subject with this code already exists in an Applied Sciences class for this semester.',
        })
      }
    }

    let subject
    if (currentSubject.sharedGroupId) {
      const sharedUpdates = { ...updates }
      delete sharedUpdates.department
      delete sharedUpdates.class
      await Subject.updateMany(
        { sharedGroupId: currentSubject.sharedGroupId },
        { $set: sharedUpdates },
        { runValidators: true },
      )
      subject = await Subject.findById(req.params.id)
    } else {
      subject = await Subject.findByIdAndUpdate(
        req.params.id,
        updates,
        { returnDocument: 'after', runValidators: true },
      )
    }

    await subject.populate([
      { path: 'department', select: 'name code' },
      { path: 'class', select: 'name semester academicYear' },
      { path: 'teacher', select: 'name email' },
    ])

    return res.json({ subject })
  } catch (error) {
    return next(error)
  }
}

async function deleteSubject(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Subject ID is invalid.' })
    }

    const subject = await Subject.findById(req.params.id)
    if (!subject) {
      return res.status(404).json({ message: 'Subject not found.' })
    }
    const relatedSubjects = subject.sharedGroupId
      ? await Subject.find({ sharedGroupId: subject.sharedGroupId }).select('_id')
      : [{ _id: subject._id }]
    const subjectIds = relatedSubjects.map((item) => item._id)

    if (
      await Attendance.exists({ subject: { $in: subjectIds } }) ||
      await Marks.exists({ subject: { $in: subjectIds } })
    ) {
      return res.status(409).json({
        message: 'A subject with marks or attendance history cannot be deleted.',
      })
    }

    await Subject.deleteMany({ _id: { $in: subjectIds } })
    return res.status(204).send()
  } catch (error) {
    return next(error)
  }
}

async function listTeachers(req, res, next) {
  try {
    const filter = { role: { $in: FACULTY_ROLES }, isActive: true }
    if (isHodRole(req.user.role)) {
      const hodDeptId = getDeptId(req.user)
      if (!hodDeptId) {
        return res.status(403).json({ message: 'Your HOD account is not assigned to a department.' })
      }
      filter.department = hodDeptId
    } else if (req.query.department) {
      filter.department = req.query.department
    }
    const teachers = await User.find(filter)
      .select('name email role department')
      .sort({ name: 1 })

    return res.json({ teachers })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  listSubjects,
  createSubject,
  updateSubject,
  deleteSubject,
  listTeachers,
}
