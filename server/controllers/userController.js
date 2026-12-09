const crypto = require('crypto')
const Class = require('../models/Class')
const Department = require('../models/Department')
const FeeReceipt = require('../models/FeeReceipt')
const Marks = require('../models/Marks')
const Notification = require('../models/Notification')
const StudentReport = require('../models/StudentReport')
const Subject = require('../models/Subject')
const User = require('../models/User')
const { emitToUser } = require('../socket')
const { calculateMarks, calculatePerformance, getMarksSettings } = require('../utils/calculations')
const {
  STANDARD_FEES,
  feeNames,
  getComputedAcademicFee,
  getSemesterFees,
  getStudentServices,
  normalizeFeeCategory,
  normalizeFeeDiscountPercent,
  normalizeReceiptNo,
} = require('../utils/studentServices')
const { getStudentAcademicProgress } = require('../utils/studentAcademic')
const {
  findStudentPlacement,
  getStudentProgramCode,
  synchronizeAllStudentPlacements,
  synchronizeStudentPlacement,
} = require('../utils/studentPlacement')
const { FACULTY_ROLES, getDeptId, isFacultyRole, isHodRole } = require('../utils/roles')

const userFields = 'name email role department class program section rollNo startingYear isActive studentServices studentProfile'

// Escape special regex characters before using user input in a MongoDB $regex search.
function escapeSearchRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function createDefaultPassword() {
  return crypto.randomBytes(12).toString('base64url')
}

function isDuplicateEmail(error) {
  return error.code === 11000 && error.keyPattern?.email
}

function sendUserError(error, res, next) {
  if (isDuplicateEmail(error)) {
    return res.status(409).json({ message: 'A user with this email already exists.' })
  }

  return next(error)
}

function formatManagedUser(user) {
  const record = user.toObject ? user.toObject() : user
  return user.role === 'student'
    ? { ...record, ...getStudentAcademicProgress(user.startingYear) }
    : record
}

async function validateDepartmentAndClass({ role, department, classId }) {
  const departmentExists = await Department.exists({ _id: department })
  if (!departmentExists) return 'Department was not found.'

  if (role === 'student' && classId) {
    const classRecord = await Class.findById(classId).select('department name')
    if (!classRecord) return 'Class was not found.'
    if (String(classRecord.department) !== String(department)) {
      return 'The selected class must belong to the selected department.'
    }
    if (!getStudentProgramCode(classRecord.name)) {
      return 'Student class must be a CSE, IT, ME, or CE program class.'
    }
  }

  return null
}

async function listUsers(req, res, next) {
  try {
    if (!req.query.role || req.query.role === 'student') {
      await synchronizeAllStudentPlacements()
    }

    const filter = { role: { $in: ['hod', 'teacher', 'student'] } }

    if (req.query.role === 'faculty') {
      filter.role = { $in: FACULTY_ROLES }
    } else if (req.query.role) {
      filter.role = req.query.role
    }

    if (isHodRole(req.user.role)) {
      const hodDeptId = getDeptId(req.user)
      if (!hodDeptId) {
        return res.status(403).json({ message: 'Your HOD account is not assigned to a department.' })
      }
      if (req.query.department && String(req.query.department) !== hodDeptId) {
        return res.status(403).json({ message: 'You can only view users within your department.' })
      }
      filter.department = hodDeptId
    } else if (req.query.department) {
      const deptDoc = await Department.findById(req.query.department).select('hod').lean()
      filter.$or = deptDoc?.hod
        ? [{ department: req.query.department }, { _id: deptDoc.hod }]
        : [{ department: req.query.department }]
    }

    if (req.query.class) {
      if (['faculty', 'teacher', 'hod'].includes(req.query.role)) {
        const [subjectTeachers, classRecord] = await Promise.all([
          Subject.find({ class: req.query.class }).distinct('teacher'),
          Class.findById(req.query.class).select('advisor').lean(),
        ])
        const facultyIds = [
          ...new Set([
            ...subjectTeachers.map((id) => String(id)),
            ...(classRecord?.advisor ? [String(classRecord.advisor)] : []),
          ]),
        ]
        filter._id = { $in: facultyIds }
      } else {
        filter.class = req.query.class
      }
    }
    if (req.query.active === 'true') filter.isActive = true
    if (req.query.active === 'false') filter.isActive = false

    const search = req.query.search?.trim()
    if (search) {
      const escaped = escapeSearchRegex(search)
      filter.$and = [
        { $or: [{ name: { $regex: escaped, $options: 'i' } }, { email: { $regex: escaped, $options: 'i' } }, { rollNo: { $regex: escaped, $options: 'i' } }] },
      ]
    }

    const users = await User.find(filter)
      .select(userFields)
      .populate('department', 'name code')
      .populate('class', 'name semester section academicYear')
      .sort({ name: 1 })

    return res.json({ users: users.map(formatManagedUser) })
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
      if (req.query.department && String(req.query.department) !== hodDeptId) {
        return res.status(403).json({ message: 'You can only view teachers in your department.' })
      }
      filter.department = hodDeptId
    } else if (req.query.department) {
      const deptDoc = await Department.findById(req.query.department).select('hod').lean()
      filter.$or = deptDoc?.hod
        ? [{ department: req.query.department }, { _id: deptDoc.hod }]
        : [{ department: req.query.department }]
    }

    const teachers = await User.find(filter)
      .select('name email role department')
      .sort({ name: 1 })

    return res.json({ teachers })
  } catch (error) {
    return next(error)
  }
}

async function createUser(req, res, next) {
  try {
    const {
      name,
      email,
      role,
      department,
      class: classId,
      section,
      rollNo,
      startingYear,
      password,
    } = req.body

    if (!['hod', 'teacher', 'student'].includes(role)) {
      return res.status(400).json({ message: 'Only HOD, teacher, and student accounts can be created here.' })
    }

    const relationError = await validateDepartmentAndClass({
      role,
      department,
      classId,
    })
    if (relationError) return res.status(400).json({ message: relationError })

    let studentPlacement
    let program
    if (role === 'student') {
      const classRecord = await Class.findById(classId).select('name section')
      program = getStudentProgramCode(classRecord?.name)
      studentPlacement = await findStudentPlacement(program, startingYear, new Date(), classRecord?.section || '')
      if (!studentPlacement.placement) {
        return res.status(400).json({ message: 'A valid starting year is required for student placement.' })
      }
    }

    const user = await User.create({
      name,
      email,
      role,
      department: studentPlacement?.department?._id || department,
      ...(role === 'student'
        ? {
            class: studentPlacement.classRecord._id,
            program,
            section,
            rollNo,
            startingYear,
          }
        : {}),
      password,
      isFirstLogin: false,
    })
    await user.populate([
      { path: 'department', select: 'name code' },
      { path: 'class', select: 'name semester academicYear' },
    ])

    return res.status(201).json({
      user: formatManagedUser(user),
    })
  } catch (error) {
    return sendUserError(error, res, next)
  }
}

async function updateUser(req, res, next) {
  try {
    const user = await User.findById(req.params.id)
    if (!user || !['hod', 'teacher', 'student'].includes(user.role)) {
      return res.status(404).json({ message: 'Managed user not found.' })
    }

    if (
      isFacultyRole(user.role) &&
      ['class', 'section', 'rollNo', 'startingYear'].some(
        (field) => req.body[field] !== undefined,
      )
    ) {
      return res.status(400).json({
        message: 'Class, section, roll number, and starting year only apply to student accounts.',
      })
    }

    const updates = {}
    for (const field of [
      'name',
      'email',
      'department',
      'class',
      'section',
      'rollNo',
      'startingYear',
    ]) {
      if (req.body[field] !== undefined) updates[field] = req.body[field]
    }
    if (req.body.role !== undefined && isFacultyRole(user.role) && isFacultyRole(req.body.role)) {
      updates.role = req.body.role
    }

    const role = updates.role || user.role
    const department = updates.department || user.department
    const classId = role === 'student' ? updates.class || user.class : undefined

    if (
      isFacultyRole(role) &&
      updates.department &&
      String(updates.department) !== String(user.department) &&
      (await Class.exists({ advisor: user._id }))
    ) {
      return res.status(409).json({
        message: "Reassign this teacher's class advisor duties before changing departments.",
      })
    }

    const relationError = await validateDepartmentAndClass({
      role,
      department,
      classId,
    })
    if (relationError) return res.status(400).json({ message: relationError })

    if (role === 'student' && updates.class) {
      const classRecord = await Class.findById(updates.class).select('name')
      const program = getStudentProgramCode(classRecord?.name)
      if (!program) {
        return res.status(400).json({
          message: 'Student class must be a CSE, IT, ME, or CE program class.',
        })
      }
      updates.program = program
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'Provide at least one user field to update.' })
    }

    Object.assign(user, updates)
    if (role === 'student') await synchronizeStudentPlacement(user)
    await user.save()
    if (updates.role === 'teacher') {
      await Department.updateMany({ hod: user._id }, { $unset: { hod: 1 } })
    }
    await user.populate([
      { path: 'department', select: 'name code' },
      { path: 'class', select: 'name semester academicYear' },
    ])

    return res.json({ user: formatManagedUser(user) })
  } catch (error) {
    return sendUserError(error, res, next)
  }
}

async function setUserStatus(req, res, next) {
  try {
    const user = await User.findById(req.params.id)
    if (!user || !['hod', 'teacher', 'student'].includes(user.role)) {
      return res.status(404).json({ message: 'Managed user not found.' })
    }

    if (
      isFacultyRole(user.role) &&
      !req.body.isActive &&
      (await Class.exists({ advisor: user._id }))
    ) {
      return res.status(409).json({
        message: "Reassign this teacher's classes before deactivating the account.",
      })
    }

    user.isActive = req.body.isActive
    await user.save()

    return res.json({
      message: user.isActive ? 'User reactivated.' : 'User suspended.',
      user: formatManagedUser(user),
    })
  } catch (error) {
    return next(error)
  }
}

async function setUserPassword(req, res, next) {
  try {
    const user = await User.findById(req.params.id)
    if (!user || !['hod', 'teacher', 'student'].includes(user.role)) {
      return res.status(404).json({ message: 'Managed user not found.' })
    }

    user.password = req.body.password
    user.isFirstLogin = false
    await user.save()

    return res.json({
      message: 'Password updated by an administrator.',
      user: { id: user.id, name: user.name, email: user.email },
    })
  } catch (error) {
    return next(error)
  }
}

async function removeStudentFromClass(req, res, next) {
  try {
    const user = await User.findById(req.params.id)
    if (!user || user.role !== 'student') {
      return res.status(404).json({ message: 'Student account not found.' })
    }
    if (!user.class) {
      return res.status(400).json({ message: 'This student is not assigned to a class.' })
    }

    user.class = null
    await user.save()
    await user.populate('department', 'name code')

    return res.json({
      message: 'Student removed from the class.',
      user: formatManagedUser(user),
    })
  } catch (error) {
    return next(error)
  }
}

// Parse a single CSV line, preserving commas inside double-quoted values.
function parseCsvLine(line) {
  const fields = []
  let field = ''
  let quoted = false

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]
    const isEscapedQuote = character === '"' && quoted && line[index + 1] === '"'

    if (isEscapedQuote) {
      field += '"'
      index += 1
    } else if (character === '"') {
      quoted = !quoted
    } else if (character === ',' && !quoted) {
      fields.push(field.trim())
      field = ''
    } else {
      field += character
    }
  }

  if (quoted) throw new Error('CSV contains an unclosed quoted field.')
  fields.push(field.trim())
  return fields
}

async function uploadStudentsCsv(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Choose a CSV file to upload.' })
    }
    if (!req.file.originalname.toLowerCase().endsWith('.csv')) {
      return res.status(400).json({ message: 'The uploaded file must have a .csv extension.' })
    }

    // Remove the UTF-8 BOM marker if exported from Excel before splitting lines.
    const content = req.file.buffer.toString('utf8').replace(/^\uFEFF/, '')
    const lines = content.split(/\r?\n/).filter((line) => line.trim())
    const requiredHeaders = [
      'name',
      'email',
      'departmentCode',
      'className',
      'semester',
      'section',
      'academicYear',
      'rollNo',
      'startingYear',
    ]

    if (lines.length < 2) {
      return res.status(400).json({ message: 'CSV must contain a header and at least one student row.' })
    }

    const headers = parseCsvLine(lines[0]).map((header) => header.trim())
    if (
      headers.length !== requiredHeaders.length ||
      !requiredHeaders.every((header, index) => headers[index] === header)
    ) {
      return res.status(400).json({
        message: `CSV headers must be exactly: ${requiredHeaders.join(', ')}`,
      })
    }

    if (lines.length > 501) {
      return res.status(400).json({ message: 'Upload a maximum of 500 students per CSV.' })
    }

    const rows = lines.slice(1).map((line, index) => {
      const values = parseCsvLine(line)
      if (
        values.length !== headers.length ||
        values.some((value, fieldIndex) =>
          headers[fieldIndex] !== 'section' && !value,
        )
      ) {
        throw new Error(`CSV row ${index + 2} must contain all required values.`)
      }

      const row = {}
      for (let fieldIndex = 0; fieldIndex < headers.length; fieldIndex += 1) {
        row[headers[fieldIndex]] = values[fieldIndex]
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
        throw new Error(`CSV row ${index + 2} has an invalid email address.`)
      }
      if (!/^\d+$/.test(row.semester) || Number(row.semester) < 1 || Number(row.semester) > 8) {
        throw new Error(`CSV row ${index + 2} must use a semester from 1 to 8.`)
      }
      if (!/^\d{4}$/.test(row.startingYear) || Number(row.startingYear) < 2000 || Number(row.startingYear) > 2100) {
        throw new Error(`CSV row ${index + 2} must use a valid starting year from 2000 to 2100.`)
      }

      return {
        ...row,
        email: row.email.toLowerCase(),
        semester: Number(row.semester),
        startingYear: Number(row.startingYear),
      }
    })

    const emails = rows.map((row) => row.email)
    if (new Set(emails).size !== emails.length) {
      return res.status(400).json({ message: 'CSV contains duplicate email addresses.' })
    }
    const existingUsers = await User.find({ email: { $in: emails } }).select('email')
    if (existingUsers.length) {
      return res.status(409).json({
        message: `These email addresses already exist: ${existingUsers.map((user) => user.email).join(', ')}`,
      })
    }

    const departmentCodes = [...new Set(rows.map((row) => row.departmentCode.toUpperCase()))]
    const departments = await Department.find({ code: { $in: departmentCodes } }).select('_id code')
    const departmentsByCode = new Map(departments.map((department) => [department.code, department]))
    const classes = []

    for (const row of rows) {
      const department = departmentsByCode.get(row.departmentCode.toUpperCase())
      if (!department) {
        throw new Error(`Department code ${row.departmentCode} was not found.`)
      }

      const matchingClasses = await Class.find({
        department: department._id,
        name: row.className,
        semester: row.semester,
        academicYear: row.academicYear,
      }).select('_id')

      if (matchingClasses.length === 0) {
        throw new Error(`Class "${row.className}" (semester ${row.semester}, academic year ${row.academicYear}) was not found for ${row.departmentCode}.`)
      }
      if (matchingClasses.length > 1) {
        throw new Error(`More than one class matches "${row.className}" (semester ${row.semester}, academic year ${row.academicYear}) for ${row.departmentCode}; resolve the duplicate classes before importing students.`)
      }

      const placement = await findStudentPlacement(
        row.className,
        row.startingYear,
      )
      if (!placement.placement) {
        throw new Error(`CSV row for ${row.email} has no valid student placement.`)
      }

      classes.push({ row, placement })
    }

    const targetRollNumbers = classes.map(
      ({ row, placement }) => `${placement.department._id}:${row.rollNo}`,
    )
    if (new Set(targetRollNumbers).size !== classes.length) {
      return res.status(400).json({ message: 'CSV contains duplicate roll numbers in a department.' })
    }

    for (const { row, placement } of classes) {
      const existingRollNumber = await User.exists({
        role: 'student',
        department: placement.department._id,
        rollNo: row.rollNo,
      })
      if (existingRollNumber) {
        return res.status(409).json({ message: `Roll number ${row.rollNo} already exists in the destination department.` })
      }
    }

    const createdUsers = []
    for (const { row, placement } of classes) {
      const defaultPassword = createDefaultPassword()
      const user = await User.create({
        name: row.name,
        email: row.email,
        role: 'student',
        department: placement.department._id,
        class: placement.classRecord._id,
        program: placement.placement.program,
        section: row.section,
        rollNo: row.rollNo,
        startingYear: row.startingYear,
        password: defaultPassword,
        isFirstLogin: false,
      })
      createdUsers.push({
        id: user.id,
        name: user.name,
        email: user.email,
        defaultPassword,
      })
    }

    return res.status(201).json({
      message: `${createdUsers.length} students created.`,
      users: createdUsers,
    })
  } catch (error) {
    if (error instanceof Error && !error.name.startsWith('Mongo')) {
      return res.status(400).json({ message: error.message })
    }
    return sendUserError(error, res, next)
  }
}

async function assignClassAdvisor(req, res, next) {
  try {
    const classRecord = await Class.findById(req.params.classId)
    if (!classRecord) {
      return res.status(404).json({ message: 'Class not found.' })
    }

    const { advisor } = req.body
    if (advisor) {
      const deptRecord = await Department.findById(classRecord.department).select('hod').lean()
      const isDeptHodUser = deptRecord?.hod && String(deptRecord.hod) === String(advisor)
      const teacher = await User.findOne({
        _id: advisor,
        role: { $in: FACULTY_ROLES },
        ...(isDeptHodUser ? {} : { department: classRecord.department }),
        isActive: true,
      })

      if (!teacher) {
        return res.status(400).json({
          message: "Choose an active faculty member from this class's department.",
        })
      }
    }

    classRecord.advisor = advisor || null
    await classRecord.save()

    if (StudentReport.db?.readyState === 1) {
      await StudentReport.updateMany(
        {
          class: classRecord._id,
          status: 'raised',
          currentLevel: 'advisor',
        },
        { $set: { advisor: classRecord.advisor } },
      )
    }

    await classRecord.populate([
      { path: 'department', select: 'name code' },
      { path: 'advisor', select: 'name email role' },
    ])

    return res.json({ class: classRecord })
  } catch (error) {
    return next(error)
  }
}

async function dispatchNotificationSafe(recipientIds, payload) {
  try {
    const cleanIds = [...new Set((recipientIds || []).map((id) => String(id || '')).filter(Boolean))]
    if (!cleanIds.length) return
    const docs = await Notification.insertMany(
      cleanIds.map((recipient) => ({
        recipient,
        title: payload.title,
        message: payload.message,
        category: 'system',
        linkPath: payload.linkPath || '',
        metadata: payload.metadata || {},
      })),
    )
    for (const doc of docs) {
      emitToUser(doc.recipient, 'notification:new', { notification: doc })
    }
  } catch {
    // Notifications must never fail core fee transactions.
  }
}

async function getMyStudentServices(req, res, next) {
  try {
    const receipts = await FeeReceipt.find({ student: req.user._id })
      .populate('verifiedBy', 'name')
      .sort({ paidDate: -1, createdAt: -1 })
      .lean()

    return res.json({
      services: getStudentServices(req.user),
      receipts,
    })
  } catch (error) {
    return next(error)
  }
}

async function updateStudentServices(req, res, next) {
  try {
    const user = await User.findOne({
      _id: req.params.id,
      role: 'student',
    })
    if (!user) {
      return res.status(404).json({ message: 'Student account not found.' })
    }

    const services = user.studentServices?.toObject ? user.studentServices.toObject() : { ...(user.studentServices || {}) }
    const assignedHostel = req.body.hostel !== undefined
      ? req.body.hostel || ''
      : services.hostel || ''
    if (req.body.hostelRoom?.trim() && !assignedHostel) {
      return res.status(400).json({
        message: 'Assign a hostel before assigning a hostel room.',
      })
    }

    if (req.body.hostel !== undefined) {
      const hostel = assignedHostel
      if (hostel !== services.hostel) services.hostelRoom = ''
      services.hostel = hostel
    }
    if (req.body.hostelRoom !== undefined) services.hostelRoom = req.body.hostelRoom
    if (req.body.usesTransport !== undefined) {
      services.usesTransport = req.body.usesTransport
    }
    if (req.body.feeCategory !== undefined) {
      services.feeCategory = normalizeFeeCategory(req.body.feeCategory)
    }
    if (req.body.feeDiscountPercent !== undefined) {
      services.feeDiscountPercent = normalizeFeeDiscountPercent(req.body.feeDiscountPercent)
    }

    const planChanged = req.body.feeCategory !== undefined || req.body.feeDiscountPercent !== undefined
    const hostelChanged = req.body.hostel !== undefined
    const transportChanged = req.body.usesTransport !== undefined
    if (Array.isArray(services.semesterFees) && services.semesterFees.length > 0 && (planChanged || hostelChanged || transportChanged)) {
      const nextAcademic = getComputedAcademicFee(services)
      const nextHostel = services.hostel ? STANDARD_FEES.hostel : 0
      const nextTransport = services.usesTransport ? STANDARD_FEES.transportation : 0
      services.semesterFees = services.semesterFees.map((entry) => {
        const item = entry.toObject ? entry.toObject() : { ...entry }
        if (planChanged && (item.academicPaid || 0) === 0) {
          item.assessedAcademic = nextAcademic
        }
        if (hostelChanged && (item.hostelPaid || 0) === 0) {
          item.assessedHostel = nextHostel
        }
        if (transportChanged && (item.transportationPaid || 0) === 0) {
          item.assessedTransportation = nextTransport
        }
        return item
      })
    }

    user.studentServices = services
    await user.save()
    return res.json({
      message: 'Student fee plan, hostel, and transport settings updated.',
      services: getStudentServices(user),
    })
  } catch (error) {
    return next(error)
  }
}

async function updateStudentSemesterFees(req, res, next) {
  try {
    const user = await User.findOne({
      _id: req.params.id,
      role: 'student',
    })
    if (!user) {
      return res.status(404).json({ message: 'Student account not found.' })
    }

    const semester = Number(req.params.semester)
    const currentFees = getSemesterFees(user, semester)
    const exceedsFee = feeNames.find(
      (name) => req.body.paid[name] > currentFees.fees[name].amount,
    )
    if (exceedsFee) {
      return res.status(400).json({
        message: `The recorded ${exceedsFee} payment cannot exceed its semester fee of ${currentFees.fees[exceedsFee].amount}.`,
      })
    }

    const receiptNo = normalizeReceiptNo(req.body.receiptNo)
    const semesterFees = (user.studentServices?.semesterFees || []).map((item) =>
      item.toObject ? item.toObject() : { ...item },
    )
    const record = semesterFees.find((item) => item.semester === semester)
    const prevPaid = {
      academic: record?.academicPaid || 0,
      hostel: record?.hostelPaid || 0,
      transportation: record?.transportationPaid || 0,
      exam: record?.examPaid || 0,
    }
    const delta = Object.fromEntries(
      feeNames.map((name) => [
        name,
        Math.max(0, Number(((Number(req.body.paid[name]) || 0) - prevPaid[name]).toFixed(2))),
      ]),
    )
    const deltaTotal = feeNames.reduce((sum, name) => sum + delta[name], 0)
    const newTotal = feeNames.reduce((sum, name) => sum + (Number(req.body.paid[name]) || 0), 0)

    let createdReceipt = null
    if (receiptNo) {
      const receiptAmounts = deltaTotal > 0 ? delta : req.body.paid
      const receiptTotal = feeNames.reduce((sum, name) => sum + (Number(receiptAmounts[name]) || 0), 0)
      if (receiptTotal <= 0) {
        return res.status(400).json({
          message: 'Total paid amount must be greater than ₹0 when assigning a fee receipt.',
        })
      }
      const existingReceipt = await FeeReceipt.findOne({
        receiptNo,
        status: { $in: ['pending', 'approved'] },
      }).select('_id').lean()
      if (existingReceipt) {
        return res.status(409).json({
          message: `Receipt number "${receiptNo}" is already recorded or pending verification.`,
        })
      }
      createdReceipt = await FeeReceipt.create({
        receiptNo,
        student: user._id,
        semester,
        requestType: 'admin_entry',
        source: 'admin',
        status: 'approved',
        amounts: Object.fromEntries(
          feeNames.map((name) => [name, Number(receiptAmounts[name]) || 0]),
        ),
        totalAmount: Number(receiptTotal.toFixed(2)),
        paymentMode: req.body.paymentMode || 'cash',
        paidDate: req.body.paidDate ? new Date(req.body.paidDate) : new Date(),
        remarks: req.body.remarks?.trim() || '',
        submittedBy: req.user._id,
        verifiedBy: req.user._id,
        verifiedAt: new Date(),
      })
    } else if (newTotal === 0) {
      // Allow zeroing payments without requiring a receipt number.
    }

    if (!user.studentServices) user.studentServices = {}
    const paidAmounts = {
      academicPaid: req.body.paid.academic,
      hostelPaid: req.body.paid.hostel,
      transportationPaid: req.body.paid.transportation,
      examPaid: req.body.paid.exam,
    }
    const assessedAmounts = {
      assessedAcademic: currentFees.fees.academic.amount,
      assessedHostel: currentFees.fees.hostel.amount,
      assessedTransportation: currentFees.fees.transportation.amount,
      assessedExam: currentFees.fees.exam.amount,
    }
    if (record) {
      Object.assign(record, paidAmounts)
      for (const [field, amount] of Object.entries(assessedAmounts)) {
        if (record[field] === undefined) record[field] = amount
      }
    } else {
      semesterFees.push({ semester, ...paidAmounts, ...assessedAmounts })
    }
    user.studentServices.semesterFees = semesterFees
    await user.save()

    const receipts = await FeeReceipt.find({ student: user._id })
      .populate('verifiedBy', 'name')
      .sort({ paidDate: -1, createdAt: -1 })
      .lean()

    return res.json({
      message: createdReceipt
        ? `Semester ${semester} payment recorded under receipt ${createdReceipt.receiptNo}.`
        : `Semester ${semester} fee payments updated.`,
      services: getStudentServices(user),
      receipt: createdReceipt,
      receipts,
    })
  } catch (error) {
    if (error?.code === 11000 && error.keyPattern?.receiptNo) {
      return res.status(409).json({
        message: 'This receipt number already exists. Offline receipt numbers must be unique.',
      })
    }
    return next(error)
  }
}

async function submitMyFeeClaim(req, res, next) {
  try {
    const semester = Number(req.body.semester)
    const requestType = req.body.requestType
    const receiptNo = normalizeReceiptNo(req.body.receiptNo)
    const rawAmounts = req.body.amounts || {}
    const amounts = Object.fromEntries(
      feeNames.map((name) => [name, Math.max(0, Number(rawAmounts[name]) || 0)]),
    )
    const totalAmount = Number(
      feeNames.reduce((sum, name) => sum + amounts[name], 0).toFixed(2),
    )

    const currentFees = getSemesterFees(req.user, semester)
    if (requestType === 'receipt_claim') {
      if (!receiptNo) {
        return res.status(400).json({ message: 'Enter your unique offline fee receipt number.' })
      }
      if (totalAmount <= 0) {
        return res.status(400).json({ message: 'Enter the paid fee amount shown on your offline receipt.' })
      }
      const exceeds = feeNames.find((name) => amounts[name] > currentFees.fees[name].balance)
      if (exceeds) {
        return res.status(400).json({
          message: `Claimed ${exceeds} amount exceeds the Semester ${semester} unpaid balance of ₹${currentFees.fees[exceeds].balance}.`,
        })
      }
    }

    if (receiptNo) {
      const existing = await FeeReceipt.findOne({
        receiptNo,
        status: { $in: ['pending', 'approved'] },
      }).select('_id status').lean()
      if (existing) {
        return res.status(409).json({
          message: `Receipt number "${receiptNo}" is already recorded or pending verification.`,
        })
      }
    }

    const created = await FeeReceipt.create({
      ...(receiptNo ? { receiptNo } : {}),
      student: req.user._id,
      semester,
      requestType,
      source: 'student_claim',
      status: 'pending',
      amounts,
      totalAmount,
      paymentMode: req.body.paymentMode || 'cash',
      paidDate: req.body.paidDate ? new Date(req.body.paidDate) : new Date(),
      remarks: req.body.remarks?.trim() || '',
      submittedBy: req.user._id,
    })

    const admins = await User.find({ role: 'superadmin', isActive: true }).select('_id').lean()
    await dispatchNotificationSafe(
      admins.map((item) => item._id),
      {
        title: requestType === 'receipt_claim'
          ? `Fee Receipt Verification · ${req.user.rollNo || req.user.name}`
          : `Fee Query Raised · ${req.user.rollNo || req.user.name}`,
        message: receiptNo
          ? `${req.user.name} submitted offline receipt ${receiptNo} for Semester ${semester} (₹${totalAmount}).`
          : `${req.user.name} raised a fee discrepancy query for Semester ${semester}.`,
        linkPath: '/dashboard/superadmin/fees-hostel',
        metadata: { receiptId: String(created._id), semester },
      },
    )

    return res.status(201).json({
      message: requestType === 'receipt_claim'
        ? `Offline receipt ${receiptNo} submitted for admin verification.`
        : 'Your fee request has been sent to the accounts office.',
      receipt: created,
    })
  } catch (error) {
    if (error?.code === 11000 && error.keyPattern?.receiptNo) {
      return res.status(409).json({
        message: 'This receipt number is already recorded or awaiting verification.',
      })
    }
    return next(error)
  }
}

async function listFeeReceipts(req, res, next) {
  try {
    const filter = {}
    if (req.query.status && req.query.status !== 'all') {
      filter.status = req.query.status
    }
    if (req.query.source && req.query.source !== 'all') {
      filter.source = req.query.source
    }
    if (req.query.semester) {
      filter.semester = Number(req.query.semester)
    }
    if (req.query.studentId) {
      filter.student = req.query.studentId
    }

    const search = req.query.search?.trim()
    if (search) {
      const escaped = escapeSearchRegex(search)
      const matchingStudents = await User.find({
        role: 'student',
        $or: [
          { name: { $regex: escaped, $options: 'i' } },
          { rollNo: { $regex: escaped, $options: 'i' } },
          { email: { $regex: escaped, $options: 'i' } },
        ],
      }).distinct('_id')
      filter.$or = [
        { receiptNo: { $regex: escaped, $options: 'i' } },
        { remarks: { $regex: escaped, $options: 'i' } },
        ...(matchingStudents.length ? [{ student: { $in: matchingStudents } }] : []),
      ]
    }

    const [receipts, pendingCount] = await Promise.all([
      FeeReceipt.find(filter)
        .populate({
          path: 'student',
          select: 'name rollNo email department class startingYear studentServices',
          populate: [
            { path: 'department', select: 'name code' },
            { path: 'class', select: 'name semester section' },
          ],
        })
        .populate('verifiedBy', 'name')
        .sort({ status: 1, createdAt: -1 })
        .limit(200)
        .lean(),
      FeeReceipt.countDocuments({ status: 'pending' }),
    ])

    return res.json({ receipts, pendingCount })
  } catch (error) {
    return next(error)
  }
}

async function reviewFeeReceipt(req, res, next) {
  try {
    const receipt = await FeeReceipt.findById(req.params.receiptId)
    if (!receipt) {
      return res.status(404).json({ message: 'Fee receipt request not found.' })
    }
    if (receipt.status !== 'pending') {
      return res.status(400).json({ message: 'This fee request has already been reviewed.' })
    }

    const { action } = req.body
    const adminRemarks = req.body.adminRemarks?.trim() || ''

    if (action === 'reject') {
      receipt.status = 'rejected'
      receipt.adminRemarks = adminRemarks || 'Rejected after accounts verification.'
      receipt.verifiedBy = req.user._id
      receipt.verifiedAt = new Date()
      await receipt.save()

      await dispatchNotificationSafe([receipt.student], {
        title: `Fee Request Rejected · Semester ${receipt.semester}`,
        message: receipt.adminRemarks,
        linkPath: '/dashboard/student/fees',
        metadata: { receiptId: String(receipt._id), semester: receipt.semester },
      })

      return res.json({ message: 'Fee receipt request rejected.', receipt })
    }

    const finalReceiptNo = normalizeReceiptNo(req.body.receiptNo || receipt.receiptNo)
    if (!finalReceiptNo) {
      return res.status(400).json({
        message: 'Enter or confirm the unique offline receipt number before marking this request paid.',
      })
    }

    const duplicate = await FeeReceipt.findOne({
      _id: { $ne: receipt._id },
      receiptNo: finalReceiptNo,
      status: { $in: ['pending', 'approved'] },
    }).select('_id').lean()
    if (duplicate) {
      return res.status(409).json({
        message: `Receipt number "${finalReceiptNo}" is already used by another receipt.`,
      })
    }

    const student = await User.findOne({ _id: receipt.student, role: 'student' })
    if (!student) {
      return res.status(404).json({ message: 'Student account for this receipt was not found.' })
    }

    const rawAmounts = req.body.amounts || receipt.amounts || {}
    const approvedAmounts = Object.fromEntries(
      feeNames.map((name) => [name, Math.max(0, Number(rawAmounts[name]) || 0)]),
    )
    const approvedTotal = Number(
      feeNames.reduce((sum, name) => sum + approvedAmounts[name], 0).toFixed(2),
    )
    if (approvedTotal <= 0) {
      return res.status(400).json({
        message: 'Approved fee payment total must be greater than ₹0.',
      })
    }

    const currentFees = getSemesterFees(student, receipt.semester)
    const updatedPaid = {}
    for (const name of feeNames) {
      updatedPaid[name] = Number((currentFees.fees[name].paid + approvedAmounts[name]).toFixed(2))
      if (updatedPaid[name] > currentFees.fees[name].amount) {
        return res.status(400).json({
          message: `Applying ₹${approvedAmounts[name]} to ${name} exceeds Semester ${receipt.semester} fee due of ₹${currentFees.fees[name].amount} (remaining ₹${currentFees.fees[name].balance}).`,
        })
      }
    }

    receipt.receiptNo = finalReceiptNo
    receipt.amounts = approvedAmounts
    receipt.totalAmount = approvedTotal
    receipt.status = 'approved'
    receipt.adminRemarks = adminRemarks || 'Verified against offline fee register.'
    receipt.verifiedBy = req.user._id
    receipt.verifiedAt = new Date()
    await receipt.save()

    try {
      if (!student.studentServices) student.studentServices = {}
      const semesterFees = (student.studentServices.semesterFees || []).map((item) =>
        item.toObject ? item.toObject() : { ...item },
      )
      const record = semesterFees.find((item) => item.semester === receipt.semester)
      const paidFields = {
        academicPaid: updatedPaid.academic,
        hostelPaid: updatedPaid.hostel,
        transportationPaid: updatedPaid.transportation,
        examPaid: updatedPaid.exam,
      }
      const assessedFields = {
        assessedAcademic: currentFees.fees.academic.amount,
        assessedHostel: currentFees.fees.hostel.amount,
        assessedTransportation: currentFees.fees.transportation.amount,
        assessedExam: currentFees.fees.exam.amount,
      }
      if (record) {
        Object.assign(record, paidFields)
        for (const [field, amount] of Object.entries(assessedFields)) {
          if (record[field] === undefined) record[field] = amount
        }
      } else {
        semesterFees.push({ semester: receipt.semester, ...paidFields, ...assessedFields })
      }
      student.studentServices.semesterFees = semesterFees
      await student.save()
    } catch (studentSaveError) {
      receipt.status = 'pending'
      receipt.verifiedBy = undefined
      receipt.verifiedAt = undefined
      await receipt.save()
      throw studentSaveError
    }

    await dispatchNotificationSafe([student._id], {
      title: `Fee Receipt Verified · ${finalReceiptNo}`,
      message: `Your Semester ${receipt.semester} fee payment of ₹${approvedTotal} (Receipt ${finalReceiptNo}) has been marked paid.`,
      linkPath: '/dashboard/student/fees',
      metadata: { receiptId: String(receipt._id), semester: receipt.semester },
    })

    return res.json({
      message: `Receipt ${finalReceiptNo} verified and Semester ${receipt.semester} marked paid.`,
      receipt,
      services: getStudentServices(student),
    })
  } catch (error) {
    if (error?.code === 11000 && error.keyPattern?.receiptNo) {
      return res.status(409).json({
        message: 'This receipt number already exists. Offline receipt numbers must be unique.',
      })
    }
    return next(error)
  }
}

async function getStudentProfileSummary(req, res, next) {
  try {
    const student = await User.findOne({
      _id: req.params.id,
      role: 'student',
    })
      .select(userFields)
      .populate('department', 'name code')
      .populate('class', 'name semester section academicYear')

    if (!student) {
      return res.status(404).json({ message: 'Student account not found.' })
    }

    if (isHodRole(req.user.role)) {
      const hodDeptId = getDeptId(req.user)
      if (!hodDeptId || getDeptId(student) !== hodDeptId) {
        return res.status(403).json({ message: 'You can only view student profiles within your department.' })
      }
    }

    const [settings, markRecords, receipts] = await Promise.all([
      getMarksSettings(),
      Marks.find({ student: student._id })
        .populate('subject', 'name code type isLab credits totalMarks internalMax externalMax')
        .populate('class', 'name semester section academicYear')
        .sort({ semester: 1, academicYear: -1 })
        .lean(),
      FeeReceipt.find({ student: student._id })
        .populate('verifiedBy', 'name')
        .sort({ paidDate: -1, createdAt: -1 })
        .lean(),
    ])

    const performance = calculatePerformance(markRecords, settings)
    const services = getStudentServices(student)
    const formattedStudent = formatManagedUser(student)

    const semesterMap = new Map()
    for (const record of markRecords) {
      const sem = Number(record.semester || record.class?.semester || 1)
      if (!semesterMap.has(sem)) {
        semesterMap.set(sem, {
          semester: sem,
          totalObtained: 0,
          totalMax: 0,
          passedCount: 0,
          failedCount: 0,
          pendingCount: 0,
          subjects: [],
        })
      }
      const calc = calculateMarks(record.components, settings, {
        allowHistorical: true,
        subject: record.subject,
      })
      const bucket = semesterMap.get(sem)
      bucket.totalObtained += calc.total || 0
      bucket.totalMax += calc.maxTotal || 0
      if (calc.result === 'pass') bucket.passedCount += 1
      else if (calc.result === 'fail') bucket.failedCount += 1
      else bucket.pendingCount += 1

      bucket.subjects.push({
        _id: String(record._id),
        name: record.subject?.name || 'Subject',
        code: record.subject?.code || '',
        type: record.subject?.isLab ? 'Practical / Lab' : (record.subject?.type || 'Theory'),
        credits: record.subject?.credits ?? (record.subject?.isLab ? 1 : 3),
        total: Number((calc.total || 0).toFixed(2)),
        maxTotal: Number((calc.maxTotal || 0).toFixed(2)),
        percentage: calc.percentage ?? 0,
        result: calc.result,
      })
    }

    const semesterResults = [...semesterMap.values()]
      .sort((a, b) => a.semester - b.semester)
      .map((sem) => {
        const pct = sem.totalMax > 0 ? Number(((sem.totalObtained / sem.totalMax) * 100).toFixed(2)) : 0
        const status = sem.pendingCount > 0 && sem.passedCount === 0 && sem.failedCount === 0
          ? 'pending'
          : sem.failedCount > 0
            ? 'reappear'
            : 'pass'
        return {
          ...sem,
          totalObtained: Number(sem.totalObtained.toFixed(2)),
          totalMax: Number(sem.totalMax.toFixed(2)),
          percentage: pct,
          cgpa: Number((pct / 10).toFixed(2)),
          status,
        }
      })

    return res.json({
      student: formattedStudent,
      services,
      receipts,
      performance,
      semesterResults,
      passingPercentage: settings.passingPercentage,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  listUsers,
  listTeachers,
  createUser,
  updateUser,
  setUserStatus,
  setUserPassword,
  removeStudentFromClass,
  uploadStudentsCsv,
  assignClassAdvisor,
  getMyStudentServices,
  submitMyFeeClaim,
  listFeeReceipts,
  reviewFeeReceipt,
  updateStudentServices,
  updateStudentSemesterFees,
  getStudentProfileSummary,
}
