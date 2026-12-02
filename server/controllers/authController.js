const jwt = require('jsonwebtoken')
const User = require('../models/User')
const Class = require('../models/Class')
const { getStudentAcademicProgress } = require('../utils/studentAcademic')
const { synchronizeStudentPlacement } = require('../utils/studentPlacement')
const { isFacultyRole } = require('../utils/roles')

async function getUserInfo(user) {
  if (user.role === 'student') {
    await synchronizeStudentPlacement(user)
  }

  const isClassAdvisor =
    isFacultyRole(user.role) &&
    Boolean(await Class.exists({ advisor: user._id }))

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
    class: user.class,
    section: user.section,
    rollNo: user.rollNo,
    isFirstLogin: user.isFirstLogin,
    isActive: user.isActive,
    isClassAdvisor,
    ...(user.role === 'student'
      ? {
          program: user.program,
          startingYear: user.startingYear,
          ...getStudentAcademicProgress(user.startingYear),
          studentProfile: user.studentProfile
            ? user.studentProfile.toObject()
            : {},
        }
      : {}),
  }
}

async function login(req, res, next) {
  try {
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({ message: 'Authentication is not configured.' })
    }

    const email = req.body.email.toLowerCase()
    const user = await User.findOne({ email }).select('+password')

    if (
      !user ||
      !user.isActive ||
      !(await user.comparePassword(req.body.password))
    ) {
      return res.status(401).json({ message: 'Email or password is incorrect.' })
    }

    const token = jwt.sign(
      { sub: user.id },
      process.env.JWT_SECRET,
      { expiresIn: '7d' },
    )

    return res.json({
      token,
      user: await getUserInfo(user),
    })
  } catch (error) {
    next(error)
  }
}

async function getMe(req, res, next) {
  try {
    return res.json({ user: await getUserInfo(req.user) })
  } catch (error) {
    next(error)
  }
}

async function updateStudentProfile(req, res, next) {
  try {
    if (req.user.role !== 'student') {
      return res.status(403).json({ message: 'Only students can update student profile details.' })
    }

    const fields = [
      'gender',
      'mobileNumber',
      'dateOfBirth',
      'currentAddress',
      'permanentAddress',
      'fatherName',
      'motherName',
      'guardianName',
      'guardianPhone',
      'bloodGroup',
      'class10Board',
      'class10Percentage',
      'class12Board',
      'class12Percentage',
      'favoriteSports',
      'hobbies',
    ]
    const studentProfile = req.user.studentProfile?.toObject() || {}

    fields.forEach((field) => {
      if (Object.hasOwn(req.body.studentProfile, field)) {
        const value = req.body.studentProfile[field]
        if (field === 'gender') {
          studentProfile[field] = value ? String(value) : ''
        } else {
          studentProfile[field] = value === '' || value === null ? undefined : value
        }
      }
    })

    req.user.studentProfile = studentProfile
    await req.user.save()

    return res.json({
      message: 'Student profile updated successfully.',
      user: await getUserInfo(req.user),
    })
  } catch (error) {
    return next(error)
  }
}

async function changePassword(req, res, next) {
  try {
    const user = await User.findById(req.user.id).select('+password')

    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'The account is unavailable.' })
    }

    const passwordMatches = await user.comparePassword(
      req.body.currentPassword,
    )

    if (!passwordMatches) {
      return res.status(400).json({
        message: 'The current password is incorrect.',
      })
    }

    user.password = req.body.newPassword
    user.isFirstLogin = false
    await user.save()

    return res.json({
      message: 'Password changed successfully.',
      user: await getUserInfo(user),
    })
  } catch (error) {
    next(error)
  }
}

module.exports = { login, getMe, updateStudentProfile, changePassword }
