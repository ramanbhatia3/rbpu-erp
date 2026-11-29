const mongoose = require('mongoose')
const { getCurrentAcademicYear } = require('../utils/academicYear')

const monthlyTargetSchema = new mongoose.Schema(
  {
    month: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    workingDays: { type: Number, required: true, min: 0 },
    targetLectures: { type: Number, required: true, min: 0 },
  },
  { _id: false },
)

const completionLogSchema = new mongoose.Schema(
  {
    date: { type: Date, required: true },
    lecturesCount: { type: Number, required: true, min: 1, max: 12 },
    unitTitle: { type: String, trim: true, maxlength: 200, default: '' },
    topicCovered: { type: String, required: true, trim: true, maxlength: 300 },
    markedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true },
)

const subjectLecturePlanSchema = new mongoose.Schema(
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
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      required: true,
    },
    syllabus: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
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
    semesterStartDate: { type: String, required: true, trim: true },
    semesterEndDate: { type: String, required: true, trim: true },
    availableTeachingDays: { type: Number, required: true, min: 1 },
    availableTeachingWeeks: { type: Number, required: true, min: 0.1 },
    requiredHours: { type: Number, required: true, min: 0 },
    lectureDurationMinutes: { type: Number, required: true, min: 15 },
    minimumLectures: { type: Number, required: true, min: 1 },
    weeklyTarget: { type: Number, required: true, min: 1 },
    monthlyTargets: { type: [monthlyTargetSchema], default: [] },
    completedLectures: { type: Number, default: 0, min: 0 },
    completionLogs: { type: [completionLogSchema], default: [] },
  },
  { timestamps: true },
)

subjectLecturePlanSchema.index(
  { class: 1, subject: 1, academicYear: 1 },
  { unique: true },
)

module.exports = mongoose.model('SubjectLecturePlan', subjectLecturePlanSchema)
