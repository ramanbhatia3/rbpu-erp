const mongoose = require('mongoose')
const { getCurrentAcademicYear } = require('../utils/academicYear')

const timetableEntrySchema = new mongoose.Schema(
  {
    entryType: {
      type: String,
      enum: ['lecture', 'lab', 'library'],
      default: 'lecture',
    },
    label: {
      type: String,
      trim: true,
      default: '',
    },
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Class',
      required: true,
    },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      default: null,
    },
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    roomId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      default: null,
    },
    academicSession: {
      type: String,
      trim: true,
      default: () => getCurrentAcademicYear(),
    },
    day: {
      type: String,
      required: true,
      trim: true,
    },
    period: {
      type: Number,
      required: true,
      min: 1,
    },
    startTime: {
      type: String,
      required: true,
    },
    endTime: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['draft', 'published', 'archived'],
      default: 'draft',
    },
    requiresRevalidation: {
      type: Boolean,
      default: false,
    },
    isLabBlock: {
      type: Boolean,
      default: false,
    },
    blockId: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true },
)

timetableEntrySchema.index({ classId: 1, day: 1, period: 1 })
timetableEntrySchema.index({ teacherId: 1, day: 1, period: 1 })
timetableEntrySchema.index({ roomId: 1, day: 1, period: 1 })

module.exports = mongoose.model('Timetable', timetableEntrySchema)
