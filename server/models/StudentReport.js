const mongoose = require('mongoose')

const REPORT_CATEGORIES = [
  'academic',
  'attendance',
  'classroom_facility',
  'timetable',
  'faculty_teaching',
  'hostel_transport',
  'fee_accounts',
  'harassment_discipline',
  'other',
]

const REPORT_PRIORITIES = ['low', 'medium', 'high', 'urgent']
const REPORT_STATUSES = ['raised', 'fixed', 'cancelled']
const REPORT_LEVELS = ['advisor', 'hod', 'admin']

const reportTimelineSchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ['raised', 'auto_routed', 'promoted', 'fixed', 'cancelled'],
      required: true,
    },
    level: {
      type: String,
      enum: REPORT_LEVELS,
      required: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    actorName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: 'System',
    },
    actorRole: {
      type: String,
      trim: true,
      maxlength: 40,
      default: 'system',
    },
    note: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
)

const studentReportSchema = new mongoose.Schema(
  {
    reportCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 40,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
      index: true,
    },
    class: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Class',
      default: null,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 160,
    },
    category: {
      type: String,
      enum: REPORT_CATEGORIES,
      required: true,
    },
    priority: {
      type: String,
      enum: REPORT_PRIORITIES,
      default: 'medium',
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 2000,
    },
    status: {
      type: String,
      enum: REPORT_STATUSES,
      default: 'raised',
      index: true,
    },
    currentLevel: {
      type: String,
      enum: REPORT_LEVELS,
      default: 'advisor',
      index: true,
    },
    reachedLevels: {
      type: [String],
      enum: REPORT_LEVELS,
      default: ['advisor'],
    },
    advisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    hod: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolutionNote: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolvedByRole: {
      type: String,
      enum: ['', 'teacher', 'hod', 'superadmin'],
      default: '',
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    cancelledReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    cancelledByRole: {
      type: String,
      enum: ['', 'student', 'teacher', 'hod', 'superadmin'],
      default: '',
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    timeline: {
      type: [reportTimelineSchema],
      default: [],
    },
  },
  { timestamps: true },
)

studentReportSchema.index({ student: 1, createdAt: -1 })
studentReportSchema.index({ department: 1, currentLevel: 1, status: 1, createdAt: -1 })
studentReportSchema.index({ advisor: 1, currentLevel: 1, status: 1, createdAt: -1 })
studentReportSchema.index({ currentLevel: 1, status: 1, createdAt: -1 })

module.exports = mongoose.model('StudentReport', studentReportSchema)
module.exports.REPORT_CATEGORIES = REPORT_CATEGORIES
module.exports.REPORT_PRIORITIES = REPORT_PRIORITIES
module.exports.REPORT_STATUSES = REPORT_STATUSES
module.exports.REPORT_LEVELS = REPORT_LEVELS
