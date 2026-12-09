import { useEffect, useState } from 'react'
import api from '../services/api'
import useSocketEvent from './useSocketEvent'

const EMPTY_COUNTS = {
  total: 0,
  raised: 0,
  fixed: 0,
  cancelled: 0,
  pendingAction: 0,
}

/**
 * Fetches role-scoped student problem report counters and refreshes live on Socket.IO updates.
 */
export default function useReportCounts() {
  const [counts, setCounts] = useState(EMPTY_COUNTS)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    api.get('/reports')
      .then(({ data }) => {
        if (active && data?.counts) {
          setCounts({ ...EMPTY_COUNTS, ...data.counts })
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [reloadKey])

  useSocketEvent('report:updated', () => {
    setReloadKey((k) => k + 1)
  })

  return counts
}
