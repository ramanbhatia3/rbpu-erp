const express = require('express')
const multer = require('multer')
const { body, param, query } = require('express-validator')
const syllabusController = require('../controllers/syllabusController')
const { protect, authorizeRoles } = require('../middleware/authMiddleware')
const checkValidation = require('../utils/authValidation')

const router = express.Router()
const superadminOnly = [protect, authorizeRoles('superadmin')]
const canReadAndMark = [protect, authorizeRoles('superadmin', 'hod', 'teacher')]
const canRead = [protect, authorizeRoles('superadmin', 'hod', 'teacher', 'student')]

const uploadSyllabus = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /\.(pdf|txt|md|csv)$/i.test(file.originalname || '')
    if (!allowed) {
      return cb(new Error('Only .pdf, .txt, .md, and .csv syllabus files are supported.'))
    }
    return cb(null, true)
  },
})

function handleSyllabusUpload(req, res, next) {
  uploadSyllabus.single('file')(req, res, (error) => {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: 'Syllabus file must be 5 MB or smaller.' })
    }
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    return next()
  })
}

router.post(
  '/extract',
  ...superadminOnly,
  handleSyllabusUpload,
  syllabusController.extractSyllabus,
)

router.post(
  '/calculate',
  ...canReadAndMark,
  body('classId').isMongoId().withMessage('Select a valid class.'),
  body('requiredHours').optional({ values: 'falsy' }).isFloat({ min: 0, max: 500 }).withMessage('Required hours must be between 0 and 500.').toFloat(),
  body('minimumLectures').optional({ values: 'falsy' }).isInt({ min: 0, max: 1000 }).toInt(),
  body('semesterStartDate').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/),
  body('semesterEndDate').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/),
  checkValidation,
  syllabusController.calculateLectureRequirements,
)

router.get(
  '/',
  ...canRead,
  query('department').optional().isMongoId(),
  query('class').optional().isMongoId(),
  checkValidation,
  syllabusController.listSyllabi,
)

router.post(
  '/approve',
  ...superadminOnly,
  body('classId').isMongoId().withMessage('Select a valid class.'),
  body('semesterStartDate').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/),
  body('semesterEndDate').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/),
  body('subjects').isArray({ min: 1 }).withMessage('Include at least one subject in the syllabus plan.'),
  body('subjects.*.subject').isMongoId().withMessage('Each syllabus item must map to a class subject.'),
  body('subjects.*.requiredHours').optional({ values: 'falsy' }).isFloat({ min: 0, max: 500 }).withMessage('Required hours must be between 0 and 500.').toFloat(),
  body('subjects.*.minimumLectures').optional({ values: 'falsy' }).isInt({ min: 1, max: 1000 }).withMessage('Minimum semester lectures must be at least 1.').toInt(),
  body('subjects.*.weeklyTarget').optional({ values: 'falsy' }).isInt({ min: 1, max: 30 }).withMessage('Weekly target must be at least 1.').toInt(),
  body('subjects.*.units').optional().isArray(),
  body('syncWeeklyPeriods').optional().isBoolean(),
  checkValidation,
  syllabusController.approveSyllabusPlan,
)

router.get(
  '/progress',
  ...canRead,
  query('department').optional().isMongoId(),
  query('class').optional().isMongoId(),
  query('semester').optional().isInt({ min: 1, max: 8 }),
  checkValidation,
  syllabusController.getSyllabusProgress,
)

router.patch(
  '/plans/:planId',
  ...superadminOnly,
  param('planId').isMongoId().withMessage('Lecture plan ID is invalid.'),
  body('requiredHours').optional().isFloat({ min: 0, max: 500 }).toFloat(),
  body('minimumLectures').optional().isInt({ min: 1, max: 1000 }).toInt(),
  body('weeklyTarget').optional().isInt({ min: 1, max: 30 }).toInt(),
  body('semesterStartDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  body('semesterEndDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  body('syncWeeklyPeriods').optional().isBoolean(),
  checkValidation,
  syllabusController.updateLecturePlan,
)

router.post(
  '/plans/:planId/complete',
  ...canReadAndMark,
  param('planId').isMongoId().withMessage('Lecture plan ID is invalid.'),
  body('lecturesCount').optional().isInt({ min: 1, max: 12 }).toInt(),
  body('topicCovered').trim().notEmpty().withMessage('Topic covered is required.').isLength({ max: 300 }),
  body('unitTitle').optional().trim().isLength({ max: 200 }),
  body('date').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/),
  checkValidation,
  syllabusController.logCompletedLecture,
)

router.post(
  '/notify-behind',
  protect,
  authorizeRoles('superadmin', 'hod'),
  body('department').optional({ values: 'falsy' }).isMongoId().withMessage('Department ID is invalid.'),
  body('classId').optional({ values: 'falsy' }).isMongoId().withMessage('Class ID is invalid.'),
  checkValidation,
  syllabusController.notifyBehindScheduleTeachers,
)

module.exports = router
