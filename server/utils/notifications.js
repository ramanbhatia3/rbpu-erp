const Notification = require('../models/Notification')
const User = require('../models/User')
const { emitToUser } = require('../socket')

function dedupeObjectIds(ids) {
  const seen = new Set()
  const result = []
  for (const raw of ids || []) {
    const str = String(raw?._id || raw || '').trim()
    if (!str || seen.has(str)) continue
    seen.add(str)
    result.push(str)
  }
  return result
}

async function createNotificationsForUsers({
  recipientIds,
  title,
  message,
  category = 'system',
  linkPath = '',
  metadata = {},
}) {
  const uniqueIds = dedupeObjectIds(recipientIds)
  if (uniqueIds.length === 0) return []

  const docs = uniqueIds.map((recipient) => ({
    recipient,
    title: String(title || '').slice(0, 160),
    message: String(message || '').slice(0, 600),
    category,
    linkPath: String(linkPath || '').slice(0, 200),
    metadata,
  }))

  try {
    const inserted = await Notification.insertMany(docs, { ordered: false })
    for (const item of inserted) {
      const payload = item.toObject ? item.toObject() : item
      emitToUser(item.recipient, 'notification:new', { notification: payload })
    }
    return inserted
  } catch (error) {
    console.error('Failed to persist user notifications:', error.message)
    return []
  }
}

async function getActiveSuperadminIds() {
  const admins = await User.find({ role: 'superadmin', isActive: true }).distinct('_id')
  return admins.map((id) => String(id))
}

async function getActiveStudentIdsForClass(classId) {
  if (!classId) return []
  const students = await User.find({
    class: classId,
    role: 'student',
    isActive: true,
  }).distinct('_id')
  return students.map((id) => String(id))
}

module.exports = {
  createNotificationsForUsers,
  dedupeObjectIds,
  getActiveStudentIdsForClass,
  getActiveSuperadminIds,
}
