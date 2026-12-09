const assert = require('node:assert/strict')
const http = require('node:http')
const test = require('node:test')
const express = require('express')
const jwt = require('jsonwebtoken')

const reportRoutes = require('./reportRoutes')
const Class = require('../models/Class')
const Department = require('../models/Department')
const Notification = require('../models/Notification')
const StudentReport = require('../models/StudentReport')
const User = require('../models/User')

function withMethods(doc) {
  if (!doc || typeof doc !== 'object') return doc
  Object.defineProperty(doc, 'toObject', {
    enumerable: false,
    configurable: true,
    value() {
      return { ...this }
    },
  })
  return doc
}

function getId(val) {
  return String(val?._id || val || '').trim()
}

function makeQueryChain(resultPromiseOrValue, { onPopulate } = {}) {
  const chain = {
    populate(field) {
      if (onPopulate) onPopulate(field)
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
    distinct: async () => (Array.isArray(resultPromiseOrValue) ? resultPromiseOrValue : []),
    lean: async () => resultPromiseOrValue,
    then(resolve, reject) {
      return Promise.resolve(resultPromiseOrValue).then(resolve, reject)
    },
  }
  return chain
}

function matchesFilter(doc, filter) {
  if (!filter || Object.keys(filter).length === 0) return true
  if (filter.$and) return filter.$and.every((sub) => matchesFilter(doc, sub))
  if (filter.$or) return filter.$or.some((sub) => matchesFilter(doc, sub))

  for (const [key, expected] of Object.entries(filter)) {
    const actual = doc[key]
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      if ('$in' in expected) {
        const list = expected.$in.map((v) => getId(v))
        if (Array.isArray(actual)) {
          if (!actual.some((a) => list.includes(getId(a)))) return false
        } else if (!list.includes(getId(actual))) {
          return false
        }
        continue
      }
      if ('$regex' in expected) {
        const re = expected.$regex instanceof RegExp ? expected.$regex : new RegExp(expected.$regex, 'i')
        if (!re.test(String(actual || ''))) return false
        continue
      }
    }

    if (Array.isArray(actual)) {
      if (!actual.some((a) => getId(a) === getId(expected))) return false
    } else if (getId(actual) !== getId(expected)) {
      return false
    }
  }
  return true
}

function buildTestApp() {
  const app = express()
  app.use(express.json())
  app.use('/api/reports', reportRoutes)
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    return res.status(500).json({ message: error?.message || 'Unexpected server error.' })
  })
  return app
}

async function startServer(app) {
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return { server, baseUrl: `http://127.0.0.1:${port}` }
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

test('Student Problem Reporting workflow & RBAC escalation isolation (Class Advisor -> HOD -> Admin)', async () => {
  const prevJwtSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = 'rbpu-report-e2e-secret'

  const cseDeptId = '507f1f77bcf86cd799439101'
  const meDeptId = '507f1f77bcf86cd799439102'
  const cse7bClassId = '507f1f77bcf86cd799439201'
  const me5aClassId = '507f1f77bcf86cd799439202'

  const users = {
    superadmin: withMethods({ _id: '507f1f77bcf86cd799439301', name: 'Super Admin', email: 'admin@rbpu.in', role: 'superadmin', isActive: true }),
    cseHod: withMethods({ _id: '507f1f77bcf86cd799439302', name: 'Sameer Dixit', email: 'hod.cse@rbpu.in', role: 'hod', department: cseDeptId, isActive: true }),
    meHod: withMethods({ _id: '507f1f77bcf86cd799439303', name: 'Gaurav Prashar', email: 'hod.me@rbpu.in', role: 'hod', department: meDeptId, isActive: true }),
    advisorTeacher: withMethods({ _id: '507f1f77bcf86cd799439304', name: 'Jastej Singh', email: 'jastej@rbpu.in', role: 'teacher', department: cseDeptId, isActive: true }),
    otherTeacher: withMethods({ _id: '507f1f77bcf86cd799439305', name: 'Other Teacher', email: 'other@rbpu.in', role: 'teacher', department: cseDeptId, isActive: true }),
    student1: withMethods({ _id: '507f1f77bcf86cd799439306', name: 'Ramandeep Bhatia', email: '2305581@rbpu.in', role: 'student', department: cseDeptId, class: cse7bClassId, rollNo: '2305581', isActive: true }),
    student2: withMethods({ _id: '507f1f77bcf86cd799439307', name: 'ME Student', email: '240201@rbpu.in', role: 'student', department: meDeptId, class: me5aClassId, rollNo: '240201', isActive: true }),
  }
  const byId = new Map(Object.values(users).map((u) => [u._id, u]))

  const departments = new Map([
    [cseDeptId, { _id: cseDeptId, name: 'Computer Science', code: 'CSE', hod: users.cseHod }],
    [meDeptId, { _id: meDeptId, name: 'Mechanical Engineering', code: 'ME', hod: users.meHod }],
  ])

  const classes = new Map([
    [cse7bClassId, { _id: cse7bClassId, name: 'CSE', semester: 7, section: 'B', department: cseDeptId, advisor: users.advisorTeacher }],
    [me5aClassId, { _id: me5aClassId, name: 'ME', semester: 5, section: 'A', department: meDeptId, advisor: null }],
  ])

  const reportsStore = []
  const sentNotifications = []
  let seqId = 1

  function hydrateReport(raw) {
    if (!raw) return null
    const copy = withMethods({ ...raw })
    copy.student = users[Object.keys(users).find((k) => users[k]._id === getId(raw.student))] || raw.student
    copy.department = departments.get(getId(raw.department)) || raw.department
    copy.class = classes.get(getId(raw.class)) || raw.class
    copy.advisor = byId.get(getId(raw.advisor)) || raw.advisor
    copy.hod = byId.get(getId(raw.hod)) || raw.hod
    copy.resolvedBy = byId.get(getId(raw.resolvedBy)) || raw.resolvedBy
    copy.cancelledBy = byId.get(getId(raw.cancelledBy)) || raw.cancelledBy
    copy.save = async () => {
      const idx = reportsStore.findIndex((r) => r._id === raw._id)
      const serialized = {
        ...copy,
        student: getId(copy.student),
        department: getId(copy.department),
        class: getId(copy.class) || null,
        advisor: getId(copy.advisor) || null,
        hod: getId(copy.hod) || null,
        resolvedBy: getId(copy.resolvedBy) || null,
        cancelledBy: getId(copy.cancelledBy) || null,
        updatedAt: new Date(),
      }
      if (idx >= 0) reportsStore[idx] = serialized
      return copy
    }
    return copy
  }

  const originals = {
    userFindById: User.findById,
    userFind: User.find,
    classFind: Class.find,
    classFindById: Class.findById,
    deptFindById: Department.findById,
    notifInsertMany: Notification.insertMany,
    reportCount: StudentReport.countDocuments,
    reportCreate: StudentReport.create,
    reportFindById: StudentReport.findById,
    reportFind: StudentReport.find,
  }

  User.findById = (id) => makeQueryChain(byId.get(String(id)) || null)
  User.find = (filter) => {
    const matched = Object.values(users).filter((u) => matchesFilter(u, filter))
    return {
      ...makeQueryChain(matched),
      distinct: async (field) => matched.map((u) => u[field]),
    }
  }
  Class.find = (filter) => {
    const matched = [...classes.values()].filter((c) => getId(c.advisor) === getId(filter?.advisor))
    return {
      ...makeQueryChain(matched),
      distinct: async () => matched.map((c) => c._id),
    }
  }
  Class.findById = (id) => makeQueryChain(classes.get(getId(id)) || null)
  Department.findById = (id) => makeQueryChain(departments.get(getId(id)) || null)
  Notification.insertMany = async (docs) => {
    const saved = docs.map((d, idx) => ({ ...d, _id: `notif-${sentNotifications.length + idx + 1}`, isRead: false }))
    sentNotifications.push(...saved)
    return saved
  }
  StudentReport.countDocuments = async () => reportsStore.length
  StudentReport.create = async (payload) => {
    const id = `507f1f77bcf86cd79943990${seqId}`
    seqId += 1
    const rec = {
      ...payload,
      _id: id,
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    reportsStore.push(rec)
    return hydrateReport(rec)
  }
  StudentReport.findById = (id) => {
    const found = reportsStore.find((r) => r._id === getId(id))
    return makeQueryChain(found ? hydrateReport(found) : null)
  }
  StudentReport.find = (filter) => {
    const matched = reportsStore.filter((r) => matchesFilter(r, filter)).map((r) => hydrateReport(r))
    return makeQueryChain(matched)
  }

  const signFor = (user) => jwt.sign({ sub: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' })
  const { server, baseUrl } = await startServer(buildTestApp())

  try {
    // 1. Unauthenticated access must fail with 401
    const unauthRes = await requestJson(baseUrl, '/api/reports')
    assert.equal(unauthRes.status, 401)

    // 2. Non-student cannot create a problem report (403)
    const teacherPostRes = await requestJson(baseUrl, '/api/reports', {
      method: 'POST',
      token: signFor(users.advisorTeacher),
      body: { title: 'Test issue', category: 'academic', description: 'Non-student submission should fail.' },
    })
    assert.equal(teacherPostRes.status, 403)

    // 3. Student1 raises a problem -> status='raised', currentLevel='advisor' (Jastej Singh)
    const createRes = await requestJson(baseUrl, '/api/reports', {
      method: 'POST',
      token: signFor(users.student1),
      body: {
        title: 'Projector flickering in Block C Lab',
        category: 'classroom_facility',
        priority: 'high',
        description: 'The HDMI projector in CSE-7B lab disconnects every 5 minutes during practicals.',
      },
    })
    assert.equal(createRes.status, 201)
    assert.equal(createRes.body.report.status, 'raised')
    assert.equal(createRes.body.report.currentLevel, 'advisor')
    const rpt1Id = createRes.body.report._id

    // Unrelated teacher, HOD (before promotion), Admin (before promotion), and Peer Student cannot view/act (403)
    assert.equal((await requestJson(baseUrl, `/api/reports/${rpt1Id}`, { token: signFor(users.otherTeacher) })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/reports/${rpt1Id}`, { token: signFor(users.cseHod) })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/reports/${rpt1Id}`, { token: signFor(users.superadmin) })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/reports/${rpt1Id}`, { token: signFor(users.student2) })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/reports/${rpt1Id}/fix`, { method: 'PATCH', token: signFor(users.cseHod), body: { note: 'Bypass' } })).status, 403)

    // 4. Class Advisor promotes report to HOD
    const promoteToHodRes = await requestJson(baseUrl, `/api/reports/${rpt1Id}/promote`, {
      method: 'PATCH',
      token: signFor(users.advisorTeacher),
      body: { note: 'Needs hardware replacement from department budget.' },
    })
    assert.equal(promoteToHodRes.status, 200)
    assert.equal(promoteToHodRes.body.report.status, 'raised')
    assert.equal(promoteToHodRes.body.report.currentLevel, 'hod')

    // Advisor can no longer mutate after promoting to HOD (403); Cross-dept ME HOD also blocked (403)
    assert.equal((await requestJson(baseUrl, `/api/reports/${rpt1Id}/fix`, { method: 'PATCH', token: signFor(users.advisorTeacher), body: {} })).status, 403)
    assert.equal((await requestJson(baseUrl, `/api/reports/${rpt1Id}/promote`, { method: 'PATCH', token: signFor(users.meHod), body: {} })).status, 403)

    // 5. CSE HOD promotes report to Admin
    const promoteToAdminRes = await requestJson(baseUrl, `/api/reports/${rpt1Id}/promote`, {
      method: 'PATCH',
      token: signFor(users.cseHod),
      body: { note: 'Escalating to Admin procurement team.' },
    })
    assert.equal(promoteToAdminRes.status, 200)
    assert.equal(promoteToAdminRes.body.report.status, 'raised')
    assert.equal(promoteToAdminRes.body.report.currentLevel, 'admin')

    // HOD cannot mutate after promoting to Admin (403)
    assert.equal((await requestJson(baseUrl, `/api/reports/${rpt1Id}/fix`, { method: 'PATCH', token: signFor(users.cseHod), body: {} })).status, 403)

    // 6. Super Admin marks report Fixed
    const adminFixRes = await requestJson(baseUrl, `/api/reports/${rpt1Id}/fix`, {
      method: 'PATCH',
      token: signFor(users.superadmin),
      body: { note: 'Installed replacement projector and verified cable.' },
    })
    assert.equal(adminFixRes.status, 200)
    assert.equal(adminFixRes.body.report.status, 'fixed')
    assert.equal(adminFixRes.body.report.currentLevel, 'admin')

    // Cannot cancel or promote a report that is already Fixed (400 / 403)
    const cancelAfterFix = await requestJson(baseUrl, `/api/reports/${rpt1Id}/cancel`, {
      method: 'PATCH',
      token: signFor(users.student1),
      body: { note: 'Too late cancel' },
    })
    assert.equal(cancelAfterFix.status, 400)

    // 7. Student1 raises another problem -> student cancels it -> status='cancelled'
    const create2Res = await requestJson(baseUrl, '/api/reports', {
      method: 'POST',
      token: signFor(users.student1),
      body: {
        title: 'Timetable elective room clash',
        category: 'timetable',
        priority: 'medium',
        description: 'Room 204 overlaps between two CSE-7B theory lectures on Friday.',
      },
    })
    assert.equal(create2Res.status, 201)
    const rpt2Id = create2Res.body.report._id

    // Peer student cannot cancel report 2 (403)
    assert.equal((await requestJson(baseUrl, `/api/reports/${rpt2Id}/cancel`, { method: 'PATCH', token: signFor(users.student2), body: {} })).status, 403)

    const cancel2Res = await requestJson(baseUrl, `/api/reports/${rpt2Id}/cancel`, {
      method: 'PATCH',
      token: signFor(users.student1),
      body: { note: 'Resolved after checking updated noticeboard.' },
    })
    assert.equal(cancel2Res.status, 200)
    assert.equal(cancel2Res.body.report.status, 'cancelled')

    // 8. Fallback check: student2's ME class has no advisor -> routes directly to ME HOD ('hod')
    const meCreateRes = await requestJson(baseUrl, '/api/reports', {
      method: 'POST',
      token: signFor(users.student2),
      body: {
        title: 'Lathe machine calibration issue',
        category: 'classroom_facility',
        priority: 'high',
        description: 'Workshop Lathe #3 requires chuck calibration before practical assessment.',
      },
    })
    assert.equal(meCreateRes.status, 201)
    assert.equal(meCreateRes.body.report.status, 'raised')
    assert.equal(meCreateRes.body.report.currentLevel, 'hod')

    // Student1 sees their Raised/Fixed/Cancelled reports AND populated Class Advisor info
    const studentList = await requestJson(baseUrl, '/api/reports', { token: signFor(users.student1) })
    assert.equal(studentList.status, 200)
    assert.equal(studentList.body.counts.total, 2)
    assert.equal(studentList.body.counts.fixed, 1)
    assert.equal(studentList.body.counts.cancelled, 1)
    assert.equal(studentList.body.studentClass?.advisor?.name, 'Jastej Singh')
    assert.ok(sentNotifications.some((n) => n.category === 'report'))

    // 9. Multi-department HOD check: HOD assigned on another dept's report (`hod: cseHod._id`) can act, while meHod gets 403
    const itDeptId = '507f1f77bcf86cd799439109'
    const itReport = await StudentReport.create({
      reportCode: 'RPT-2026-9901',
      student: users.student2._id,
      department: itDeptId,
      class: me5aClassId,
      title: 'IT Lab compiler version issue',
      category: 'classroom_facility',
      priority: 'medium',
      description: 'Need updated GCC and Node runtime across IT Lab 1 systems.',
      status: 'raised',
      currentLevel: 'hod',
      reachedLevels: ['advisor', 'hod'],
      hod: users.cseHod._id,
      timeline: [{ action: 'promoted', level: 'hod', actor: users.cseHod._id, actorName: 'System', actorRole: 'system', note: 'Seeded IT report' }],
    })
    const multiHodGet = await requestJson(baseUrl, `/api/reports/${itReport._id}`, { token: signFor(users.cseHod) })
    assert.equal(multiHodGet.status, 200)
    assert.equal(multiHodGet.body.report.permissions.canFix, true)
    const crossMeGet = await requestJson(baseUrl, `/api/reports/${itReport._id}`, { token: signFor(users.meHod) })
    assert.equal(crossMeGet.status, 403)
  } finally {
    server.close()
    User.findById = originals.userFindById
    User.find = originals.userFind
    Class.find = originals.classFind
    Class.findById = originals.classFindById
    Department.findById = originals.deptFindById
    Notification.insertMany = originals.notifInsertMany
    StudentReport.countDocuments = originals.reportCount
    StudentReport.create = originals.reportCreate
    StudentReport.findById = originals.reportFindById
    StudentReport.find = originals.reportFind
    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = prevJwtSecret
  }
})
