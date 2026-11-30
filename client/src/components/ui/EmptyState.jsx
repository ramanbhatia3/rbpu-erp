function EmptyState({ title = 'Nothing here yet', message, action }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center sm:px-6 sm:py-12 dark:border-[#2b2e36] dark:bg-[#101216]">
      <h2 className="text-base font-semibold text-slate-800 dark:text-[#f1f3f6]">{title}</h2>
      {message && <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-[#8a919e]">{message}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export default EmptyState
