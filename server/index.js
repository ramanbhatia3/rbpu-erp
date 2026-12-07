const path = require('path')
require('dotenv').config({ path: path.resolve(__dirname, '.env') })

const http = require('http')
const express = require('express')
const cors = require('cors')
const { getAllowedOrigins, initSocket } = require('./socket')
const healthRoutes = require('./routes/healthRoutes')
const authRoutes = require('./routes/authRoutes')
const departmentRoutes = require('./routes/departmentRoutes')
const classRoutes = require('./routes/classRoutes')
const subjectRoutes = require('./routes/subjectRoutes')
const userRoutes = require('./routes/userRoutes')
const settingsRoutes = require('./routes/settingsRoutes')
const attendanceRoutes = require('./routes/attendanceRoutes')
const marksRoutes = require('./routes/marksRoutes')
const announcementRoutes = require('./routes/announcementRoutes')
const eventRoutes = require('./routes/eventRoutes')
const timetableRoutes = require('./routes/timetableRoutes')
const facultyRoutes = require('./routes/facultyRoutes')
const syllabusRoutes = require('./routes/syllabusRoutes')
const notificationRoutes = require('./routes/notificationRoutes')
const reportRoutes = require('./routes/reportRoutes')
const dashboardRoutes = require('./routes/dashboardRoutes')
const connectDB = require('./config/db')
const User = require('./models/User')
const Class = require('./models/Class')
const Room = require('./models/Room')
const TimetableConfiguration = require('./models/TimetableConfiguration')
const { synchronizeAllStudentPlacements } = require('./utils/studentPlacement')
const { getCurrentAcademicYear } = require('./utils/academicYear')
const Settings = require('./models/Settings')

const app = express()
const httpServer = http.createServer(app)
const port = process.env.PORT || 5000

app.use(cors({ origin: getAllowedOrigins(), credentials: true }))
app.use(express.json())
app.use('/api/health', healthRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/departments', departmentRoutes)
app.use('/api/classes', classRoutes)
app.use('/api/subjects', subjectRoutes)
app.use('/api/users', userRoutes)
app.use('/api/settings', settingsRoutes)
app.use('/api/attendance', attendanceRoutes)
app.use('/api/marks', marksRoutes)
app.use('/api/announcements', announcementRoutes)
app.use('/api/events', eventRoutes)
app.use('/api/faculty', facultyRoutes)
app.use('/api/timetable', timetableRoutes)
app.use('/api/syllabus', syllabusRoutes)
app.use('/api/notifications', notificationRoutes)
app.use('/api/reports', reportRoutes)
app.use('/api/dashboard', dashboardRoutes)

app.use((error, req, res, next) => {
  console.error(`Request failed: ${req.method} ${req.path}`, error)
  if (res.headersSent) {
    return next(error)
  }
  res.status(500).json({ message: 'An unexpected server error occurred.' })
})

async function startServer() {
  try {
    await connectDB()
    const startingYearBackfill = await User.updateMany(
      {
        role: 'student',
        $or: [
          { startingYear: { $exists: false } },
          { startingYear: null },
        ],
      },
      { $set: { startingYear: 2023 } },
    )
    if (startingYearBackfill.modifiedCount > 0) {
      console.log(
        `Set the starting year to 2023 for ${startingYearBackfill.modifiedCount} existing students`,
      )
    }
    const currentAcademicYear = getCurrentAcademicYear()
    const academicYearMigration = await Class.updateMany(
      { academicYear: { $ne: currentAcademicYear } },
      { $set: { academicYear: currentAcademicYear } },
    )
    if (academicYearMigration.modifiedCount > 0) {
      console.log(
        `Updated ${academicYearMigration.modifiedCount} classes to academic year ${currentAcademicYear}`,
      )
    }
    await Settings.updateOne(
      { key: 'university' },
      { $set: { currentAcademicYear } },
    )
    const ttConfig = await TimetableConfiguration.findOneAndUpdate(
      { key: 'university' },
      { $setOnInsert: { key: 'university' } },
      { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true },
    )
    if (!ttConfig.roomsCapacityMigrated) {
      const roomUpdate = await Room.updateMany({}, { $set: { capacity: 80 } })
      ttConfig.roomsCapacityMigrated = true
      await ttConfig.save()
      if (roomUpdate.modifiedCount > 0) {
        console.log(`Updated capacity to 80 for ${roomUpdate.modifiedCount} room(s)`)
      }
    }
    initSocket(httpServer)
    httpServer.listen(port, () => {
      console.log(`RBPU Hub server listening on port ${port}`)
    })
    synchronizeAllStudentPlacements().catch((error) => {
      console.error('Unable to synchronize student class placements:', error.message)
    })
    const placementSyncInterval = setInterval(() => {
      synchronizeAllStudentPlacements().catch((error) => {
        console.error('Unable to synchronize student class placements:', error.message)
      })
    }, 24 * 60 * 60 * 1000)
    placementSyncInterval.unref()
  } catch (error) {
    console.error('Unable to start the server:', error.message)
    process.exit(1)
  }
}

startServer()
