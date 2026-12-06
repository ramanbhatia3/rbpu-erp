const assert = require('node:assert/strict')
const http = require('node:http')
const test = require('node:test')
const express = require('express')
const jwt = require('jsonwebtoken')

const authRoutes = require('./authRoutes')
const attendanceRoutes = require('./attendanceRoutes')
const classRoutes = require('./classRoutes')
const eventRoutes = require('./eventRoutes')
const facultyRoutes = require('./facultyRoutes')
const marksRoutes = require('./marksRoutes')
const subjectRoutes = require('./subjectRoutes')
const timetableRoutes = require('./timetableRoutes')
const userRoutes = require('./userRoutes')

const Attendance = require('../models/Attendance')
const Class = require('../models/Class')
const Department = require('../models/Department')
const Event = require('../models/Event')
const Marks = require('../models/Marks')
const Room = require('../models/Room')
const Settings = require('../models/Settings')
const Subject = require('../models/Subject')
const TeacherLeave = require('../models/TeacherLeave')
const Timetable = require('../models/Timetable')
const TimetableConfiguration = require('../models/TimetableConfiguration')
const TimetableVersion = require('../models/TimetableVersion')
const User = require('../models/User')

function mockQueryChain(result) {
  const chain = {
    populate() {
      return chain
    },
    select() {
      return chain
    },
    sort() {
      return chain
    },
    limit() {
      return chain
    },
    distinct: async () => (Array.isArray(result) ? result : []),
    lean: async () => result,
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject)
    },
  }
  return chain
}

function withToObject(doc) {
  if (!doc || typeof doc !== 'object' || doc.toObject) return doc
  Object.defineProperty(doc, 'toObject', {
    enumerable: false,
    configurable: true,
    value() {
      return { ...this }
    },
  })
  return doc
}

function buildSecurityTestApp() {
  const app = express()
  app.use(express.json())
  app.use('/api/auth', authRoutes)
  app.use('/api/attendance', attendanceRoutes)
  app.use('/api/classes', classRoutes)
  app.use('/api/events', eventRoutes)
  app.use('/api/faculty', facultyRoutes)
  app.use('/api/marks', marksRoutes)
  app.use('/api/subjects', subjectRoutes)
  app.use('/api/timetable', timetableRoutes)
  app.use('/api/users', userRoutes)
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    return res.status(500).json({ message: error?.message || 'Unexpected error.' })
  })
  return app
}

function createPersonas() {
  const cseDeptId = '507f1f77bcf86cd799439101'
  const meDeptId = '507f1f77bcf86cd799439102'
  const cse7bClassId = '507f1f77bcf86cd799439201'
  const cse5aClassId = '507f1f77bcf86cd799439202'
  const me5aClassId = '507f1f77bcf86cd799439203'

  const users = {
    superadmin: withToObject({
      _id: '507f1f77bcf86cd799439301',
      id: '507f1f77bcf86cd799439301',
      name: 'Super Admin',
      email: 'admin@rbpu.in',
      role: 'superadmin',
      isActive: true,
    }),
    cseHod: withToObject({
      _id: '507f1f77bcf86cd799439302',
      id: '507f1f77bcf86cd799439302',
      name: 'CSE HOD',
      email: 'hod.cse@rbpu.in',
      role: 'hod',
      department: cseDeptId,
      isActive: true,
    }),
    meHod: withToObject({
      _id: '507f1f77bcf86cd799439303',
      id: '507f1f77bcf86cd799439303',
      name: 'ME HOD',
      email: 'hod.me@rbpu.in',
      role: 'hod',
      department: meDeptId,
      isActive: true,
    }),
    cseTeacher: withToObject({
      _id: '507f1f77bcf86cd799439304',
      id: '507f1f77bcf86cd799439304',
      name: 'CSE Teacher 1',
      email: 't1.cse@rbpu.in',
      role: 'teacher',
      department: cseDeptId,
      isActive: true,
    }),
    otherCseTeacher: withToObject({
      _id: '507f1f77bcf86cd799439305',
      id: '507f1f77bcf86cd799439305',
      name: 'CSE Teacher 2',
      email: 't2.cse@rbpu.in',
      role: 'teacher',
      department: cseDeptId,
      isActive: true,
    }),
    cseStudent: withToObject({
      _id: '507f1f77bcf86cd799439306',
      id: '507f1f77bcf86cd799439306',
      name: 'CSE Student',
      email: '230101@rbpu.in',
      role: 'student',
      department: cseDeptId,
      class: cse7bClassId,
      program: 'CSE',
      startingYear: 2023,
      isActive: true,
    }),
    meStudent: withToObject({
      _id: '507f1f77bcf86cd799439307',
      id: '507f1f77bcf86cd799439307',
      name: 'ME Student',
      email: '240201@rbpu.in',
      role: 'student',
      department: meDeptId,
      class: me5aClassId,
      program: 'ME',
      startingYear: 2024,
      isActive: true,
    }),
    suspendedTeacher: withToObject({
      _id: '507f1f77bcf86cd799439308',
      id: '507f1f77bcf86cd799439308',
      name: 'Suspended Teacher',
      email: 'suspended@rbpu.in',
      role: 'teacher',
      department: cseDeptId,
      isActive: false,
    }),
  }

  return {
    cseDeptId,
    meDeptId,
    cse7bClassId,
    cse5aClassId,
    me5aClassId,
    osSubjectId: '507f1f77bcf86cd799439401',
    aiSubjectId: '507f1f77bcf86cd799439402',
    meSubjectId: '507f1f77bcf86cd799439403',
    markId: '507f1f77bcf86cd799439501',
    attendanceId: '507f1f77bcf86cd799439601',
    leaveId: '507f1f77bcf86cd799439701',
    users,
    byId: new Map(Object.values(users).map((u) => [u._id, u])),
  }
}

async function startTestServer(app) {
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
  }
}

async function requestJson(baseUrl, path, { method = 'GET', token = '', body } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const text = await response.text()
  let parsed = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }
  return { status: response.status, body: parsed }
}

test('E2E HTTP negative security: protect (401) and cross-dept/teacher/student (403) isolation across marks, attendance, faculty, subjects, timetable & events', async () => {
  const prevJwtSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = 'rbpu-e2e-security-test-secret'

  const ctx = createPersonas()
  const signFor = (user, options = {}) =>
    jwt.sign({ sub: user._id }, process.env.JWT_SECRET, { expiresIn: '1h', ...options })

  const tokens = {
    superadmin: signFor(ctx.users.superadmin),
    cseHod: signFor(ctx.users.cseHod),
    meHod: signFor(ctx.users.meHod),
    cseTeacher: signFor(ctx.users.cseTeacher),
    otherCseTeacher: signFor(ctx.users.otherCseTeacher),
    cseStudent: signFor(ctx.users.cseStudent),
    meStudent: signFor(ctx.users.meStudent),
    suspended: signFor(ctx.users.suspendedTeacher),
    deleted: jwt.sign({ sub: '507f1f77bcf86cd799439999' }, process.env.JWT_SECRET, { expiresIn: '1h' }),
    expired: jwt.sign({ sub: ctx.users.cseTeacher._id }, process.env.JWT_SECRET, { expiresIn: '-10s' }),
  }

  const originals = {
    UserFindById: User.findById,
    UserFindOne: User.findOne,
    UserFind: User.find,
    UserCountDocuments: User.countDocuments,
    UserAggregate: User.aggregate,
    ClassFindById: Class.findById,
    ClassFind: Class.find,
    ClassExists: Class.exists,
    SubjectFindOne: Subject.findOne,
    SubjectFind: Subject.find,
    SubjectExists: Subject.exists,
    MarksFindById: Marks.findById,
    MarksFind: Marks.find,
    AttendanceFindById: Attendance.findById,
    AttendanceFind: Attendance.find,
    SettingsFindOne: Settings.findOne,
    SettingsFindOneAndUpdate: Settings.findOneAndUpdate,
    RoomFind: Room.find,
    TimetableConfigurationFindOneAndUpdate: TimetableConfiguration.findOneAndUpdate,
    TimetableConfigurationFindOne: TimetableConfiguration.findOne,
    TimetableFind: Timetable.find,
    TimetableDistinct: Timetable.distinct,
    TimetableAggregate: Timetable.aggregate,
    TimetableVersionFind: TimetableVersion.find,
    TeacherLeaveFindById: TeacherLeave.findById,
    TeacherLeaveFind: TeacherLeave.find,
    TeacherLeaveExists: TeacherLeave.exists,
    EventFind: Event.find,
    DepartmentExists: Department.exists,
  }

  const classesById = new Map([
    [
      ctx.cse7bClassId,
      withToObject({
        _id: ctx.cse7bClassId,
        name: 'CSE',
        semester: 7,
        section: 'B',
        department: ctx.cseDeptId,
        advisor: ctx.users.cseHod._id,
      }),
    ],
    [
      ctx.cse5aClassId,
      withToObject({
        _id: ctx.cse5aClassId,
        name: 'CSE',
        semester: 5,
        section: 'A',
        department: ctx.cseDeptId,
        advisor: ctx.users.otherCseTeacher._id,
      }),
    ],
    [
      ctx.me5aClassId,
      withToObject({
        _id: ctx.me5aClassId,
        name: 'ME',
        semester: 5,
        section: 'A',
        department: ctx.meDeptId,
        advisor: ctx.users.meHod._id,
      }),
    ],
  ])

  const subjectsList = [
    withToObject({
      _id: ctx.osSubjectId,
      name: 'Operating Systems',
      code: 'BTCS701',
      department: ctx.cseDeptId,
      class: ctx.cse7bClassId,
      teacher: ctx.users.cseTeacher._id,
      type: 'Theory',
      isLab: false,
      credits: 4,
    }),
    withToObject({
      _id: ctx.aiSubjectId,
      name: 'Artificial Intelligence',
      code: 'BTCS502',
      department: ctx.cseDeptId,
      class: ctx.cse5aClassId,
      teacher: ctx.users.otherCseTeacher._id,
      type: 'Theory',
      isLab: false,
      credits: 4,
    }),
    withToObject({
      _id: ctx.meSubjectId,
      name: 'Thermodynamics',
      code: 'BTME501',
      department: ctx.meDeptId,
      class: ctx.me5aClassId,
      teacher: ctx.users.meHod._id,
      type: 'Theory',
      isLab: false,
      credits: 4,
    }),
  ]

  let capturedFilters = {}

  const { server, baseUrl } = await startTestServer(buildSecurityTestApp())

  try {
    User.findById = (id) => mockQueryChain(ctx.byId.get(String(id)) || null)
    User.findOne = (filter = {}) => {
      if (filter._id) {
        const matched = ctx.byId.get(String(filter._id))
        if (!matched) return mockQueryChain(null)
        if (filter.role === 'student' && matched.role !== 'student') return mockQueryChain(null)
        return mockQueryChain(matched)
      }
      return mockQueryChain(null)
    }
    User.find = (filter = {}) => {
      capturedFilters.userFind = filter
      return mockQueryChain([])
    }
    User.countDocuments = async () => 50
    User.aggregate = async () => []

    Class.findById = (id) => mockQueryChain(classesById.get(String(id)) || null)
    Class.find = (filter = {}) => {
      capturedFilters.classFind = filter
      if (filter._id?.$in) {
        return mockQueryChain(
          filter._id.$in.map((id) => classesById.get(String(id))).filter(Boolean),
        )
      }
      if (filter.department) {
        return mockQueryChain(
          [...classesById.values()].filter((c) => String(c.department) === String(filter.department)),
        )
      }
      return mockQueryChain([...classesById.values()])
    }
    Class.exists = async (filter = {}) => {
      if (filter.advisor) {
        return [...classesById.values()].some((c) => String(c.advisor) === String(filter.advisor))
          ? { _id: '1' }
          : null
      }
      return null
    }

    Subject.findOne = (filter = {}) => {
      const matched = subjectsList.find((sub) => {
        if (filter._id && String(sub._id) !== String(filter._id)) return false
        if (filter.class && String(sub.class) !== String(filter.class)) return false
        if (filter.teacher && String(sub.teacher) !== String(filter.teacher)) return false
        if (filter.department && String(sub.department) !== String(filter.department)) return false
        return true
      })
      return mockQueryChain(matched || null)
    }
    Subject.find = (filter = {}) => {
      capturedFilters.subjectFind = filter
      const matches = subjectsList.filter((sub) => {
        if (filter.class && String(sub.class) !== String(filter.class)) return false
        if (filter.teacher && String(sub.teacher) !== String(filter.teacher)) return false
        if (filter.department && String(sub.department) !== String(filter.department)) return false
        return true
      })
      const chain = mockQueryChain(matches)
      chain.distinct = async (field) => matches.map((m) => m[field]).filter(Boolean)
      return chain
    }
    Subject.exists = async (filter = {}) => {
      const hit = subjectsList.some((sub) => {
        if (filter.class && String(sub.class) !== String(filter.class)) return false
        if (filter.teacher && String(sub.teacher) !== String(filter.teacher)) return false
        return true
      })
      return hit ? { _id: '1' } : null
    }

    const sampleMark = {
      _id: ctx.markId,
      student: ctx.users.cseStudent._id,
      subject: ctx.osSubjectId,
      class: ctx.cse7bClassId,
      semester: 7,
      academicYear: '2026-27',
      enteredBy: ctx.users.cseTeacher._id,
      components: [],
      async save() {
        return this
      },
      async populate() {
        return this
      },
    }
    Marks.findById = (id) => mockQueryChain(String(id) === ctx.markId ? sampleMark : null)
    Marks.find = (filter = {}) => {
      capturedFilters.marksFind = filter
      return mockQueryChain([])
    }

    const sampleAttendance = withToObject({
      _id: ctx.attendanceId,
      class: ctx.cse7bClassId,
      subject: ctx.osSubjectId,
      markedBy: ctx.users.cseTeacher._id,
      date: new Date('2026-10-10T00:00:00.000Z'),
      lectureNo: 1,
      records: [{ student: ctx.users.cseStudent._id, status: 'present' }],
      async save() {
        return this
      },
      async populate() {
        return this
      },
    })
    Attendance.findById = (id) => mockQueryChain(String(id) === ctx.attendanceId ? sampleAttendance : null)
    Attendance.find = (filter = {}) => {
      capturedFilters.attendanceFind = filter
      return mockQueryChain([])
    }

    const mockSettingsDoc = {
      attendanceThreshold: 75,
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
      async save() {
        return this
      },
    }
    Settings.findOne = () => mockQueryChain(mockSettingsDoc)
    Settings.findOneAndUpdate = async () => mockSettingsDoc

    Room.find = (filter = {}) => {
      capturedFilters.roomFind = filter
      return mockQueryChain([])
    }

    const mockTtConfig = withToObject({
      startTime: '09:00',
      endTime: '16:30',
      lectureDuration: 50,
      slotGapMinutes: 1,
      numberOfPeriods: 8,
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      breaks: [{ name: 'Break', startTime: '12:21', endTime: '13:10' }],
      lunch: { startTime: '', endTime: '' },
      configVersion: 3,
      roomsCapacityMigrated: true,
      autoFillLibraryGaps: true,
    })
    TimetableConfiguration.findOneAndUpdate = async () => mockTtConfig
    TimetableConfiguration.findOne = async () => mockTtConfig
    Timetable.find = (filter = {}) => {
      capturedFilters.timetableFind = filter
      return mockQueryChain([])
    }
    Timetable.distinct = async () => []
    Timetable.aggregate = async () => []
    TimetableVersion.find = () => mockQueryChain([])

    const otherLeave = withToObject({
      _id: ctx.leaveId,
      teacher: ctx.users.otherCseTeacher._id,
      status: 'pending',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      async deleteOne() {
        return this
      },
    })
    TeacherLeave.findById = (id) => mockQueryChain(String(id) === ctx.leaveId ? otherLeave : null)
    TeacherLeave.find = (filter = {}) => {
      capturedFilters.leaveFind = filter
      return mockQueryChain([])
    }
    TeacherLeave.exists = async () => null

    Event.find = (filter = {}) => {
      capturedFilters.eventFind = filter
      return mockQueryChain([])
    }
    Department.exists = async () => ({ _id: '1' })

    // =========================================================================
    // 1. PROTECT (401) AUTHENTICATION ENFORCEMENT
    // =========================================================================
    const protectedEndpoints = [
      ['GET', '/api/auth/me'],
      ['GET', '/api/marks/student/me'],
      ['GET', '/api/attendance/student/me'],
      ['GET', '/api/faculty/leaves'],
      ['GET', '/api/subjects'],
      ['GET', '/api/timetable/rooms'],
      ['GET', '/api/events'],
    ]

    for (const [method, url] of protectedEndpoints) {
      const noTokenRes = await requestJson(baseUrl, url, { method })
      assert.equal(noTokenRes.status, 401, `${method} ${url} without token must return 401`)

      const badHeaderRes = await requestJson(baseUrl, url, { method, token: 'tampered.jwt.value' })
      assert.equal(badHeaderRes.status, 401, `${method} ${url} with bad token must return 401`)
    }

    const expiredRes = await requestJson(baseUrl, '/api/auth/me', { token: tokens.expired })
    assert.equal(expiredRes.status, 401)
    assert.match(expiredRes.body.message, /invalid or expired/i)

    const deletedRes = await requestJson(baseUrl, '/api/auth/me', { token: tokens.deleted })
    assert.equal(deletedRes.status, 401)
    assert.match(deletedRes.body.message, /unavailable/i)

    const suspendedRes = await requestJson(baseUrl, '/api/auth/me', { token: tokens.suspended })
    assert.equal(suspendedRes.status, 401)
    assert.match(suspendedRes.body.message, /unavailable/i)

    // =========================================================================
    // 2. MARKS (403) CROSS-TEACHER / CROSS-DEPT / CROSS-STUDENT ISOLATION
    // =========================================================================
    const markPayload = {
      student: ctx.users.cseStudent._id,
      subject: ctx.osSubjectId,
      components: [{ name: 'MST 1', marksObtained: 20, maxMarks: 24 }],
    }

    assert.equal((await requestJson(baseUrl, '/api/marks', { method: 'POST', token: tokens.cseStudent, body: markPayload })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/marks', { method: 'POST', token: tokens.otherCseTeacher, body: markPayload })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/marks', { method: 'POST', token: tokens.meHod, body: markPayload })).status, 403)

    const editMarkBody = { components: [{ name: 'MST 1', marksObtained: 18, maxMarks: 24 }] }
    assert.equal((await requestJson(baseUrl, `/api/marks/${ctx.markId}`, { method: 'PUT', token: tokens.cseStudent, body: editMarkBody })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/marks/${ctx.markId}`, { method: 'PUT', token: tokens.otherCseTeacher, body: editMarkBody })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/marks/${ctx.markId}`, { method: 'PUT', token: tokens.meHod, body: editMarkBody })).status, 403)

    assert.equal((await requestJson(baseUrl, `/api/marks/class/${ctx.cse7bClassId}/subject/${ctx.osSubjectId}`, { token: tokens.cseStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/marks/class/${ctx.cse7bClassId}/subject/${ctx.osSubjectId}`, { token: tokens.otherCseTeacher })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/marks/class/${ctx.cse7bClassId}/subject/${ctx.osSubjectId}`, { token: tokens.meHod })).status, 403)
    // Own department HOD allowed
    assert.equal((await requestJson(baseUrl, `/api/marks/class/${ctx.cse7bClassId}/subject/${ctx.osSubjectId}`, { token: tokens.cseHod })).status, 200)

    assert.equal((await requestJson(baseUrl, '/api/marks/student/me', { token: tokens.cseTeacher })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/marks/student/me', { token: tokens.cseHod })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/marks/student/me', { token: tokens.cseStudent })).status, 200)
    assert.equal(String(capturedFilters.marksFind.student), ctx.users.cseStudent._id)

    // =========================================================================
    // 3. ATTENDANCE (403) CROSS-TEACHER / CROSS-DEPT / CROSS-STUDENT ISOLATION
    // =========================================================================
    const attPayload = {
      class: ctx.cse7bClassId,
      subject: ctx.osSubjectId,
      date: '2026-10-12',
      lectureNo: 2,
      records: [{ student: ctx.users.cseStudent._id, status: 'present' }],
    }
    assert.equal((await requestJson(baseUrl, '/api/attendance', { method: 'POST', token: tokens.cseStudent, body: attPayload })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/attendance', { method: 'POST', token: tokens.superadmin, body: attPayload })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/attendance', { method: 'POST', token: tokens.otherCseTeacher, body: attPayload })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/attendance', { method: 'POST', token: tokens.meHod, body: attPayload })).status, 403)

    const editAttPayload = { records: [{ student: ctx.users.cseStudent._id, status: 'absent' }] }
    assert.equal((await requestJson(baseUrl, `/api/attendance/${ctx.attendanceId}`, { method: 'PUT', token: tokens.otherCseTeacher, body: editAttPayload })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/attendance/${ctx.attendanceId}`, { method: 'PUT', token: tokens.meHod, body: editAttPayload })).status, 403)

    assert.equal((await requestJson(baseUrl, `/api/attendance/class/${ctx.cse7bClassId}/students`, { token: tokens.cseStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/attendance/class/${ctx.cse7bClassId}/students`, { token: tokens.otherCseTeacher })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/attendance/class/${ctx.cse7bClassId}/students`, { token: tokens.meHod })).status, 403)

    assert.equal((await requestJson(baseUrl, `/api/attendance/class/${ctx.cse7bClassId}`, { token: tokens.cseStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/attendance/class/${ctx.cse7bClassId}`, { token: tokens.otherCseTeacher })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/attendance/class/${ctx.cse7bClassId}`, { token: tokens.meHod })).status, 403)
    // Cross-subject filter by assigned CSE teacher in same class or nonexistent subject
    assert.equal((await requestJson(baseUrl, `/api/attendance/class/${ctx.cse5aClassId}?subject=${ctx.osSubjectId}`, { token: tokens.otherCseTeacher })).status, 404)

    assert.equal((await requestJson(baseUrl, '/api/attendance/student/me', { token: tokens.cseTeacher })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/attendance/student/me', { token: tokens.cseStudent })).status, 200)
    assert.equal(String(capturedFilters.attendanceFind['records.student']), ctx.users.cseStudent._id)

    // =========================================================================
    // 4. FACULTY (403) AVAILABILITY & LEAVES CROSS-USER / CROSS-DEPT ISOLATION
    // =========================================================================
    assert.equal((await requestJson(baseUrl, '/api/faculty/availability', { token: tokens.cseStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/faculty/availability?department=${ctx.cseDeptId}`, { token: tokens.meHod })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/faculty/availability', { token: tokens.cseTeacher })).status, 200)
    assert.equal(String(capturedFilters.userFind._id), ctx.users.cseTeacher._id)

    const availPayload = { availability: ['Monday-1', 'Monday-2'] }
    assert.equal((await requestJson(baseUrl, `/api/faculty/${ctx.users.otherCseTeacher._id}/availability`, { method: 'PUT', token: tokens.cseTeacher, body: availPayload })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/faculty/${ctx.users.cseTeacher._id}/availability`, { method: 'PUT', token: tokens.cseHod, body: availPayload })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/faculty/${ctx.users.cseTeacher._id}/availability`, { method: 'PUT', token: tokens.cseStudent, body: availPayload })).status, 403)

    assert.equal((await requestJson(baseUrl, '/api/faculty/leaves', { token: tokens.cseStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/faculty/leaves?teacher=${ctx.users.cseTeacher._id}`, { token: tokens.meHod })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/faculty/${ctx.users.cseTeacher._id}/leave-analysis?startDate=2026-12-10&endDate=2026-12-11`, { token: tokens.meHod })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/faculty/${ctx.users.otherCseTeacher._id}/leave-analysis?startDate=2026-12-10&endDate=2026-12-11`, { token: tokens.cseTeacher })).status, 403)

    assert.equal((await requestJson(baseUrl, '/api/faculty/leaves', {
      method: 'POST',
      token: tokens.cseTeacher,
      body: { teacherId: ctx.users.otherCseTeacher._id, startDate: '2026-12-12', endDate: '2026-12-13', reason: 'Spoof attempt' },
    })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/faculty/leaves/${ctx.leaveId}`, { method: 'PATCH', token: tokens.cseHod, body: { status: 'approved' } })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/faculty/leaves/${ctx.leaveId}`, { method: 'DELETE', token: tokens.cseTeacher })).status, 403)

    // =========================================================================
    // 5. SUBJECTS (403) RBAC & CROSS-DEPT / CROSS-TEACHER ISOLATION
    // =========================================================================
    assert.equal((await requestJson(baseUrl, '/api/subjects', { token: tokens.cseStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/subjects?department=${ctx.cseDeptId}`, { token: tokens.meHod })).status, 403)

    assert.equal((await requestJson(baseUrl, '/api/subjects', { token: tokens.cseHod })).status, 200)
    assert.equal(String(capturedFilters.subjectFind.department), ctx.cseDeptId)

    assert.equal((await requestJson(baseUrl, '/api/subjects', { token: tokens.cseTeacher })).status, 200)
    assert.equal(String(capturedFilters.subjectFind.teacher), ctx.users.cseTeacher._id)

    assert.equal((await requestJson(baseUrl, '/api/subjects/teachers', { token: tokens.cseHod })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/subjects', {
      method: 'POST',
      token: tokens.cseHod,
      body: { name: 'Hack', code: 'HACK101', department: ctx.cseDeptId, class: ctx.cse7bClassId, teacher: ctx.users.cseTeacher._id },
    })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/subjects/${ctx.osSubjectId}`, { method: 'DELETE', token: tokens.cseHod })).status, 403)

    // =========================================================================
    // 6. TIMETABLE & ROOMS (403) HOD ROOM SCOPING & CLASS/FACULTY ISOLATION
    // =========================================================================
    assert.equal((await requestJson(baseUrl, '/api/timetable/rooms', { token: tokens.cseStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/rooms?department=${ctx.cseDeptId}`, { token: tokens.meHod })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/rooms?department=${ctx.meDeptId}`, { token: tokens.cseTeacher })).status, 403)

    assert.equal((await requestJson(baseUrl, '/api/timetable/rooms', { token: tokens.meHod })).status, 200)
    assert.deepEqual(capturedFilters.roomFind.$or, [
      { department: ctx.meDeptId },
      { sharedDepartments: ctx.meDeptId },
    ])

    assert.equal((await requestJson(baseUrl, `/api/timetable/classes/${ctx.cse7bClassId}/data`, { token: tokens.meHod })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/classes/${ctx.cse7bClassId}/data`, { token: tokens.otherCseTeacher })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/classes/${ctx.cse7bClassId}/data`, { token: tokens.meStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/classes/${ctx.cse7bClassId}`, { token: tokens.meHod })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/classes/${ctx.cse7bClassId}`, { token: tokens.meStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/classes/${ctx.cse7bClassId}`, { token: tokens.cseStudent })).status, 200)
    assert.equal(capturedFilters.timetableFind.status, 'published')

    assert.equal((await requestJson(baseUrl, '/api/timetable/validate', { method: 'POST', token: tokens.meHod, body: { departmentId: ctx.cseDeptId } })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/timetable/validate', { method: 'POST', token: tokens.meHod, body: { classId: ctx.cse7bClassId } })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/timetable/validate', { method: 'POST', token: tokens.cseStudent, body: { classId: ctx.cse7bClassId } })).status, 403)

    assert.equal((await requestJson(baseUrl, `/api/timetable/faculty/${ctx.users.cseTeacher._id}`, { token: tokens.cseStudent })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/faculty/${ctx.users.otherCseTeacher._id}`, { token: tokens.cseTeacher })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/faculty/${ctx.users.cseTeacher._id}`, { token: tokens.meHod })).status, 403)

    assert.equal((await requestJson(baseUrl, `/api/timetable/classes/${ctx.cse7bClassId}/versions`, { token: tokens.meHod })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/classes/${ctx.cse7bClassId}/versions`, { token: tokens.otherCseTeacher })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/timetable/classes/${ctx.cse7bClassId}/versions`, { token: tokens.cseStudent })).status, 403)

    assert.equal((await requestJson(baseUrl, '/api/timetable/generate', { method: 'POST', token: tokens.cseHod, body: { classId: ctx.cse7bClassId } })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/timetable/conflicts', { token: tokens.cseHod })).status, 403)

    // =========================================================================
    // 7. EVENTS STUDENT DEPARTMENT & CLASS VISIBILITY
    // =========================================================================
    const cseStuEvents = await requestJson(baseUrl, '/api/events', { token: tokens.cseStudent })
    assert.equal(cseStuEvents.status, 200)
    assert.deepEqual(capturedFilters.eventFind.$or, [
      { visibility: 'university' },
      { visibility: 'department', department: ctx.cseDeptId },
      { visibility: 'class', class: ctx.cse7bClassId },
    ])

    const meStuEvents = await requestJson(baseUrl, '/api/events', { token: tokens.meStudent })
    assert.equal(meStuEvents.status, 200)
    assert.deepEqual(capturedFilters.eventFind.$or, [
      { visibility: 'university' },
      { visibility: 'department', department: ctx.meDeptId },
      { visibility: 'class', class: ctx.me5aClassId },
    ])

    assert.equal((await requestJson(baseUrl, '/api/events', {
      method: 'POST',
      token: tokens.cseStudent,
      body: { title: 'Student Hack', type: 'exam', date: '2026-12-20', visibility: 'university' },
    })).status, 403)
    assert.equal((await requestJson(baseUrl, '/api/events', {
      method: 'POST',
      token: tokens.meHod,
      body: { title: 'HOD Hack', type: 'exam', date: '2026-12-20', visibility: 'department', department: ctx.meDeptId },
    })).status, 403)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    process.env.JWT_SECRET = prevJwtSecret
    User.findById = originals.UserFindById
    User.findOne = originals.UserFindOne
    User.find = originals.UserFind
    User.countDocuments = originals.UserCountDocuments
    User.aggregate = originals.UserAggregate
    Class.findById = originals.ClassFindById
    Class.find = originals.ClassFind
    Class.exists = originals.ClassExists
    Subject.findOne = originals.SubjectFindOne
    Subject.find = originals.SubjectFind
    Subject.exists = originals.SubjectExists
    Marks.findById = originals.MarksFindById
    Marks.find = originals.MarksFind
    Attendance.findById = originals.AttendanceFindById
    Attendance.find = originals.AttendanceFind
    Settings.findOne = originals.SettingsFindOne
    Settings.findOneAndUpdate = originals.SettingsFindOneAndUpdate
    Room.find = originals.RoomFind
    TimetableConfiguration.findOneAndUpdate = originals.TimetableConfigurationFindOneAndUpdate
    TimetableConfiguration.findOne = originals.TimetableConfigurationFindOne
    Timetable.find = originals.TimetableFind
    Timetable.distinct = originals.TimetableDistinct
    Timetable.aggregate = originals.TimetableAggregate
    TimetableVersion.find = originals.TimetableVersionFind
    TeacherLeave.findById = originals.TeacherLeaveFindById
    TeacherLeave.find = originals.TeacherLeaveFind
    TeacherLeave.exists = originals.TeacherLeaveExists
    Event.find = originals.EventFind
    Department.exists = originals.DepartmentExists
  }
})
