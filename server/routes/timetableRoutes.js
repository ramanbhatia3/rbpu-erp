const express = require('express')
const { body, param, query } = require('express-validator')
const timetableController = require('../controllers/timetableController')
const { protect, authorizeRoles } = require('../middleware/authMiddleware')
const checkValidation = require('../utils/authValidation')
const { ROOM_TYPE_ENUM, normalizeRoomType } = require('../utils/roomTypes')

const router = express.Router()
const canRead = [protect, authorizeRoles('superadmin', 'hod', 'teacher')]
const superadminOnly = [protect, authorizeRoles('superadmin')]

router.get('/config', ...canRead, timetableController.getConfiguration)
router.put(
  '/config',
  ...superadminOnly,
  body('startTime').optional().matches(/^\d{2}:\d{2}$/).withMessage('Start time must use HH:MM format.'),
  body('endTime').optional().matches(/^\d{2}:\d{2}$/).withMessage('End time must use HH:MM format.'),
  body('lectureDuration').optional().isInt({ min: 15, max: 180 }).withMessage('Lecture duration must be between 15 and 180 minutes.'),
  body('slotGapMinutes').optional().isInt({ min: 0, max: 10 }).withMessage('Transition offset must be between 0 and 10 minutes.'),
  body('numberOfPeriods').optional().isInt({ min: 1, max: 12 }).withMessage('Number of lectures must be between 1 and 12.'),
  body('minDailyPeriodsPerClass').optional().isInt({ min: 1, max: 12 }).withMessage('Minimum daily lectures per class must be between 1 and 12.'),
  body('maxDailyPeriodsPerClass').optional().isInt({ min: 1, max: 12 }).withMessage('Maximum daily lectures per class must be between 1 and 12.'),
  body('maxDailyPeriodsPerTeacher').optional().isInt({ min: 1, max: 12 }).withMessage('Maximum daily periods must be between 1 and 12.'),
  body('autoFillLibraryGaps').optional().isBoolean(),
  body('workingDays').optional().isArray({ min: 1 }).withMessage('Working days are required when provided.'),
  body('customRules').optional().isString().trim().isLength({ max: 500 }),
  checkValidation,
  timetableController.updateConfiguration,
)

router.get(
  '/rooms',
  ...canRead,
  query('department').optional().isMongoId().withMessage('Department ID is invalid.'),
  checkValidation,
  timetableController.listRooms,
)

router.post(
  '/rooms',
  ...superadminOnly,
  body('name').trim().notEmpty().withMessage('Room name is required.').isLength({ max: 100 }),
  body('capacity').optional({ values: 'falsy' }).isInt({ min: 1, max: 1000 }).withMessage('Room capacity must be between 1 and 1000.').toInt(),
  body('type').optional().customSanitizer((val) => normalizeRoomType(val)).isIn(ROOM_TYPE_ENUM).withMessage('Select a valid room type.'),
  body('department').optional({ values: 'falsy' }).isMongoId().withMessage('Select a valid department.'),
  body('sharedDepartments').optional().isArray(),
  body('sharedDepartments.*').optional().isMongoId().withMessage('Shared department ID is invalid.'),
  body('isAvailable').optional().isBoolean(),
  checkValidation,
  timetableController.createRoom,
)

router.put(
  '/rooms/:id',
  ...superadminOnly,
  param('id').isMongoId().withMessage('Room ID is invalid.'),
  body('name').optional().trim().notEmpty().isLength({ max: 100 }),
  body('capacity').optional().isInt({ min: 1, max: 1000 }).toInt(),
  body('type').optional().customSanitizer((val) => normalizeRoomType(val)).isIn(ROOM_TYPE_ENUM).withMessage('Select a valid room type.'),
  body('department').optional({ nullable: true }).custom((val) => val === '' || val === null || /^[0-9a-fA-F]{24}$/.test(String(val))),
  body('sharedDepartments').optional().isArray(),
  body('sharedDepartments.*').optional().isMongoId(),
  body('isAvailable').optional().isBoolean(),
  checkValidation,
  timetableController.updateRoom,
)

router.delete(
  '/rooms/:id',
  ...superadminOnly,
  param('id').isMongoId().withMessage('Room ID is invalid.'),
  checkValidation,
  timetableController.deleteRoom,
)

router.get(
  '/classes/:classId/data',
  protect,
  authorizeRoles('superadmin', 'hod', 'teacher', 'student'),
  param('classId').isMongoId().withMessage('Class ID is invalid.'),
  checkValidation,
  timetableController.getClassTimetableData,
)

router.get(
  '/classes/:classId',
  protect,
  authorizeRoles('superadmin', 'hod', 'teacher', 'student'),
  param('classId').isMongoId().withMessage('Class ID is invalid.'),
  checkValidation,
  timetableController.listClassTimetable,
)

router.patch(
  '/classes/:classId/status',
  ...superadminOnly,
  param('classId').isMongoId().withMessage('Class ID is invalid.'),
  body('status').isIn(['draft', 'published']).withMessage('Status must be draft or published.'),
  checkValidation,
  timetableController.updateClassTimetableStatus,
)

router.post(
  '/validate',
  ...canRead,
  body('classId').optional().isMongoId().withMessage('Class ID is invalid.'),
  body('classIds').optional().isArray({ min: 1 }),
  body('classIds.*').optional().isMongoId().withMessage('Each class ID must be valid.'),
  body('departmentId').optional().isMongoId().withMessage('Department ID is invalid.'),
  body().custom((val) => Boolean(val?.classId || val?.departmentId || (Array.isArray(val?.classIds) && val.classIds.length > 0)))
    .withMessage('Provide a classId, classIds, or departmentId.'),
  checkValidation,
  timetableController.validateTimetableData,
)

router.post(
  '/generate',
  ...superadminOnly,
  body('classId').optional().isMongoId().withMessage('Class ID is invalid.'),
  body('classIds').optional().isArray({ min: 1 }),
  body('classIds.*').optional().isMongoId().withMessage('Each class ID must be valid.'),
  body('departmentId').optional().isMongoId().withMessage('Department ID is invalid.'),
  body().custom((val) => Boolean(val?.classId || val?.departmentId || (Array.isArray(val?.classIds) && val.classIds.length > 0)))
    .withMessage('Provide a classId, classIds, or departmentId.'),
  body('academicSession').optional().trim().isLength({ max: 20 }).withMessage('Academic session is too long.'),
  body('overwritePublished').optional().isBoolean(),
  checkValidation,
  timetableController.generateClassTimetable,
)

router.put(
  '/entries/:id',
  ...superadminOnly,
  param('id').isMongoId().withMessage('Timetable entry ID is invalid.'),
  body('entryType').optional().isIn(['lecture', 'lab', 'library']),
  body('day').optional().trim().notEmpty(),
  body('period').optional().isInt({ min: 1, max: 12 }).toInt(),
  body('teacherId').optional({ values: 'falsy' }).isMongoId(),
  body('roomId').optional({ values: 'falsy' }).isMongoId(),
  body('subjectId').optional({ values: 'falsy' }).isMongoId(),
  checkValidation,
  timetableController.updateTimetableEntry,
)

router.get(
  '/faculty/:facultyId',
  ...canRead,
  param('facultyId').isMongoId().withMessage('Faculty ID is invalid.'),
  checkValidation,
  timetableController.listFacultyTimetable,
)

router.get('/conflicts', ...superadminOnly, timetableController.getConflicts)

router.post(
  '/revalidate',
  ...superadminOnly,
  body('classId').optional().isMongoId().withMessage('Class ID is invalid.'),
  body('departmentId').optional().isMongoId().withMessage('Department ID is invalid.'),
  body().custom((val) => Boolean(val?.classId || val?.departmentId))
    .withMessage('Provide a classId or departmentId to revalidate.'),
  checkValidation,
  timetableController.revalidateTimetables,
)

router.get(
  '/classes/:classId/versions',
  ...canRead,
  param('classId').isMongoId().withMessage('Class ID is invalid.'),
  checkValidation,
  timetableController.listClassVersions,
)

router.get(
  '/classes/:classId/versions/compare',
  ...canRead,
  param('classId').isMongoId().withMessage('Class ID is invalid.'),
  query('fromId').trim().notEmpty().withMessage('Provide fromId version to compare.'),
  query('toId').trim().notEmpty().withMessage('Provide toId version to compare.'),
  checkValidation,
  timetableController.compareClassVersions,
)

router.post(
  '/classes/:classId/versions/:versionId/restore',
  ...superadminOnly,
  param('classId').isMongoId().withMessage('Class ID is invalid.'),
  param('versionId').isMongoId().withMessage('Version ID is invalid.'),
  checkValidation,
  timetableController.restoreClassVersion,
)

module.exports = router
