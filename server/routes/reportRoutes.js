const express = require('express')
const { body, param, query } = require('express-validator')
const reportController = require('../controllers/reportController')
const { protect, authorizeRoles } = require('../middleware/authMiddleware')
const {
  REPORT_CATEGORIES,
  REPORT_LEVELS,
  REPORT_PRIORITIES,
  REPORT_STATUSES,
} = require('../models/StudentReport')
const checkValidation = require('../utils/authValidation')

const router = express.Router()

const noteValidation = body('note')
  .optional({ values: 'falsy' })
  .isString()
  .trim()
  .isLength({ max: 1000 })
  .withMessage('Remark must be 1000 characters or fewer.')

router.get(
  '/',
  protect,
  query('status')
    .optional({ values: 'falsy' })
    .isIn(REPORT_STATUSES)
    .withMessage('Invalid status filter.'),
  query('currentLevel')
    .optional({ values: 'falsy' })
    .isIn(REPORT_LEVELS)
    .withMessage('Invalid escalation stage filter.'),
  query('category')
    .optional({ values: 'falsy' })
    .isIn(REPORT_CATEGORIES)
    .withMessage('Invalid category filter.'),
  query('priority')
    .optional({ values: 'falsy' })
    .isIn(REPORT_PRIORITIES)
    .withMessage('Invalid priority filter.'),
  query('department')
    .optional({ values: 'falsy' })
    .isMongoId()
    .withMessage('Department ID is invalid.'),
  query('search')
    .optional({ values: 'falsy' })
    .isString()
    .trim()
    .isLength({ max: 100 })
    .withMessage('Search query must be 100 characters or fewer.'),
  checkValidation,
  reportController.listReports,
)

router.post(
  '/',
  protect,
  authorizeRoles('student'),
  body('title')
    .trim()
    .isLength({ min: 3, max: 160 })
    .withMessage('Problem title must be between 3 and 160 characters.'),
  body('category')
    .isIn(REPORT_CATEGORIES)
    .withMessage('Select a valid problem category.'),
  body('priority')
    .optional({ values: 'falsy' })
    .isIn(REPORT_PRIORITIES)
    .withMessage('Select a valid priority level.'),
  body('description')
    .trim()
    .isLength({ min: 10, max: 2000 })
    .withMessage('Problem description must be between 10 and 2000 characters.'),
  checkValidation,
  reportController.createStudentReport,
)

router.get(
  '/:id',
  protect,
  param('id').isMongoId().withMessage('Report ID is invalid.'),
  checkValidation,
  reportController.getReportById,
)

router.patch(
  '/:id/promote',
  protect,
  authorizeRoles('teacher', 'hod'),
  param('id').isMongoId().withMessage('Report ID is invalid.'),
  noteValidation,
  checkValidation,
  reportController.promoteReport,
)

router.patch(
  '/:id/fix',
  protect,
  authorizeRoles('teacher', 'hod', 'superadmin'),
  param('id').isMongoId().withMessage('Report ID is invalid.'),
  noteValidation,
  checkValidation,
  reportController.fixReport,
)

router.patch(
  '/:id/cancel',
  protect,
  param('id').isMongoId().withMessage('Report ID is invalid.'),
  noteValidation,
  checkValidation,
  reportController.cancelReport,
)

module.exports = router
