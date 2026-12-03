const express = require('express')
const dashboardController = require('../controllers/dashboardController')
const { protect, authorizeRoles } = require('../middleware/authMiddleware')

const router = express.Router()

router.get(
  '/overview',
  protect,
  authorizeRoles('superadmin', 'hod', 'teacher'),
  dashboardController.getDashboardOverview,
)

module.exports = router
