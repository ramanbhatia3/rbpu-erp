const express = require('express')
const { body } = require('express-validator')
const authController = require('../controllers/authController')
const { protect, authorizeRoles } = require('../middleware/authMiddleware')
const checkValidation = require('../utils/authValidation')

const router = express.Router()

router.post(
  '/login',
  body('email')
    .trim()
    .normalizeEmail()
    .isEmail()
    .withMessage('Enter a valid email address.'),
  body('password').isString().notEmpty().withMessage('Password is required.'),
  checkValidation,
  authController.login,
)

router.get('/me', protect, authController.getMe)

const trimIfString = (value) => (typeof value === 'string' ? value.trim() : value)

router.patch(
  '/profile',
  protect,
  authorizeRoles('student'),
  body('studentProfile')
    .isObject()
    .withMessage('Student profile details must be provided.'),
  body('studentProfile')
    .custom((profile) => {
      if (!profile || typeof profile !== 'object') return false

      const allowedFields = [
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
      return Object.keys(profile).every((field) => allowedFields.includes(field))
    })
    .withMessage('Student profile contains an unsupported field.'),
  body('studentProfile.gender')
    .customSanitizer((value) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
    .optional({ values: 'falsy' })
    .isIn(['male', 'female'])
    .withMessage('Select a valid gender.'),
  body('studentProfile.mobileNumber')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .custom((value) => {
      const digits = value.replace(/\D/g, '')
      return /^\+?[0-9\s().-]+$/.test(value) && digits.length >= 7 && digits.length <= 15
    })
    .withMessage('Enter a valid mobile number.'),
  body('studentProfile.guardianPhone')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .custom((value) => {
      const digits = value.replace(/\D/g, '')
      return /^\+?[0-9\s().-]+$/.test(value) && digits.length >= 7 && digits.length <= 15
    })
    .withMessage('Enter a valid parent or guardian phone number.'),
  body('studentProfile.dateOfBirth')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isISO8601()
    .withMessage('Enter a valid date of birth.')
    .bail()
    .custom((value) => new Date(value) < new Date())
    .withMessage('Date of birth must be in the past.')
    .toDate(),
  body('studentProfile.currentAddress')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 500 })
    .withMessage('Current address must be 500 characters or fewer.'),
  body('studentProfile.permanentAddress')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 500 })
    .withMessage('Permanent address must be 500 characters or fewer.'),
  body('studentProfile.fatherName')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 100 })
    .withMessage("Father's name must be 100 characters or fewer."),
  body('studentProfile.motherName')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 100 })
    .withMessage("Mother's name must be 100 characters or fewer."),
  body('studentProfile.guardianName')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 100 })
    .withMessage('Parent or guardian name must be 100 characters or fewer.'),
  body('studentProfile.bloodGroup')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isIn(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'])
    .withMessage('Select a valid blood group.'),
  body('studentProfile.class10Board')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 100 })
    .withMessage('Class 10 board must be 100 characters or fewer.'),
  body('studentProfile.class10Percentage')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isFloat({ min: 0, max: 100 })
    .withMessage('Class 10 percentage must be between 0 and 100.')
    .toFloat(),
  body('studentProfile.class12Board')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 100 })
    .withMessage('Class 12 board must be 100 characters or fewer.'),
  body('studentProfile.class12Percentage')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isFloat({ min: 0, max: 100 })
    .withMessage('Class 12 percentage must be between 0 and 100.')
    .toFloat(),
  body('studentProfile.favoriteSports')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 200 })
    .withMessage('Favorite sports must be 200 characters or fewer.'),
  body('studentProfile.hobbies')
    .customSanitizer(trimIfString)
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 200 })
    .withMessage('Hobbies must be 200 characters or fewer.'),
  checkValidation,
  authController.updateStudentProfile,
)

router.put(
  '/change-password',
  protect,
  authorizeRoles('superadmin'),
  body('currentPassword')
    .isString()
    .notEmpty()
    .withMessage('Current password is required.'),
  body('newPassword')
    .isString()
    .bail()
    .isLength({ min: 8 })
    .withMessage('New password must be at least 8 characters.')
    .custom((password) => Buffer.byteLength(password, 'utf8') <= 72)
    .withMessage('New password must be no more than 72 bytes.'),
  checkValidation,
  authController.changePassword,
)

module.exports = router
