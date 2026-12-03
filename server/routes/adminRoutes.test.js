const assert = require('node:assert/strict')
const test = require('node:test')
const announcementRoutes = require('./announcementRoutes')
const classRoutes = require('./classRoutes')
const dashboardRoutes = require('./dashboardRoutes')
const settingsRoutes = require('./settingsRoutes')
const syllabusRoutes = require('./syllabusRoutes')
const timetableRoutes = require('./timetableRoutes')
const userRoutes = require('./userRoutes')
const announcementController = require('../controllers/announcementController')
const classController = require('../controllers/classController')
const dashboardController = require('../controllers/dashboardController')
const userController = require('../controllers/userController')
const Announcement = require('../models/Announcement')
const Attendance = require('../models/Attendance')
const Class = require('../models/Class')
const Department = require('../models/Department')
const Event = require('../models/Event')
const FeeReceipt = require('../models/FeeReceipt')
const Marks = require('../models/Marks')
const Notification = require('../models/Notification')
const Room = require('../models/Room')
const Settings = require('../models/Settings')
const Subject = require('../models/Subject')
const SubjectLecturePlan = require('../models/SubjectLecturePlan')
const TeacherLeave = require('../models/TeacherLeave')
const Timetable = require('../models/Timetable')
const TimetableConfiguration = require('../models/TimetableConfiguration')
const TimetableVersion = require('../models/TimetableVersion')
const User = require('../models/User')
const { getActiveSemesterTerm, getActiveTermSemesters } = require('../utils/academicYear')
const { CANONICAL_ROOM_TYPES } = require('../utils/roomTypes')
const {
  ROLE_PRIORITY,
  getDeptId,
  hasMinRole,
  isAdminRole,
  isFacultyRole,
  isHodRole,
  isStudentRole,
} = require('../utils/roles')

const runValidationStack = async (router, method, path, body, params = {}) => {
  const layer = router.stack.find(
    (item) => item.route && item.route.path === path && item.route.methods[method],
  )
  assert.ok(layer, `${method.toUpperCase()} ${path} route should exist`)

  const middlewares = layer.route.stack.slice(2, -1).map((item) => item.handle)
  const req = { body: structuredClone(body), params: structuredClone(params), query: {} }
  let statusCode = 200
  let jsonPayload = null
  let ended = false

  const res = {
    status(code) {
      statusCode = code
      return this
    },
    json(payload) {
      jsonPayload = payload
      ended = true
      return this
    },
  }

  for (const middleware of middlewares) {
    if (ended) break
    await new Promise((resolve, reject) => {
      let settled = false
      const done = (err) => {
        if (settled) return
        settled = true
        if (err) reject(err)
        else resolve()
      }

      try {
        const result = middleware(req, res, done)
        if (ended) {
          done()
        } else if (result && typeof result.then === 'function') {
          result.then(() => {
            if (ended) done()
          }, reject)
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  return { req, statusCode, body: jsonPayload }
}

test('settingsRoutes validates minSemesterLectures and theory/lab weekly defaults', async () => {
  const ok = await runValidationStack(settingsRoutes, 'put', '/', {
    attendanceThreshold: 75,
    passingPercentage: 40,
    minSemesterLectures: 45,
    defaultTheoryWeeklyLectures: 3,
    defaultLabWeeklyLectures: 1,
  })
  assert.equal(ok.statusCode, 200)

  const invalid = await runValidationStack(settingsRoutes, 'put', '/', {
    attendanceThreshold: 75,
    passingPercentage: 40,
    defaultTheoryWeeklyLectures: 0,
  })
  assert.equal(invalid.statusCode, 400)
})

test('timetableRoutes accepts all 8 canonical room types and new config options', async () => {
  for (const type of CANONICAL_ROOM_TYPES) {
    const res = await runValidationStack(timetableRoutes, 'post', '/rooms', {
      name: `Test ${type}`,
      capacity: 80,
      type,
    })
    assert.equal(res.statusCode, 200, `Room type ${type} should pass validation`)
  }

  const omittedCapRes = await runValidationStack(timetableRoutes, 'post', '/rooms', {
    name: 'Default Capacity Room',
    type: 'Classroom',
  })
  assert.equal(omittedCapRes.statusCode, 200)

  const configOk = await runValidationStack(timetableRoutes, 'put', '/config', {
    startTime: '09:00',
    endTime: '16:30',
    lectureDuration: 50,
    slotGapMinutes: 1,
    numberOfPeriods: 8,
    minDailyPeriodsPerClass: 4,
    maxDailyPeriodsPerClass: 9,
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    breaks: [{ name: 'Break', startTime: '12:21', endTime: '13:10' }],
    lunch: { startTime: '', endTime: '' },
  })
  assert.equal(configOk.statusCode, 200)
})

test('syllabusRoutes approve allows minimumLectures + unit/topic payload without forcing requiredHours > 0', async () => {
  const validId = '507f1f77bcf86cd799439011'
  const ok = await runValidationStack(syllabusRoutes, 'post', '/approve', {
    classId: validId,
    subjects: [
      {
        subject: validId,
        minimumLectures: 45,
        weeklyTarget: 3,
        requiredHours: 0,
        units: [{ title: 'Unit 1: Basics', topics: ['Intro', 'Overview'], hours: 8 }],
      },
    ],
  })
  assert.equal(ok.statusCode, 200)
})

test('TimetableVersion accepts requires_revalidation snapshot status during pre-overwrite backups', async () => {
  const versionDoc = new TimetableVersion({
    classId: '507f1f77bcf86cd799439011',
    versionNumber: 1,
    action: 'pre_overwrite',
    status: 'requires_revalidation',
    entries: [
      {
        entryType: 'library',
        label: 'LIBRARY',
        subjectId: null,
        teacherId: null,
        roomId: null,
        day: 'Monday',
        period: 3,
        startTime: '10:41',
        endTime: '11:30',
      },
    ],
  })

  await assert.doesNotReject(() => versionDoc.validate())
})

test('timetableRoutes validates autoFillLibraryGaps and LIBRARY slot updates', async () => {
  const validId = '507f1f77bcf86cd799439011'

  const cfgOk = await runValidationStack(timetableRoutes, 'put', '/config', {
    startTime: '09:00',
    endTime: '16:30',
    lectureDuration: 50,
    numberOfPeriods: 8,
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    autoFillLibraryGaps: true,
  })
  assert.equal(cfgOk.statusCode, 200)

  const cfgBad = await runValidationStack(timetableRoutes, 'put', '/config', {
    startTime: '09:00',
    endTime: '16:30',
    lectureDuration: 50,
    numberOfPeriods: 8,
    workingDays: ['Monday'],
    autoFillLibraryGaps: 'not-a-boolean',
  })
  assert.equal(cfgBad.statusCode, 400)

  const libUpdateOk = await runValidationStack(
    timetableRoutes,
    'put',
    '/entries/:id',
    {
      entryType: 'library',
      day: 'Monday',
      period: 3,
      teacherId: '',
      subjectId: '',
      roomId: '',
    },
    { id: validId },
  )
  assert.equal(libUpdateOk.statusCode, 200)

  const libDoc = new Timetable({
    classId: validId,
    academicSession: '2026-27',
    day: 'Monday',
    period: 3,
    startTime: '10:41',
    endTime: '11:30',
    entryType: 'library',
    label: 'LIBRARY',
    subjectId: null,
    teacherId: null,
    roomId: null,
  })
  await assert.doesNotReject(() => libDoc.validate())
})

test('syllabusRoutes allows students and teachers to read syllabus and blocks students from writes', () => {
  const getRoleStatus = (method, path, role) => {
    const layer = syllabusRoutes.stack.find(
      (item) => item.route && item.route.path === path && item.route.methods[method],
    )
    assert.ok(layer, `${method.toUpperCase()} ${path} should exist`)
    const authorizeMiddleware = layer.route.stack[1].handle
    let statusCode = 200
    let passedNext = false
    const req = { user: { role } }
    const res = {
      status(code) {
        statusCode = code
        return this
      },
      json() {
        return this
      },
    }
    authorizeMiddleware(req, res, () => {
      passedNext = true
    })
    return { statusCode, passedNext }
  }

  for (const role of ['superadmin', 'hod', 'teacher', 'student']) {
    assert.deepEqual(getRoleStatus('get', '/', role), { statusCode: 200, passedNext: true })
    assert.deepEqual(getRoleStatus('get', '/progress', role), { statusCode: 200, passedNext: true })
  }

  assert.equal(getRoleStatus('post', '/approve', 'student').statusCode, 403)
  assert.equal(getRoleStatus('post', '/approve', 'hod').statusCode, 403)
  assert.equal(getRoleStatus('post', '/plans/:planId/complete', 'student').statusCode, 403)
  assert.deepEqual(getRoleStatus('post', '/plans/:planId/complete', 'hod'), { statusCode: 200, passedNext: true })
  assert.deepEqual(getRoleStatus('post', '/plans/:planId/complete', 'teacher'), { statusCode: 200, passedNext: true })
  assert.deepEqual(getRoleStatus('post', '/notify-behind', 'hod'), { statusCode: 200, passedNext: true })
  assert.equal(getRoleStatus('post', '/notify-behind', 'teacher').statusCode, 403)
})

function checkRouteRole(router, method, path, role) {
  const layer = router.stack.find(
    (item) => item.route && item.route.path === path && item.route.methods[method],
  )
  assert.ok(layer, `${method.toUpperCase()} ${path} should exist`)
  const authorizeMiddleware = layer.route.stack[1].handle
  let statusCode = 200
  let passedNext = false
  authorizeMiddleware(
    { user: { role } },
    {
      status(code) {
        statusCode = code
        return this
      },
      json() {
        return this
      },
    },
    () => {
      passedNext = true
    },
  )
  return { statusCode, passedNext }
}

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
}

test('roles helper enforces superadmin > hod > teacher > student priority', () => {
  assert.equal(ROLE_PRIORITY.superadmin > ROLE_PRIORITY.hod, true)
  assert.equal(ROLE_PRIORITY.hod > ROLE_PRIORITY.teacher, true)
  assert.equal(ROLE_PRIORITY.teacher > ROLE_PRIORITY.student, true)

  assert.equal(hasMinRole('hod', 'teacher'), true)
  assert.equal(hasMinRole('hod', 'hod'), true)
  assert.equal(hasMinRole('hod', 'superadmin'), false)
  assert.equal(hasMinRole('teacher', 'hod'), false)

  assert.equal(isAdminRole('superadmin'), true)
  assert.equal(isAdminRole('hod'), false)
  assert.equal(isHodRole('hod'), true)
  assert.equal(isFacultyRole('hod'), true)
  assert.equal(isFacultyRole('teacher'), true)
  assert.equal(isFacultyRole('superadmin'), false)
  assert.equal(isStudentRole('student'), true)
  assert.equal(getDeptId({ department: { _id: 'dept-1' } }), 'dept-1')
})

test('announcementRoutes validates targetRoles and enforces 4-role RBAC', async () => {
  for (const role of ['superadmin', 'hod', 'teacher', 'student']) {
    assert.deepEqual(checkRouteRole(announcementRoutes, 'get', '/', role), { statusCode: 200, passedNext: true })
  }
  for (const role of ['superadmin', 'hod', 'teacher']) {
    assert.deepEqual(checkRouteRole(announcementRoutes, 'post', '/', role), { statusCode: 200, passedNext: true })
  }
  assert.equal(checkRouteRole(announcementRoutes, 'post', '/', 'student').statusCode, 403)

  const invalidRolePreset = await runValidationStack(announcementRoutes, 'post', '/', {
    title: 'Test',
    message: 'Body',
    visibility: 'university',
    targetRoles: ['superadmin'],
  })
  assert.equal(invalidRolePreset.statusCode, 400)

  const emptyRoles = await runValidationStack(announcementRoutes, 'post', '/', {
    title: 'Test',
    message: 'Body',
    visibility: 'university',
    targetRoles: [],
  })
  assert.equal(emptyRoles.statusCode, 400)

  const validAdmin = await runValidationStack(announcementRoutes, 'post', '/', {
    title: 'HOD Briefing',
    message: 'Meet at 2 PM',
    visibility: 'university',
    targetRoles: ['hod', 'teacher'],
  })
  assert.equal(validAdmin.statusCode, 200)
})

test('announcementController enforces role scope, department isolation, and audience presets', async () => {
  const cseDeptId = '507f1f77bcf86cd799439012'
  const meDeptId = '507f1f77bcf86cd799439013'
  const cseClassId = '507f1f77bcf86cd799439014'
  const meClassId = '507f1f77bcf86cd799439015'
  const hodId = '507f1f77bcf86cd799439016'
  const teacherId = '507f1f77bcf86cd799439017'
  const adminId = '507f1f77bcf86cd799439018'

  const origDeptExists = Department.exists
  const origClassFindById = Class.findById
  const origClassFind = Class.find
  const origSubjectFind = Subject.find
  const origAnnCreate = Announcement.create
  const origAnnFind = Announcement.find

  try {
    Department.exists = async ({ _id }) => String(_id) === cseDeptId || String(_id) === meDeptId
    Class.findById = (id) => ({
      select: async () => {
        if (String(id) === cseClassId) return { _id: cseClassId, department: cseDeptId }
        if (String(id) === meClassId) return { _id: meClassId, department: meDeptId }
        return null
      },
    })
    Class.find = (filter) => ({
      distinct: async () => {
        if (String(filter?.department) === cseDeptId) return [cseClassId]
        return []
      },
    })
    Subject.find = (filter) => ({
      distinct: async () => (String(filter?.teacher) === teacherId ? [cseClassId] : []),
    })
    Announcement.create = async (doc) => ({
      ...doc,
      _id: '507f1f77bcf86cd799439099',
      async populate() {
        return this
      },
      toObject() {
        return { ...doc, _id: '507f1f77bcf86cd799439099' }
      },
    })

    // 1. Student cannot create announcements.
    const stuRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: 'stu-1', role: 'student' }, body: { title: 'Hi', message: 'No', visibility: 'class', class: cseClassId } },
      stuRes,
      (err) => { throw err },
    )
    assert.equal(stuRes.statusCode, 403)

    // 2. Superadmin can create whole ERP HOD-only announcement, but not student-only preset.
    const adminBadRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: adminId, role: 'superadmin' }, body: { title: 'Only Students', message: 'Test', visibility: 'university', targetRoles: ['student'] } },
      adminBadRes,
      (err) => { throw err },
    )
    assert.equal(adminBadRes.statusCode, 400)

    const adminOkRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: adminId, role: 'superadmin' }, body: { title: 'HOD Review', message: 'Review syllabus', visibility: 'university', targetRoles: ['hod'] } },
      adminOkRes,
      (err) => { throw err },
    )
    assert.equal(adminOkRes.statusCode, 201)
    assert.deepEqual(adminOkRes.body.announcement.targetRoles, ['hod'])

    // 3. HOD cannot post university-wide, cross-dept, or targeting 'hod'.
    const hodUnivRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, body: { title: 'Univ', message: 'Msg', visibility: 'university', targetRoles: ['teacher'] } },
      hodUnivRes,
      (err) => { throw err },
    )
    assert.equal(hodUnivRes.statusCode, 403)

    const hodCrossClassRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, body: { title: 'ME', message: 'Msg', visibility: 'class', class: meClassId, targetRoles: ['student'] } },
      hodCrossClassRes,
      (err) => { throw err },
    )
    assert.equal(hodCrossClassRes.statusCode, 403)

    const hodTargetHodRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, body: { title: 'HODs', message: 'Msg', visibility: 'department', department: cseDeptId, targetRoles: ['hod', 'teacher'] } },
      hodTargetHodRes,
      (err) => { throw err },
    )
    assert.equal(hodTargetHodRes.statusCode, 403)

    const hodOkRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, body: { title: 'CSE Faculty', message: 'Submit progress', visibility: 'department', targetRoles: ['teacher'] } },
      hodOkRes,
      (err) => { throw err },
    )
    assert.equal(hodOkRes.statusCode, 201)
    assert.equal(hodOkRes.body.announcement.department, cseDeptId)
    assert.deepEqual(hodOkRes.body.announcement.targetRoles, ['teacher'])

    // 4. Teacher can only post to assigned classes with student audience.
    const teacherDeptRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: teacherId, role: 'teacher', department: cseDeptId }, body: { title: 'Dept', message: 'No', visibility: 'department', department: cseDeptId } },
      teacherDeptRes,
      (err) => { throw err },
    )
    assert.equal(teacherDeptRes.statusCode, 403)

    const teacherUnassignedRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: teacherId, role: 'teacher', department: cseDeptId }, body: { title: 'ME Class', message: 'No', visibility: 'class', class: meClassId, targetRoles: ['student'] } },
      teacherUnassignedRes,
      (err) => { throw err },
    )
    assert.equal(teacherUnassignedRes.statusCode, 403)

    const teacherOkRes = createMockRes()
    await announcementController.createAnnouncement(
      { user: { _id: teacherId, role: 'teacher', department: cseDeptId }, body: { title: 'Assignment 1', message: 'Due Friday', visibility: 'class', class: cseClassId, targetRoles: ['student'] } },
      teacherOkRes,
      (err) => { throw err },
    )
    assert.equal(teacherOkRes.statusCode, 201)
    assert.deepEqual(teacherOkRes.body.announcement.targetRoles, ['student'])

    // 5. Superadmin views ALL announcements (empty filter).
    let capturedFilter = null
    Announcement.find = (filter) => {
      capturedFilter = filter
      return {
        populate() { return this },
        sort() { return this },
        limit: async () => [],
      }
    }
    const adminListRes = createMockRes()
    await announcementController.listAnnouncements(
      { user: { _id: adminId, role: 'superadmin' }, query: {} },
      adminListRes,
      (err) => { throw err },
    )
    assert.equal(adminListRes.statusCode, 200)
    assert.deepEqual(capturedFilter, {})
  } finally {
    Department.exists = origDeptExists
    Class.findById = origClassFindById
    Class.find = origClassFind
    Subject.find = origSubjectFind
    Announcement.create = origAnnCreate
    Announcement.find = origAnnFind
  }
})

test('HOD routes and controllers enforce own-department isolation and read-only governance', async () => {
  const cseDeptId = '507f1f77bcf86cd799439012'
  const meDeptId = '507f1f77bcf86cd799439013'
  const meClassId = '507f1f77bcf86cd799439015'
  const hodId = '507f1f77bcf86cd799439016'

  assert.deepEqual(checkRouteRole(classRoutes, 'get', '/', 'hod'), { statusCode: 200, passedNext: true })
  assert.equal(checkRouteRole(classRoutes, 'post', '/', 'hod').statusCode, 403)
  assert.deepEqual(checkRouteRole(userRoutes, 'get', '/', 'hod'), { statusCode: 200, passedNext: true })
  assert.deepEqual(checkRouteRole(userRoutes, 'get', '/teachers', 'hod'), { statusCode: 200, passedNext: true })
  assert.equal(checkRouteRole(userRoutes, 'post', '/', 'hod').statusCode, 403)
  assert.deepEqual(checkRouteRole(timetableRoutes, 'get', '/classes/:classId/data', 'hod'), { statusCode: 200, passedNext: true })
  assert.deepEqual(checkRouteRole(timetableRoutes, 'get', '/faculty/:facultyId', 'hod'), { statusCode: 200, passedNext: true })
  assert.equal(checkRouteRole(timetableRoutes, 'post', '/generate', 'hod').statusCode, 403)
  assert.equal(checkRouteRole(timetableRoutes, 'patch', '/classes/:classId/status', 'hod').statusCode, 403)

  const origClassUpdateMany = Class.updateMany
  const origClassFind = Class.find
  const origClassFindById = Class.findById
  const origUserFind = User.find

  try {
    Class.updateMany = async () => ({ acknowledged: true })
    let capturedClassFilter = null
    Class.find = (filter) => {
      capturedClassFilter = filter
      return {
        populate() { return this },
        sort: async () => [],
      }
    }
    Class.findById = async () => ({ _id: meClassId, department: meDeptId })
    User.find = () => ({
      select() { return this },
      populate() { return this },
      sort: async () => [],
    })

    // Cross-department class query for HOD -> 403.
    const crossClassRes = createMockRes()
    await classController.listClasses(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, query: { department: meDeptId } },
      crossClassRes,
      (err) => { throw err },
    )
    assert.equal(crossClassRes.statusCode, 403)

    // Default class query for HOD scopes strictly to own department and active term semesters.
    const ownClassRes = createMockRes()
    await classController.listClasses(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, query: {} },
      ownClassRes,
      (err) => { throw err },
    )
    assert.equal(ownClassRes.statusCode, 200)
    assert.deepEqual(capturedClassFilter, {
      department: cseDeptId,
      semester: { $in: getActiveTermSemesters() },
    })

    // Cross-department class subject inspection for HOD -> 403.
    const crossSubjRes = createMockRes()
    await classController.getClassSubjects(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, params: { id: meClassId } },
      crossSubjRes,
      (err) => { throw err },
    )
    assert.equal(crossSubjRes.statusCode, 403)

    // Cross-department directory inspection for HOD -> 403.
    const crossUsersRes = createMockRes()
    await userController.listUsers(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, query: { role: 'faculty', department: meDeptId } },
      crossUsersRes,
      (err) => { throw err },
    )
    assert.equal(crossUsersRes.statusCode, 403)

    const crossTeachersRes = createMockRes()
    await userController.listTeachers(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, query: { department: meDeptId } },
      crossTeachersRes,
      (err) => { throw err },
    )
    assert.equal(crossTeachersRes.statusCode, 403)
  } finally {
    Class.updateMany = origClassUpdateMany
    Class.find = origClassFind
    Class.findById = origClassFindById
    User.find = origUserFind
  }
})

function mockQueryChain(result) {
  const chain = {
    populate() { return chain },
    select() { return chain },
    sort() { return chain },
    limit() { return chain },
    distinct: async () => (Array.isArray(result) ? result : []),
    lean: async () => result,
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject)
    },
  }
  return chain
}

test('dashboardRoutes and dashboardController enforce role RBAC and return role-tailored ERP overviews', async () => {
  for (const role of ['superadmin', 'hod', 'teacher']) {
    assert.deepEqual(checkRouteRole(dashboardRoutes, 'get', '/overview', role), { statusCode: 200, passedNext: true })
  }
  assert.equal(checkRouteRole(dashboardRoutes, 'get', '/overview', 'student').statusCode, 403)

  const istToday = dashboardController.getIstTodayInfo()
  assert.match(istToday.todayIso, /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(istToday.weekday.length > 0)
  assert.ok(istToday.startOfTodayUtc instanceof Date)

  const cseDeptId = '507f1f77bcf86cd799439012'
  const cseClassId = '507f1f77bcf86cd799439014'
  const cseSubId = '507f1f77bcf86cd799439020'
  const hodId = '507f1f77bcf86cd799439016'
  const teacherId = '507f1f77bcf86cd799439017'
  const studentId = '507f1f77bcf86cd799439019'

  const originals = {
    SettingsFindOne: Settings.findOne,
    TtConfigFindOne: TimetableConfiguration.findOne,
    EventFind: Event.find,
    AnnouncementFind: Announcement.find,
    DepartmentFind: Department.find,
    DepartmentFindById: Department.findById,
    ClassFind: Class.find,
    UserFind: User.find,
    UserCountDocuments: User.countDocuments,
    UserFindById: User.findById,
    SubjectFind: Subject.find,
    RoomFind: Room.find,
    TimetableAggregate: Timetable.aggregate,
    TimetableFind: Timetable.find,
    TeacherLeaveFind: TeacherLeave.find,
    SubjectLecturePlanFind: SubjectLecturePlan.find,
    AttendanceAggregate: Attendance.aggregate,
    AttendanceFind: Attendance.find,
    MarksFind: Marks.find,
  }

  const activeTerm = getActiveSemesterTerm()
  const activeSems = getActiveTermSemesters(activeTerm)
  const activeSem = activeSems[0]
  const inactiveSem = activeTerm === 'odd' ? 2 : 1

  try {
    Settings.findOne = () => mockQueryChain({ attendanceThreshold: 75, currentAcademicYear: '2026-27' })
    TimetableConfiguration.findOne = () => mockQueryChain({ workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] })
    Event.find = () => mockQueryChain([])
    Announcement.find = () => mockQueryChain([])
    Department.find = () => mockQueryChain([{ _id: cseDeptId, name: 'Computer Science', code: 'CSE', hod: { _id: hodId, name: 'HOD CSE' } }])
    Department.findById = () => mockQueryChain({ _id: cseDeptId, name: 'Computer Science', code: 'CSE', hod: { _id: hodId, name: 'HOD CSE' } })
    Class.find = () => mockQueryChain([
      { _id: cseClassId, name: 'BTech CSE', semester: activeSem, section: 'A', department: { _id: cseDeptId, name: 'Computer Science', code: 'CSE' }, advisor: { _id: teacherId, name: 'Prof Verma' } },
      { _id: '507f1f77bcf86cd799439098', name: 'BTech CSE', semester: inactiveSem, section: 'A', department: { _id: cseDeptId, name: 'Computer Science', code: 'CSE' }, advisor: { _id: teacherId, name: 'Prof Verma' } },
    ])
    User.find = () => mockQueryChain([
      { _id: teacherId, name: 'Prof Verma', role: 'teacher', department: cseDeptId, maxLecturesPerWeek: 20, rollNo: '23CSE01', class: cseClassId, startingYear: 2024 },
    ])
    User.countDocuments = async () => 2
    User.findById = () => mockQueryChain({ _id: teacherId, maxLecturesPerWeek: 20, department: { _id: cseDeptId, name: 'Computer Science', code: 'CSE' } })
    Subject.find = () => mockQueryChain([
      { _id: cseSubId, name: 'Operating Systems', code: 'BTCS501', type: 'Theory', isLab: false, department: { _id: cseDeptId, name: 'Computer Science', code: 'CSE' }, class: { _id: cseClassId, name: 'BTech CSE', semester: activeSem, section: 'A' }, teacher: { _id: teacherId, name: 'Prof Verma' } },
    ])
    Room.find = () => mockQueryChain([{ _id: 'r1', name: 'B-315', capacity: 80, isAvailable: true }])
    Timetable.aggregate = async () => [{ _id: cseClassId, statuses: ['published'], requiresRevalidation: false }]
    Timetable.find = () => mockQueryChain([
      { _id: 'tt1', classId: { _id: cseClassId, name: 'BTech CSE', semester: activeSem, section: 'A' }, subjectId: { _id: cseSubId, name: 'Operating Systems', code: 'BTCS501', isLab: false }, teacherId, roomId: { name: 'B-315' }, day: istToday.weekday, period: 1, startTime: '09:00', endTime: '09:50', status: 'published' },
    ])
    TeacherLeave.find = () => mockQueryChain([
      { _id: 'lv1', teacher: { _id: teacherId, name: 'Prof Verma', department: { code: 'CSE' } }, status: 'pending', startDate: istToday.todayIso, endDate: istToday.todayIso, reason: 'Workshop', affectedSlotsCount: 2 },
    ])
    SubjectLecturePlan.find = () => mockQueryChain([])
    Attendance.aggregate = async () => [{ _id: cseClassId, sessions: 2, present: 18, total: 20 }]
    Attendance.find = () => mockQueryChain([
      { _id: 'att1', class: cseClassId, subject: cseSubId, date: new Date(`${istToday.todayIso}T00:00:00.000Z`), lectureNo: 1, records: [{ student: studentId, status: 'absent' }] },
    ])
    Marks.find = () => mockQueryChain([{ class: cseClassId, subject: cseSubId, student: studentId }])

    // 1. Student denied.
    const stuRes = createMockRes()
    await dashboardController.getDashboardOverview(
      { user: { _id: studentId, role: 'student' } },
      stuRes,
      (err) => { throw err },
    )
    assert.equal(stuRes.statusCode, 403)

    // 2. HOD without department denied cleanly.
    const noDeptHodRes = createMockRes()
    await dashboardController.getDashboardOverview(
      { user: { _id: hodId, role: 'hod' } },
      noDeptHodRes,
      (err) => { throw err },
    )
    assert.equal(noDeptHodRes.statusCode, 403)

    // 3. Superadmin overview excludes finance/inactive sems and includes activeTerm, announcements, and dept metrics.
    const adminRes = createMockRes()
    await dashboardController.getDashboardOverview(
      { user: { _id: 'admin-1', role: 'superadmin' } },
      adminRes,
      (err) => { throw err },
    )
    assert.equal(adminRes.statusCode, 200)
    assert.equal(adminRes.body.role, 'superadmin')
    assert.equal(adminRes.body.activeTerm, activeTerm)
    assert.deepEqual(adminRes.body.activeSemesters, activeSems)
    assert.equal(adminRes.body.finance, undefined)
    assert.equal(adminRes.body.stats.departmentsCount, 1)
    assert.equal(adminRes.body.stats.classesCount, 1)
    assert.equal(adminRes.body.timetableSummary.publishedClasses, 1)
    assert.equal(adminRes.body.pendingLeaves.length, 1)

    // 4. HOD overview strictly scoped to own department with classOverview, workload, and myTeaching.
    const hodRes = createMockRes()
    await dashboardController.getDashboardOverview(
      { user: { _id: hodId, role: 'hod', department: cseDeptId } },
      hodRes,
      (err) => { throw err },
    )
    assert.equal(hodRes.statusCode, 200)
    assert.equal(hodRes.body.role, 'hod')
    assert.equal(hodRes.body.department.code, 'CSE')
    assert.equal(hodRes.body.classOverview.length, 1)
    assert.equal(hodRes.body.facultyWorkload.length, 1)

    // 5. Teacher overview includes todaySchedule with attendanceMarkedToday check & weeklyDistribution.
    const teacherRes = createMockRes()
    await dashboardController.getDashboardOverview(
      { user: { _id: teacherId, role: 'teacher', department: cseDeptId } },
      teacherRes,
      (err) => { throw err },
    )
    assert.equal(teacherRes.statusCode, 200)
    assert.equal(teacherRes.body.role, 'teacher')
    assert.equal(teacherRes.body.todaySchedule.length, 1)
    assert.equal(teacherRes.body.todaySchedule[0].attendanceMarkedToday, true)
    assert.equal(teacherRes.body.weeklyDistribution.length, 5)
    assert.equal(teacherRes.body.subjectProgress.length, 1)
  } finally {
    Settings.findOne = originals.SettingsFindOne
    TimetableConfiguration.findOne = originals.TtConfigFindOne
    Event.find = originals.EventFind
    Announcement.find = originals.AnnouncementFind
    Department.find = originals.DepartmentFind
    Department.findById = originals.DepartmentFindById
    Class.find = originals.ClassFind
    User.find = originals.UserFind
    User.countDocuments = originals.UserCountDocuments
    User.findById = originals.UserFindById
    Subject.find = originals.SubjectFind
    Room.find = originals.RoomFind
    Timetable.aggregate = originals.TimetableAggregate
    Timetable.find = originals.TimetableFind
    TeacherLeave.find = originals.TeacherLeaveFind
    SubjectLecturePlan.find = originals.SubjectLecturePlanFind
    Attendance.aggregate = originals.AttendanceAggregate
    Attendance.find = originals.AttendanceFind
    Marks.find = originals.MarksFind
  }
})

test('userRoutes profile-summary and faculty class filtering enforce RBAC and return complete summary', async () => {
  assert.deepEqual(checkRouteRole(userRoutes, 'get', '/:id/profile-summary', 'superadmin'), { statusCode: 200, passedNext: true })
  assert.deepEqual(checkRouteRole(userRoutes, 'get', '/:id/profile-summary', 'hod'), { statusCode: 200, passedNext: true })
  assert.equal(checkRouteRole(userRoutes, 'get', '/:id/profile-summary', 'teacher').statusCode, 403)
  assert.equal(checkRouteRole(userRoutes, 'get', '/:id/profile-summary', 'student').statusCode, 403)

  const cseDeptId = '507f1f77bcf86cd799439012'
  const meDeptId = '507f1f77bcf86cd799439013'
  const cseClassId = '507f1f77bcf86cd799439014'
  const studentId = '507f1f77bcf86cd799439019'
  const hodId = '507f1f77bcf86cd799439016'
  const teacherId = '507f1f77bcf86cd799439017'
  const subId = '507f1f77bcf86cd799439020'

  const origUserFindOne = User.findOne
  const origUserFind = User.find
  const origSettingsFindOneAndUpdate = Settings.findOneAndUpdate
  const origMarksFind = Marks.find
  const origFeeReceiptFind = FeeReceipt.find
  const origSubjectFind = Subject.find
  const origClassFindById = Class.findById

  try {
    const mockStudentDoc = {
      _id: studentId,
      name: 'Aarav Sharma',
      email: '230101@rbpu.in',
      rollNo: '230101',
      role: 'student',
      startingYear: 2024,
      section: 'A',
      department: { _id: cseDeptId, name: 'Computer Science', code: 'CSE' },
      class: { _id: cseClassId, name: 'BTech CSE', semester: 5, section: 'A' },
      studentServices: {
        hostel: 'boys-hostel-a',
        hostelRoom: 'B-204',
        usesTransport: false,
        semesterFees: [{ semester: 5, academicPaid: 40000, hostelPaid: 20000, transportationPaid: 0, examPaid: 1500 }],
      },
      isActive: true,
    }
    User.findOne = () => mockQueryChain(mockStudentDoc)
    const mockSettingsDoc = {
      passingPercentage: 40,
      marksFormulaVersion: 3,
      marksComponents: [
        { name: 'MST 1', maxMarks: 24, group: 'mst' },
        { name: 'MST 2', maxMarks: 24, group: 'mst' },
        { name: 'Assignment 1', maxMarks: 10, group: 'assignment' },
        { name: 'Assignment 2', maxMarks: 10, group: 'assignment' },
        { name: 'Assignment 3', maxMarks: 10, group: 'assignment' },
        { name: 'Attendance', maxMarks: 6, group: 'attendance' },
        { name: 'Final Exam', maxMarks: 60, group: 'final' },
      ],
      save: async () => mockSettingsDoc,
    }
    Settings.findOneAndUpdate = async () => mockSettingsDoc
    Marks.find = () => mockQueryChain([
      {
        _id: 'm1',
        semester: 5,
        academicYear: '2026-27',
        subject: { _id: subId, name: 'Operating Systems', code: 'BTCS501', type: 'Theory', isLab: false, credits: 4 },
        class: { _id: cseClassId, name: 'BTech CSE', semester: 5, section: 'A' },
        components: [
          { name: 'MST 1', marksObtained: 20, maxMarks: 24, group: 'mst' },
          { name: 'MST 2', marksObtained: 20, maxMarks: 24, group: 'mst' },
          { name: 'Assignment 1', marksObtained: 8, maxMarks: 10, group: 'assignment' },
          { name: 'Assignment 2', marksObtained: 8, maxMarks: 10, group: 'assignment' },
          { name: 'Assignment 3', marksObtained: 8, maxMarks: 10, group: 'assignment' },
          { name: 'Attendance', marksObtained: 5, maxMarks: 6, group: 'attendance' },
          { name: 'Final Exam', marksObtained: 50, maxMarks: 60, group: 'final' },
        ],
      },
    ])
    FeeReceipt.find = () => mockQueryChain([])

    // Cross-dept HOD blocked with 403.
    const crossRes = createMockRes()
    await userController.getStudentProfileSummary(
      { user: { _id: hodId, role: 'hod', department: meDeptId }, params: { id: studentId } },
      crossRes,
      (err) => { throw err },
    )
    assert.equal(crossRes.statusCode, 403)

    // Admin / same-dept HOD succeeds with fees, result, and hostel.
    const okRes = createMockRes()
    await userController.getStudentProfileSummary(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, params: { id: studentId } },
      okRes,
      (err) => { throw err },
    )
    assert.equal(okRes.statusCode, 200)
    assert.equal(okRes.body.student.rollNo, '230101')
    assert.equal(okRes.body.services.hostel, 'boys-hostel-a')
    assert.equal(okRes.body.services.hostelRoom, 'B-204')
    assert.equal(okRes.body.services.semesters[4].totalPaid, 61500)
    assert.equal(okRes.body.semesterResults.length, 1)
    assert.equal(okRes.body.semesterResults[0].semester, 5)
    assert.equal(okRes.body.semesterResults[0].status, 'pass')

    // Faculty list filtered by class resolves Subject teachers + Class advisor into filter._id.
    let capturedFacultyFilter = null
    Subject.find = () => ({ distinct: async () => [teacherId] })
    Class.findById = () => ({ select: () => ({ lean: async () => ({ advisor: hodId }) }) })
    User.find = (filter) => {
      capturedFacultyFilter = filter
      return mockQueryChain([])
    }
    const facultyRes = createMockRes()
    await userController.listUsers(
      { user: { _id: 'admin-1', role: 'superadmin' }, query: { role: 'faculty', class: cseClassId } },
      facultyRes,
      (err) => { throw err },
    )
    assert.equal(facultyRes.statusCode, 200)
    assert.deepEqual(capturedFacultyFilter._id.$in.sort(), [hodId, teacherId].sort())
    assert.equal(capturedFacultyFilter.class, undefined)
  } finally {
    User.findOne = origUserFindOne
    User.find = origUserFind
    Settings.findOneAndUpdate = origSettingsFindOneAndUpdate
    Marks.find = origMarksFind
    FeeReceipt.find = origFeeReceiptFind
    Subject.find = origSubjectFind
    Class.findById = origClassFindById
  }
})

test('userRoutes fee plans, unique offline receipts, and student claim verification enforce rules cleanly', async () => {
  assert.deepEqual(checkRouteRole(userRoutes, 'post', '/me/fee-claims', 'student'), { statusCode: 200, passedNext: true })
  assert.equal(checkRouteRole(userRoutes, 'post', '/me/fee-claims', 'superadmin').statusCode, 403)
  assert.equal(checkRouteRole(userRoutes, 'post', '/me/fee-claims', 'hod').statusCode, 403)
  assert.deepEqual(checkRouteRole(userRoutes, 'get', '/fee-receipts', 'superadmin'), { statusCode: 200, passedNext: true })
  assert.equal(checkRouteRole(userRoutes, 'get', '/fee-receipts', 'student').statusCode, 403)
  assert.deepEqual(checkRouteRole(userRoutes, 'patch', '/fee-receipts/:receiptId/review', 'superadmin'), { statusCode: 200, passedNext: true })
  assert.equal(checkRouteRole(userRoutes, 'patch', '/fee-receipts/:receiptId/review', 'teacher').statusCode, 403)

  const studentId = '507f1f77bcf86cd799439031'
  const adminId = '507f1f77bcf86cd799439032'
  const receiptId = '507f1f77bcf86cd799439033'

  const origUserFindOne = User.findOne
  const origUserFind = User.find
  const origReceiptFindOne = FeeReceipt.findOne
  const origReceiptFind = FeeReceipt.find
  const origReceiptCreate = FeeReceipt.create
  const origReceiptFindById = FeeReceipt.findById
  const origNotifInsertMany = Notification.insertMany

  try {
    Notification.insertMany = async () => []
    User.find = () => mockQueryChain([])
    FeeReceipt.find = () => mockQueryChain([])

    const studentDoc = {
      _id: studentId,
      name: 'Riya Verma',
      role: 'student',
      startingYear: 2025,
      studentServices: {
        hostel: '',
        hostelRoom: '',
        usesTransport: false,
        feeCategory: 'standard',
        feeDiscountPercent: 0,
        semesterFees: [{
          semester: 3,
          academicPaid: 0,
          hostelPaid: 0,
          transportationPaid: 0,
          examPaid: 0,
          assessedAcademic: 50000,
          assessedHostel: 0,
          assessedTransportation: 0,
          assessedExam: 1500,
        }],
      },
      async save() { return this },
    }

    // 1. Update fee category + discount -> recalculates unpaid semester due amount.
    User.findOne = async () => studentDoc
    const servicesRes = createMockRes()
    await userController.updateStudentServices(
      { user: { _id: adminId, role: 'superadmin' }, params: { id: studentId }, body: { feeCategory: 'no_father', feeDiscountPercent: 10 } },
      servicesRes,
      (err) => { throw err },
    )
    assert.equal(servicesRes.statusCode, 200)
    assert.equal(servicesRes.body.services.computedAcademicFee, 22500)
    assert.equal(studentDoc.studentServices.semesterFees[0].assessedAcademic, 22500)

    // 2. Student claim rejects duplicate receipt number with 409.
    FeeReceipt.findOne = () => mockQueryChain({ _id: 'dup-1', status: 'approved' })
    const dupClaimRes = createMockRes()
    await userController.submitMyFeeClaim(
      {
        user: studentDoc,
        body: {
          semester: 3,
          requestType: 'receipt_claim',
          receiptNo: 'RBPU-2026-DUP',
          amounts: { academic: 22500, hostel: 0, transportation: 0, exam: 1500 },
        },
      },
      dupClaimRes,
      (err) => { throw err },
    )
    assert.equal(dupClaimRes.statusCode, 409)

    // 3. Student submits valid unique receipt claim -> 201 pending.
    FeeReceipt.findOne = () => mockQueryChain(null)
    let createdClaimPayload = null
    FeeReceipt.create = async (payload) => {
      createdClaimPayload = { _id: receiptId, ...payload }
      return createdClaimPayload
    }
    const okClaimRes = createMockRes()
    await userController.submitMyFeeClaim(
      {
        user: studentDoc,
        body: {
          semester: 3,
          requestType: 'receipt_claim',
          receiptNo: 'rbpu-2026-901',
          amounts: { academic: 22500, hostel: 0, transportation: 0, exam: 1500 },
          paymentMode: 'challan',
          remarks: 'Submitted offline challan',
        },
      },
      okClaimRes,
      (err) => { throw err },
    )
    assert.equal(okClaimRes.statusCode, 201)
    assert.equal(createdClaimPayload.receiptNo, 'RBPU-2026-901')
    assert.equal(createdClaimPayload.status, 'pending')

    // 4. Admin approves pending claim -> receipt approved + student balance marked paid.
    const pendingDoc = {
      ...createdClaimPayload,
      async save() { return this },
    }
    FeeReceipt.findById = async () => pendingDoc
    FeeReceipt.findOne = () => mockQueryChain(null)
    const approveRes = createMockRes()
    await userController.reviewFeeReceipt(
      {
        user: { _id: adminId, role: 'superadmin' },
        params: { receiptId },
        body: { action: 'approve', adminRemarks: 'Verified in bank ledger' },
      },
      approveRes,
      (err) => { throw err },
    )
    assert.equal(approveRes.statusCode, 200)
    assert.equal(pendingDoc.status, 'approved')
    assert.equal(studentDoc.studentServices.semesterFees[0].academicPaid, 22500)
    assert.equal(studentDoc.studentServices.semesterFees[0].examPaid, 1500)
  } finally {
    User.findOne = origUserFindOne
    User.find = origUserFind
    FeeReceipt.findOne = origReceiptFindOne
    FeeReceipt.find = origReceiptFind
    FeeReceipt.create = origReceiptCreate
    FeeReceipt.findById = origReceiptFindById
    Notification.insertMany = origNotifInsertMany
  }
})
