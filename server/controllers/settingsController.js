const Settings = require('../models/Settings')
const { getMarksSettings } = require('../utils/calculations')
const { getCurrentAcademicYear } = require('../utils/academicYear')

// Return the university settings, creating the default record on first access.
async function getSettings(req, res, next) {
  try {
    const settings = await getMarksSettings()
    const currentAcademicYear = getCurrentAcademicYear()
    if (settings.currentAcademicYear !== currentAcademicYear) {
      settings.currentAcademicYear = currentAcademicYear
      await settings.save()
    }

    return res.json({ settings })
  } catch (error) {
    return next(error)
  }
}

async function updateSettings(req, res, next) {
  try {
    await getMarksSettings()
    const updates = {
      attendanceThreshold: req.body.attendanceThreshold,
      passingPercentage: req.body.passingPercentage,
      currentAcademicYear: getCurrentAcademicYear(),
    }
    for (const field of ['oddSemesterStart', 'oddSemesterEnd', 'evenSemesterStart', 'evenSemesterEnd']) {
      if (req.body[field] !== undefined) {
        updates[field] = String(req.body[field] || '').trim()
      }
    }
    for (const numField of [
      'minSemesterLectures',
      'defaultTheoryWeeklyLectures',
      'defaultLabWeeklyLectures',
    ]) {
      if (req.body[numField] !== undefined) {
        updates[numField] = Number(req.body[numField])
      }
    }

    const settings = await Settings.findOneAndUpdate(
      { key: 'university' },
      {
        $set: updates,
        $setOnInsert: { key: 'university' },
      },
      {
        returnDocument: 'after',
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    )

    return res.json({
      message: 'Settings saved successfully.',
      settings,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = { getSettings, updateSettings }
