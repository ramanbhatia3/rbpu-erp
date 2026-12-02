const jwt = require('jsonwebtoken')
const { Server } = require('socket.io')
const Class = require('./models/Class')
const Subject = require('./models/Subject')
const User = require('./models/User')

let ioInstance = null

function getId(value) {
  return String(value?._id || value || '').trim()
}

function dedupeStrings(values) {
  const seen = new Set()
  const out = []
  for (const val of values || []) {
    const str = String(val || '').trim()
    if (!str || seen.has(str)) continue
    seen.add(str)
    out.push(str)
  }
  return out
}

function getAllowedOrigins() {
  const configured = String(process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
  return configured.length === 1 ? configured[0] : configured
}

/**
 * Pure helper computing the server-enforced room memberships for an authenticated user.
 */
function resolveSocketRooms(user, { advisorClassIds = [], taughtClassIds = [] } = {}) {
  if (!user?._id || !user?.role) return []

  const rooms = [`user:${getId(user._id)}`, `role:${user.role}`]
  const deptId = getId(user.department)
  const classId = getId(user.class)

  if (deptId) {
    rooms.push(`department:${deptId}`)
    if (user.role === 'teacher' || user.role === 'hod') {
      rooms.push(`department-teacher:${deptId}`)
    }
    if (user.role === 'hod') {
      rooms.push(`department-hod:${deptId}`)
    }
  }

  if (classId) {
    rooms.push(`class:${classId}`)
  }

  if (user.role === 'teacher' || user.role === 'hod') {
    const teacherClasses = dedupeStrings([...advisorClassIds, ...taughtClassIds])
    for (const cid of teacherClasses) {
      rooms.push(`class:${cid}`, `teacher-class:${cid}`)
    }
  }

  return dedupeStrings(rooms)
}

function extractTokenFromHandshake(handshake = {}) {
  const authToken = handshake.auth?.token
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, '').trim()
  }

  const headerAuth = handshake.headers?.authorization
  if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
    return headerAuth.slice(7).trim()
  }

  return ''
}

async function authenticateSocketUser(handshake, { UserModel = User } = {}) {
  const token = extractTokenFromHandshake(handshake)
  if (!token) {
    throw new Error('Authentication is required.')
  }
  if (!process.env.JWT_SECRET) {
    throw new Error('Authentication is not configured.')
  }

  let decoded
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET)
  } catch {
    throw new Error('The token is invalid or expired.')
  }

  const user = await UserModel.findById(decoded.sub).select('-password').lean()
  if (!user || !user.isActive) {
    throw new Error('The account is unavailable.')
  }

  return user
}

function initSocket(httpServer, options = {}) {
  if (!httpServer) return null

  const io = new Server(httpServer, {
    cors: {
      origin: options.origin || getAllowedOrigins(),
      credentials: true,
      methods: ['GET', 'POST'],
    },
    pingInterval: 25000,
    pingTimeout: 20000,
  })

  io.use(async (socket, next) => {
    try {
      const user = await authenticateSocketUser(socket.handshake)
      socket.user = user
      next()
    } catch (error) {
      next(new Error(error.message || 'Unauthorized socket connection.'))
    }
  })

  io.on('connection', async (socket) => {
    try {
      const user = socket.user
      let advisorClassIds = []
      let taughtClassIds = []

      if (user?.role === 'teacher' || user?.role === 'hod') {
        const [advisorClasses, teachingSubjects] = await Promise.all([
          Class.find({ advisor: user._id }).distinct('_id'),
          Subject.find({ teacher: user._id }).distinct('class'),
        ])
        advisorClassIds = advisorClasses.map((id) => getId(id))
        taughtClassIds = teachingSubjects.map((id) => getId(id))
      }

      socket.advisorClassIds = advisorClassIds
      socket.taughtClassIds = taughtClassIds

      const rooms = resolveSocketRooms(user, { advisorClassIds, taughtClassIds })
      if (rooms.length > 0) {
        await socket.join(rooms)
      }

      socket.emit('socket:ready', {
        userId: getId(user._id),
        role: user.role,
        roomsCount: rooms.length,
      })
    } catch (error) {
      console.error('Socket room setup failed:', error.message)
      socket.disconnect(true)
    }
  })

  ioInstance = io
  return io
}

function getIO() {
  return ioInstance
}

async function closeSocket() {
  if (!ioInstance) return
  const closing = ioInstance
  ioInstance = null
  await closing.close()
}

function emitToRooms(rooms, eventName, payload) {
  if (!ioInstance || !eventName) return false
  const targetRooms = dedupeStrings(rooms)
  if (targetRooms.length === 0) return false
  ioInstance.to(targetRooms).emit(eventName, payload)
  return true
}

function emitToUser(userId, eventName, payload) {
  const id = getId(userId)
  if (!id) return false
  return emitToRooms([`user:${id}`], eventName, payload)
}

function emitToUsers(userIds, eventName, payload) {
  const rooms = dedupeStrings((userIds || []).map((id) => {
    const clean = getId(id)
    return clean ? `user:${clean}` : ''
  }))
  return emitToRooms(rooms, eventName, payload)
}

function emitToRole(role, eventName, payload) {
  if (!role) return false
  return emitToRooms([`role:${role}`], eventName, payload)
}

function emitToScopedCommunity({ visibility, department, classId }, eventName, payload) {
  if (!ioInstance || !eventName) return false
  if (visibility === 'university') {
    return emitToRooms(['role:superadmin', 'role:hod', 'role:teacher'], eventName, payload)
  }
  if (visibility === 'department') {
    const deptId = getId(department)
    return emitToRooms(
      ['role:superadmin', ...(deptId ? [`department-teacher:${deptId}`, `department-hod:${deptId}`] : [])],
      eventName,
      payload,
    )
  }
  if (visibility === 'class') {
    const cid = getId(classId)
    const deptId = getId(department)
    return emitToRooms(
      [
        'role:superadmin',
        ...(cid ? [`teacher-class:${cid}`] : []),
        ...(deptId ? [`department-hod:${deptId}`] : []),
      ],
      eventName,
      payload,
    )
  }
  return emitToRooms(['role:superadmin'], eventName, payload)
}

function shouldSocketReceiveAnnouncement(socket, announcement) {
  const user = socket?.user
  if (!user?._id || !user?.role) return false

  if (user.role === 'superadmin') return true

  const creatorId = getId(announcement?.createdBy)
  if (creatorId && getId(user._id) === creatorId) return true

  const allowedRoles =
    Array.isArray(announcement?.targetRoles) && announcement.targetRoles.length > 0
      ? announcement.targetRoles
      : ['hod', 'teacher', 'student']

  if (!allowedRoles.includes(user.role)) return false

  const visibility = announcement?.visibility
  if (visibility === 'university') return true

  const targetDeptId = getId(announcement?.department)
  const userDeptId = getId(user.department)

  if (visibility === 'department') {
    return Boolean(targetDeptId && userDeptId === targetDeptId)
  }

  if (visibility === 'class') {
    const targetClassId = getId(announcement?.class)
    if (!targetClassId) return false
    if (user.role === 'student') {
      return getId(user.class) === targetClassId
    }
    const facultyClasses = dedupeStrings([...(socket.advisorClassIds || []), ...(socket.taughtClassIds || [])])
    if (user.role === 'teacher') {
      return facultyClasses.includes(targetClassId)
    }
    if (user.role === 'hod') {
      return Boolean((targetDeptId && userDeptId === targetDeptId) || facultyClasses.includes(targetClassId))
    }
  }

  return false
}

function emitScopedAnnouncement(announcement) {
  if (!ioInstance || !announcement) return 0
  let deliveredCount = 0
  for (const sock of ioInstance.sockets.sockets.values()) {
    if (shouldSocketReceiveAnnouncement(sock, announcement)) {
      sock.emit('announcement:created', { announcement })
      deliveredCount += 1
    }
  }
  return deliveredCount
}

function emitTimetableUpdate({ action, classId = '', status = '', teacherIds = [], includeStudents = false } = {}) {
  const rooms = ['role:superadmin']
  const cleanClassId = getId(classId)

  if (cleanClassId) {
    rooms.push(`teacher-class:${cleanClassId}`)
    if (includeStudents || status === 'published' || action === 'published' || action === 'unpublished') {
      rooms.push(`class:${cleanClassId}`)
    }
  }

  for (const tid of teacherIds || []) {
    const clean = getId(tid)
    if (clean) rooms.push(`user:${clean}`)
  }

  if (!cleanClassId && action === 'config_updated') {
    rooms.push('role:hod', 'role:teacher', 'role:student')
  }

  return emitToRooms(rooms, 'timetable:updated', {
    action,
    classId: cleanClassId || null,
    status: status || null,
    timestamp: new Date().toISOString(),
  })
}

module.exports = {
  authenticateSocketUser,
  closeSocket,
  dedupeStrings,
  emitScopedAnnouncement,
  emitTimetableUpdate,
  emitToRole,
  emitToRooms,
  emitToScopedCommunity,
  emitToUser,
  emitToUsers,
  extractTokenFromHandshake,
  getAllowedOrigins,
  getIO,
  initSocket,
  resolveSocketRooms,
  shouldSocketReceiveAnnouncement,
}
