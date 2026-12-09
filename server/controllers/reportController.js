const crypto = require('node:crypto')
const mongoose = require('mongoose')
const Class = require('../models/Class')
const Department = require('../models/Department')
const StudentReport = require('../models/StudentReport')
const { emitToRooms } = require('../socket')
const { createNotificationsForUsers, getActiveSuperadminIds } = require('../utils/notifications')
const { getDeptId, isAdminRole, isHodRole, isStudentRole } = require('../utils/roles')

function getId(value) {
  return String(value?._id || value || '').trim()
}

function getLevelLabel(level) {
  if (level === 'advisor') return 'Class Advisor'
  if (level === 'hod') return 'HOD'
  if (level === 'admin') return 'Admin'
  return 'System'
}

function getDashboardReportsPath(role) {
  return `/dashboard/${role}/reports`
}

async function getAdvisorClassIds(userId) {
  if (!userId) return []
  const ids = await Class.find({ advisor: userId }).distinct('_id')
  return ids.map((id) => getId(id)).filter(Boolean)
}

function isAssignedAdvisor(user, report, advisorClassIds = []) {
  const userId = getId(user?._id)
  if (!userId) return false
  if (getId(report.advisor) && getId(report.advisor) === userId) return true
  const reportClassId = getId(report.class)
  return Boolean(reportClassId && advisorClassIds.includes(reportClassId))
}

async function getHodDepartmentIds(user) {
  if (!isHodRole(user?.role)) return []
  const ids = new Set()
  const primary = getDeptId(user)
  if (primary) ids.add(primary)
  if (mongoose.connection?.readyState === 1 && user?._id) {
    const headedDepts = await Department.find({ hod: user._id }).distinct('_id')
    for (const deptId of headedDepts) {
      const str = getId(deptId)
      if (str) ids.add(str)
    }
  }
  return [...ids]
}

function isDepartmentHod(user, report, hodDeptIds = []) {
  if (!isHodRole(user?.role)) return false
  const reportDeptId = getId(report.department)
  const primaryDeptId = getDeptId(user)
  if (primaryDeptId && primaryDeptId === reportDeptId) return true
  if (reportDeptId && hodDeptIds.includes(reportDeptId)) return true
  return Boolean(getId(report.hod) && getId(report.hod) === getId(user?._id))
}

async function resolveActorScopes(user) {
  const [advisorClassIds, hodDeptIds] = await Promise.all([
    user.role === 'teacher' || user.role === 'hod'
      ? getAdvisorClassIds(user._id)
      : Promise.resolve([]),
    isHodRole(user.role)
      ? getHodDepartmentIds(user)
      : Promise.resolve([]),
  ])
  return { advisorClassIds, hodDeptIds }
}

function attachPermissions(doc, user, advisorClassIds, hodDeptIds) {
  const obj = doc.toObject ? doc.toObject() : { ...doc }
  const open = obj.status === 'raised'
  const canActHere = open && canActAtCurrentLevel(user, obj, advisorClassIds, hodDeptIds)
  return {
    ...obj,
    permissions: {
      canPromote: canActHere && obj.currentLevel !== 'admin',
      canFix: canActHere,
      canCancel: open && canCancelReport(user, obj, advisorClassIds, hodDeptIds),
    },
  }
}

function hasReachedLevel(report, level) {
  return Array.isArray(report?.reachedLevels) && report.reachedLevels.includes(level)
}

function canViewReport(user, report, advisorClassIds = [], hodDeptIds = []) {
  const role = user?.role
  if (!role || !report) return false
  if (role === 'student') {
    return getId(report.student) === getId(user._id)
  }
  if (role === 'teacher') {
    return isAssignedAdvisor(user, report, advisorClassIds) && hasReachedLevel(report, 'advisor')
  }
  if (role === 'hod') {
    return (
      (isDepartmentHod(user, report, hodDeptIds) && hasReachedLevel(report, 'hod')) ||
      (isAssignedAdvisor(user, report, advisorClassIds) && hasReachedLevel(report, 'advisor'))
    )
  }
  if (role === 'superadmin') {
    return hasReachedLevel(report, 'admin')
  }
  return false
}

function canActAtCurrentLevel(user, report, advisorClassIds = [], hodDeptIds = []) {
  const level = report?.currentLevel
  if (level === 'advisor') {
    return isAssignedAdvisor(user, report, advisorClassIds)
  }
  if (level === 'hod') {
    return isDepartmentHod(user, report, hodDeptIds)
  }
  if (level === 'admin') {
    return isAdminRole(user?.role)
  }
  return false
}

function canCancelReport(user, report, advisorClassIds = [], hodDeptIds = []) {
  if (isStudentRole(user?.role)) {
    return getId(report.student) === getId(user._id)
  }
  return canActAtCurrentLevel(user, report, advisorClassIds, hodDeptIds)
}

function populateReportQuery(query) {
  return query
    .populate('student', 'name email rollNo program section')
    .populate('department', 'name code')
    .populate('class', 'name semester section')
    .populate('advisor', 'name email role')
    .populate('hod', 'name email role')
    .populate('resolvedBy', 'name email role')
    .populate('cancelledBy', 'name email role')
}

async function loadPopulatedReport(reportId) {
  return populateReportQuery(StudentReport.findById(reportId))
}

function emitReportUpdate(report, extraUserIds = []) {
  const rooms = [`user:${getId(report.student)}`]
  if (hasReachedLevel(report, 'advisor') && getId(report.advisor)) {
    rooms.push(`user:${getId(report.advisor)}`)
  }
  if (hasReachedLevel(report, 'hod') && getId(report.department)) {
    rooms.push(`department-hod:${getId(report.department)}`)
    if (getId(report.hod)) rooms.push(`user:${getId(report.hod)}`)
  }
  if (hasReachedLevel(report, 'admin')) {
    rooms.push('role:superadmin')
  }
  for (const uid of extraUserIds) {
    const str = getId(uid)
    if (str) rooms.push(`user:${str}`)
  }

  emitToRooms(rooms, 'report:updated', {
    reportId: getId(report._id),
    reportCode: report.reportCode,
    status: report.status,
    currentLevel: report.currentLevel,
  })
}

async function generateReportCode(attempt = 0) {
  const year = new Date().getFullYear()
  if (attempt === 0) {
    const count = await StudentReport.countDocuments({
      reportCode: { $regex: `^RPT-${year}-` },
    })
    return `RPT-${year}-${String(count + 1).padStart(4, '0')}`
  }
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase()
  return `RPT-${year}-${suffix}`
}

async function createStudentReport(req, res, next) {
  try {
    const { title, category, priority = 'medium', description } = req.body

    const classRecord = req.user.class
      ? await Class.findById(req.user.class).populate('advisor', 'name email role isActive')
      : null

    const departmentId = getDeptId(req.user) || getId(classRecord?.department)
    if (!departmentId) {
      return res.status(400).json({
        message: 'Your student profile is not assigned to a department yet.',
      })
    }

    const departmentRecord = await Department.findById(departmentId).populate('hod', 'name email role isActive')
    if (!departmentRecord) {
      return res.status(404).json({ message: 'Your assigned department could not be found.' })
    }

    const activeAdvisor =
      classRecord?.advisor && classRecord.advisor.isActive !== false ? classRecord.advisor : null
    const activeHod =
      departmentRecord?.hod && departmentRecord.hod.isActive !== false ? departmentRecord.hod : null

    const timeline = [
      {
        action: 'raised',
        level: 'advisor',
        actor: req.user._id,
        actorName: req.user.name,
        actorRole: 'student',
        note: activeAdvisor
          ? `Report raised by student and routed to Class Advisor (${activeAdvisor.name}).`
          : 'Report raised by student.',
      },
    ]

    let currentLevel = 'advisor'
    let reachedLevels = ['advisor']
    const advisorId = activeAdvisor ? activeAdvisor._id : null
    const hodId = activeHod ? activeHod._id : null

    if (!activeAdvisor) {
      if (activeHod) {
        currentLevel = 'hod'
        reachedLevels = ['hod']
        timeline.push({
          action: 'auto_routed',
          level: 'hod',
          actor: req.user._id,
          actorName: 'System',
          actorRole: 'system',
          note: `No Class Advisor assigned to class; automatically routed to HOD (${activeHod.name}).`,
        })
      } else {
        currentLevel = 'admin'
        reachedLevels = ['admin']
        timeline.push({
          action: 'auto_routed',
          level: 'admin',
          actor: req.user._id,
          actorName: 'System',
          actorRole: 'system',
          note: 'No Class Advisor or HOD assigned; automatically routed to Admin.',
        })
      }
    }

    let created = null
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const reportCode = await generateReportCode(attempt)
      try {
        created = await StudentReport.create({
          reportCode,
          student: req.user._id,
          department: departmentId,
          class: classRecord?._id || null,
          title,
          category,
          priority,
          description,
          status: 'raised',
          currentLevel,
          reachedLevels,
          advisor: advisorId,
          hod: hodId,
          timeline,
        })
        break
      } catch (err) {
        if (err?.code === 11000 && attempt < 4) continue
        throw err
      }
    }

    const populated = await loadPopulatedReport(created._id)
    const reportDoc = populated || created

    if (currentLevel === 'advisor' && activeAdvisor) {
      await createNotificationsForUsers({
        recipientIds: [activeAdvisor._id],
        title: `New Student Report · ${created.reportCode}`,
        message: `${req.user.name} raised a ${category.replace('_', ' ')} problem: "${title}".`,
        category: 'report',
        linkPath: getDashboardReportsPath(activeAdvisor.role === 'hod' ? 'hod' : 'teacher'),
        metadata: { reportId: getId(created._id), reportCode: created.reportCode },
      })
    } else if (currentLevel === 'hod' && activeHod) {
      await createNotificationsForUsers({
        recipientIds: [activeHod._id],
        title: `New Student Report · ${created.reportCode}`,
        message: `${req.user.name} raised "${title}" (routed directly to HOD).`,
        category: 'report',
        linkPath: '/dashboard/hod/reports',
        metadata: { reportId: getId(created._id), reportCode: created.reportCode },
      })
    } else if (currentLevel === 'admin') {
      const adminIds = await getActiveSuperadminIds()
      await createNotificationsForUsers({
        recipientIds: adminIds,
        title: `New Student Report · ${created.reportCode}`,
        message: `${req.user.name} raised "${title}" (routed to Admin).`,
        category: 'report',
        linkPath: '/dashboard/superadmin/reports',
        metadata: { reportId: getId(created._id), reportCode: created.reportCode },
      })
    }

    emitReportUpdate(reportDoc)
    return res.status(201).json({ report: reportDoc })
  } catch (error) {
    return next(error)
  }
}

async function listReports(req, res, next) {
  try {
    const role = req.user.role
    const userId = getId(req.user._id)
    let advisorClassIds = []
    let advisedClasses = []
    let hodDeptIds = []
    let studentClass = null

    const scopeClauses = []

    if (role === 'student') {
      scopeClauses.push({ student: req.user._id })
      if (req.user.class) {
        studentClass = await Class.findById(req.user.class)
          .populate('advisor', 'name email role')
          .populate({
            path: 'department',
            select: 'name code hod',
            populate: { path: 'hod', select: 'name email role' },
          })
          .lean()
      }
    } else if (role === 'teacher') {
      advisedClasses = await Class.find({ advisor: req.user._id })
        .select('name semester section department')
        .populate('department', 'name code')
        .lean()
      advisorClassIds = advisedClasses.map((cls) => getId(cls._id))
      scopeClauses.push({
        reachedLevels: 'advisor',
        $or: [
          { advisor: req.user._id },
          ...(advisorClassIds.length > 0 ? [{ class: { $in: advisorClassIds } }] : []),
        ],
      })
    } else if (role === 'hod') {
      hodDeptIds = await getHodDepartmentIds(req.user)
      if (hodDeptIds.length === 0) {
        return res.status(403).json({ message: 'Your HOD account is not assigned to a department.' })
      }
      if (req.query.department && !hodDeptIds.includes(String(req.query.department))) {
        return res.status(403).json({ message: 'You can only view problem reports in your department.' })
      }
      advisedClasses = await Class.find({ advisor: req.user._id })
        .select('name semester section department')
        .populate('department', 'name code')
        .lean()
      advisorClassIds = advisedClasses.map((cls) => getId(cls._id))
      scopeClauses.push({
        $or: [
          {
            reachedLevels: 'hod',
            $or: [
              ...(hodDeptIds.length === 1
                ? [{ department: hodDeptIds[0] }]
                : [{ department: { $in: hodDeptIds } }]),
              { hod: req.user._id },
            ],
          },
          {
            reachedLevels: 'advisor',
            $or: [
              { advisor: req.user._id },
              ...(advisorClassIds.length > 0 ? [{ class: { $in: advisorClassIds } }] : []),
            ],
          },
        ],
      })
    } else if (role === 'superadmin') {
      scopeClauses.push({ reachedLevels: 'admin' })
    }

    const baseScope = scopeClauses.length === 1 ? scopeClauses[0] : { $and: scopeClauses }
    const filterClauses = [baseScope]

    if (req.query.status) filterClauses.push({ status: req.query.status })
    if (req.query.category) filterClauses.push({ category: req.query.category })
    if (req.query.priority) filterClauses.push({ priority: req.query.priority })
    if (req.query.currentLevel) filterClauses.push({ currentLevel: req.query.currentLevel })
    if (req.query.department && role === 'superadmin') {
      filterClauses.push({ department: req.query.department })
    }
    if (req.query.search) {
      const regex = new RegExp(req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      filterClauses.push({
        $or: [{ title: regex }, { description: regex }, { reportCode: regex }],
      })
    }

    const queryFilter = filterClauses.length === 1 ? filterClauses[0] : { $and: filterClauses }

    const [reports, scopedAll] = await Promise.all([
      populateReportQuery(StudentReport.find(queryFilter).sort({ createdAt: -1 })),
      StudentReport.find(baseScope)
        .select('status currentLevel advisor hod class department student')
        .lean(),
    ])

    const counts = {
      total: scopedAll.length,
      raised: 0,
      fixed: 0,
      cancelled: 0,
      pendingAction: 0,
    }

    for (const item of scopedAll) {
      if (item.status === 'raised') counts.raised += 1
      else if (item.status === 'fixed') counts.fixed += 1
      else if (item.status === 'cancelled') counts.cancelled += 1

      if (item.status === 'raised') {
        if (role === 'student' && getId(item.student) === userId) {
          counts.pendingAction += 1
        } else if (canActAtCurrentLevel(req.user, item, advisorClassIds, hodDeptIds)) {
          counts.pendingAction += 1
        }
      }
    }

    const enriched = reports.map((doc) => attachPermissions(doc, req.user, advisorClassIds, hodDeptIds))

    return res.json({
      reports: enriched,
      counts,
      advisedClasses,
      ...(studentClass ? { studentClass } : {}),
    })
  } catch (error) {
    return next(error)
  }
}

async function getReportById(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Report ID is invalid.' })
    }

    const report = await loadPopulatedReport(req.params.id)
    if (!report) {
      return res.status(404).json({ message: 'Student report not found.' })
    }

    const { advisorClassIds, hodDeptIds } = await resolveActorScopes(req.user)

    if (!canViewReport(req.user, report, advisorClassIds, hodDeptIds)) {
      return res.status(403).json({ message: 'You do not have permission to view this report.' })
    }

    return res.json({ report: attachPermissions(report, req.user, advisorClassIds, hodDeptIds) })
  } catch (error) {
    return next(error)
  }
}

async function promoteReport(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Report ID is invalid.' })
    }

    const report = await StudentReport.findById(req.params.id)
    if (!report) {
      return res.status(404).json({ message: 'Student report not found.' })
    }

    const { advisorClassIds, hodDeptIds } = await resolveActorScopes(req.user)

    if (!canActAtCurrentLevel(req.user, report, advisorClassIds, hodDeptIds)) {
      return res.status(403).json({
        message: `Only the assigned ${getLevelLabel(report.currentLevel)} can promote this report.`,
      })
    }

    if (report.status !== 'raised') {
      return res.status(400).json({
        message: `Cannot promote a report that is already ${report.status}.`,
      })
    }

    if (report.currentLevel === 'admin') {
      return res.status(400).json({
        message: 'Admin is the final escalation level. Mark the report as fixed or cancelled instead.',
      })
    }

    const note = String(req.body.note || '').trim()

    if (report.currentLevel === 'advisor') {
      const department = await Department.findById(report.department).populate('hod', 'name email role isActive')
      const activeHod = department?.hod && department.hod.isActive !== false ? department.hod : null
      const reached = new Set(report.reachedLevels || ['advisor'])
      reached.add('advisor')
      reached.add('hod')

      if (activeHod) {
        report.currentLevel = 'hod'
        report.hod = activeHod._id
        report.reachedLevels = [...reached]
        report.timeline.push({
          action: 'promoted',
          level: 'hod',
          actor: req.user._id,
          actorName: req.user.name,
          actorRole: req.user.role,
          note: note || `Promoted by Class Advisor (${req.user.name}) to HOD (${activeHod.name}).`,
        })
        await report.save()

        await createNotificationsForUsers({
          recipientIds: [activeHod._id],
          title: `Report Promoted to HOD · ${report.reportCode}`,
          message: `${req.user.name} promoted "${report.title}" for HOD review.`,
          category: 'report',
          linkPath: '/dashboard/hod/reports',
          metadata: { reportId: getId(report._id), reportCode: report.reportCode },
        })
        await createNotificationsForUsers({
          recipientIds: [report.student],
          title: `Report Escalated to HOD · ${report.reportCode}`,
          message: `Your report "${report.title}" was promoted by Class Advisor to your HOD.`,
          category: 'report',
          linkPath: '/dashboard/student/reports',
          metadata: { reportId: getId(report._id), reportCode: report.reportCode },
        })
      } else {
        reached.add('admin')
        report.currentLevel = 'admin'
        report.reachedLevels = [...reached]
        report.timeline.push({
          action: 'promoted',
          level: 'admin',
          actor: req.user._id,
          actorName: req.user.name,
          actorRole: req.user.role,
          note: note || 'Promoted by Class Advisor; no active HOD assigned, escalated directly to Admin.',
        })
        await report.save()

        const adminIds = await getActiveSuperadminIds()
        await createNotificationsForUsers({
          recipientIds: adminIds,
          title: `Report Promoted to Admin · ${report.reportCode}`,
          message: `${req.user.name} promoted "${report.title}" (no active HOD; routed to Admin).`,
          category: 'report',
          linkPath: '/dashboard/superadmin/reports',
          metadata: { reportId: getId(report._id), reportCode: report.reportCode },
        })
        await createNotificationsForUsers({
          recipientIds: [report.student],
          title: `Report Escalated to Admin · ${report.reportCode}`,
          message: `Your report "${report.title}" has been escalated to Admin for resolution.`,
          category: 'report',
          linkPath: '/dashboard/student/reports',
          metadata: { reportId: getId(report._id), reportCode: report.reportCode },
        })
      }
    } else if (report.currentLevel === 'hod') {
      const reached = new Set(report.reachedLevels || ['advisor', 'hod'])
      reached.add('hod')
      reached.add('admin')
      report.hod = report.hod || req.user._id
      report.currentLevel = 'admin'
      report.reachedLevels = [...reached]
      report.timeline.push({
        action: 'promoted',
        level: 'admin',
        actor: req.user._id,
        actorName: req.user.name,
        actorRole: req.user.role,
        note: note || `Promoted by HOD (${req.user.name}) to Admin.`,
      })
      await report.save()

      const adminIds = await getActiveSuperadminIds()
      await createNotificationsForUsers({
        recipientIds: adminIds,
        title: `HOD Escalated Report to Admin · ${report.reportCode}`,
        message: `HOD ${req.user.name} promoted "${report.title}" for Admin action.`,
        category: 'report',
        linkPath: '/dashboard/superadmin/reports',
        metadata: { reportId: getId(report._id), reportCode: report.reportCode },
      })
      await createNotificationsForUsers({
        recipientIds: [report.student],
        title: `Report Escalated to Admin · ${report.reportCode}`,
        message: `Your report "${report.title}" was promoted by your HOD to Admin.`,
        category: 'report',
        linkPath: '/dashboard/student/reports',
        metadata: { reportId: getId(report._id), reportCode: report.reportCode },
      })
    }

    const updated = await loadPopulatedReport(report._id)
    emitReportUpdate(updated || report)
    return res.json({ report: updated || report })
  } catch (error) {
    return next(error)
  }
}

async function fixReport(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Report ID is invalid.' })
    }

    const report = await StudentReport.findById(req.params.id)
    if (!report) {
      return res.status(404).json({ message: 'Student report not found.' })
    }

    const { advisorClassIds, hodDeptIds } = await resolveActorScopes(req.user)

    if (!canActAtCurrentLevel(req.user, report, advisorClassIds, hodDeptIds)) {
      return res.status(403).json({
        message: `Only the assigned ${getLevelLabel(report.currentLevel)} can mark this report as fixed.`,
      })
    }

    if (report.status !== 'raised') {
      return res.status(400).json({
        message: `Cannot fix a report that is already ${report.status}.`,
      })
    }

    const note = String(req.body.note || '').trim()
    report.status = 'fixed'
    report.resolvedBy = req.user._id
    report.resolvedByRole = req.user.role
    report.resolvedAt = new Date()
    report.resolutionNote = note
    if (report.currentLevel === 'hod' && !report.hod) {
      report.hod = req.user._id
    }
    report.timeline.push({
      action: 'fixed',
      level: report.currentLevel,
      actor: req.user._id,
      actorName: req.user.name,
      actorRole: req.user.role,
      note: note || `Marked as fixed by ${getLevelLabel(report.currentLevel)} (${req.user.name}).`,
    })

    await report.save()

    await createNotificationsForUsers({
      recipientIds: [report.student],
      title: `Report Fixed · ${report.reportCode}`,
      message: `Your report "${report.title}" has been marked Fixed by ${getLevelLabel(report.currentLevel)} (${req.user.name}).`,
      category: 'report',
      linkPath: '/dashboard/student/reports',
      metadata: { reportId: getId(report._id), reportCode: report.reportCode },
    })

    const updated = await loadPopulatedReport(report._id)
    emitReportUpdate(updated || report)
    return res.json({ report: updated || report })
  } catch (error) {
    return next(error)
  }
}

async function cancelReport(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Report ID is invalid.' })
    }

    const report = await StudentReport.findById(req.params.id)
    if (!report) {
      return res.status(404).json({ message: 'Student report not found.' })
    }

    const { advisorClassIds, hodDeptIds } = await resolveActorScopes(req.user)

    if (!canCancelReport(req.user, report, advisorClassIds, hodDeptIds)) {
      return res.status(403).json({
        message: 'You do not have permission to cancel this report at its current stage.',
      })
    }

    if (report.status !== 'raised') {
      return res.status(400).json({
        message: `This report is already ${report.status}.`,
      })
    }

    const note = String(req.body.note || '').trim()
    const isSelfCancelled = isStudentRole(req.user.role)
    report.status = 'cancelled'
    report.cancelledBy = req.user._id
    report.cancelledByRole = req.user.role
    report.cancelledAt = new Date()
    report.cancelledReason = note
    report.timeline.push({
      action: 'cancelled',
      level: report.currentLevel,
      actor: req.user._id,
      actorName: req.user.name,
      actorRole: req.user.role,
      note:
        note ||
        (isSelfCancelled
          ? `Report cancelled by student (${req.user.name}).`
          : `Report cancelled by ${getLevelLabel(report.currentLevel)} (${req.user.name}).`),
    })

    await report.save()

    if (isSelfCancelled) {
      if (report.currentLevel === 'advisor' && report.advisor) {
        await createNotificationsForUsers({
          recipientIds: [report.advisor],
          title: `Report Cancelled by Student · ${report.reportCode}`,
          message: `${req.user.name} cancelled "${report.title}".`,
          category: 'report',
          linkPath: '/dashboard/teacher/reports',
          metadata: { reportId: getId(report._id), reportCode: report.reportCode },
        })
      } else if (report.currentLevel === 'hod' && report.hod) {
        await createNotificationsForUsers({
          recipientIds: [report.hod],
          title: `Report Cancelled by Student · ${report.reportCode}`,
          message: `${req.user.name} cancelled "${report.title}".`,
          category: 'report',
          linkPath: '/dashboard/hod/reports',
          metadata: { reportId: getId(report._id), reportCode: report.reportCode },
        })
      } else if (report.currentLevel === 'admin') {
        const adminIds = await getActiveSuperadminIds()
        await createNotificationsForUsers({
          recipientIds: adminIds,
          title: `Report Cancelled by Student · ${report.reportCode}`,
          message: `${req.user.name} cancelled "${report.title}".`,
          category: 'report',
          linkPath: '/dashboard/superadmin/reports',
          metadata: { reportId: getId(report._id), reportCode: report.reportCode },
        })
      }
    } else {
      await createNotificationsForUsers({
        recipientIds: [report.student],
        title: `Report Cancelled · ${report.reportCode}`,
        message: `Your report "${report.title}" was cancelled at ${getLevelLabel(report.currentLevel)} stage${note ? `: ${note}` : '.'}`,
        category: 'report',
        linkPath: '/dashboard/student/reports',
        metadata: { reportId: getId(report._id), reportCode: report.reportCode },
      })
    }

    const updated = await loadPopulatedReport(report._id)
    emitReportUpdate(updated || report)
    return res.json({ report: updated || report })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  cancelReport,
  createStudentReport,
  fixReport,
  getReportById,
  listReports,
  promoteReport,
}
