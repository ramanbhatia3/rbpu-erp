const express = require('express')
const { body } = require('express-validator')
const settingsController = require('../controllers/settingsController')
const { protect, authorizeRoles } = require('../middleware/authMiddleware')
const checkValidation = require('../utils/authValidation')
const { defaultMarksComponents } = require('../utils/markingScheme')

const router = express.Router()

router.get(
  '/',
  protect,
  authorizeRoles('superadmin', 'hod', 'teacher'),
  settingsController.getSettings,
)

router.put(
  '/',
  protect,
  authorizeRoles('superadmin'),
  body('attendanceThreshold')
    .isFloat({ min: 0, max: 100 })
    .withMessage('Attendance threshold must be between 0 and 100.')
    .toFloat(),
  body('passingPercentage')
    .isFloat({ min: 0, max: 100 })
    .withMessage('Passing percentage must be between 0 and 100.')
    .toFloat(),
  ...['oddSemesterStart', 'oddSemesterEnd', 'evenSemesterStart', 'evenSemesterEnd'].map((field) =>
    body(field)
      .optional({ values: 'falsy' })
      .matches(/^\d{4}-\d{2}-\d{2}$/)
      .withMessage(`${field} must use YYYY-MM-DD format.`),
  ),
  body('minSemesterLectures')
    .optional()
    .isInt({ min: 1, max: 500 })
    .withMessage('Minimum semester lectures must be between 1 and 500.')
    .toInt(),
  body('defaultTheoryWeeklyLectures')
    .optional()
    .isInt({ min: 1, max: 12 })
    .withMessage('Default theory weekly lectures must be between 1 and 12.')
    .toInt(),
  body('defaultLabWeeklyLectures')
    .optional()
    .isInt({ min: 1, max: 12 })
    .withMessage('Default lab weekly lectures must be between 1 and 12.')
    .toInt(),
  body('marksComponents')
    .optional()
    .custom((components) =>
      Array.isArray(components) &&
      components.length === defaultMarksComponents.length &&
      defaultMarksComponents.every((configured, index) =>
        components[index]?.name === configured.name &&
        Number(components[index]?.maxMarks) === configured.maxMarks &&
        components[index]?.group === configured.group,
      ),
    )
    .withMessage('The 100-mark grading components are fixed and cannot be changed.'),
  checkValidation,
  settingsController.updateSettings,
)

module.exports = router
