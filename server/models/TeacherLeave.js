const mongoose = require('mongoose')

const teacherLeaveSchema = new mongoose.Schema(
  {
    teacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    startDate: {
      type: String,
      required: true,
      trim: true,
    },
    endDate: {
      type: String,
      required: true,
      trim: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },
    substituteTeacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    adminNote: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    affectedSlotsCount: {
      type: Number,
      min: 0,
      default: 0,
    },
  },
  { timestamps: true },
)

teacherLeaveSchema.index({ teacher: 1, startDate: 1, endDate: 1 })
teacherLeaveSchema.index({ status: 1, startDate: 1 })

module.exports = mongoose.model('TeacherLeave', teacherLeaveSchema)
