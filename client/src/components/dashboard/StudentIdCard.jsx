import { motion } from 'motion/react'
import universityLogo from '../../assets/rbpulogo.webp'
import { getSemesterTerm } from '../../utils/classDisplay'

function getSemesterOrdinal(value) {
  const semester = Number(value)
  const lastTwoDigits = semester % 100
  const suffix =
    lastTwoDigits >= 11 && lastTwoDigits <= 13
      ? 'th'
      : ({ 1: 'st', 2: 'nd', 3: 'rd' }[semester % 10] || 'th')
  return `${semester}${suffix}`
}

function getCurrentClassText(classRecord, user) {
  if (!classRecord && user.academicStatus !== 'alumni') {
    return {
      primary: 'Class not assigned',
      secondary: '',
    }
  }

  const programName =
    classRecord?.name ||
    classRecord?.department?.code ||
    classRecord?.department?.name ||
    user.program ||
    'Class'

  const section = classRecord?.section || user.section || ''
  const sectionLabel = section ? ` · Sec ${section}` : ''

  if (user.academicStatus === 'alumni') {
    return {
      primary: `${programName}${sectionLabel} · Alumni`,
      secondary: 'Semester 8 completed',
    }
  }

  const semester = user.currentSemester || classRecord?.semester
  if (!semester) {
    return {
      primary: `${programName}${sectionLabel}`,
      secondary: classRecord?.department?.name || '',
    }
  }

  const deptCode = classRecord?.department?.code
  const deptNote = deptCode && deptCode !== programName ? ` · Dept: ${deptCode}` : ''

  return {
    primary: `${programName} · ${getSemesterOrdinal(semester)} Semester${sectionLabel}`,
    secondary: `${getSemesterTerm(semester)}${deptNote}`,
  }
}

function formatParentsName(profile) {
  const father = String(profile.fatherName || '').trim()
  const mother = String(profile.motherName || '').trim()
  const guardian = String(profile.guardianName || '').trim()

  const names = []
  if (mother) names.push(mother)
  if (guardian && guardian !== mother && guardian !== father) {
    names.push(guardian)
  } else if (!mother && guardian) {
    names.push(guardian)
  }

  return names.join(' · ')
}

function IdField({ label, value, secondaryValue = '', wide = false, breakAll = false, iconPath }) {
  const hasValue = Boolean(value && String(value).trim())

  return (
    <div
      className={`rounded-xl border border-white/[0.08] bg-white/[0.04] px-3.5 py-2.5 ${
        wide ? 'sm:col-span-2' : ''
      }`}
    >
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
        {iconPath && (
          <svg
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-emerald-400/80"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.8"
            viewBox="0 0 24 24"
          >
            <path d={iconPath} />
          </svg>
        )}
        <span>{label}</span>
      </div>
      <p
        className={`mt-1 text-sm leading-5 ${breakAll ? 'break-all' : 'break-words'} ${
          hasValue ? 'font-semibold text-white' : 'font-normal italic text-slate-400'
        }`}
      >
        {hasValue ? value : 'Not provided'}
      </p>
      {secondaryValue && (
        <p className="mt-0.5 break-words text-xs text-slate-400">{secondaryValue}</p>
      )}
    </div>
  )
}

function StudentIdCard({ user, classRecord, classError }) {
  const profile = user.studentProfile || {}
  const fullName = user.name || 'Student'
  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const classDisplay = classError
    ? { primary: 'Class details unavailable', secondary: classError }
    : getCurrentClassText(classRecord, user)

  const parentsName = formatParentsName(profile)
  const currentAddr = String(profile.currentAddress || '').trim()
  const permanentAddr = String(profile.permanentAddress || '').trim()
  const primaryAddress = currentAddr || permanentAddr
  const secondaryAddress =
    currentAddr && permanentAddr && currentAddr !== permanentAddr
      ? `Permanent: ${permanentAddr}`
      : ''

  const mobileSecondary = profile.guardianPhone
    ? `Parent / Guardian: ${profile.guardianPhone}`
    : ''

  const statusText = user.academicStatus === 'alumni' ? 'Alumni' : 'Active Student'

  return (
    <motion.section
      aria-label="Student ID Card"
      className="relative overflow-hidden rounded-[1.5rem] border border-slate-800/80 bg-gradient-to-br from-[#171b22] via-[#181e28] to-[#12161c] text-white shadow-[0_22px_50px_rgba(15,23,42,0.22)] dark:border-[#262a35]"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
    >
      {/* Top accent strip */}
      <div
        aria-hidden="true"
        className="h-1.5 w-full bg-gradient-to-r from-lime-300 via-emerald-400 to-sky-400"
      />

      {/* Decorative watermark rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full border-[38px] border-white/[0.03]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-20 h-64 w-64 rounded-full border-[32px] border-emerald-400/[0.03]"
      />

      {/* ID Card Top Header */}
      <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5 sm:px-7">
        <div className="flex items-center gap-3">
          <img
            alt="Rayat Bahra Professional University"
            className="h-7 w-auto object-contain sm:h-8"
            src={universityLogo}
          />
          <span className="hidden h-5 w-px bg-white/15 sm:inline-block" />
          <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-lime-300/90 sm:text-xs">
            Student ID Card
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {profile.bloodGroup && (
            <span className="rounded-full border border-rose-400/30 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-200">
              {profile.bloodGroup}
            </span>
          )}
          {user.startingYear && (
            <span className="rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-slate-300">
              Batch {user.startingYear}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {statusText}
          </span>
        </div>
      </div>

      {/* Main ID Body */}
      <div className="relative flex flex-col gap-6 p-5 sm:p-7 lg:flex-row lg:items-stretch lg:gap-8">
        {/* Left Identity Panel */}
        <div className="flex flex-col justify-between gap-5 border-b border-dashed border-white/15 pb-5 lg:w-[21rem] lg:shrink-0 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-8">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-lime-300 text-xl font-extrabold tracking-tight text-slate-950 shadow-lg shadow-lime-300/10 ring-2 ring-lime-300/30 sm:h-[4.5rem] sm:w-[4.5rem] sm:text-2xl">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                Full Name
              </p>
              <h2 className="mt-0.5 break-words text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                {fullName}
              </h2>
              <p className="mt-1 truncate text-xs font-medium text-emerald-300">
                {classDisplay.primary}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.05] px-3.5 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Roll Number
              </p>
              <p className="mt-1 font-mono text-base font-bold tracking-wide text-lime-300">
                {user.rollNo || '—'}
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.05] px-3.5 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Academic Year
              </p>
              <p className="mt-1 text-sm font-bold text-white">
                {classRecord?.academicYear || 'Current'}
              </p>
            </div>
          </div>
        </div>

        {/* Right Details Panel */}
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <IdField
            label="Current Class"
            value={classDisplay.primary}
            secondaryValue={classDisplay.secondary}
            iconPath="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"
          />
          <IdField
            label="Email Address"
            value={user.email}
            breakAll
            iconPath="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2Zm16 2-8 5-8-5"
          />
          <IdField
            label="Mobile No."
            value={profile.mobileNumber}
            secondaryValue={mobileSecondary}
            iconPath="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z"
          />
          <IdField
            label="Father's Name"
            value={profile.fatherName}
            iconPath="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"
          />
          <IdField
            label="Parents / Mother's Name"
            value={parentsName}
            iconPath="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"
          />
          <IdField
            label="Address"
            value={primaryAddress}
            secondaryValue={secondaryAddress}
            iconPath="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0ZM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
          />
        </div>
      </div>

      {/* Footer Strip */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-white/15 bg-black/20 px-5 py-3 text-xs text-slate-400 sm:px-7">
        <span>Rayat Bahra Professional University</span>
        <span className="font-medium text-slate-300">
          {classError
            ? classError
            : 'Update your contact, family, and address details below.'}
        </span>
      </div>
    </motion.section>
  )
}

export default StudentIdCard
