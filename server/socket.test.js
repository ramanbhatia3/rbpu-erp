const assert = require('node:assert/strict')
const http = require('node:http')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const { io: createClient } = require('../client/node_modules/socket.io-client')
const Class = require('./models/Class')
const Subject = require('./models/Subject')
const User = require('./models/User')
const {
  authenticateSocketUser,
  closeSocket,
  emitScopedAnnouncement,
  emitTimetableUpdate,
  emitToScopedCommunity,
  emitToUser,
  extractTokenFromHandshake,
  initSocket,
  resolveSocketRooms,
} = require('./socket')

test('resolveSocketRooms enforces role, department, and class room isolation', () => {
  const adminRooms = resolveSocketRooms({
    _id: 'admin-1',
    role: 'superadmin',
  })
  assert.deepEqual(adminRooms.sort(), ['role:superadmin', 'user:admin-1'])

  const studentRooms = resolveSocketRooms({
    _id: 'stu-1',
    role: 'student',
    department: 'dept-cse',
    class: 'class-7b',
  })
  assert.deepEqual(studentRooms.sort(), [
    'class:class-7b',
    'department:dept-cse',
    'role:student',
    'user:stu-1',
  ])
  assert.equal(studentRooms.some((room) => room.startsWith('teacher-class:')), false)

  const teacherRooms = resolveSocketRooms(
    {
      _id: 't-1',
      role: 'teacher',
      department: 'dept-cse',
    },
    {
      advisorClassIds: ['class-3a'],
      taughtClassIds: ['class-3a', 'class-7b'],
    },
  )
  assert.deepEqual(teacherRooms.sort(), [
    'class:class-3a',
    'class:class-7b',
    'department-teacher:dept-cse',
    'department:dept-cse',
    'role:teacher',
    'teacher-class:class-3a',
    'teacher-class:class-7b',
    'user:t-1',
  ])
})

test('extractTokenFromHandshake & authenticateSocketUser reject invalid tokens cleanly', async () => {
  const prevSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = 'test-socket-secret'

  try {
    assert.equal(extractTokenFromHandshake({ auth: { token: 'Bearer abc.123' } }), 'abc.123')
    assert.equal(extractTokenFromHandshake({ headers: { authorization: 'Bearer xyz.456' } }), 'xyz.456')
    assert.equal(extractTokenFromHandshake({}), '')

    await assert.rejects(() => authenticateSocketUser({}), /Authentication is required/)
    await assert.rejects(
      () => authenticateSocketUser({ auth: { token: 'not-a-jwt' } }),
      /invalid or expired/i,
    )

    const token = jwt.sign({ sub: 'user-42' }, process.env.JWT_SECRET)
    const inactiveMock = {
      findById: () => ({
        select: () => ({
          lean: async () => ({ _id: 'user-42', role: 'student', isActive: false }),
        }),
      }),
    }
    await assert.rejects(
      () => authenticateSocketUser({ auth: { token } }, { UserModel: inactiveMock }),
      /unavailable/i,
    )

    const activeMock = {
      findById: () => ({
        select: () => ({
          lean: async () => ({ _id: 'user-42', role: 'student', isActive: true }),
        }),
      }),
    }
    const verified = await authenticateSocketUser({ auth: { token } }, { UserModel: activeMock })
    assert.equal(verified._id, 'user-42')
  } finally {
    process.env.JWT_SECRET = prevSecret
  }
})

test('Socket.IO live server delivers targeted notifications, scoped announcements, and draft/published timetable updates', async () => {
  const prevSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = 'test-socket-live-secret'

  const origUserFindById = User.findById
  const origClassFind = Class.find
  const origSubjectFind = Subject.find

  const usersById = new Map([
    ['u-admin', { _id: 'u-admin', role: 'superadmin', isActive: true }],
    ['u-teacher', { _id: 'u-teacher', role: 'teacher', department: 'd-cse', isActive: true }],
    ['u-stu-7b', { _id: 'u-stu-7b', role: 'student', department: 'd-cse', class: 'c-7b', isActive: true }],
    ['u-stu-3a', { _id: 'u-stu-3a', role: 'student', department: 'd-cse', class: 'c-3a', isActive: true }],
  ])

  User.findById = (id) => ({
    select: () => ({
      lean: async () => usersById.get(String(id)) || null,
    }),
  })
  Class.find = () => ({
    distinct: async () => ['c-7b'],
  })
  Subject.find = () => ({
    distinct: async () => ['c-7b'],
  })

  const httpServer = http.createServer()
  let sockets = []

  try {
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
    const address = httpServer.address()
    const baseUrl = `http://127.0.0.1:${address.port}`
    initSocket(httpServer, { origin: '*' })

    const connectAs = (userId) =>
      new Promise((resolve, reject) => {
        const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET)
        const client = createClient(baseUrl, {
          auth: { token },
          transports: ['websocket'],
          reconnection: false,
        })
        sockets.push(client)
        const timer = setTimeout(() => reject(new Error(`Timeout waiting for socket:ready (${userId})`)), 4000)
        client.once('socket:ready', (readyPayload) => {
          clearTimeout(timer)
          resolve({ client, readyPayload })
        })
        client.once('connect_error', (err) => {
          clearTimeout(timer)
          reject(err)
        })
      })

    // Unauthenticated client must fail handshake.
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const anon = createClient(baseUrl, { transports: ['websocket'], reconnection: false })
          sockets.push(anon)
          anon.once('connect', () => resolve('unexpected'))
          anon.once('connect_error', (err) => reject(err))
        }),
    )

    const [{ client: teacherSock }, { client: stu7bSock }, { client: stu3aSock }] = await Promise.all([
      connectAs('u-teacher'),
      connectAs('u-stu-7b'),
      connectAs('u-stu-3a'),
    ])

    // 1. Personal notification arrives only for targeted user.
    const teacherNotifPromise = new Promise((resolve) => teacherSock.once('notification:new', resolve))
    let stu7bNotified = false
    stu7bSock.once('notification:new', () => {
      stu7bNotified = true
    })
    emitToUser('u-teacher', 'notification:new', { notification: { _id: 'n1', title: 'Leave approved' } })
    const teacherNotif = await teacherNotifPromise
    assert.equal(teacherNotif.notification.title, 'Leave approved')

    // 2. Scoped class announcement reaches teacher in class c-7b, not unrelated student rooms.
    const teacherAnnPromise = new Promise((resolve) => teacherSock.once('announcement:created', resolve))
    let stu3aAnnounced = false
    stu3aSock.once('announcement:created', () => {
      stu3aAnnounced = true
    })
    emitToScopedCommunity(
      { visibility: 'class', classId: 'c-7b' },
      'announcement:created',
      { announcement: { _id: 'a1', title: 'CSE 7B Seminar' } },
    )
    const annPayload = await teacherAnnPromise
    assert.equal(annPayload.announcement.title, 'CSE 7B Seminar')

    // 3. Draft timetable update reaches teacher only, NOT students; published update reaches c-7b student only.
    const stu7bTtEvents = []
    const stu3aTtEvents = []
    stu7bSock.on('timetable:updated', (p) => stu7bTtEvents.push(p))
    stu3aSock.on('timetable:updated', (p) => stu3aTtEvents.push(p))

    const teacherDraftPromise = new Promise((resolve) => teacherSock.once('timetable:updated', resolve))
    emitTimetableUpdate({ action: 'generated', classId: 'c-7b', status: 'draft', teacherIds: ['u-teacher'] })
    const draftEvt = await teacherDraftPromise
    assert.equal(draftEvt.status, 'draft')

    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.equal(stu7bTtEvents.length, 0, 'Students must not receive unpublished draft events')

    const stu7bPubPromise = new Promise((resolve) => stu7bSock.once('timetable:updated', resolve))
    emitTimetableUpdate({ action: 'published', classId: 'c-7b', status: 'published', teacherIds: ['u-teacher'], includeStudents: true })
    const pubEvt = await stu7bPubPromise
    assert.equal(pubEvt.status, 'published')

    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.equal(stu7bNotified, false)
    assert.equal(stu3aAnnounced, false)
    assert.equal(stu3aTtEvents.length, 0)
  } finally {
    for (const sock of sockets) {
      try {
        sock.disconnect()
      } catch {
        // Ignore cleanup errors.
      }
    }
    await closeSocket()
    await new Promise((resolve) => httpServer.close(resolve))
    User.findById = origUserFindById
    Class.find = origClassFind
    Subject.find = origSubjectFind
    process.env.JWT_SECRET = prevSecret
  }
})

test('resolveSocketRooms and emitScopedAnnouncement enforce HOD and role-scoped announcement isolation', async () => {
  const hodRooms = resolveSocketRooms(
    {
      _id: 'hod-cse',
      role: 'hod',
      department: 'd-cse',
    },
    { advisorClassIds: ['c-cse-7a'], taughtClassIds: ['c-cse-7b'] },
  )
  assert.deepEqual(hodRooms.sort(), [
    'class:c-cse-7a',
    'class:c-cse-7b',
    'department-hod:d-cse',
    'department-teacher:d-cse',
    'department:d-cse',
    'role:hod',
    'teacher-class:c-cse-7a',
    'teacher-class:c-cse-7b',
    'user:hod-cse',
  ])
  assert.equal(hodRooms.includes('role:superadmin'), false)

  const prevSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = 'socket-test-secret-scoped-ann'

  const origUserFindById = User.findById
  const origClassFind = Class.find
  const origSubjectFind = Subject.find

  const usersById = new Map([
    ['u-admin', { _id: 'u-admin', role: 'superadmin', isActive: true }],
    ['u-hod-cse', { _id: 'u-hod-cse', role: 'hod', department: 'd-cse', isActive: true }],
    ['u-hod-me', { _id: 'u-hod-me', role: 'hod', department: 'd-me', isActive: true }],
    ['u-t-cse', { _id: 'u-t-cse', role: 'teacher', department: 'd-cse', isActive: true }],
    ['u-stu-cse', { _id: 'u-stu-cse', role: 'student', department: 'd-cse', class: 'c-cse-7b', isActive: true }],
    ['u-stu-me', { _id: 'u-stu-me', role: 'student', department: 'd-me', class: 'c-me-3a', isActive: true }],
  ])

  User.findById = (id) => ({
    select: () => ({
      lean: async () => usersById.get(String(id)) || null,
    }),
  })
  Class.find = () => ({ distinct: async () => [] })
  Subject.find = () => ({ distinct: async () => [] })

  const httpServer = http.createServer()
  const sockets = []

  try {
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
    const { port } = httpServer.address()
    const baseUrl = `http://127.0.0.1:${port}`
    initSocket(httpServer, { origin: '*' })

    const connectAs = (userId) =>
      new Promise((resolve, reject) => {
        const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET)
        const client = createClient(baseUrl, {
          auth: { token },
          transports: ['websocket'],
          reconnection: false,
        })
        sockets.push(client)
        const timer = setTimeout(() => reject(new Error(`Timeout waiting for socket:ready (${userId})`)), 4000)
        client.once('socket:ready', () => {
          clearTimeout(timer)
          resolve(client)
        })
        client.once('connect_error', (err) => {
          clearTimeout(timer)
          reject(err)
        })
      })

    const [adminSock, hodCseSock, hodMeSock, teacherCseSock, stuCseSock, stuMeSock] = await Promise.all([
      connectAs('u-admin'),
      connectAs('u-hod-cse'),
      connectAs('u-hod-me'),
      connectAs('u-t-cse'),
      connectAs('u-stu-cse'),
      connectAs('u-stu-me'),
    ])

    const received = {
      admin: [],
      hodCse: [],
      hodMe: [],
      teacherCse: [],
      stuCse: [],
      stuMe: [],
    }
    adminSock.on('announcement:created', (p) => received.admin.push(p.announcement.title))
    hodCseSock.on('announcement:created', (p) => received.hodCse.push(p.announcement.title))
    hodMeSock.on('announcement:created', (p) => received.hodMe.push(p.announcement.title))
    teacherCseSock.on('announcement:created', (p) => received.teacherCse.push(p.announcement.title))
    stuCseSock.on('announcement:created', (p) => received.stuCse.push(p.announcement.title))
    stuMeSock.on('announcement:created', (p) => received.stuMe.push(p.announcement.title))

    // 1. Admin university-wide HODs only.
    emitScopedAnnouncement({
      _id: 'a-hod-only',
      title: 'HOD Only Brief',
      visibility: 'university',
      targetRoles: ['hod'],
      createdBy: 'u-admin',
    })

    // 2. Admin CSE department HOD & Teachers.
    emitScopedAnnouncement({
      _id: 'a-cse-staff',
      title: 'CSE Staff Notice',
      visibility: 'department',
      department: 'd-cse',
      targetRoles: ['hod', 'teacher'],
      createdBy: 'u-admin',
    })

    // 3. CSE HOD CSE-7B class Students only.
    emitScopedAnnouncement({
      _id: 'a-cse-stu',
      title: 'CSE 7B Lab Notice',
      visibility: 'class',
      department: 'd-cse',
      class: 'c-cse-7b',
      targetRoles: ['student'],
      createdBy: 'u-hod-cse',
    })

    await new Promise((resolve) => setTimeout(resolve, 100))

    assert.deepEqual(received.admin, ['HOD Only Brief', 'CSE Staff Notice', 'CSE 7B Lab Notice'])
    assert.deepEqual(received.hodCse, ['HOD Only Brief', 'CSE Staff Notice', 'CSE 7B Lab Notice'])
    assert.deepEqual(received.hodMe, ['HOD Only Brief'])
    assert.deepEqual(received.teacherCse, ['CSE Staff Notice'])
    assert.deepEqual(received.stuCse, ['CSE 7B Lab Notice'])
    assert.deepEqual(received.stuMe, [])
  } finally {
    for (const sock of sockets) {
      try {
        sock.disconnect()
      } catch {
        // Ignore cleanup errors.
      }
    }
    await closeSocket()
    await new Promise((resolve) => httpServer.close(resolve))
    User.findById = origUserFindById
    Class.find = origClassFind
    Subject.find = origSubjectFind
    process.env.JWT_SECRET = prevSecret
  }
})
