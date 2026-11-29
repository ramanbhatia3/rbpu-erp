const mongoose = require('mongoose')
const { getCurrentAcademicYear } = require('../utils/academicYear')

const syllabusUnitSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    topics: { type: [String], default: [] },
    hours: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
)

const syllabusSubjectSchema = new mongoose.Schema(
  {
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
    },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    code: { type: String, trim: true, uppercase: true, maxlength: 30, default: '' },
    type: {
      type: String,
      enum: ['Theory', 'Lab', 'Practical', 'Tutorial', 'Seminar', 'Elective', 'Project', 'Training', 'Mandatory', 'Other'],
      default: 'Theory',
    },
    requiredHours: { type: Number, min: 0, max: 500, default: 0 },
    minimumLectures: { type: Number, min: 0, max: 1000, default: 0 },
    weeklyTarget: { type: Number, min: 0, max: 30, default: 1 },
    requiresConsecutivePeriods: { type: Boolean, default: false },
    consecutivePeriodCount: { type: Number, min: 1, max: 6, default: 1 },
    units: { type: [syllabusUnitSchema], default: [] },
    needsManualReview: { type: Boolean, default: false },
  },
  { _id: false },
)

const syllabusSchema = new mongoose.Schema(
  {
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    class: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Class',
      required: true,
    },
    semester: {
      type: Number,
      required: true,
      min: 1,
      max: 8,
    },
    academicYear: {
      type: String,
      trim: true,
      default: () => getCurrentAcademicYear(),
    },
    fileName: { type: String, trim: true, default: '' },
    fileType: {
      type: String,
      enum: ['pdf', 'txt', 'md', 'csv', 'manual'],
      default: 'manual',
    },
    extractionMethod: {
      type: String,
      enum: ['ai', 'heuristic', 'manual'],
      default: 'manual',
    },
    extractedText: { type: String, maxlength: 30000, default: '' },
    semesterStartDate: { type: String, required: true, trim: true },
    semesterEndDate: { type: String, required: true, trim: true },
    subjects: { type: [syllabusSubjectSchema], default: [] },
    status: {
      type: String,
      enum: ['draft', 'approved'],
      default: 'approved',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    approvedAt: { type: Date },
  },
  { timestamps: true },
)

syllabusSchema.index({ class: 1, academicYear: 1 })

module.exports = mongoose.model('Syllabus', syllabusSchema)
