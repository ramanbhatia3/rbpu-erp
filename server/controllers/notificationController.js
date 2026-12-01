const mongoose = require('mongoose')
const Notification = require('../models/Notification')
const { emitToUser } = require('../socket')

async function listMyNotifications(req, res, next) {
  try {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 25)))
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ recipient: req.user._id })
        .sort({ createdAt: -1 })
        .limit(limit),
      Notification.countDocuments({ recipient: req.user._id, isRead: false }),
    ])

    return res.json({ notifications, unreadCount })
  } catch (error) {
    return next(error)
  }
}

async function markNotificationRead(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Notification ID is invalid.' })
    }

    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user._id },
      { $set: { isRead: true } },
      { returnDocument: 'after' },
    )

    if (!notification) {
      return res.status(404).json({ message: 'Notification not found.' })
    }

    emitToUser(req.user._id, 'notification:read', {
      notificationId: String(notification._id),
    })

    return res.json({ notification })
  } catch (error) {
    return next(error)
  }
}

async function markAllNotificationsRead(req, res, next) {
  try {
    const result = await Notification.updateMany(
      { recipient: req.user._id, isRead: false },
      { $set: { isRead: true } },
    )

    emitToUser(req.user._id, 'notification:read-all', {})

    return res.json({
      message: 'All notifications marked as read.',
      modifiedCount: result.modifiedCount || 0,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
}
