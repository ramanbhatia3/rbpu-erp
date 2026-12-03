import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../services/api'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import EmptyState from '../components/ui/EmptyState'
import Input from '../components/ui/Input'
import Loader from '../components/ui/Loader'
import Modal from '../components/ui/Modal'
import Select from '../components/ui/Select'
import Table from '../components/ui/Table'
import {
  STANDARD_FEES,
  feeTypes,
  formatCurrency,
  getFeePlanLabel,
  getHostelLabel,
  getPaymentModeLabel,
  paymentModeOptions,
} from '../utils/studentServices'
import { getSemesterTerm } from '../utils/classDisplay'

function getErrorMessage(error, fallback = 'Unable to load your fee and hostel information.') {
  return error.response?.data?.message || fallback
}

function getPaymentStatus(semester, pendingClaimCount, currentSemester) {
  if (semester.balance <= 0) return { label: 'Paid', color: 'green' }
  if (pendingClaimCount > 0) return { label: 'Verification Pending', color: 'blue' }
  if (semester.totalPaid > 0) return { label: 'Partially paid', color: 'yellow' }
  if (currentSemester && semester.semester > currentSemester) {
    return { label: 'Upcoming', color: 'slate' }
  }
  return { label: 'Unpaid', color: 'red' }
}

function formatShortDate(value) {
  if (!value) return '—'
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

function buildInitialAmountsForSemester(semesterData) {
  if (!semesterData) {
    return { academic: '0', hostel: '0', transportation: '0', exam: '0' }
  }
  return Object.fromEntries(
    feeTypes.map(({ key }) => [key, String(Math.max(0, Number(semesterData.fees[key]?.balance || 0)))]),
  )
}

function ReceiptSlipModal({ receipt, studentName, onClose }) {
  return (
    <Modal
      isOpen={Boolean(receipt)}
      onClose={onClose}
      title={`Fee Receipt · ${receipt?.receiptNo || 'Slip'}`}
      className="max-w-xl"
    >
      {receipt && (
        <div className="space-y-4 text-sm text-slate-700 dark:text-[#d1d6e0]">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-[#242730] dark:bg-[#101216]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Rayat Bahra Professional University
                </p>
                <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">
                  Offline Fee Payment Receipt
                </p>
                {studentName && (
                  <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">Student: {studentName}</p>
                )}
              </div>
              <Badge color="green">Verified &amp; Paid</Badge>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200/70 pt-3 text-xs dark:border-[#242730]">
              <div>
                <p className="text-slate-400">Receipt No</p>
                <p className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white">{receipt.receiptNo}</p>
              </div>
              <div>
                <p className="text-slate-400">Semester</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">Semester {receipt.semester}</p>
              </div>
              <div>
                <p className="text-slate-400">Payment Mode</p>
                <p className="mt-0.5 font-medium">{getPaymentModeLabel(receipt.paymentMode)}</p>
              </div>
              <div>
                <p className="text-slate-400">Payment Date</p>
                <p className="mt-0.5 font-medium">{formatShortDate(receipt.paidDate || receipt.createdAt)}</p>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#242730]">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-[#101216] dark:text-[#8a919e]">
                <tr>
                  <th className="px-3.5 py-2.5">Fee Component</th>
                  <th className="px-3.5 py-2.5 text-right">Amount Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#242730]">
                {feeTypes.map(({ key, label }) => (
                  <tr key={key}>
                    <td className="px-3.5 py-2">{label}</td>
                    <td className="px-3.5 py-2 text-right font-medium tabular-nums">
                      {formatCurrency(receipt.amounts?.[key] || 0)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50/70 font-bold text-slate-900 dark:bg-[#101216] dark:text-white">
                  <td className="px-3.5 py-2.5">Total Receipt Amount</td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(receipt.totalAmount || 0)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {(receipt.remarks || receipt.adminRemarks || receipt.verifiedBy?.name) && (
            <div className="space-y-1 rounded-xl border border-slate-200/80 p-3 text-xs dark:border-[#242730]">
              {receipt.verifiedBy?.name && (
                <p><span className="font-semibold">Verified By:</span> {receipt.verifiedBy.name}</p>
              )}
              {receipt.remarks && (
                <p><span className="font-semibold">Student Note:</span> {receipt.remarks}</p>
              )}
              {receipt.adminRemarks && (
                <p><span className="font-semibold">Accounts Remarks:</span> {receipt.adminRemarks}</p>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => window.print()}>Print Slip</Button>
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function FeeStatement({ services, receipts, onRefresh }) {
  const semesters = useMemo(() => services.semesters || [], [services.semesters])
  const currentSemester = services.currentSemester || null
  const activeUpToSem = currentSemester || 8

  const [claimModalOpen, setClaimModalOpen] = useState(false)
  const [requestType, setRequestType] = useState('receipt_claim')
  const [claimSemester, setClaimSemester] = useState(() => {
    const firstDue = semesters.find((item) => item.semester <= activeUpToSem && item.balance > 0)
    return String(firstDue?.semester || currentSemester || 1)
  })
  const [receiptNo, setReceiptNo] = useState('')
  const [paymentMode, setPaymentMode] = useState('cash')
  const [paidDate, setPaidDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [amounts, setAmounts] = useState(() => {
    const target = semesters.find((item) => item.semester === Number(currentSemester || 1))
    return buildInitialAmountsForSemester(target)
  })
  const [remarks, setRemarks] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [viewingReceipt, setViewingReceipt] = useState(null)

  const receiptsBySem = useMemo(() => {
    const map = new Map()
    for (const r of receipts || []) {
      const list = map.get(r.semester) || []
      list.push(r)
      map.set(r.semester, list)
    }
    return map
  }, [receipts])

  const activeTotals = useMemo(
    () =>
      semesters
        .filter((sem) => sem.semester <= activeUpToSem || sem.totalPaid > 0)
        .reduce(
          (result, semester) => ({
            due: result.due + semester.total,
            paid: result.paid + semester.totalPaid,
            balance: result.balance + semester.balance,
          }),
          { due: 0, paid: 0, balance: 0 },
        ),
    [semesters, activeUpToSem],
  )

  const approvedReceiptsCount = useMemo(
    () => (receipts || []).filter((r) => r.status === 'approved').length,
    [receipts],
  )
  const pendingClaimsCount = useMemo(
    () => (receipts || []).filter((r) => r.status === 'pending').length,
    [receipts],
  )

  const selectedClaimSemData = useMemo(
    () => semesters.find((item) => item.semester === Number(claimSemester)),
    [semesters, claimSemester],
  )

  const claimedTotal = useMemo(
    () =>
      feeTypes.reduce((sum, { key }) => sum + Math.max(0, Number(amounts[key]) || 0), 0),
    [amounts],
  )

  function openClaimModal(targetSemester = null, mode = 'receipt_claim') {
    const semNum = targetSemester
      || semesters.find((item) => item.semester <= activeUpToSem && item.balance > 0)?.semester
      || currentSemester
      || 1
    const semObj = semesters.find((item) => item.semester === Number(semNum))
    setRequestType(mode)
    setClaimSemester(String(semNum))
    setReceiptNo('')
    setPaymentMode('cash')
    setPaidDate(new Date().toISOString().slice(0, 10))
    setAmounts(
      mode === 'receipt_claim'
        ? buildInitialAmountsForSemester(semObj)
        : { academic: '0', hostel: '0', transportation: '0', exam: '0' },
    )
    setRemarks('')
    setClaimModalOpen(true)
  }

  function handleClaimSemesterChange(nextSem) {
    setClaimSemester(nextSem)
    const semObj = semesters.find((item) => item.semester === Number(nextSem))
    if (requestType === 'receipt_claim') {
      setAmounts(buildInitialAmountsForSemester(semObj))
    }
  }

  function fillFullRemainingBalance() {
    setAmounts(buildInitialAmountsForSemester(selectedClaimSemData))
  }

  async function handleSubmitClaim(event) {
    event.preventDefault()
    if (requestType === 'receipt_claim' && !receiptNo.trim()) {
      toast.error('Enter your unique offline fee receipt number.')
      return
    }
    if (requestType === 'receipt_claim' && claimedTotal <= 0) {
      toast.error('Enter the fee amount paid on your receipt.')
      return
    }
    if (requestType === 'fee_complaint' && !remarks.trim()) {
      toast.error('Describe your fee complaint or discrepancy.')
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        semester: Number(claimSemester),
        requestType,
        ...(receiptNo.trim() ? { receiptNo: receiptNo.trim() } : {}),
        amounts: Object.fromEntries(
          feeTypes.map(({ key }) => [key, Math.max(0, Number(amounts[key]) || 0)]),
        ),
        paymentMode,
        ...(paidDate ? { paidDate } : {}),
        remarks: remarks.trim(),
      }
      const { data } = await api.post('/users/me/fee-claims', payload)
      toast.success(data.message)
      setClaimModalOpen(false)
      onRefresh()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to submit fee request.'))
    } finally {
      setSubmitting(false)
    }
  }

  const columns = [
    {
      key: 'semester',
      label: 'Semester',
      render: (semester) => {
        const isCurrent = currentSemester === semester.semester
        const isUpcoming = Boolean(currentSemester && semester.semester > currentSemester)
        return (
          <div className="min-w-44">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-bold text-slate-950 dark:text-[#f1f3f6]">Semester {semester.semester}</p>
              {isCurrent && <Badge color="blue">Current</Badge>}
              {isUpcoming && <Badge color="slate">Upcoming</Badge>}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">{getSemesterTerm(semester.semester)}</p>
          </div>
        )
      },
    },
    ...feeTypes.map(({ key, label }) => ({
      key,
      label,
      render: (semester) => (
        <div className="min-w-28">
          <p className="font-semibold text-slate-800 dark:text-[#f1f3f6]">
            {formatCurrency(semester.fees[key].amount)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
            Paid {formatCurrency(semester.fees[key].paid)}
          </p>
        </div>
      ),
    })),
    {
      key: 'total',
      label: 'Total Fee',
      render: (semester) => (
        <span className="font-semibold tabular-nums">{formatCurrency(semester.total)}</span>
      ),
    },
    {
      key: 'totalPaid',
      label: 'Paid',
      render: (semester) => (
        <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
          {formatCurrency(semester.totalPaid)}
        </span>
      ),
    },
    {
      key: 'balance',
      label: 'Balance',
      render: (semester) => (
        <span className="font-bold tabular-nums text-slate-950 dark:text-[#f1f3f6]">
          {formatCurrency(semester.balance)}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (semester) => {
        const semReceipts = receiptsBySem.get(semester.semester) || []
        const pendingCount = semReceipts.filter((r) => r.status === 'pending').length
        const status = getPaymentStatus(semester, pendingCount, currentSemester)
        return <Badge color={status.color}>{status.label}</Badge>
      },
    },
    {
      key: 'actions',
      label: 'Receipts & Claim',
      render: (semester) => {
        const semReceipts = receiptsBySem.get(semester.semester) || []
        const latestApproved = semReceipts.find((r) => r.status === 'approved')
        return (
          <div className="flex flex-wrap gap-2">
            {semester.balance > 0 && (
              <Button
                className="px-3 py-1.5"
                variant="secondary"
                onClick={() => openClaimModal(semester.semester, 'receipt_claim')}
              >
                Submit Receipt
              </Button>
            )}
            {latestApproved && (
              <Button
                className="px-3 py-1.5"
                variant="secondary"
                onClick={() => setViewingReceipt(latestApproved)}
              >
                {latestApproved.receiptNo}
              </Button>
            )}
          </div>
        )
      },
    },
  ]

  const receiptColumns = [
    {
      key: 'receiptNo',
      label: 'Receipt / Reference',
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-bold text-slate-900 dark:text-[#f1f3f6]">
            {row.receiptNo || 'FEE-QUERY'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8a919e]">
            {row.source === 'admin'
              ? 'Recorded by Accounts'
              : row.requestType === 'fee_complaint'
                ? 'Fee Complaint'
                : 'Offline Receipt Claim'}
          </p>
        </div>
      ),
    },
    {
      key: 'semester',
      label: 'Sem',
      render: (row) => <Badge color="blue">Sem {row.semester}</Badge>,
    },
    {
      key: 'totalAmount',
      label: 'Amount',
      render: (row) => (
        <div>
          <p className="font-bold tabular-nums text-slate-900 dark:text-[#f1f3f6]">
            {formatCurrency(row.totalAmount || 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8a919e]">
            {getPaymentModeLabel(row.paymentMode)} · {formatShortDate(row.paidDate || row.createdAt)}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Verification Status',
      render: (row) => {
        const badgeMap = {
          approved: { color: 'green', label: 'Verified & Paid' },
          pending: { color: 'amber', label: 'Pending Admin Check' },
          rejected: { color: 'red', label: 'Rejected' },
        }
        const st = badgeMap[row.status] || { color: 'slate', label: row.status }
        return (
          <div>
            <Badge color={st.color}>{st.label}</Badge>
            {row.adminRemarks && (
              <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">{row.adminRemarks}</p>
            )}
          </div>
        )
      },
    },
    {
      key: 'actions',
      label: 'Action',
      render: (row) =>
        row.status === 'approved' ? (
          <Button className="px-3 py-1.5" variant="secondary" onClick={() => setViewingReceipt(row)}>
            View Slip
          </Button>
        ) : (
          <span className="text-xs text-slate-400">
            {row.status === 'pending' ? 'Awaiting check' : 'Closed'}
          </span>
        ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-950 dark:text-[#f1f3f6]">My Fees</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
            Fees are paid offline at the university counter. Submit your unique offline receipt number or raise a query if a payment is not reflected yet.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => openClaimModal(null, 'fee_complaint')}>
            Raise Fee Complaint
          </Button>
          <Button onClick={() => openClaimModal(null, 'receipt_claim')}>
            Submit Offline Receipt
          </Button>
        </div>
      </div>

      <Card className="grid gap-4 border-l-4 border-l-blue-600 sm:grid-cols-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Assigned Fee Plan</p>
          <p className="mt-1.5 text-base font-bold text-slate-950 dark:text-[#f1f3f6]">
            {getFeePlanLabel(services)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
            Academic: {formatCurrency(services.computedAcademicFee ?? STANDARD_FEES.academic)} / sem
          </p>
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Hostel Facility</p>
          <p className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-[#f1f3f6]">
            {getHostelLabel(services.hostel)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
            {services.hostel ? `₹20,000 / sem${services.hostelRoom ? ` · Room ${services.hostelRoom}` : ''}` : 'Not availed · ₹0'}
          </p>
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Transport Facility</p>
          <p className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-[#f1f3f6]">
            {services.usesTransport ? 'University Transport' : 'Not availed'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
            {services.usesTransport ? '₹15,000 / sem' : '₹0 / sem'}
          </p>
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Examination Fee</p>
          <p className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-[#f1f3f6]">
            {formatCurrency(STANDARD_FEES.exam)} / sem
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
            {currentSemester ? `Active: Semester ${currentSemester}` : 'Program Semesters 1–8'}
          </p>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
            Due till Sem {activeUpToSem}
          </p>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-slate-950 dark:text-[#f1f3f6]">
            {formatCurrency(activeTotals.due)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
            Total Paid
          </p>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatCurrency(activeTotals.paid)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
            Current Balance Due
          </p>
          <p
            className={`mt-2 text-2xl font-extrabold tabular-nums ${
              activeTotals.balance > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {formatCurrency(activeTotals.balance)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
            Offline Receipts
          </p>
          <p className="mt-2 text-xl font-extrabold text-slate-950 dark:text-[#f1f3f6]">
            {approvedReceiptsCount} Verified
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
            {pendingClaimsCount > 0
              ? `${pendingClaimsCount} awaiting admin verification`
              : 'All requests reviewed'}
          </p>
        </Card>
      </div>

      <Card className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-slate-950 dark:text-[#f1f3f6]">Semester Fee Statement</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
            Odd semesters run 1 Aug–10 Jan; even semesters run 11 Jan–31 Jul. Paid semesters include your verified offline receipt reference.
          </p>
        </div>
        <Table
          stickyFirstCol
          columns={columns}
          rows={semesters}
          getRowKey={(semester) => semester.semester}
          emptyMessage="No fee information is available."
        />
      </Card>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-950 dark:text-[#f1f3f6]">
              Offline Fee Receipts &amp; Submitted Requests
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
              Track every verified offline receipt and any payment verification claims or fee queries you submitted.
            </p>
          </div>
          <Button variant="secondary" onClick={() => openClaimModal(null, 'receipt_claim')}>
            + New Receipt Claim
          </Button>
        </div>
        <Table
          columns={receiptColumns}
          rows={receipts || []}
          getRowKey={(row) => row._id}
          emptyMessage="No offline fee receipts or requests recorded yet."
        />
      </Card>

      <Modal
        isOpen={claimModalOpen}
        onClose={() => !submitting && setClaimModalOpen(false)}
        title={requestType === 'receipt_claim' ? 'Submit Offline Fee Receipt' : 'Raise Fee Complaint / Query'}
        className="max-w-2xl"
      >
        <form className="space-y-4" onSubmit={handleSubmitClaim}>
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-[#101216]">
            <button
              type="button"
              onClick={() => {
                setRequestType('receipt_claim')
                setAmounts(buildInitialAmountsForSemester(selectedClaimSemData))
              }}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                requestType === 'receipt_claim'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-[#1e222b] dark:text-white'
                  : 'text-slate-600 dark:text-[#8a919e]'
              }`}
            >
              Submit Offline Receipt
            </button>
            <button
              type="button"
              onClick={() => {
                setRequestType('fee_complaint')
                setAmounts({ academic: '0', hostel: '0', transportation: '0', exam: '0' })
              }}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                requestType === 'fee_complaint'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-[#1e222b] dark:text-white'
                  : 'text-slate-600 dark:text-[#8a919e]'
              }`}
            >
              Raise Fee Complaint
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              id="claim-semester"
              label="Semester"
              value={claimSemester}
              onChange={(event) => handleClaimSemesterChange(event.target.value)}
              options={semesters.map((sem) => ({
                value: String(sem.semester),
                label: `Semester ${sem.semester} · Bal ${formatCurrency(sem.balance)}`,
              }))}
            />
            <Input
              id="claim-receipt-no"
              label={requestType === 'receipt_claim' ? 'Unique Offline Receipt No *' : 'Receipt No (optional)'}
              placeholder="e.g. RBPU-2026-00412"
              value={receiptNo}
              maxLength={60}
              required={requestType === 'receipt_claim'}
              onChange={(event) => setReceiptNo(event.target.value.toUpperCase())}
            />
          </div>

          {requestType === 'receipt_claim' && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Select
                  id="claim-payment-mode"
                  label="Offline Payment Mode"
                  value={paymentMode}
                  onChange={(event) => setPaymentMode(event.target.value)}
                  options={paymentModeOptions}
                />
                <Input
                  id="claim-paid-date"
                  label="Payment Date on Receipt"
                  type="date"
                  value={paidDate}
                  onChange={(event) => setPaidDate(event.target.value)}
                />
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 dark:border-[#242730]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
                    Receipt Amount Breakdown
                  </p>
                  <button
                    type="button"
                    onClick={fillFullRemainingBalance}
                    className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Fill remaining balance ({formatCurrency(selectedClaimSemData?.balance || 0)})
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {feeTypes.map(({ key, label }) => {
                    const remaining = selectedClaimSemData?.fees?.[key]?.balance ?? 0
                    return (
                      <Input
                        key={key}
                        id={`claim-amount-${key}`}
                        label={`${label} (bal ${formatCurrency(remaining)})`}
                        type="number"
                        min="0"
                        max={remaining}
                        step="0.01"
                        value={amounts[key]}
                        onChange={(event) =>
                          setAmounts((prev) => ({ ...prev, [key]: event.target.value }))
                        }
                      />
                    )
                  })}
                </div>
                <p className="text-xs font-semibold text-slate-700 dark:text-[#d1d6e0]">
                  Total Receipt Claimed: {formatCurrency(claimedTotal)}
                </p>
              </div>
            </>
          )}

          <div>
            <label
              htmlFor="claim-remarks"
              className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-[#d1d6e0]"
            >
              {requestType === 'fee_complaint' ? 'Complaint / Discrepancy Details *' : 'Notes (optional)'}
            </label>
            <textarea
              id="claim-remarks"
              rows={3}
              maxLength={500}
              required={requestType === 'fee_complaint'}
              placeholder={
                requestType === 'receipt_claim'
                  ? 'e.g. Paid at Accounts Block counter on 12 Aug; portal still shows unpaid.'
                  : 'Explain the fee discrepancy, category/discount correction, or missing receipt details...'
              }
              value={remarks}
              onChange={(event) => setRemarks(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-[#2b2e36] dark:bg-[#101216] dark:text-[#f1f3f6]"
            />
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <Button variant="secondary" type="button" onClick={() => setClaimModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? 'Submitting...'
                : requestType === 'receipt_claim'
                  ? 'Submit Receipt for Verification'
                  : 'Submit Fee Complaint'}
            </Button>
          </div>
        </form>
      </Modal>

      <ReceiptSlipModal
        receipt={viewingReceipt}
        studentName=""
        onClose={() => setViewingReceipt(null)}
      />
    </div>
  )
}

function HostelAssignment({ services }) {
  const hasHostel = Boolean(services.hostel)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-950 dark:text-[#f1f3f6]">My Hostel</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
          Your hostel and room allocation from university administration.
        </p>
      </div>
      <Card className="max-w-2xl space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-[#8a919e]">
            Assigned hostel
          </p>
          <p className="mt-2 text-2xl font-extrabold text-slate-950 dark:text-[#f1f3f6]">
            {getHostelLabel(services.hostel)}
          </p>
        </div>
        <div className="grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2 dark:border-[#242730]">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-[#8a919e]">
              Room allocated
            </p>
            <p className="mt-2 text-xl font-bold text-slate-950 dark:text-[#f1f3f6]">
              {hasHostel && services.hostelRoom ? services.hostelRoom : 'Not assigned'}
            </p>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-[#8a919e]">
              Hostel fee / semester
            </p>
            <p className="mt-2 text-xl font-bold text-slate-950 dark:text-[#f1f3f6]">
              {hasHostel ? formatCurrency(STANDARD_FEES.hostel) : '₹0'}
            </p>
          </div>
        </div>
        {!hasHostel && (
          <p className="border-t border-slate-100 pt-4 text-sm text-slate-500 dark:border-[#242730] dark:text-[#8a919e]">
            Contact the university administration if you need a hostel allocation.
          </p>
        )}
      </Card>
    </div>
  )
}

function StudentServicePage({ service }) {
  const [dataState, setDataState] = useState({ services: null, receipts: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const refresh = useCallback(() => {
    setReloadKey((key) => key + 1)
  }, [])

  useEffect(() => {
    let active = true
    api.get('/users/me/services')
      .then(({ data }) => {
        if (active) {
          setDataState({
            services: data.services,
            receipts: data.receipts || [],
          })
          setError('')
        }
      })
      .catch((requestError) => {
        if (active) {
          const message = getErrorMessage(requestError)
          setError(message)
          toast.error(message)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [reloadKey])

  if (loading) {
    return <Card><Loader label={`Loading your ${service.toLowerCase()} information...`} /></Card>
  }
  if (error || !dataState.services) {
    return <EmptyState title={`${service} unavailable`} message={error || 'Service records unavailable.'} />
  }

  return service === 'Fees'
    ? <FeeStatement services={dataState.services} receipts={dataState.receipts} onRefresh={refresh} />
    : <HostelAssignment services={dataState.services} />
}

export default StudentServicePage
