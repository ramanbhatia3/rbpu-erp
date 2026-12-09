import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import Badge from '../ui/Badge'
import Card from '../ui/Card'

const accentThemes = {
  blue: {
    bar: 'from-blue-600 via-sky-500 to-cyan-400',
    icon: 'bg-blue-50 text-blue-700 ring-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/30',
  },
  emerald: {
    bar: 'from-emerald-600 via-emerald-400 to-teal-300',
    icon: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30',
  },
  amber: {
    bar: 'from-amber-500 via-orange-400 to-yellow-300',
    icon: 'bg-amber-50 text-amber-700 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30',
  },
  violet: {
    bar: 'from-violet-600 via-indigo-500 to-purple-400',
    icon: 'bg-violet-50 text-violet-700 ring-violet-200/80 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/30',
  },
  rose: {
    bar: 'from-rose-600 via-pink-500 to-orange-400',
    icon: 'bg-rose-50 text-rose-700 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30',
  },
  slate: {
    bar: 'from-slate-600 via-slate-400 to-slate-300',
    icon: 'bg-slate-100 text-slate-700 ring-slate-200/80 dark:bg-[#1f2229] dark:text-[#d1d6e0] dark:ring-[#30343f]',
  },
}

const iconPaths = {
  building: 'M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  cap: 'M22 10 12 5 2 10l10 5 10-5ZM6 12.5v4.5c0 1.66 2.69 3 6 3s6-1.34 6-3v-4.5',
  currency: 'M6 4h11M6 8h11M6 12h6.5a4 4 0 0 0 0-8H6m4.5 8L16 20',
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z',
  check: 'M9 12l2 2 4-4M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z',
  clock: 'M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
  megaphone: 'M3 11v2a2 2 0 0 0 2 2h2l9 5V4l-9 5H5a2 2 0 0 0-2 2Zm17-2a5 5 0 0 1 0 6',
  sparkles: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3ZM5 19l.9 2.1L8 22l-2.1.9L5 25l-.9-2.1L2 22l2.1-.9L5 19Z',
  award: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12Zm-3.5-1.5L7 22l5-2.5L17 22l-1.5-8.5',
  clipboard: 'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2',
}

function DashboardIcon({ name = 'book', className = 'h-5 w-5' }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
    >
      <path d={iconPaths[name] || iconPaths.book} />
    </svg>
  )
}

function MetricTile({ label, value, detail = '', icon = 'book', accent = 'blue', badge = '' }) {
  const theme = accentThemes[accent] || accentThemes.blue
  return (
    <Card className="group relative overflow-hidden p-4 sm:p-5">
      <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${theme.bar}`} />
      <div className="flex items-start justify-between gap-2.5 pt-0.5">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase leading-snug tracking-[0.09em] text-slate-500 dark:text-[#8a919e]">
            {label}
          </p>
          <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-slate-950 sm:text-[1.75rem] dark:text-white">
            {value}
          </p>
          {detail && (
            <p className="mt-1 text-xs leading-4 font-medium text-slate-500 dark:text-[#98a1b2]">
              {detail}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 transition-transform duration-200 group-hover:scale-105 ${theme.icon}`}
          >
            <DashboardIcon name={icon} />
          </span>
          {badge && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-[#1f2229] dark:text-[#d1d6e0]">
              {badge}
            </span>
          )}
        </div>
      </div>
    </Card>
  )
}

function QuickActionGrid({ actions = [] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {actions.map((action) => {
        const theme = accentThemes[action.accent] || accentThemes.blue
        return (
          <Link
            key={action.to + action.label}
            to={action.to}
            className="group flex flex-col justify-between gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_6px_20px_rgba(30,58,98,0.035)] transition hover:-translate-y-0.5 hover:border-blue-300/80 hover:shadow-[0_10px_26px_rgba(37,99,235,0.09)] dark:border-[#242730] dark:bg-[#15171c] dark:hover:border-blue-500/40 dark:hover:bg-[#191c23]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`flex h-8 w-8 items-center justify-center rounded-lg ring-1 ${theme.icon}`}>
                <DashboardIcon name={action.icon} className="h-4 w-4" />
              </span>
              {action.badge ? (
                <Badge color="amber">{action.badge}</Badge>
              ) : (
                <span className="text-xs text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600 dark:text-[#68707f] dark:group-hover:text-blue-400">
                  →
                </span>
              )}
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900 sm:text-sm dark:text-[#f1f3f6]">
                {action.label}
              </p>
              {action.hint && (
                <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-[#8a919e]">
                  {action.hint}
                </p>
              )}
            </div>
          </Link>
        )
      })}
    </div>
  )
}

const progressColors = {
  emerald: 'bg-emerald-500',
  blue: 'bg-blue-600 dark:bg-blue-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  violet: 'bg-violet-500',
}

function ProgressMeter({ value = 0, color = 'blue', heightClass = 'h-2' }) {
  const clamped = Math.min(100, Math.max(0, Number(value) || 0))
  return (
    <div className={`w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#22252e] ${heightClass}`}>
      <motion.div
        className={`h-full rounded-full ${progressColors[color] || progressColors.blue}`}
        initial={{ width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
      />
    </div>
  )
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2.5 text-xs shadow-lg backdrop-blur dark:border-[#30343f] dark:bg-[#15171c]/95">
      <p className="mb-1.5 font-bold text-slate-900 dark:text-white">{label}</p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-[#b5bcc9]">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />
              {entry.name}
            </span>
            <span className="font-bold tabular-nums text-slate-900 dark:text-white">
              {entry.value}{entry.unit || ''}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function OverviewBarChart({
  data = [],
  xKey = 'label',
  bars = [],
  height = 240,
  yDomain = [0, 'auto'],
  emptyMessage = 'No analytics data available yet.',
}) {
  if (!data.length) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 dark:border-[#242730] dark:text-[#8a919e]">
        {emptyMessage}
      </div>
    )
  }

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
          <XAxis
            dataKey={xKey}
            tick={{ fontSize: 11, fill: '#737d8c' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={yDomain}
            tick={{ fontSize: 11, fill: '#737d8c' }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(59,130,246,0.06)' }} />
          {bars.map((bar) => (
            <Bar
              key={bar.key}
              dataKey={bar.key}
              name={bar.label}
              unit={bar.unit || ''}
              fill={bar.color}
              radius={[6, 6, 0, 0]}
              maxBarSize={34}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function TodayScheduleTimeline({
  schedule = [],
  weekday = '',
  attendancePath = '/dashboard/teacher/attendance',
  timetablePath = '/dashboard/teacher/timetable',
}) {
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900 sm:text-lg dark:text-[#f1f3f6]">
              Today&apos;s Teaching Schedule
            </h2>
            {weekday && <Badge color="blue">{weekday}</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
            Chronological lecture timeline with instant attendance completion check.
          </p>
        </div>
        <Link
          to={timetablePath}
          className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
        >
          Full timetable →
        </Link>
      </div>

      {schedule.length > 0 ? (
        <div className="space-y-2.5">
          {schedule.map((slot) => (
            <div
              key={slot._id}
              className={`flex flex-col justify-between gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center ${
                slot.isLab
                  ? 'border-amber-200/80 bg-amber-50/55 dark:border-amber-500/30 dark:bg-amber-500/[0.08]'
                  : 'border-slate-200/80 bg-slate-50/70 dark:border-[#242730] dark:bg-[#101216]'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl bg-white text-slate-800 ring-1 ring-slate-200 dark:bg-[#181b22] dark:text-[#f1f3f6] dark:ring-[#2b2e36]">
                  <span className="text-[9px] font-bold uppercase text-slate-400">Lec</span>
                  <span className="text-sm font-extrabold leading-none">{slot.period}</span>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {slot.subjectName}
                    </p>
                    {slot.subjectCode && <Badge color="blue">{slot.subjectCode}</Badge>}
                    {slot.isLab && <Badge color="yellow">Lab</Badge>}
                    {slot.status === 'draft' && <Badge color="slate">Draft</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-[#b5bcc9]">
                    {slot.startTime} – {slot.endTime} · {slot.classLabel} · Room {slot.roomName}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                {!slot.isLibrary && (
                  slot.attendanceMarkedToday ? (
                    <Badge color="green">Attendance Done</Badge>
                  ) : (
                    <Link
                      to={attendancePath}
                      className="inline-flex items-center rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                    >
                      Mark Attendance
                    </Link>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-7 text-center dark:border-[#242730] dark:bg-[#101216]">
          <p className="text-sm font-semibold text-slate-700 dark:text-[#d1d6e0]">
            No lectures scheduled for {weekday || 'today'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
            Check the full timetable tab to view upcoming classes or update your preferred slots.
          </p>
        </div>
      )}
    </Card>
  )
}

const eventTypeColors = {
  holiday: 'green',
  exam: 'red',
  workshop: 'blue',
  seminar: 'purple',
  function: 'purple',
  competition: 'amber',
  deadline: 'yellow',
}

function formatRoleListLabel(targetRoles = []) {
  const set = new Set(targetRoles)
  if (set.size === 1 && set.has('hod')) return 'HODs only'
  if (set.size === 1 && set.has('teacher')) return 'Teachers'
  if (set.size === 1 && set.has('student')) return 'Students'
  if (set.has('hod') && set.has('teacher') && set.has('student')) return 'HOD · Faculty · Students'
  if (set.has('hod') && set.has('teacher')) return 'HOD & Teachers'
  if (set.has('teacher') && set.has('student')) return 'Teachers & Students'
  return targetRoles.join(', ')
}

function EventsCard({ role, events = [], title = 'Upcoming Campus Events' }) {
  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 sm:text-lg dark:text-[#f1f3f6]">
            {title}
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#8a919e]">
            Exams, holidays, workshops, and academic deadlines ahead.
          </p>
        </div>
        <Link
          to={`/dashboard/${role}/events`}
          className="shrink-0 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
        >
          View calendar →
        </Link>
      </div>

      {events.length > 0 ? (
        <div className="space-y-2.5">
          {events.map((ev) => {
            const dt = ev.date ? new Date(ev.date) : null
            const monthLabel = dt ? dt.toLocaleDateString('en-US', { month: 'short' }).toUpperCase() : ''
            const dayNum = dt ? dt.toLocaleDateString('en-US', { day: '2-digit' }) : '--'
            return (
              <div
                key={ev._id}
                className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/75 px-3 py-2.5 dark:border-[#242730] dark:bg-[#101216]"
              >
                <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-white ring-1 ring-slate-200 dark:bg-[#181b22] dark:ring-[#2b2e36]">
                  <span className="text-[9px] font-bold uppercase text-blue-600 dark:text-blue-400">
                    {monthLabel}
                  </span>
                  <span className="text-sm font-extrabold leading-none text-slate-900 dark:text-white">
                    {dayNum}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-[#f1f3f6]">
                    {ev.title}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-[#8a919e]">
                    {ev.visibility === 'university'
                      ? 'University-wide'
                      : ev.visibility === 'department'
                        ? `${ev.department?.code || ev.department?.name || 'Department'}`
                        : ev.class?.label || 'Class'}
                  </p>
                </div>
                <Badge color={eventTypeColors[ev.type] || 'slate'} className="shrink-0 capitalize">
                  {ev.type}
                </Badge>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-[#242730] dark:text-[#8a919e]">
          No upcoming events scheduled yet.
        </p>
      )}
    </Card>
  )
}

function AnnouncementsCard({ role, announcements = [], canPost = false }) {
  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 sm:text-lg dark:text-[#f1f3f6]">
            Recent Announcements
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#8a919e]">
            Latest notices visible to your workspace.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canPost && (
            <Link
              to={`/dashboard/${role}/announcements`}
              className="rounded-lg bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              + Post
            </Link>
          )}
          <Link
            to={`/dashboard/${role}/announcements`}
            className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
          >
            Notice board →
          </Link>
        </div>
      </div>

      {announcements.length > 0 ? (
        <div className="space-y-2.5">
          {announcements.map((ann) => (
            <div
              key={ann._id}
              className="rounded-xl border border-slate-100 bg-slate-50/75 p-3 dark:border-[#242730] dark:bg-[#101216]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-sm font-bold text-slate-900 dark:text-[#f1f3f6]">
                  {ann.title}
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  <Badge color="blue" className="capitalize">
                    {ann.visibility === 'university'
                      ? 'Whole ERP'
                      : ann.visibility === 'department'
                        ? ann.department?.code || 'Dept'
                        : ann.class?.label || 'Class'}
                  </Badge>
                  <Badge color="slate">{formatRoleListLabel(ann.targetRoles)}</Badge>
                </div>
              </div>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600 dark:text-[#b5bcc9]">
                {ann.message}
              </p>
              <p className="mt-1.5 text-[11px] text-slate-400 dark:text-[#7c8494]">
                By {ann.createdBy?.name || 'Administration'} ·{' '}
                {ann.createdAt ? new Date(ann.createdAt).toLocaleDateString() : ''}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-[#242730] dark:text-[#8a919e]">
          No announcements have been posted yet.
        </p>
      )}
    </Card>
  )
}

function CampusPulseFeeds({
  role,
  events = [],
  announcements = [],
  eventsTitle = 'Upcoming Campus Events',
}) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <EventsCard role={role} events={events} title={eventsTitle} />
      <AnnouncementsCard role={role} announcements={announcements} />
    </div>
  )
}

export {
  AnnouncementsCard,
  CampusPulseFeeds,
  EventsCard,
  MetricTile,
  OverviewBarChart,
  ProgressMeter,
  QuickActionGrid,
  TodayScheduleTimeline,
}
