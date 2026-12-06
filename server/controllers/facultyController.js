const mongoose = require('mongoose')
const TeacherLeave = require('../models/TeacherLeave')
const Timetable = require('../models/Timetable')
const TimetableConfiguration = require('../models/TimetableConfiguration')
const User = require('../models/User')
const { createNotificationsForUsers, getActiveSuperadminIds } = require('../utils/notifications')
const { emitToRooms } = require('../socket')
const {
  findTeacherLeaveConflictsAndSubstitutes,
  getMaxConsecutiveRun,
  isTeacherAvailableAtSlot,
} = require('../utils/timetableScheduler')
const { FACULTY_ROLES, getDeptId, isFacultyRole, isHodRole } = require('../utils/roles')

function getId(value) {
  return String(value?._id || value || '')
}

async function getFacultyAvailability(req, res, next) {
  try {
    const filter = { role: { $in: FACULTY_ROLES }, isActive: true }
    if (req.user.role === 'teacher') {
      filter._id = req.user._id
    } else if (isHodRole(req.user.role)) {
      const hodDeptId = getDeptId(req.user)
      if (!hodDeptId) {
        return res.status(403).json({ message: 'Your HOD account is not assigned to a department.' })
      }
      if (req.query.department && String(req.query.department) !== hodDeptId) {
        return res.status(403).json({ message: 'You can only view faculty availability in your department.' })
      }
      filter.department = hodDeptId
    } else if (req.query.department) {
      filter.department = req.query.department
    }

    const [faculty, timetableLoad, approvedLeaves] = await Promise.all([
      User.find(filter)
        .select('name email role department availability preferredSlots maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
        .populate('department', 'name code')
        .sort({ name: 1 }),
      Timetable.aggregate([
        { $match: { status: { $in: ['draft', 'published'] } } },
        { $group: { _id: '$teacherId', weeklyAssigned: { $sum: 1 } } },
      ]),
      TeacherLeave.find({ status: 'approved', endDate: { $gte: new Date().toISOString().slice(0, 10) } })
        .select('teacher startDate endDate reason substituteTeacher')
        .populate('substituteTeacher', 'name email'),
    ])

    const loadMap = new Map(timetableLoad.map((row) => [String(row._id), row.weeklyAssigned]))
    const leavesByTeacher = new Map()
    for (const leave of approvedLeaves) {
      const tId = getId(leave.teacher)
      if (!leavesByTeacher.has(tId)) leavesByTeacher.set(tId, [])
      leavesByTeacher.get(tId).push(leave)
    }

    const enriched = faculty.map((member) => {
      const obj = member.toObject()
      return {
        ...obj,
        assignedWeeklyPeriods: loadMap.get(String(member._id)) || 0,
        upcomingApprovedLeaves: leavesByTeacher.get(String(member._id)) || [],
      }
    })

    return res.json({ faculty: enriched })
  } catch (error) {
    return next(error)
  }
}

async function updateFacultyAvailability(req, res, next) {
  try {
    const targetTeacherId = req.params.id
    if (!mongoose.isValidObjectId(targetTeacherId)) {
      return res.status(400).json({ message: 'Teacher ID is invalid.' })
    }

    if (isFacultyRole(req.user.role) && String(req.user._id) !== String(targetTeacherId)) {
      return res.status(403).json({ message: 'You can only update your own availability and preferences.' })
    }

    const teacher = await User.findOne({ _id: targetTeacherId, role: { $in: FACULTY_ROLES } })
    if (!teacher) {
      return res.status(404).json({ message: 'Teacher not found.' })
    }

    const cleanArray = (list) =>
      Array.isArray(list) ? [...new Set(list.map((item) => String(item).trim()).filter(Boolean))] : undefined

    if (req.body.availability !== undefined) {
      teacher.availability = cleanArray(req.body.availability) || []
    }
    if (req.body.preferredSlots !== undefined) {
      teacher.preferredSlots = cleanArray(req.body.preferredSlots) || []
    }

    if (req.user.role === 'superadmin') {
      if (req.body.maxLecturesPerDay !== undefined) {
        teacher.maxLecturesPerDay = Number(req.body.maxLecturesPerDay)
      }
      if (req.body.maxLecturesPerWeek !== undefined) {
        teacher.maxLecturesPerWeek = Number(req.body.maxLecturesPerWeek)
      }
      if (req.body.maxConsecutivePeriods !== undefined) {
        teacher.maxConsecutivePeriods = Number(req.body.maxConsecutivePeriods)
      }
    }

    await teacher.save()
    await teacher.populate('department', 'name code')

    // Revalidate active timetable entries taught by this teacher against updated constraints.
    const activeEntries = await Timetable.find({
      teacherId: teacher._id,
      status: { $in: ['draft', 'published'] },
    }).lean()

    const conflictingIds = []
    const dayPeriods = new Map()
    for (const entry of activeEntries) {
      if (!isTeacherAvailableAtSlot(teacher, entry.day, entry.period)) {
        conflictingIds.push(entry._id)
      }
      if (!dayPeriods.has(entry.day)) dayPeriods.set(entry.day, new Set())
      dayPeriods.get(entry.day).add(Number(entry.period))
    }

    let limitExceeded = activeEntries.length > Number(teacher.maxLecturesPerWeek || 20)
    for (const periodsSet of dayPeriods.values()) {
      if (
        periodsSet.size > Number(teacher.maxLecturesPerDay || 6) ||
        getMaxConsecutiveRun(periodsSet) > Number(teacher.maxConsecutivePeriods || 4)
      ) {
        limitExceeded = true
      }
    }

    let flaggedClassCount = 0
    if (conflictingIds.length > 0 || limitExceeded) {
      const filter = limitExceeded
        ? { teacherId: teacher._id, status: { $in: ['draft', 'published'] } }
        : { _id: { $in: conflictingIds } }

      const affectedClassIds = await Timetable.distinct('classId', filter)
      await Timetable.updateMany(
        { classId: { $in: affectedClassIds }, status: { $in: ['draft', 'published'] } },
        { $set: { requiresRevalidation: true } },
      )
      flaggedClassCount = affectedClassIds.length

      if (flaggedClassCount > 0) {
        const adminIds = await getActiveSuperadminIds()
        await createNotificationsForUsers({
          recipientIds: adminIds,
          title: 'Timetable revalidation needed',
          message: `${teacher.name} updated availability or workload rules affecting ${flaggedClassCount} class schedule(s).`,
          category: 'timetable',
          linkPath: '/dashboard/superadmin/timetable',
          metadata: { teacherId: teacher._id, affectedClassCount: flaggedClassCount },
        })
      }
    }

    emitToRooms(
      ['role:superadmin', `user:${getId(teacher._id)}`],
      'faculty:availability-updated',
      {
        teacherId: getId(teacher._id),
        flaggedClassCount,
      },
    )

    return res.json({
      message: flaggedClassCount > 0
        ? `Availability saved. ${flaggedClassCount} scheduled class(es) were flagged for revalidation.`
        : 'Teacher availability and workload settings updated.',
      teacher,
      flaggedClassCount,
    })
  } catch (error) {
    return next(error)
  }
}

async function listLeaves(req, res, next) {
  try {
    const filter = {}
    if (req.user.role === 'teacher') {
      filter.teacher = req.user._id
    } else if (isHodRole(req.user.role)) {
      const hodDeptId = getDeptId(req.user)
      if (!hodDeptId) {
        return res.status(403).json({ message: 'Your HOD account is not assigned to a department.' })
      }
      const deptFacultyIds = await User.find({
        department: hodDeptId,
        role: { $in: FACULTY_ROLES },
      }).distinct('_id')
      if (req.query.teacher) {
        const isInDept = deptFacultyIds.some((id) => String(id) === String(req.query.teacher))
        if (!isInDept) {
          return res.status(403).json({ message: 'You can only view leave records for faculty in your department.' })
        }
        filter.teacher = req.query.teacher
      } else {
        filter.teacher = { $in: deptFacultyIds }
      }
    } else if (req.query.teacher) {
      filter.teacher = req.query.teacher
    }
    if (req.query.status) {
      filter.status = req.query.status
    }

    const leaves = await TeacherLeave.find(filter)
      .populate({
        path: 'teacher',
        select: 'name email role department',
        populate: { path: 'department', select: 'name code' },
      })
      .populate('substituteTeacher', 'name email role')
      .populate('reviewedBy', 'name')
      .sort({ startDate: -1, createdAt: -1 })

    return res.json({ leaves })
  } catch (error) {
    return next(error)
  }
}

async function analyzeLeaveImpact(req, res, next) {
  try {
    const teacherId = req.params.id
    if (!mongoose.isValidObjectId(teacherId)) {
      return res.status(400).json({ message: 'Teacher ID is invalid.' })
    }
    if (req.user.role === 'teacher' && String(req.user._id) !== String(teacherId)) {
      return res.status(403).json({ message: 'You can only analyze your own leave schedule.' })
    }
    if (isHodRole(req.user.role)) {
      const hodDeptId = getDeptId(req.user)
      const targetUser = await User.findOne({ _id: teacherId, role: { $in: FACULTY_ROLES } }).select('department')
      if (!targetUser || getDeptId(targetUser) !== hodDeptId) {
        return res.status(403).json({ message: 'You can only analyze leave schedules within your department.' })
      }
    }

    const { startDate, endDate } = req.query
    if (!startDate || !endDate || endDate < startDate) {
      return res.status(400).json({ message: 'Provide valid startDate and endDate values.' })
    }

    const [configuration, allEntries, teachers, overlappingApprovedLeaves] = await Promise.all([
      TimetableConfiguration.findOne({ key: 'university' }),
      Timetable.find({ status: { $in: ['draft', 'published'] } })
        .populate('classId', 'name semester section department')
        .populate('subjectId', 'name code type department')
        .populate('roomId', 'name type')
        .lean(),
      User.find({ role: { $in: FACULTY_ROLES }, isActive: true })
        .select('name email role department availability maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
        .populate('department', 'name code')
        .lean(),
      TeacherLeave.find({
        status: 'approved',
        startDate: { $lte: endDate },
        endDate: { $gte: startDate },
      }).distinct('teacher'),
    ])

    const analysis = findTeacherLeaveConflictsAndSubstitutes({
      leaveStartDate: startDate,
      leaveEndDate: endDate,
      workingDays: configuration?.workingDays,
      teacherId,
      allEntries,
      teachers,
      approvedLeaveTeacherIds: overlappingApprovedLeaves.map((id) => String(id)),
      configuration: configuration || {},
    })

    return res.json(analysis)
  } catch (error) {
    return next(error)
  }
}

async function createLeave(req, res, next) {
  try {
    if (
      req.user.role !== 'superadmin' &&
      req.body.teacherId &&
      String(req.body.teacherId) !== String(req.user._id)
    ) {
      return res.status(403).json({
        message: 'You can only submit leave requests for yourself.',
      })
    }

    const teacherId = req.user.role === 'superadmin' && req.body.teacherId
      ? req.body.teacherId
      : req.user._id

    if (!mongoose.isValidObjectId(teacherId)) {
      return res.status(400).json({ message: 'Select a valid teacher.' })
    }

    const { startDate, endDate, reason, substituteTeacherId, status: requestedStatus, adminNote } = req.body
    if (endDate < startDate) {
      return res.status(400).json({ message: 'Leave end date must be on or after the start date.' })
    }

    const teacher = await User.findOne({ _id: teacherId, role: { $in: FACULTY_ROLES }, isActive: true }).select('name department role')
    if (!teacher) {
      return res.status(404).json({ message: 'Active teacher not found.' })
    }

    const overlapExists = await TeacherLeave.exists({
      teacher: teacherId,
      status: { $in: ['pending', 'approved'] },
      startDate: { $lte: endDate },
      endDate: { $gte: startDate },
    })
    if (overlapExists) {
      return res.status(409).json({
        message: 'A pending or approved leave already overlaps this date range for the selected teacher.',
      })
    }

    const [configuration, allEntries, teachers, overlappingApprovedLeaves] = await Promise.all([
      TimetableConfiguration.findOne({ key: 'university' }),
      Timetable.find({ status: { $in: ['draft', 'published'] } })
        .populate('classId', 'name semester section department')
        .populate('subjectId', 'name code type department')
        .populate('roomId', 'name type')
        .lean(),
      User.find({ role: { $in: FACULTY_ROLES }, isActive: true })
        .select('name email role department availability maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
        .lean(),
      TeacherLeave.find({
        status: 'approved',
        startDate: { $lte: endDate },
        endDate: { $gte: startDate },
      }).distinct('teacher'),
    ])

    const analysis = findTeacherLeaveConflictsAndSubstitutes({
      leaveStartDate: startDate,
      leaveEndDate: endDate,
      workingDays: configuration?.workingDays,
      teacherId,
      allEntries,
      teachers,
      approvedLeaveTeacherIds: overlappingApprovedLeaves.map((id) => String(id)),
      configuration: configuration || {},
    })

    const isSuperadmin = req.user.role === 'superadmin'
    const finalStatus = isSuperadmin && requestedStatus === 'approved' ? 'approved' : 'pending'

    if (isSuperadmin && substituteTeacherId) {
      const isValidSub = analysis.eligibleOverallSubstitutes.some(
        (sub) => String(sub._id) === String(substituteTeacherId),
      )
      if (!isValidSub && analysis.affectedSlots.length > 0) {
        return res.status(409).json({
          message: 'Selected substitute teacher has a timetable conflict or is unavailable during affected classes.',
        })
      }
    }

    const leave = await TeacherLeave.create({
      teacher: teacherId,
      startDate,
      endDate,
      reason: String(reason).trim(),
      status: finalStatus,
      substituteTeacher: isSuperadmin && substituteTeacherId ? substituteTeacherId : null,
      reviewedBy: finalStatus === 'approved' ? req.user._id : null,
      reviewedAt: finalStatus === 'approved' ? new Date() : null,
      adminNote: isSuperadmin && adminNote ? String(adminNote).trim() : '',
      affectedSlotsCount: analysis.affectedSlots.length,
    })

    await leave.populate([
      { path: 'teacher', select: 'name email role department', populate: { path: 'department', select: 'name code' } },
      { path: 'substituteTeacher', select: 'name email role' },
      { path: 'reviewedBy', select: 'name' },
    ])

    if (isFacultyRole(req.user.role)) {
      const adminIds = await getActiveSuperadminIds()
      await createNotificationsForUsers({
        recipientIds: adminIds,
        title: 'New teacher leave request',
        message: `${teacher.name} requested leave (${startDate} to ${endDate}), impacting ${analysis.affectedSlots.length} scheduled class slot(s).`,
        category: 'leave',
        linkPath: '/dashboard/superadmin/timetable?tab=faculty',
        metadata: { leaveId: leave._id, teacherId },
      })
    } else {
      const teacherLinkPath = teacher.role === 'hod'
        ? '/dashboard/hod/timetable?tab=availability'
        : '/dashboard/teacher/timetable?tab=availability'
      await createNotificationsForUsers({
        recipientIds: [teacherId],
        title: `Leave ${finalStatus}`,
        message: `Your leave from ${startDate} to ${endDate} was recorded as ${finalStatus}.`,
        category: 'leave',
        linkPath: teacherLinkPath,
        metadata: { leaveId: leave._id },
      })
      if (leave.substituteTeacher?._id) {
        const subLinkPath = leave.substituteTeacher.role === 'hod'
          ? '/dashboard/hod/timetable'
          : '/dashboard/teacher/timetable'
        await createNotificationsForUsers({
          recipientIds: [leave.substituteTeacher._id],
          title: 'Substitute assignment',
          message: `You have been assigned to cover classes for ${teacher.name} (${startDate} to ${endDate}).`,
          category: 'leave',
          linkPath: subLinkPath,
          metadata: { leaveId: leave._id },
        })
      }
    }

    emitToRooms(
      [
        'role:superadmin',
        ...(getId(teacher.department) ? [`department-hod:${getId(teacher.department)}`] : []),
        `user:${getId(teacherId)}`,
        ...(leave.substituteTeacher?._id ? [`user:${getId(leave.substituteTeacher._id)}`] : []),
      ],
      'faculty:leave-updated',
      {
        action: 'created',
        leaveId: getId(leave._id),
        teacherId: getId(teacherId),
        status: finalStatus,
      },
    )

    return res.status(201).json({
      message: finalStatus === 'approved' ? 'Leave approved and saved.' : 'Leave request submitted.',
      leave,
      analysis,
    })
  } catch (error) {
    return next(error)
  }
}

async function reviewLeave(req, res, next) {
  try {
    const { leaveId } = req.params
    if (!mongoose.isValidObjectId(leaveId)) {
      return res.status(400).json({ message: 'Leave ID is invalid.' })
    }

    const leave = await TeacherLeave.findById(leaveId).populate('teacher', 'name email role department')
    if (!leave) {
      return res.status(404).json({ message: 'Leave record not found.' })
    }

    const { status, substituteTeacherId, adminNote } = req.body
    let analysis = null

    if (status === 'approved') {
      const [configuration, allEntries, teachers, overlappingApprovedLeaves] = await Promise.all([
        TimetableConfiguration.findOne({ key: 'university' }),
        Timetable.find({ status: { $in: ['draft', 'published'] } })
          .populate('classId', 'name semester section department')
          .populate('subjectId', 'name code type department')
          .populate('roomId', 'name type')
          .lean(),
        User.find({ role: { $in: FACULTY_ROLES }, isActive: true })
          .select('name email role department availability maxLecturesPerDay maxLecturesPerWeek maxConsecutivePeriods')
          .lean(),
        TeacherLeave.find({
          _id: { $ne: leave._id },
          status: 'approved',
          startDate: { $lte: leave.endDate },
          endDate: { $gte: leave.startDate },
        }).distinct('teacher'),
      ])

      analysis = findTeacherLeaveConflictsAndSubstitutes({
        leaveStartDate: leave.startDate,
        leaveEndDate: leave.endDate,
        workingDays: configuration?.workingDays,
        teacherId: leave.teacher._id,
        allEntries,
        teachers,
        approvedLeaveTeacherIds: overlappingApprovedLeaves.map((id) => String(id)),
        configuration: configuration || {},
      })

      if (substituteTeacherId) {
        const isValidSub = analysis.eligibleOverallSubstitutes.some(
          (sub) => String(sub._id) === String(substituteTeacherId),
        )
        if (!isValidSub && analysis.affectedSlots.length > 0) {
          return res.status(409).json({
            message: 'Selected substitute teacher has a timetable conflict or is unavailable during affected classes.',
          })
        }
      }

      leave.affectedSlotsCount = analysis.affectedSlots.length
      leave.substituteTeacher = substituteTeacherId || null
    } else {
      leave.substituteTeacher = null
    }

    leave.status = status
    leave.reviewedBy = req.user._id
    leave.reviewedAt = new Date()
    if (adminNote !== undefined) {
      leave.adminNote = String(adminNote).trim()
    }
    await leave.save()

    await leave.populate([
      { path: 'teacher', select: 'name email role department', populate: { path: 'department', select: 'name code' } },
      { path: 'substituteTeacher', select: 'name email role' },
      { path: 'reviewedBy', select: 'name' },
    ])

    await createNotificationsForUsers({
      recipientIds: [leave.teacher._id],
      title: `Leave request ${status}`,
      message: `Your leave (${leave.startDate} to ${leave.endDate}) was ${status}${leave.substituteTeacher ? ` · Substitute: ${leave.substituteTeacher.name}` : ''}.`,
      category: 'leave',
      linkPath: leave.teacher.role === 'hod'
        ? '/dashboard/hod/timetable?tab=availability'
        : '/dashboard/teacher/timetable?tab=availability',
      metadata: { leaveId: leave._id, status },
    })

    if (status === 'approved' && leave.substituteTeacher?._id) {
      await createNotificationsForUsers({
        recipientIds: [leave.substituteTeacher._id],
        title: 'Substitute teaching assignment',
        message: `You were assigned to substitute for ${leave.teacher.name} from ${leave.startDate} to ${leave.endDate}.`,
        category: 'leave',
        linkPath: leave.substituteTeacher.role === 'hod'
          ? '/dashboard/hod/timetable'
          : '/dashboard/teacher/timetable',
        metadata: { leaveId: leave._id },
      })
    }

    emitToRooms(
      [
        'role:superadmin',
        ...(getId(leave.teacher?.department) ? [`department-hod:${getId(leave.teacher.department)}`] : []),
        `user:${getId(leave.teacher._id)}`,
        ...(leave.substituteTeacher?._id ? [`user:${getId(leave.substituteTeacher._id)}`] : []),
      ],
      'faculty:leave-updated',
      {
        action: status,
        leaveId: getId(leave._id),
        teacherId: getId(leave.teacher._id),
        status,
      },
    )

    return res.json({
      message: `Leave ${status}.`,
      leave,
      analysis,
    })
  } catch (error) {
    return next(error)
  }
}

async function deleteLeave(req, res, next) {
  try {
    const { leaveId } = req.params
    if (!mongoose.isValidObjectId(leaveId)) {
      return res.status(400).json({ message: 'Leave ID is invalid.' })
    }

    const leave = await TeacherLeave.findById(leaveId)
    if (!leave) {
      return res.status(404).json({ message: 'Leave record not found.' })
    }

    if (isFacultyRole(req.user.role)) {
      if (String(leave.teacher) !== String(req.user._id)) {
        return res.status(403).json({ message: 'You can only cancel your own leave requests.' })
      }
      if (leave.status !== 'pending') {
        return res.status(400).json({ message: 'Only pending leave requests can be cancelled.' })
      }
    }

    const deletedTeacherId = getId(leave.teacher)
    const deletedSubId = getId(leave.substituteTeacher)
    const deletedLeaveId = getId(leave._id)

    await leave.deleteOne()

    emitToRooms(
      [
        'role:superadmin',
        `user:${deletedTeacherId}`,
        ...(deletedSubId ? [`user:${deletedSubId}`] : []),
      ],
      'faculty:leave-updated',
      {
        action: 'deleted',
        leaveId: deletedLeaveId,
        teacherId: deletedTeacherId,
      },
    )

    return res.status(204).send()
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  analyzeLeaveImpact,
  createLeave,
  deleteLeave,
  getFacultyAvailability,
  listLeaves,
  reviewLeave,
  updateFacultyAvailability,
}
