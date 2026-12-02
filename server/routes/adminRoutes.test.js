const assert = require('node:assert/strict')
const test = require('node:test')
const announcementRoutes = require('./announcementRoutes')
const classRoutes = require('./classRoutes')
const settingsRoutes = require('./settingsRoutes')
const syllabusRoutes = require('./syllabusRoutes')
const timetableRoutes = require('./timetableRoutes')
const userRoutes = require('./userRoutes')
const announcementController = require('../controllers/announcementController')
const classController = require('../controllers/classController')
const userController = require('../controllers/userController')
const Announcement = require('../models/Announcement')
const Class = require('../models/Class')
const Department = require('../models/Department')
const Subject = require('../models/Subject')
const Timetable = require('../models/Timetable')
const TimetableVersion = require('../models/TimetableVersion')
const User = require('../models/User')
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

    // Default class query for HOD scopes strictly to own department.
    const ownClassRes = createMockRes()
    await classController.listClasses(
      { user: { _id: hodId, role: 'hod', department: cseDeptId }, query: {} },
      ownClassRes,
      (err) => { throw err },
    )
    assert.equal(ownClassRes.statusCode, 200)
    assert.deepEqual(capturedClassFilter, { department: cseDeptId })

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
