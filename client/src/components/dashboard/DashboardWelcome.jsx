import { motion } from 'motion/react'

function DashboardWelcome({ title, user, subtitle, metadata = [], rightSlot = null }) {
  const pills = metadata.length > 0 ? metadata : [{ label: 'University workspace', dot: 'emerald' }]

  return (
    <motion.section
      className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white via-white to-blue-50/45 p-5 shadow-[0_10px_30px_rgba(30,58,98,0.05)] sm:p-6 dark:border-[#242730] dark:from-[#15171c] dark:via-[#15171c] dark:to-[#182032] dark:shadow-[0_10px_30px_rgba(0,0,0,0.45)]"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-14 -top-14 h-44 w-44 rounded-full bg-blue-500/[0.06] blur-2xl dark:bg-blue-500/[0.12]"
      />
      <div className="relative flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-blue-700 sm:text-xs dark:text-blue-400">
              {title} workspace
            </span>
            {pills.map((pill) => (
              <span
                key={pill.label}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50/90 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#d1d6e0]"
              >
                {pill.dot && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      pill.dot === 'amber'
                        ? 'bg-amber-500'
                        : pill.dot === 'blue'
                          ? 'bg-blue-500'
                          : 'bg-emerald-500'
                    }`}
                  />
                )}
                {pill.label}
              </span>
            ))}
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
            Welcome back, {user.name}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-600 dark:text-[#b5bcc9]">
            {subtitle}
          </p>
        </div>

        {rightSlot ? (
          <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0">
            {rightSlot}
          </div>
        ) : null}
      </div>
    </motion.section>
  )
}

export default DashboardWelcome
