const mongoose = require('mongoose')

const timetableConfigurationSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'university',
      unique: true,
      immutable: true,
    },
    startTime: {
      type: String,
      default: '09:00',
    },
    endTime: {
      type: String,
      default: '16:30',
    },
    lectureDuration: {
      type: Number,
      default: 50,
      min: 15,
      max: 180,
    },
    slotGapMinutes: {
      type: Number,
      default: 1,
      min: 0,
      max: 10,
    },
    workingDays: {
      type: [String],
      default: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    },
    breaks: {
      type: [
        {
          name: String,
          startTime: String,
          endTime: String,
        },
      ],
      default: [{ name: 'Break', startTime: '12:21', endTime: '13:10' }],
    },
    lunch: {
      startTime: { type: String, default: '' },
      endTime: { type: String, default: '' },
    },
    numberOfPeriods: {
      type: Number,
      default: 8,
      min: 1,
      max: 12,
    },
    minDailyPeriodsPerClass: {
      type: Number,
      default: 4,
      min: 1,
      max: 12,
    },
    maxDailyPeriodsPerClass: {
      type: Number,
      default: 9,
      min: 1,
      max: 12,
    },
    maxDailyPeriodsPerTeacher: {
      type: Number,
      default: 6,
      min: 1,
      max: 12,
    },
    autoFillLibraryGaps: {
      type: Boolean,
      default: true,
    },
    configVersion: {
      type: Number,
      default: 0,
    },
    roomsCapacityMigrated: {
      type: Boolean,
      default: false,
    },
    customRules: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
  },
  { timestamps: true },
)

module.exports = mongoose.model('TimetableConfiguration', timetableConfigurationSchema)
