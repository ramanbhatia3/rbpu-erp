const wideMobileKeys = new Set([
  'email',
  'remarks',
  'academicProgress',
  'percentage',
  'subject',
  'faculty',
  'department',
])

function Table({
  columns = [],
  rows = [],
  getRowKey,
  emptyMessage = 'No records found.',
  stickyFirstCol = false,
  borderless = false,
}) {
  if (rows.length === 0) {
    return (
      <div
        className={`p-8 text-center text-sm text-slate-500 dark:text-[#8a919e] ${
          borderless
            ? ''
            : 'rounded-xl border border-dashed border-slate-300 dark:border-[#2b2e36]'
        }`}
      >
        {emptyMessage}
      </div>
    )
  }

  const primaryColumn = columns[0]
  const actionsColumn = columns.find((column) => column.key === 'actions')
  const detailColumns = columns
    .slice(1)
    .filter((column) => column.key !== 'actions')

  return (
    <>
      {/* Mobile stacked card view (< md) */}
      <div
        className={`divide-y divide-slate-200/80 md:hidden dark:divide-[#20232c] ${
          borderless
            ? 'bg-white dark:bg-[#15171c]'
            : 'overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:border-[#242730] dark:bg-[#15171c]'
        }`}
      >
        {rows.map((row, index) => {
          const rowKey = getRowKey ? getRowKey(row) : row.id || index
          return (
            <div className="p-4" key={rowKey}>
              {primaryColumn && (
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 text-sm font-semibold text-slate-900 dark:text-[#f1f3f6]">
                    {primaryColumn.render ? primaryColumn.render(row) : row[primaryColumn.key]}
                  </div>
                </div>
              )}

              {detailColumns.length > 0 && (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-slate-100 pt-3 dark:border-[#20232c]">
                  {detailColumns.map((column) => {
                    const value = column.render ? column.render(row) : row[column.key]
                    const spanFull = wideMobileKeys.has(column.key) || column.mobileFull
                    return (
                      <div className={spanFull ? 'col-span-2 min-w-0' : 'min-w-0'} key={column.key}>
                        <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#788090]">
                          {column.label}
                        </dt>
                        <dd className="mt-0.5 break-words text-sm text-slate-700 dark:text-[#d1d6e0]">
                          {value}
                        </dd>
                      </div>
                    )
                  })}
                </dl>
              )}

              {actionsColumn && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-[#20232c]">
                  {actionsColumn.render ? actionsColumn.render(row) : row[actionsColumn.key]}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Tablet / Laptop / Desktop table view (md+) */}
      <div
        className={`content-scroll hidden overflow-x-auto md:block ${
          borderless
            ? ''
            : 'rounded-xl border border-slate-200/80 dark:border-[#242730]'
        }`}
      >
        <table className="table-row-hover min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-[#242730]">
          <thead className="bg-slate-50/90 text-[11px] uppercase tracking-[0.1em] text-slate-500 dark:bg-[#101216] dark:text-[#8a919e]">
            <tr>
              {columns.map((column, colIndex) => (
                <th
                  className={`px-4 py-3.5 font-bold whitespace-nowrap ${
                    stickyFirstCol && colIndex === 0
                      ? 'sticky left-0 z-10 bg-slate-50/95 shadow-[2px_0_8px_-4px_rgba(15,23,42,0.12)] dark:bg-[#101216]'
                      : ''
                  }`}
                  key={column.key}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white text-slate-700 dark:divide-[#1e2128] dark:bg-[#15171c] dark:text-[#d1d6e0]">
            {rows.map((row, index) => (
              <tr className="group" key={getRowKey ? getRowKey(row) : row.id || index}>
                {columns.map((column, colIndex) => (
                  <td
                    className={`px-4 py-3.5 align-top ${
                      stickyFirstCol && colIndex === 0
                        ? 'sticky left-0 z-10 bg-white shadow-[2px_0_8px_-4px_rgba(15,23,42,0.12)] transition-colors group-hover:bg-slate-50 dark:bg-[#15171c] dark:group-hover:bg-[#1b1e25]'
                        : ''
                    }`}
                    key={column.key}
                  >
                    {column.render ? column.render(row) : row[column.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export default Table
