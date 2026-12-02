const express = require('express')
const { body, query } = require('express-validator')
const announcementController = require('../controllers/announcementController')
const { protect, authorizeRoles } = require('../middleware/authMiddleware')
const checkValidation = require('../utils/authValidation')

const router = express.Router()
const canRead = [protect, authorizeRoles('superadmin', 'hod', 'teacher', 'student')]
const canPost = [protect, authorizeRoles('superadmin', 'hod', 'teacher')]

router.get(
  '/',
  ...canRead,
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be between 1 and 100.'),
  checkValidation,
  announcementController.listAnnouncements,
)

router.post(
  '/',
  ...canPost,
  body('title')
    .trim()
    .notEmpty()
    .withMessage('Title is required.')
    .isLength({ max: 150 })
    .withMessage('Title must be 150 characters or fewer.'),
  body('message')
    .trim()
    .notEmpty()
    .withMessage('Message is required.')
    .isLength({ max: 5000 })
    .withMessage('Message must be 5000 characters or fewer.'),
  body('visibility')
    .isIn(['university', 'department', 'class'])
    .withMessage('Select a valid announcement scope.'),
  body('department')
    .optional({ values: 'falsy' })
    .isMongoId()
    .withMessage('Select a valid department.'),
  body('class')
    .if(body('visibility').equals('class'))
    .isMongoId()
    .withMessage('Select a valid class.'),
  body('targetRoles')
    .optional()
    .isArray({ min: 1 })
    .withMessage('Select at least one target audience role.'),
  body('targetRoles.*')
    .optional()
    .isIn(['hod', 'teacher', 'student'])
    .withMessage('Invalid target role specified.'),
  checkValidation,
  announcementController.createAnnouncement,
)

module.exports = router
