const zlib = require('zlib')
const { normalizeWorkingDays } = require('./timetableScheduler')

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]

function toIsoDateKey(date) {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseIsoDate(value) {
  if (!value) return null
  if (value instanceof Date) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()))
  }
  const str = String(value).slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null
  return new Date(`${str}T00:00:00.000Z`)
}

// Derive semester start/end dates from Settings or the university's existing odd/even cycle.
function getSemesterDateWindow(semester, academicYear, settings = {}) {
  const isOdd = Number(semester) % 2 === 1
  const configuredStart = isOdd ? settings?.oddSemesterStart : settings?.evenSemesterStart
  const configuredEnd = isOdd ? settings?.oddSemesterEnd : settings?.evenSemesterEnd

  if (configuredStart && configuredEnd && configuredEnd > configuredStart) {
    return {
      semesterStartDate: configuredStart,
      semesterEndDate: configuredEnd,
    }
  }

  const startYearMatch = String(academicYear || '').match(/^(\d{4})/)
  const startYear = startYearMatch ? Number(startYearMatch[1]) : new Date().getFullYear()

  if (isOdd) {
    return {
      semesterStartDate: `${startYear}-08-01`,
      semesterEndDate: `${startYear + 1}-01-10`,
    }
  }

  return {
    semesterStartDate: `${startYear + 1}-01-11`,
    semesterEndDate: `${startYear + 1}-07-31`,
  }
}

// Expand Event holiday/exam spans into a Set of YYYY-MM-DD strings.
function buildNonTeachingDateSet(events = []) {
  const blockedDates = new Set()

  for (const event of events) {
    const start = parseIsoDate(event.date)
    if (!start) continue
    const end = parseIsoDate(event.endDate) || start

    const cursor = new Date(start)
    let guard = 0
    while (cursor <= end && guard < 366) {
      blockedDates.add(toIsoDateKey(cursor))
      cursor.setUTCDate(cursor.getUTCDate() + 1)
      guard += 1
    }
  }

  return blockedDates
}

/**
 * Calculate available teaching days/weeks, monthly distribution, and lecture targets
 * from semester dates, working days, holidays/exam days, syllabus hours, and lecture duration.
 */
function calculateSemesterLecturePlan({
  semesterStartDate,
  semesterEndDate,
  workingDays,
  nonTeachingEvents = [],
  requiredHours = 0,
  minimumLecturesOverride = 0,
  lectureDurationMinutes = 50,
  today = new Date(),
}) {
  const start = parseIsoDate(semesterStartDate)
  const end = parseIsoDate(semesterEndDate)
  if (!start || !end || end < start) {
    throw new Error('Semester end date must be on or after the start date.')
  }

  const activeDays = new Set(normalizeWorkingDays(workingDays))
  const blockedDates = buildNonTeachingDateSet(nonTeachingEvents)
  const todayUtc = parseIsoDate(toIsoDateKey(today))

  const monthBuckets = new Map()
  let availableTeachingDays = 0
  let elapsedTeachingDays = 0

  const cursor = new Date(start)
  let guard = 0
  while (cursor <= end && guard < 400) {
    const dateKey = toIsoDateKey(cursor)
    const dayName = WEEKDAY_NAMES[cursor.getUTCDay()]

    if (activeDays.has(dayName) && !blockedDates.has(dateKey)) {
      availableTeachingDays += 1
      if (todayUtc && cursor <= todayUtc) {
        elapsedTeachingDays += 1
      }

      const monthKey = dateKey.slice(0, 7)
      if (!monthBuckets.has(monthKey)) {
        const label = cursor.toLocaleDateString('en-US', {
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
        monthBuckets.set(monthKey, { month: monthKey, label, workingDays: 0 })
      }
      monthBuckets.get(monthKey).workingDays += 1
    }

    cursor.setUTCDate(cursor.getUTCDate() + 1)
    guard += 1
  }

  if (availableTeachingDays === 0) {
    throw new Error('No available teaching days remain in this semester window after excluding holidays and non-working days.')
  }

  const daysPerWeek = Math.max(1, activeDays.size)
  const availableTeachingWeeks = Number((availableTeachingDays / daysPerWeek).toFixed(2))
  const duration = Math.max(15, Number(lectureDurationMinutes || 50))
  const overrideLectures = Math.max(0, Math.round(Number(minimumLecturesOverride || 0)))
  let hours = Math.max(0, Number(requiredHours || 0))
  const minimumLectures = overrideLectures > 0
    ? overrideLectures
    : hours > 0
      ? Math.ceil((hours * 60) / duration)
      : 0
  if (hours === 0 && minimumLectures > 0) {
    hours = Number(((minimumLectures * duration) / 60).toFixed(1))
  }
  const weeklyTarget = minimumLectures > 0
    ? Math.max(1, Math.ceil(minimumLectures / availableTeachingWeeks))
    : 0

  // Distribute minimum required lectures across months proportionally to teaching days.
  const monthlyTargets = []
  const buckets = [...monthBuckets.values()]
  let allocated = 0

  for (let i = 0; i < buckets.length; i += 1) {
    const bucket = buckets[i]
    let targetLectures = 0
    if (minimumLectures > 0) {
      if (i === buckets.length - 1) {
        targetLectures = Math.max(0, minimumLectures - allocated)
      } else {
        targetLectures = Math.round((minimumLectures * bucket.workingDays) / availableTeachingDays)
        targetLectures = Math.min(targetLectures, minimumLectures - allocated)
      }
    }
    allocated += targetLectures
    monthlyTargets.push({
      month: bucket.month,
      label: bucket.label,
      workingDays: bucket.workingDays,
      targetLectures,
    })
  }

  const expectedCompletedByToday = availableTeachingDays > 0
    ? Math.floor((minimumLectures * elapsedTeachingDays) / availableTeachingDays)
    : 0

  return {
    semesterStartDate: toIsoDateKey(start),
    semesterEndDate: toIsoDateKey(end),
    availableTeachingDays,
    availableTeachingWeeks,
    elapsedTeachingDays,
    requiredHours: hours,
    lectureDurationMinutes: duration,
    minimumLectures,
    weeklyTarget,
    monthlyTargets,
    expectedCompletedByToday,
  }
}

function decodePdfLiteralString(raw) {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
}

// Extract text from uncompressed or FlateDecode-compressed PDF streams using Node built-in zlib.
function extractTextFromPdfBuffer(buffer) {
  const rawLatin = buffer.toString('latin1')
  const collectedChunks = []

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  let match
  while ((match = streamRegex.exec(rawLatin)) !== null) {
    let streamText = match[1]
    const streamBytes = Buffer.from(streamText, 'latin1')
    try {
      const inflated = zlib.inflateSync(streamBytes)
      streamText = inflated.toString('latin1')
    } catch {
      // Not FlateDecode-compressed or already plain PDF operators.
    }

    const tjRegex = /\(([^()]*)\)\s*Tj/g
    let tjMatch
    while ((tjMatch = tjRegex.exec(streamText)) !== null) {
      collectedChunks.push(decodePdfLiteralString(tjMatch[1]))
    }

    const tjArrayRegex = /\[([^\]]*)\]\s*TJ/g
    let arrMatch
    while ((arrMatch = tjArrayRegex.exec(streamText)) !== null) {
      const inner = arrMatch[1]
      const strRegex = /\(([^()]*)\)/g
      let strMatch
      const parts = []
      while ((strMatch = strRegex.exec(inner)) !== null) {
        parts.push(decodePdfLiteralString(strMatch[1]))
      }
      if (parts.length > 0) collectedChunks.push(parts.join(''))
    }
  }

  // Fallback: collect readable parenthesized PDF strings directly if stream operators varied.
  if (collectedChunks.length === 0) {
    const plainMatches = rawLatin.match(/\(([A-Za-z0-9 ,.:;\-_/+&]{4,})\)/g) || []
    for (const token of plainMatches) {
      collectedChunks.push(decodePdfLiteralString(token.slice(1, -1)))
    }
  }

  return collectedChunks
    .join('\n')
    .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

function extractTextFromUploadedDocument(buffer, originalName) {
  const lower = String(originalName || '').toLowerCase()
  if (lower.endsWith('.pdf')) {
    return {
      fileType: 'pdf',
      text: extractTextFromPdfBuffer(buffer),
    }
  }

  const ext = lower.endsWith('.md')
    ? 'md'
    : lower.endsWith('.csv')
      ? 'csv'
      : 'txt'

  return {
    fileType: ext,
    text: buffer.toString('utf8').replace(/^\uFEFF/, '').trim(),
  }
}

// Parse structured subject entries (code, name, hours, units, lab flags) from syllabus text.
function parseSyllabusTextHeuristically(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    return { subjects: [], warnings: ['No readable text was extracted from the uploaded file.'] }
  }

  const subjects = []
  let currentSubject = null
  let currentUnit = null

  // Match lines like "BTCS501 - Database Management Systems (45 Hours)" or "Subject: DBMS [CS301] 40 hrs"
  const subjectHeaderRegex = /^(?:subject\s*[:\-]\s*)?([A-Z]{2,6}[- ]?\d{2,4}[A-Z0-9-]*)\s*[:\-–|]\s*(.+)$/i
  const explicitSubjectRegex = /^subject\s*[:\-]\s*(.+)$/i
  const unitRegex = /^(?:unit|module)\s*[-:]?\s*([0-9IVX]+)\s*[:\-–.]?\s*(.*)$/i
  const hoursRegex = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/i
  const ltpRegex = /\bL\s*[-:]?\s*(\d+)\s*[,\s/-]*T\s*[-:]?\s*(\d+)\s*[,\s/-]*P\s*[-:]?\s*(\d+)/i

  function flushUnit() {
    if (currentSubject && currentUnit) {
      currentSubject.units.push(currentUnit)
      currentUnit = null
    }
  }

  function flushSubject() {
    flushUnit()
    if (currentSubject) {
      if (!currentSubject.requiredHours && currentSubject.units.length > 0) {
        const sumUnitHours = currentSubject.units.reduce((sum, u) => sum + Number(u.hours || 0), 0)
        if (sumUnitHours > 0) currentSubject.requiredHours = sumUnitHours
      }
      currentSubject.needsManualReview = !currentSubject.requiredHours
      subjects.push(currentSubject)
      currentSubject = null
    }
  }

  for (const line of lines) {
    const codeMatch = line.match(subjectHeaderRegex)
    const explicitMatch = !codeMatch ? line.match(explicitSubjectRegex) : null

    if (codeMatch || explicitMatch) {
      flushSubject()
      const code = codeMatch ? codeMatch[1].replace(/\s+/g, '').toUpperCase() : ''
      let rawName = codeMatch ? codeMatch[2] : explicitMatch[1]
      const hoursMatch = rawName.match(hoursRegex)
      const requiredHours = hoursMatch ? Number(hoursMatch[1]) : 0
      rawName = rawName.replace(/\(\s*\d+(?:\.\d+)?\s*(?:hours?|hrs?)\s*\)/i, '').trim()

      const isLab = /\b(lab|laboratory|practical|workshop)\b/i.test(`${code} ${rawName}`)
      currentSubject = {
        name: rawName || code || 'Untitled Subject',
        code,
        type: isLab ? 'Lab' : 'Theory',
        requiredHours,
        requiresConsecutivePeriods: isLab,
        consecutivePeriodCount: isLab ? 2 : 1,
        units: [],
        needsManualReview: !requiredHours,
      }
      continue
    }

    const unitMatch = line.match(unitRegex)
    if (unitMatch) {
      if (!currentSubject) {
        currentSubject = {
          name: 'Subject 1',
          code: '',
          type: 'Theory',
          requiredHours: 0,
          requiresConsecutivePeriods: false,
          consecutivePeriodCount: 1,
          units: [],
          needsManualReview: true,
        }
      }
      flushUnit()
      const unitTitle = `Unit ${unitMatch[1]}${unitMatch[2] ? `: ${unitMatch[2]}` : ''}`
      const unitHoursMatch = line.match(hoursRegex)
      currentUnit = {
        title: unitTitle.replace(/\(\s*\d+(?:\.\d+)?\s*(?:hours?|hrs?)\s*\)/i, '').trim(),
        topics: [],
        hours: unitHoursMatch ? Number(unitHoursMatch[1]) : 0,
      }
      continue
    }

    if (currentSubject) {
      const ltpMatch = line.match(ltpRegex)
      if (ltpMatch && !currentSubject.requiredHours) {
        const weeklyHrs = Number(ltpMatch[1]) + Number(ltpMatch[2]) + Number(ltpMatch[3])
        if (weeklyHrs > 0) {
          // Approximate 14 teaching weeks if only L-T-P is given, flagged for admin confirmation.
          currentSubject.requiredHours = weeklyHrs * 14
          currentSubject.needsManualReview = true
        }
        if (Number(ltpMatch[3]) > 0 && Number(ltpMatch[1]) === 0) {
          currentSubject.type = 'Lab'
          currentSubject.requiresConsecutivePeriods = true
          currentSubject.consecutivePeriodCount = 2
        }
        continue
      }

      const lineHoursMatch = line.match(/(?:total\s+)?(?:teaching\s+)?hours?\s*[:\-]\s*(\d+(?:\.\d+)?)/i)
      if (lineHoursMatch) {
        currentSubject.requiredHours = Number(lineHoursMatch[1])
        currentSubject.needsManualReview = false
        continue
      }

      if (currentUnit) {
        const topics = line
          .split(/[,;]/)
          .map((t) => t.replace(/^[-*•]\s*/, '').trim())
          .filter(Boolean)
        currentUnit.topics.push(...topics)
      }
    }
  }

  flushSubject()

  const warnings = []
  if (subjects.length === 0) {
    warnings.push('No structured subject headers were detected. Review or add subjects and teaching hours manually below.')
  } else if (subjects.some((s) => !s.requiredHours)) {
    warnings.push('Some subjects did not specify required teaching hours. Please enter missing hours before approving.')
  }

  return { subjects, warnings }
}

// Optional AI-assisted extraction using Gemini/OpenAI if an API key is configured, falling back safely.
async function extractSyllabusWithOptionalAI(text) {
  const geminiKey = process.env.GEMINI_API_KEY
  if (!geminiKey) {
    return { usedAI: false, ...parseSyllabusTextHeuristically(text) }
  }

  try {
    const prompt = [
      'Extract syllabus subjects from the university syllabus text below.',
      'Return ONLY valid JSON with shape: { "subjects": [{ "name": string, "code": string, "type": "Theory"|"Lab"|"Practical"|"Tutorial", "requiredHours": number|0, "units": [{ "title": string, "topics": string[], "hours": number }] }] }.',
      'Do NOT invent missing requiredHours; use 0 if unspecified.',
      '',
      text.slice(0, 12000),
    ].join('\n')

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      },
    )

    if (!response.ok) {
      return { usedAI: false, ...parseSyllabusTextHeuristically(text) }
    }

    const data = await response.json()
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text
    const parsed = JSON.parse(rawJson || '{}')
    if (!Array.isArray(parsed.subjects) || parsed.subjects.length === 0) {
      return { usedAI: false, ...parseSyllabusTextHeuristically(text) }
    }

    const subjects = parsed.subjects.map((item) => {
      const hours = Number(item.requiredHours || 0)
      const isLab = item.type === 'Lab' || item.type === 'Practical'
      return {
        name: String(item.name || 'Untitled Subject').trim(),
        code: String(item.code || '').trim().toUpperCase(),
        type: item.type || 'Theory',
        requiredHours: hours > 0 ? hours : 0,
        requiresConsecutivePeriods: isLab,
        consecutivePeriodCount: isLab ? 2 : 1,
        units: Array.isArray(item.units) ? item.units : [],
        needsManualReview: !(hours > 0),
      }
    })

    const warnings = subjects.some((s) => !s.requiredHours)
      ? ['AI extraction completed. Enter missing teaching hours for highlighted subjects before approving.']
      : []

    return { usedAI: true, subjects, warnings }
  } catch {
    return { usedAI: false, ...parseSyllabusTextHeuristically(text) }
  }
}

module.exports = {
  calculateSemesterLecturePlan,
  extractSyllabusWithOptionalAI,
  extractTextFromPdfBuffer,
  extractTextFromUploadedDocument,
  getSemesterDateWindow,
  parseSyllabusTextHeuristically,
}
