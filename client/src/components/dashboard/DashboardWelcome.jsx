import { motion } from 'motion/react'

function DashboardWelcome({ title, user, subtitle }) {
  return (
    <motion.section
      className="flex flex-col justify-between gap-3 py-0.5 sm:flex-row sm:items-end sm:gap-5 sm:py-1"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
    >
      <div className="min-w-0">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 sm:mb-2 sm:text-xs dark:text-[#8a919e]">
          {title} workspace
        </p>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl xl:text-[2.15rem] dark:text-white">
          Welcome back, {user.name}
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-600 sm:mt-2 sm:text-base dark:text-[#b5bcc9]">
          {subtitle}
        </p>
      </div>
      <div className="hidden w-fit shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 shadow-sm sm:inline-flex dark:border-[#2b2e36] dark:bg-[#15171c] dark:text-[#d1d6e0]">
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        University workspace
      </div>
    </motion.section>
  )
}

export default DashboardWelcome
