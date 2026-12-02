const express = require('express')
const { body, param, query } = require('express-validator')
const facultyController = require('../controllers/facultyController')
const { protect, authorizeRoles } = require('../middleware/authMiddleware')
const checkValidation = require('../utils/authValidation')

const router = express.Router()
const canRead = [protect, authorizeRoles('superadmin', 'hod', 'teacher')]
const superadminOnly = [protect, authorizeRoles('superadmin')]

router.get(
  '/availability',
  ...canRead,
  query('department').optional().isMongoId().withMessage('Department ID is invalid.'),
  checkValidation,
  facultyController.getFacultyAvailability,
)

router.put(
  '/:id/availability',
  ...canRead,
  param('id').isMongoId().withMessage('Teacher ID is invalid.'),
  body('availability').optional().isArray(),
  body('preferredSlots').optional().isArray(),
  body('maxLecturesPerDay').optional().isInt({ min: 1, max: 12 }).toInt(),
  body('maxLecturesPerWeek').optional().isInt({ min: 1, max: 40 }).toInt(),
  body('maxConsecutivePeriods').optional().isInt({ min: 1, max: 12 }).toInt(),
  checkValidation,
  facultyController.updateFacultyAvailability,
)

router.get(
  '/leaves',
  ...canRead,
  query('teacher').optional().isMongoId().withMessage('Teacher ID is invalid.'),
  query('status').optional().isIn(['pending', 'approved', 'rejected']),
  checkValidation,
  facultyController.listLeaves,
)

router.get(
  '/:id/leave-analysis',
  ...canRead,
  param('id').isMongoId().withMessage('Teacher ID is invalid.'),
  query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Valid start date (YYYY-MM-DD) is required.'),
  query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Valid end date (YYYY-MM-DD) is required.'),
  checkValidation,
  facultyController.analyzeLeaveImpact,
)

router.post(
  '/leaves',
  ...canRead,
  body('teacherId').optional().isMongoId().withMessage('Teacher ID is invalid.'),
  body('startDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Valid start date (YYYY-MM-DD) is required.'),
  body('endDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Valid end date (YYYY-MM-DD) is required.'),
  body('reason').trim().notEmpty().withMessage('Leave reason is required.').isLength({ max: 300 }),
  body('substituteTeacherId').optional({ values: 'falsy' }).isMongoId().withMessage('Substitute teacher ID is invalid.'),
  body('status').optional().isIn(['pending', 'approved']),
  body('adminNote').optional().isString().trim().isLength({ max: 300 }),
  checkValidation,
  facultyController.createLeave,
)

router.patch(
  '/leaves/:leaveId',
  ...superadminOnly,
  param('leaveId').isMongoId().withMessage('Leave ID is invalid.'),
  body('status').isIn(['approved', 'rejected']).withMessage('Status must be approved or rejected.'),
  body('substituteTeacherId').optional({ values: 'falsy' }).isMongoId().withMessage('Substitute teacher ID is invalid.'),
  body('adminNote').optional().isString().trim().isLength({ max: 300 }),
  checkValidation,
  facultyController.reviewLeave,
)

router.delete(
  '/leaves/:leaveId',
  ...canRead,
  param('leaveId').isMongoId().withMessage('Leave ID is invalid.'),
  checkValidation,
  facultyController.deleteLeave,
)

module.exports = router
