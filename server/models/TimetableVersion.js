const mongoose = require('mongoose')
const { getCurrentAcademicYear } = require('../utils/academicYear')

const snapshotEntrySchema = new mongoose.Schema(
  {
    day: { type: String, required: true, trim: true },
    period: { type: Number, required: true, min: 1 },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    entryType: { type: String, enum: ['lecture', 'lab', 'library'], default: 'lecture' },
    label: { type: String, trim: true, default: '' },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
    subjectName: { type: String, trim: true, default: '' },
    subjectCode: { type: String, trim: true, default: '' },
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    teacherName: { type: String, trim: true, default: '' },
    roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', default: null },
    roomName: { type: String, trim: true, default: '' },
    roomType: { type: String, trim: true, default: '' },
    isLabBlock: { type: Boolean, default: false },
    blockId: { type: String, trim: true, default: '' },
  },
  { _id: false },
)

const timetableVersionSchema = new mongoose.Schema(
  {
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Class',
      required: true,
    },
    academicSession: {
      type: String,
      trim: true,
      default: () => getCurrentAcademicYear(),
    },
    versionNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    action: {
      type: String,
      enum: ['generated', 'manual_edit', 'published', 'unpublished', 'restored', 'pre_overwrite'],
      required: true,
    },
    status: {
      type: String,
      enum: ['draft', 'published', 'archived', 'requires_revalidation'],
      default: 'draft',
    },
    note: {
      type: String,
      trim: true,
      maxlength: 250,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    entries: {
      type: [snapshotEntrySchema],
      default: [],
    },
  },
  { timestamps: true },
)

timetableVersionSchema.index({ classId: 1, versionNumber: -1 })

module.exports = mongoose.model('TimetableVersion', timetableVersionSchema)
