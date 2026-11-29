const express = require('express')
const { param, query } = require('express-validator')
const notificationController = require('../controllers/notificationController')
const { protect } = require('../middleware/authMiddleware')
const checkValidation = require('../utils/authValidation')

const router = express.Router()

router.get(
  '/',
  protect,
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt(),
  checkValidation,
  notificationController.listMyNotifications,
)

router.patch('/read-all', protect, notificationController.markAllNotificationsRead)

router.patch(
  '/:id/read',
  protect,
  param('id').isMongoId().withMessage('Notification ID is invalid.'),
  checkValidation,
  notificationController.markNotificationRead,
)

module.exports = router
