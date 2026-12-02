const Announcement = require('../models/Announcement')
const Class = require('../models/Class')
const Department = require('../models/Department')
const Subject = require('../models/Subject')
const { emitScopedAnnouncement } = require('../socket')
const { getDeptId, isFacultyRole } = require('../utils/roles')

const ROLE_ORDER = ['hod', 'teacher', 'student']

function getId(value) {
  return String(value?._id || value || '').trim()
}

function normalizeTargetRoles(rawRoles, fallback) {
  const list = Array.isArray(rawRoles) && rawRoles.length > 0 ? rawRoles : fallback
  const unique = new Set(list.map((r) => String(r || '').trim()).filter((r) => ROLE_ORDER.includes(r)))
  return ROLE_ORDER.filter((r) => unique.has(r))
}

function isSameRoleSet(roles, expected) {
  return roles.length === expected.length && expected.every((r, idx) => roles[idx] === r)
}

async function getFacultyClassIds(userId) {
  const [advisorClasses, teachingSubjects] = await Promise.all([
    Class.find({ advisor: userId }).distinct('_id'),
    Subject.find({ teacher: userId }).distinct('class'),
  ])
  return [
    ...new Set([
      ...advisorClasses.map((id) => getId(id)),
      ...teachingSubjects.map((id) => getId(id)),
    ]),
  ]
}

async function createAnnouncement(req, res, next) {
  try {
    const role = req.user.role
    if (role === 'student') {
      return res.status(403).json({ message: 'Students are not allowed to post announcements.' })
    }

    const { title, message, visibility } = req.body
    let department
    let classId
    let resolvedTargetRoles

    if (role === 'superadmin') {
      const normalized = normalizeTargetRoles(req.body.targetRoles, ['hod', 'teacher', 'student'])
      const allowedAdminSets = [
        ['hod'],
        ['hod', 'teacher'],
        ['hod', 'teacher', 'student'],
      ]
      if (!allowedAdminSets.some((set) => isSameRoleSet(normalized, set))) {
        return res.status(400).json({
          message: 'Admin visibility must be HODs only, HOD & Teachers, or HOD, Teachers & Students.',
        })
      }
      resolvedTargetRoles = normalized

      if (visibility === 'department') {
        if (!req.body.department) {
          return res.status(400).json({ message: 'Select a valid department.' })
        }
        department = req.body.department
        const exists = await Department.exists({ _id: department })
        if (!exists) {
          return res.status(404).json({ message: 'Department not found.' })
        }
      } else if (visibility === 'class') {
        classId = req.body.class
        const targetClass = await Class.findById(classId).select('_id department')
        if (!targetClass) {
          return res.status(404).json({ message: 'Class not found.' })
        }
        department = targetClass.department
      }
    } else if (role === 'hod') {
      const hodDeptId = getDeptId(req.user)
      if (!hodDeptId) {
        return res.status(403).json({ message: 'Your HOD account is not assigned to a department.' })
      }
      if (!['department', 'class'].includes(visibility)) {
        return res.status(403).json({
          message: 'HODs can only post announcements for their own department or a class within it.',
        })
      }

      const normalized = normalizeTargetRoles(req.body.targetRoles, ['teacher', 'student'])
      if (normalized.length === 0 || normalized.some((r) => !['teacher', 'student'].includes(r))) {
        return res.status(403).json({
          message: 'HOD announcements can only target teachers or students.',
        })
      }
      resolvedTargetRoles = normalized

      if (visibility === 'department') {
        if (req.body.department && String(req.body.department) !== hodDeptId) {
          return res.status(403).json({ message: 'You can only post announcements for your own department.' })
        }
        department = hodDeptId
      } else {
        classId = req.body.class
        const targetClass = await Class.findById(classId).select('_id department')
        if (!targetClass) {
          return res.status(404).json({ message: 'Class not found.' })
        }
        if (getId(targetClass.department) !== hodDeptId) {
          return res.status(403).json({
            message: 'You can only post announcements for classes in your department.',
          })
        }
        department = targetClass.department
      }
    } else if (role === 'teacher') {
      if (visibility !== 'class') {
        return res.status(403).json({
          message: 'Teachers can only post announcements for their assigned classes.',
        })
      }

      const requestedRoles = normalizeTargetRoles(req.body.targetRoles, ['student'])
      if (!isSameRoleSet(requestedRoles, ['student'])) {
        return res.status(403).json({
          message: 'Teachers can only post class announcements visible to students.',
        })
      }
      resolvedTargetRoles = ['student']

      classId = req.body.class
      const [targetClass, assignedClassIds] = await Promise.all([
        Class.findById(classId).select('_id department'),
        getFacultyClassIds(req.user._id),
      ])
      if (!targetClass) {
        return res.status(404).json({ message: 'Class not found.' })
      }
      if (!assignedClassIds.includes(getId(targetClass._id))) {
        return res.status(403).json({
          message: 'You can only post announcements for classes you teach or advise.',
        })
      }
      department = targetClass.department
    } else {
      return res.status(403).json({ message: 'You do not have permission to post announcements.' })
    }

    const announcement = await Announcement.create({
      title,
      message,
      visibility,
      department: department || undefined,
      class: classId || undefined,
      targetRoles: resolvedTargetRoles,
      createdBy: req.user._id,
    })

    await announcement.populate([
      { path: 'department', select: 'name code' },
      { path: 'class', select: 'name semester section' },
      { path: 'createdBy', select: 'name role' },
    ])

    const payloadObj = announcement.toObject ? announcement.toObject() : announcement
    emitScopedAnnouncement(payloadObj)

    return res.status(201).json({ announcement })
  } catch (error) {
    return next(error)
  }
}

function buildAudienceRoleCondition(role) {
  return {
    $or: [
      { targetRoles: role },
      { targetRoles: { $exists: false } },
      { targetRoles: { $size: 0 } },
    ],
  }
}

async function listAnnouncements(req, res, next) {
  try {
    let filter = {}
    const role = req.user.role

    if (role === 'superadmin') {
      filter = {}
    } else if (role === 'hod') {
      const hodDeptId = getDeptId(req.user)
      const [deptClassIds, facultyClassIds] = await Promise.all([
        hodDeptId
          ? Class.find({ department: hodDeptId }).distinct('_id').then((ids) => ids.map(getId))
          : Promise.resolve([]),
        getFacultyClassIds(req.user._id),
      ])
      const classIds = [...new Set([...deptClassIds, ...facultyClassIds])]

      const scopeBranches = [{ visibility: 'university' }]
      if (hodDeptId) {
        scopeBranches.push({ visibility: 'department', department: hodDeptId })
      }
      if (classIds.length) {
        scopeBranches.push({ visibility: 'class', class: { $in: classIds } })
      }

      filter = {
        $or: [
          { createdBy: req.user._id },
          {
            $and: [
              buildAudienceRoleCondition('hod'),
              { $or: scopeBranches },
            ],
          },
        ],
      }
    } else if (role === 'teacher') {
      const classIds = await getFacultyClassIds(req.user._id)
      const scopeBranches = [{ visibility: 'university' }]

      if (req.user.department) {
        scopeBranches.push({
          visibility: 'department',
          department: req.user.department,
        })
      }
      if (classIds.length) {
        scopeBranches.push({
          visibility: 'class',
          class: { $in: classIds },
        })
      }

      filter = {
        $or: [
          { createdBy: req.user._id },
          {
            $and: [
              buildAudienceRoleCondition('teacher'),
              { $or: scopeBranches },
            ],
          },
        ],
      }
    } else if (role === 'student') {
      const scopeBranches = [{ visibility: 'university' }]

      if (req.user.department) {
        scopeBranches.push({
          visibility: 'department',
          department: req.user.department,
        })
      }
      if (req.user.class) {
        scopeBranches.push({
          visibility: 'class',
          class: req.user.class,
        })
      }

      filter = {
        $and: [
          buildAudienceRoleCondition('student'),
          { $or: scopeBranches },
        ],
      }
    } else if (!isFacultyRole(role)) {
      return res.status(403).json({ message: 'You do not have permission.' })
    }

    const requestedLimit = Number(req.query.limit) || 100
    const announcements = await Announcement.find(filter)
      .populate('department', 'name code')
      .populate('class', 'name semester section')
      .populate('createdBy', 'name role')
      .sort({ createdAt: -1 })
      .limit(requestedLimit)

    return res.json({ announcements })
  } catch (error) {
    return next(error)
  }
}

module.exports = { createAnnouncement, listAnnouncements }
