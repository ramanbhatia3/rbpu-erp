const test = require('node:test')
const assert = require('node:assert/strict')
const authRoutes = require('./authRoutes')
const authController = require('../controllers/authController')

const runPatchProfileValidation = async (body) => {
  const patchLayer = authRoutes.stack.find(
    (layer) => layer.route && layer.route.path === '/profile' && layer.route.methods.patch
  )
  assert.ok(patchLayer, 'PATCH /profile route should be registered')

  // Skip protect and authorizeRoles('student') at the start and controller at the end.
  const middlewares = patchLayer.route.stack.slice(2, -1).map((layer) => layer.handle)
  const req = { body: structuredClone(body) }
  let statusCode = 200
  let jsonPayload = null
  let ended = false

  const res = {
    status(code) {
      statusCode = code
      return this
    },
    json(payload) {
      jsonPayload = payload
      ended = true
      return this
    },
  }

  for (const middleware of middlewares) {
    if (ended) break
    await new Promise((resolve, reject) => {
      let settled = false
      const done = (err) => {
        if (settled) return
        settled = true
        if (err) reject(err)
        else resolve()
      }

      try {
        const result = middleware(req, res, done)
        if (ended) {
          done()
        } else if (result && typeof result.then === 'function') {
          result.then(() => {
            if (ended) done()
          }, reject)
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  return { req, statusCode, body: jsonPayload }
}

const attachToObject = (obj) => {
  if (obj && typeof obj === 'object' && !Object.hasOwn(obj, 'toObject')) {
    Object.defineProperty(obj, 'toObject', {
      enumerable: false,
      configurable: true,
      value() {
        return { ...this }
      },
    })
  }
  return obj
}

test('PATCH /profile validation accepts default empty gender and partial profile updates', async () => {
  const result = await runPatchProfileValidation({
    studentProfile: {
      gender: '',
      fatherName: '  Rajesh Sharma  ',
    },
  })

  assert.equal(result.statusCode, 200)
  assert.equal(result.body, null)
  assert.equal(result.req.body.studentProfile.fatherName, 'Rajesh Sharma')
  assert.equal(result.req.body.studentProfile.gender, '')
})

test('PATCH /profile validation treats empty, null, and whitespace-only fields as cleared optional values', async () => {
  const result = await runPatchProfileValidation({
    studentProfile: {
      gender: '   ',
      mobileNumber: '   ',
      dateOfBirth: '',
      currentAddress: '   ',
      permanentAddress: null,
      fatherName: '   ',
      motherName: '',
      guardianName: null,
      guardianPhone: '  ',
      bloodGroup: '   ',
      class10Board: '',
      class10Percentage: '   ',
      class12Board: null,
      class12Percentage: '',
      favoriteSports: '   ',
      hobbies: '',
    },
  })

  assert.equal(result.statusCode, 200)
  assert.equal(result.body, null)
  assert.equal(result.req.body.studentProfile.mobileNumber, '')
  assert.equal(result.req.body.studentProfile.bloodGroup, '')
  assert.equal(result.req.body.studentProfile.class10Percentage, '')
})

test('PATCH /profile validation accepts valid formatted phone numbers, percentages including 0, and past DOB', async () => {
  const result = await runPatchProfileValidation({
    studentProfile: {
      gender: 'female',
      mobileNumber: ' +91 98765 43210 ',
      guardianPhone: '9876543210',
      dateOfBirth: '2004-08-15',
      bloodGroup: 'O+',
      class10Percentage: 0,
      class12Percentage: 92.5,
      fatherName: 'Suresh Verma',
    },
  })

  assert.equal(result.statusCode, 200)
  assert.equal(result.body, null)
  assert.equal(result.req.body.studentProfile.mobileNumber, '+91 98765 43210')
})

test('PATCH /profile validation rejects unknown fields, future DOB, invalid blood group, and bad phone numbers', async () => {
  const unknownFieldResult = await runPatchProfileValidation({
    studentProfile: {
      fatherName: 'Test',
      unexpectedField: 'nope',
    },
  })
  assert.equal(unknownFieldResult.statusCode, 400)
  assert.equal(unknownFieldResult.body?.message, 'Please check the submitted information.')
  assert.ok(
    unknownFieldResult.body?.errors?.some(
      (err) => err.msg === 'Student profile contains an unsupported field.'
    )
  )

  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const invalidValuesResult = await runPatchProfileValidation({
    studentProfile: {
      dateOfBirth: futureDate,
      bloodGroup: 'XYZ',
      mobileNumber: '123',
      guardianPhone: 'abc-not-a-phone',
      class10Percentage: 105,
      class12Percentage: -1,
    },
  })

  assert.equal(invalidValuesResult.statusCode, 400)
  assert.equal(invalidValuesResult.body?.message, 'Please check the submitted information.')
  const errorPaths = new Set((invalidValuesResult.body?.errors || []).map((err) => err.path))
  for (const field of [
    'studentProfile.dateOfBirth',
    'studentProfile.bloodGroup',
    'studentProfile.mobileNumber',
    'studentProfile.guardianPhone',
    'studentProfile.class10Percentage',
    'studentProfile.class12Percentage',
  ]) {
    assert.ok(errorPaths.has(field), `Expected validation error for ${field}`)
  }
})

test('updateStudentProfile saves partial fields and clears empty fields cleanly', async () => {
  let saved = false
  const studentProfile = attachToObject({
    mobileNumber: '9876543210',
    gender: 'male',
    fatherName: 'Existing Father',
    bloodGroup: 'A+',
    class10Percentage: 88,
  })

  const mockUser = {
    _id: '507f1f77bcf86cd799439011',
    name: 'Test Student',
    email: 'student@example.com',
    role: 'student',
    rollNo: '2305581',
    class: null,
    department: null,
    mustChangePassword: false,
    startingYear: 2023,
    studentProfile,
    async save() {
      saved = true
      attachToObject(this.studentProfile)
    },
  }

  let statusCode = 200
  let jsonPayload = null
  let nextError = null

  const req = {
    user: mockUser,
    body: {
      studentProfile: {
        gender: '',
        mobileNumber: '',
        fatherName: 'Updated Father',
        bloodGroup: null,
        class10Percentage: 91.5,
      },
    },
  }

  const res = {
    status(code) {
      statusCode = code
      return this
    },
    json(payload) {
      jsonPayload = payload
      return this
    },
  }

  await authController.updateStudentProfile(req, res, (err) => {
    nextError = err
  })

  assert.equal(nextError, null)
  assert.equal(saved, true)
  assert.equal(statusCode, 200)
  assert.equal(mockUser.studentProfile.gender, '')
  assert.equal(mockUser.studentProfile.mobileNumber, undefined)
  assert.equal(mockUser.studentProfile.bloodGroup, undefined)
  assert.equal(mockUser.studentProfile.fatherName, 'Updated Father')
  assert.equal(mockUser.studentProfile.class10Percentage, 91.5)
  assert.equal(jsonPayload?.user?.studentProfile?.fatherName, 'Updated Father')
  assert.equal(jsonPayload?.user?.studentProfile?.gender, '')
})
