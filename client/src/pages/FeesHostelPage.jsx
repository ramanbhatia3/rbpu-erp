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
  feeCategoryOptions,
  feeDiscountOptions,
  feeTypes,
  formatCurrency,
  getComputedAcademicFee,
  getFeePlanLabel,
  getHostelLabel,
  getPaymentModeLabel,
  getStudentSemesterFees,
  paymentModeOptions,
} from '../utils/studentServices'
import { getSemesterTerm } from '../utils/classDisplay'

const hostelOptions = [
  { value: '', label: 'No hostel assigned' },
  { value: 'girls-hostel-a', label: 'Girls Hostel A' },
  { value: 'girls-hostel-b', label: 'Girls Hostel B' },
  { value: 'boys-hostel-a', label: 'Boys Hostel A' },
  { value: 'boys-hostel-b', label: 'Boys Hostel B' },
]

const PAGE_SIZE = 20

function getErrorMessage(error, fallback) {
  return error.response?.data?.message || fallback
}

function getCurrentSemesterRecord(student, semester) {
  return student?.studentServices?.semesterFees?.find(
    (item) => item.semester === Number(semester),
  )
}

function formatShortDate(value) {
  if (!value) return '—'
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

function getSemesterPaidSnapshot(student, semester) {
  const fees = getStudentSemesterFees(student, semester)
  return fees.reduce(
    (acc, item) => ({
      due: acc.due + item.amount,
      paid: acc.paid + item.paid,
      balance: acc.balance + item.balance,
    }),
    { due: 0, paid: 0, balance: 0 },
  )
}

function getFeeStatusMeta(summary) {
  if (summary.balance <= 0) return { key: 'paid', label: 'Paid', color: 'green' }
  if (summary.paid > 0) return { key: 'partial', label: 'Partial', color: 'yellow' }
  return { key: 'unpaid', label: 'Unpaid', color: 'red' }
}

function AdminReceiptSlipModal({ receipt, onClose }) {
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
                  {receipt.student?.name || 'Student'} ({receipt.student?.rollNo || 'No Roll No'})
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
                  {receipt.student?.class?.name || ''} {receipt.student?.department?.code ? `· ${receipt.student.department.code}` : ''}
                </p>
              </div>
              <Badge color={receipt.status === 'approved' ? 'green' : receipt.status === 'pending' ? 'amber' : 'red'}>
                {receipt.status === 'approved' ? 'Verified' : receipt.status === 'pending' ? 'Pending' : 'Rejected'}
              </Badge>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200/70 pt-3 text-xs dark:border-[#242730]">
              <div>
                <p className="text-slate-400">Receipt No</p>
                <p className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white">{receipt.receiptNo || '—'}</p>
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
                <p className="text-slate-400">Receipt Date</p>
                <p className="mt-0.5 font-medium">{formatShortDate(receipt.paidDate || receipt.createdAt)}</p>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#242730]">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-[#101216] dark:text-[#8a919e]">
                <tr>
                  <th className="px-3.5 py-2.5">Fee Component</th>
                  <th className="px-3.5 py-2.5 text-right">Amount</th>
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
                  <td className="px-3.5 py-2.5">Total Amount</td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(receipt.totalAmount || 0)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => window.print()}>Print Slip</Button>
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function StudentFeesHostelModal({ student, defaultSemester, onClose, onStudentUpdated, onReceiptSaved, onViewSlip }) {
  const initialSem = Number(defaultSemester || student.currentSemester || 1)
  const [selectedSem, setSelectedSem] = useState(initialSem)
  const [hostel, setHostel] = useState(student.studentServices?.hostel || '')
  const [hostelRoom, setHostelRoom] = useState(student.studentServices?.hostelRoom || '')
  const [usesTransport, setUsesTransport] = useState(Boolean(student.studentServices?.usesTransport))
  const [feeCategory, setFeeCategory] = useState(student.studentServices?.feeCategory || 'standard')
  const [feeDiscountPercent, setFeeDiscountPercent] = useState(
    String(student.studentServices?.feeDiscountPercent ?? 0),
  )
  const [savingServices, setSavingServices] = useState(false)

  const [paidAmounts, setPaidAmounts] = useState(() => {
    const rec = getCurrentSemesterRecord(student, initialSem)
    return {
      academic: String(rec?.academicPaid || 0),
      hostel: String(rec?.hostelPaid || 0),
      transportation: String(rec?.transportationPaid || 0),
      exam: String(rec?.examPaid || 0),
    }
  })
  const [receiptNo, setReceiptNo] = useState('')
  const [paymentMode, setPaymentMode] = useState('cash')
  const [paidDate, setPaidDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [remarks, setRemarks] = useState('')
  const [savingFees, setSavingFees] = useState(false)

  const [studentReceipts, setStudentReceipts] = useState([])
  const [receiptsLoading, setReceiptsLoading] = useState(true)

  useEffect(() => {
    let active = true
    api.get('/users/fee-receipts', { params: { studentId: student._id } })
      .then(({ data }) => {
        if (active) setStudentReceipts(data.receipts || [])
      })
      .catch(() => {})
      .finally(() => {
        if (active) setReceiptsLoading(false)
      })
    return () => { active = false }
  }, [student._id])

  function switchSemester(semNum) {
    setSelectedSem(semNum)
    const rec = getCurrentSemesterRecord(student, semNum)
    setPaidAmounts({
      academic: String(rec?.academicPaid || 0),
      hostel: String(rec?.hostelPaid || 0),
      transportation: String(rec?.transportationPaid || 0),
      exam: String(rec?.examPaid || 0),
    })
    setReceiptNo('')
    setRemarks('')
  }

  const previewAcademicFee = getComputedAcademicFee({
    feeCategory,
    feeDiscountPercent: Number(feeDiscountPercent),
  })

  const fees = getStudentSemesterFees(student, selectedSem)
  const feeSummary = fees.reduce(
    (acc, fee) => ({
      due: acc.due + fee.amount,
      paid: acc.paid + fee.paid,
      balance: acc.balance + fee.balance,
    }),
    { due: 0, paid: 0, balance: 0 },
  )

  const enteredTotal = feeTypes.reduce((sum, { key }) => sum + (Number(paidAmounts[key]) || 0), 0)
  const paidIncreased = enteredTotal > feeSummary.paid

  function fillFullRemaining() {
    setPaidAmounts(
      Object.fromEntries(fees.map((fee) => [fee.key, String(fee.amount)])),
    )
  }

  async function saveFacilityAndPlan(event) {
    event.preventDefault()
    setSavingServices(true)
    try {
      const payload = {
        hostel,
        hostelRoom: hostel ? hostelRoom.trim() : '',
        usesTransport,
        feeCategory,
        feeDiscountPercent: Number(feeDiscountPercent),
      }
      const { data } = await api.patch(`/users/${student._id}/services`, payload)
      const nextServices = {
        ...(student.studentServices || {}),
        hostel: data.services.hostel,
        hostelRoom: data.services.hostelRoom,
        usesTransport: data.services.usesTransport,
        feeCategory: data.services.feeCategory,
        feeDiscountPercent: data.services.feeDiscountPercent,
        semesterFees: (student.studentServices?.semesterFees || []).map((entry) => {
          const semMatch = data.services.semesters?.find((s) => s.semester === entry.semester)
          if (!semMatch) return entry
          return {
            ...entry,
            assessedAcademic: semMatch.fees.academic.amount,
            assessedHostel: semMatch.fees.hostel.amount,
            assessedTransportation: semMatch.fees.transportation.amount,
            assessedExam: semMatch.fees.exam.amount,
          }
        }),
      }
      if (!hostel) setHostelRoom('')
      onStudentUpdated({ ...student, studentServices: nextServices })
      toast.success(data.message || 'Fee plan, hostel, and transport settings saved.')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to update fee plan and facility settings.'))
    } finally {
      setSavingServices(false)
    }
  }

  async function saveFeePayment(event) {
    event.preventDefault()
    if (paidIncreased && !receiptNo.trim()) {
      toast.error('Enter the unique offline Receipt No for this fee submission.')
      return
    }

    setSavingFees(true)
    try {
      const { data } = await api.patch(`/users/${student._id}/fees/${selectedSem}`, {
        paid: Object.fromEntries(
          feeTypes.map(({ key }) => [key, Math.max(0, Number(paidAmounts[key]) || 0)]),
        ),
        ...(receiptNo.trim() ? { receiptNo: receiptNo.trim().toUpperCase() } : {}),
        paymentMode,
        ...(paidDate ? { paidDate } : {}),
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      })

      const currentServices = student.studentServices || {}
      const semesterFees = [...(currentServices.semesterFees || [])]
      const recordIndex = semesterFees.findIndex((item) => item.semester === Number(selectedSem))
      const updatedRecord = {
        semester: Number(selectedSem),
        academicPaid: Number(paidAmounts.academic) || 0,
        hostelPaid: Number(paidAmounts.hostel) || 0,
        transportationPaid: Number(paidAmounts.transportation) || 0,
        examPaid: Number(paidAmounts.exam) || 0,
        assessedAcademic: fees.find((fee) => fee.key === 'academic').amount,
        assessedHostel: fees.find((fee) => fee.key === 'hostel').amount,
        assessedTransportation: fees.find((fee) => fee.key === 'transportation').amount,
        assessedExam: fees.find((fee) => fee.key === 'exam').amount,
      }
      if (recordIndex >= 0) semesterFees[recordIndex] = updatedRecord
      else semesterFees.push(updatedRecord)

      onStudentUpdated({
        ...student,
        studentServices: { ...currentServices, semesterFees },
      })
      if (data.receipts) setStudentReceipts(data.receipts)
      setReceiptNo('')
      setRemarks('')
      onReceiptSaved()
      toast.success(data.message || `Semester ${selectedSem} payment recorded.`)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Unable to record fee payment.'))
    } finally {
      setSavingFees(false)
    }
  }

  return (
    <Modal
      isOpen
      onClose={() => !savingFees && !savingServices && onClose()}
      title={`Manage Fees & Hostel · ${student.name}`}
      className="max-w-4xl"
    >
      <div className="space-y-6 text-sm text-slate-700 dark:text-[#d1d6e0]">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-[#242730] dark:bg-[#101216]">
          <div>
            <p className="font-semibold text-slate-950 dark:text-white">
              Roll No: {student.rollNo || '—'} · {student.email}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
              {student.class?.name || student.program || 'Class not assigned'}
              {student.currentSemester ? ` · Active Sem ${student.currentSemester}` : ''}
              {student.department?.code ? ` · ${student.department.code}` : ''}
            </p>
          </div>
          <Badge color="blue">{getFeePlanLabel(student.studentServices)}</Badge>
        </div>

        <form onSubmit={saveFacilityAndPlan} className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-[#242730]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-[#f1f3f6]">
                1. Fee Plan, Scholarship Discount, Hostel &amp; Transport
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                Computed Academic Fee: <span className="font-bold text-blue-700 dark:text-blue-400">{formatCurrency(previewAcademicFee)} / sem</span>
                {' · '}Hostel {hostel ? '₹20,000' : '₹0'} · Transport {usesTransport ? '₹15,000' : '₹0'} · Exam ₹1,500
              </p>
            </div>
            <Button type="submit" disabled={savingServices || savingFees}>
              {savingServices ? 'Saving...' : 'Save Plan & Facilities'}
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Select
              id="modal-fee-category"
              label="Academic Fee Plan"
              value={feeCategory}
              onChange={(event) => setFeeCategory(event.target.value)}
              options={feeCategoryOptions.map((item) => ({ value: item.value, label: item.label }))}
            />
            <Select
              id="modal-fee-discount"
              label="Discount Eligibility"
              value={feeDiscountPercent}
              onChange={(event) => setFeeDiscountPercent(event.target.value)}
              options={feeDiscountOptions.map((item) => ({ value: item.value, label: item.label }))}
            />
            <Select
              id="modal-hostel"
              label="Hostel Assignment"
              value={hostel}
              onChange={(event) => {
                const nextHostel = event.target.value
                setHostel(nextHostel)
                if (!nextHostel) setHostelRoom('')
              }}
              options={hostelOptions}
            />
            <Input
              id="modal-hostel-room"
              label="Hostel Room"
              placeholder="e.g. A-204"
              maxLength={30}
              disabled={!hostel}
              value={hostelRoom}
              onChange={(event) => setHostelRoom(event.target.value)}
            />
            <label className="sm:col-span-2 flex items-center gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium dark:border-[#2b2e36] dark:bg-[#101216]">
              <input
                type="checkbox"
                checked={usesTransport}
                onChange={(event) => setUsesTransport(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>
                University Transport Facility (₹15,000 / semester)
              </span>
            </label>
          </div>
        </form>

        <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-[#242730]">
          <h3 className="font-bold text-slate-900 dark:text-[#f1f3f6]">
            2. Semester Fee Status (Select Semester to Record Payment &amp; Receipt)
          </h3>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
            {Array.from({ length: 8 }, (_, idx) => idx + 1).map((semNum) => {
              const snap = getSemesterPaidSnapshot(student, semNum)
              const active = selectedSem === semNum
              const isPaid = snap.balance <= 0
              const isPartial = snap.paid > 0 && snap.balance > 0
              const isFuture = student.currentSemester && semNum > student.currentSemester && snap.paid === 0
              return (
                <button
                  key={semNum}
                  type="button"
                  onClick={() => switchSemester(semNum)}
                  className={`rounded-xl border px-2 py-2 text-center text-xs font-semibold transition ${
                    active
                      ? 'border-blue-600 bg-blue-50 text-blue-800 ring-2 ring-blue-600/20 dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                      : isPaid
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
                        : isPartial
                          ? 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300'
                          : isFuture
                            ? 'border-slate-200 bg-slate-50 text-slate-500 dark:border-[#242730] dark:bg-[#101216] dark:text-[#8a919e]'
                            : 'border-rose-200 bg-rose-50/70 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300'
                  }`}
                >
                  <div>Sem {semNum}</div>
                  <div className="mt-0.5 text-[10px]">
                    {isPaid ? 'Paid' : isPartial ? 'Partial' : isFuture ? 'Future' : 'Due'}
                  </div>
                </button>
              )
            })}
          </div>

          <form onSubmit={saveFeePayment} className="space-y-4 border-t border-slate-100 pt-4 dark:border-[#242730]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold text-slate-900 dark:text-[#f1f3f6]">
                  Semester {selectedSem} · {getSemesterTerm(selectedSem)}
                </p>
                <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                  Due {formatCurrency(feeSummary.due)} · Currently Paid {formatCurrency(feeSummary.paid)} · Balance{' '}
                  <span className="font-bold">{formatCurrency(feeSummary.balance)}</span>
                </p>
              </div>
              {feeSummary.balance > 0 && (
                <Button type="button" variant="secondary" onClick={fillFullRemaining}>
                  Mark Full Balance Paid
                </Button>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {fees.map((fee) => (
                <Input
                  key={fee.key}
                  id={`modal-paid-${selectedSem}-${fee.key}`}
                  label={`${fee.label} (due ${formatCurrency(fee.amount)})`}
                  type="number"
                  min="0"
                  max={fee.amount}
                  step="0.01"
                  value={paidAmounts[fee.key]}
                  onChange={(event) =>
                    setPaidAmounts((curr) => ({ ...curr, [fee.key]: event.target.value }))
                  }
                />
              ))}
            </div>

            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-4 dark:border-[#242730] dark:bg-[#101216]">
              <Input
                id="modal-receipt-no"
                label={paidIncreased ? 'Unique Offline Receipt No *' : 'Offline Receipt No (optional)'}
                placeholder="e.g. RBPU-2026-0142"
                maxLength={60}
                required={paidIncreased}
                value={receiptNo}
                onChange={(event) => setReceiptNo(event.target.value.toUpperCase())}
              />
              <Select
                id="modal-payment-mode"
                label="Payment Mode"
                value={paymentMode}
                onChange={(event) => setPaymentMode(event.target.value)}
                options={paymentModeOptions}
              />
              <Input
                id="modal-paid-date"
                label="Receipt Date"
                type="date"
                value={paidDate}
                onChange={(event) => setPaidDate(event.target.value)}
              />
              <Input
                id="modal-payment-remarks"
                label="Remarks"
                placeholder="Counter ref / note"
                maxLength={200}
                value={remarks}
                onChange={(event) => setRemarks(event.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500 dark:text-[#8a919e]">
                {paidIncreased
                  ? `Adding ${formatCurrency(enteredTotal - feeSummary.paid)} under unique offline receipt ${receiptNo || '...'}`
                  : `Total recorded for Sem ${selectedSem}: ${formatCurrency(enteredTotal)}`}
              </p>
              <Button type="submit" disabled={savingFees || savingServices}>
                {savingFees ? 'Saving...' : 'Save Payment & Receipt'}
              </Button>
            </div>
          </form>
        </div>

        <div className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-[#242730]">
          <h3 className="font-bold text-slate-900 dark:text-[#f1f3f6]">
            3. Student Fee Receipts &amp; Requests
          </h3>
          {receiptsLoading ? (
            <Loader label="Loading receipts..." />
          ) : studentReceipts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-[#8a919e]">No offline receipts recorded for this student yet.</p>
          ) : (
            <div className="space-y-2">
              {studentReceipts.map((r) => (
                <div
                  key={r._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs dark:border-[#242730]"
                >
                  <div>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {r.receiptNo || 'FEE-QUERY'}
                    </span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span>Sem {r.semester}</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="font-semibold">{formatCurrency(r.totalAmount || 0)}</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-500 dark:text-[#8a919e]">{formatShortDate(r.paidDate || r.createdAt)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge color={r.status === 'approved' ? 'green' : r.status === 'pending' ? 'amber' : 'red'}>
                      {r.status}
                    </Badge>
                    <Button className="px-2.5 py-1 text-xs" variant="secondary" onClick={() => onViewSlip(r)}>
                      Slip
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

function ReviewReceiptModal({ receipt, onClose, onReviewed }) {
  const [receiptNo, setReceiptNo] = useState(receipt.receiptNo || '')
  const [amounts, setAmounts] = useState(() =>
    Object.fromEntries(
      feeTypes.map(({ key }) => [key, String(receipt.amounts?.[key] || 0)]),
    ),
  )
  const [adminRemarks, setAdminRemarks] = useState('')
  const [submitting, setSubmitting] = useState('')

  const student = receipt.student
  const semFees = student ? getStudentSemesterFees(student, receipt.semester) : []
  const approvedTotal = feeTypes.reduce((sum, { key }) => sum + (Number(amounts[key]) || 0), 0)

  async function submitDecision(action) {
    if (action === 'approve') {
      if (!receiptNo.trim()) {
        toast.error('Confirm or enter the unique offline receipt number before approving.')
        return
      }
      if (approvedTotal <= 0) {
        toast.error('Approved fee total must be greater than ₹0.')
        return
      }
    }

    setSubmitting(action)
    try {
      const payload = {
        action,
        ...(receiptNo.trim() ? { receiptNo: receiptNo.trim().toUpperCase() } : {}),
        amounts: Object.fromEntries(
          feeTypes.map(({ key }) => [key, Math.max(0, Number(amounts[key]) || 0)]),
        ),
        ...(adminRemarks.trim() ? { adminRemarks: adminRemarks.trim() } : {}),
      }
      const { data } = await api.patch(`/users/fee-receipts/${receipt._id}/review`, payload)
      toast.success(data.message)
      onReviewed(data)
    } catch (error) {
      toast.error(getErrorMessage(error, `Unable to ${action} fee request.`))
    } finally {
      setSubmitting('')
    }
  }

  return (
    <Modal
      isOpen
      onClose={() => !submitting && onClose()}
      title={`Review Student Fee Request · Sem ${receipt.semester}`}
      className="max-w-2xl"
    >
      <div className="space-y-4 text-sm text-slate-700 dark:text-[#d1d6e0]">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-[#242730] dark:bg-[#101216]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-bold text-slate-950 dark:text-white">
                {student?.name || 'Student'} ({student?.rollNo || 'No Roll No'})
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
                {student?.class?.name || ''} · {getPaymentModeLabel(receipt.paymentMode)} · {formatShortDate(receipt.paidDate || receipt.createdAt)}
              </p>
            </div>
            <Badge color={receipt.requestType === 'fee_complaint' ? 'amber' : 'blue'}>
              {receipt.requestType === 'fee_complaint' ? 'Fee Complaint' : 'Offline Receipt Claim'}
            </Badge>
          </div>
          {receipt.remarks && (
            <p className="mt-2.5 border-t border-slate-200/70 pt-2 text-xs text-slate-700 dark:border-[#242730] dark:text-[#d1d6e0]">
              <span className="font-semibold">Student Note:</span> {receipt.remarks}
            </p>
          )}
        </div>

        <Input
          id="review-receipt-no"
          label="Verified Unique Offline Receipt No *"
          placeholder="e.g. RBPU-2026-00412"
          maxLength={60}
          value={receiptNo}
          onChange={(event) => setReceiptNo(event.target.value.toUpperCase())}
        />

        <div className="space-y-2 rounded-xl border border-slate-200 p-3.5 dark:border-[#242730]">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
            Amount to Credit as Paid (Semester {receipt.semester})
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {feeTypes.map(({ key, label }) => {
              const bal = semFees.find((f) => f.key === key)?.balance ?? 0
              return (
                <Input
                  key={key}
                  id={`review-amount-${key}`}
                  label={`${label} (remaining ${formatCurrency(bal)})`}
                  type="number"
                  min="0"
                  max={bal}
                  step="0.01"
                  value={amounts[key]}
                  onChange={(event) =>
                    setAmounts((curr) => ({ ...curr, [key]: event.target.value }))
                  }
                />
              )
            })}
          </div>
          <p className="text-xs font-semibold">Total to mark paid: {formatCurrency(approvedTotal)}</p>
        </div>

        <Input
          id="review-admin-remarks"
          label="Verification / Rejection Remarks"
          placeholder="e.g. Verified in offline accounts ledger"
          maxLength={400}
          value={adminRemarks}
          onChange={(event) => setAdminRemarks(event.target.value)}
        />

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={Boolean(submitting)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => submitDecision('reject')}
            disabled={Boolean(submitting)}
          >
            {submitting === 'reject' ? 'Rejecting...' : 'Reject Request'}
          </Button>
          <Button
            onClick={() => submitDecision('approve')}
            disabled={Boolean(submitting)}
          >
            {submitting === 'approve' ? 'Verifying...' : 'Verify & Mark Paid'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function FeesHostelPage() {
  const [activeTab, setActiveTab] = useState('students')
  const [students, setStudents] = useState([])
  const [departments, setDepartments] = useState([])
  const [classes, setClasses] = useState([])
  const [receipts, setReceipts] = useState([])
  const [pendingCount, setPendingCount] = useState(0)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [departmentFilter, setDepartmentFilter] = useState('')
  const [classFilter, setClassFilter] = useState('')
  const [planFilter, setPlanFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const [receiptStatusFilter, setReceiptStatusFilter] = useState('pending')
  const [receiptSourceFilter, setReceiptSourceFilter] = useState('all')
  const [receiptSearch, setReceiptSearch] = useState('')
  const [receiptsReloadKey, setReceiptsReloadKey] = useState(0)

  const [selectedStudentId, setSelectedStudentId] = useState(null)
  const [reviewingReceipt, setReviewingReceipt] = useState(null)
  const [slipReceipt, setSlipReceipt] = useState(null)

  const loadReceipts = useCallback(() => {
    setReceiptsReloadKey((k) => k + 1)
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([
      api.get('/users', { params: { role: 'student' } }),
      api.get('/departments'),
      api.get('/classes'),
    ])
      .then(([studentsRes, deptsRes, classesRes]) => {
        if (!active) return
        setStudents(studentsRes.data.users || [])
        setDepartments(deptsRes.data.departments || [])
        setClasses(classesRes.data.classes || [])
        setError('')
      })
      .catch((requestError) => {
        if (!active) return
        const message = getErrorMessage(requestError, 'Unable to load fee and hostel directory.')
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    api.get('/users/fee-receipts', {
      params: {
        status: receiptStatusFilter,
        source: receiptSourceFilter,
        ...(receiptSearch.trim() ? { search: receiptSearch.trim() } : {}),
      },
    })
      .then(({ data }) => {
        if (!active) return
        setReceipts(data.receipts || [])
        setPendingCount(Number(data.pendingCount || 0))
      })
      .catch(() => {})
    return () => { active = false }
  }, [receiptStatusFilter, receiptSourceFilter, receiptSearch, receiptsReloadKey])

  const kpiStats = useMemo(() => {
    let totalDueUpToSem = 0
    let totalPaidUpToSem = 0
    let unpaidCurrentCount = 0
    let concessionCount = 0

    for (const s of students) {
      const cat = s.studentServices?.feeCategory || 'standard'
      const disc = Number(s.studentServices?.feeDiscountPercent || 0)
      if (cat !== 'standard' || disc > 0) concessionCount += 1

      const curSem = s.currentSemester || 8
      for (let sem = 1; sem <= curSem; sem += 1) {
        const snap = getSemesterPaidSnapshot(s, sem)
        totalDueUpToSem += snap.due
        totalPaidUpToSem += snap.paid
      }
      if (s.currentSemester) {
        const curSnap = getSemesterPaidSnapshot(s, s.currentSemester)
        if (curSnap.balance > 0) unpaidCurrentCount += 1
      }
    }

    return {
      totalStudents: students.length,
      totalDueUpToSem,
      totalPaidUpToSem,
      totalBalanceUpToSem: Math.max(0, totalDueUpToSem - totalPaidUpToSem),
      unpaidCurrentCount,
      concessionCount,
    }
  }, [students])

  const filteredClasses = useMemo(
    () => classes.filter((item) => !departmentFilter || item.department?._id === departmentFilter),
    [classes, departmentFilter],
  )

  const filteredStudents = useMemo(() => {
    const term = search.trim().toLowerCase()
    return students.filter((student) => {
      if (departmentFilter && (student.department?._id || student.department) !== departmentFilter) {
        return false
      }
      if (classFilter && (student.class?._id || student.class) !== classFilter) {
        return false
      }
      if (planFilter) {
        const cat = student.studentServices?.feeCategory || 'standard'
        const disc = String(student.studentServices?.feeDiscountPercent || 0)
        if (planFilter === '10' || planFilter === '20') {
          if (disc !== planFilter) return false
        } else if (cat !== planFilter) {
          return false
        }
      }
      if (statusFilter) {
        const checkSem = student.currentSemester || 1
        const snap = getSemesterPaidSnapshot(student, checkSem)
        const meta = getFeeStatusMeta(snap)
        if (meta.key !== statusFilter) return false
      }
      if (term) {
        const match = [student.name, student.email, student.rollNo, student.department?.code]
          .some((val) => String(val || '').toLowerCase().includes(term))
        if (!match) return false
      }
      return true
    })
  }, [students, departmentFilter, classFilter, planFilter, statusFilter, search])

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paginatedStudents = useMemo(
    () => filteredStudents.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredStudents, safePage],
  )

  const selectedStudent = useMemo(
    () => students.find((s) => s._id === selectedStudentId) || null,
    [students, selectedStudentId],
  )

  function updateStudentInList(updatedStudent) {
    setStudents((current) =>
      current.map((s) => (s._id === updatedStudent._id ? updatedStudent : s)),
    )
  }

  function handleRequestReviewed(data) {
    const reviewedReceipt = data.receipt
    const reviewedStudentId = reviewedReceipt?.student?._id || reviewedReceipt?.student
    if (reviewedReceipt && reviewedStudentId && data.services) {
      setStudents((current) =>
        current.map((student) => {
          if (String(student._id) !== String(reviewedStudentId)) return student
          const semesterFees = (student.studentServices?.semesterFees || []).map((entry) => ({ ...entry }))
          const semMatch = data.services.semesters?.find((s) => s.semester === reviewedReceipt.semester)
          if (semMatch) {
            const idx = semesterFees.findIndex((item) => item.semester === reviewedReceipt.semester)
            const nextEntry = {
              semester: reviewedReceipt.semester,
              academicPaid: semMatch.fees.academic.paid,
              hostelPaid: semMatch.fees.hostel.paid,
              transportationPaid: semMatch.fees.transportation.paid,
              examPaid: semMatch.fees.exam.paid,
              assessedAcademic: semMatch.fees.academic.amount,
              assessedHostel: semMatch.fees.hostel.amount,
              assessedTransportation: semMatch.fees.transportation.amount,
              assessedExam: semMatch.fees.exam.amount,
            }
            if (idx >= 0) semesterFees[idx] = nextEntry
            else semesterFees.push(nextEntry)
          }
          return {
            ...student,
            studentServices: {
              ...(student.studentServices || {}),
              semesterFees,
            },
          }
        }),
      )
    }
    setReviewingReceipt(null)
    loadReceipts()
  }

  const studentColumns = [
    {
      key: 'name',
      label: 'Student',
      render: (student) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-[#f1f3f6]">{student.name}</p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
            {student.rollNo || 'No Roll'} · {student.email}
          </p>
        </div>
      ),
    },
    {
      key: 'classSem',
      label: 'Class · Sem',
      render: (student) => (
        <div>
          <p className="font-medium text-slate-800 dark:text-[#e2e6ed]">
            {student.class?.name || student.program || '—'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
            {student.currentSemester ? `Sem ${student.currentSemester}` : student.academicStatus || '—'}
            {student.department?.code ? ` · ${student.department.code}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'plan',
      label: 'Fee Plan',
      render: (student) => {
        const academicAmt = getComputedAcademicFee(student.studentServices)
        const label = getFeePlanLabel(student.studentServices)
        const hasConcession =
          (student.studentServices?.feeCategory && student.studentServices.feeCategory !== 'standard') ||
          Number(student.studentServices?.feeDiscountPercent || 0) > 0
        return (
          <div>
            <Badge color={hasConcession ? 'purple' : 'slate'}>{label}</Badge>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
              Acad: {formatCurrency(academicAmt)}/sem
            </p>
          </div>
        )
      },
    },
    {
      key: 'facility',
      label: 'Hostel & Transport',
      render: (student) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-[#d1d6e0]">
            {getHostelLabel(student.studentServices?.hostel)}
            {student.studentServices?.hostel && student.studentServices?.hostelRoom
              ? ` (${student.studentServices.hostelRoom})`
              : ''}
          </p>
          <p className="mt-0.5 text-slate-500 dark:text-[#8a919e]">
            {student.studentServices?.usesTransport ? 'Transport Active' : 'No Transport'}
          </p>
        </div>
      ),
    },
    {
      key: 'currentFeeStatus',
      label: 'Current Sem Fee',
      render: (student) => {
        const sem = student.currentSemester || 1
        const snap = getSemesterPaidSnapshot(student, sem)
        const meta = getFeeStatusMeta(snap)
        return (
          <div>
            <div className="flex items-center gap-2">
              <Badge color={meta.color}>{meta.label}</Badge>
              <span className="text-xs font-semibold tabular-nums">Sem {sem}</span>
            </div>
            <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-[#8a919e]">
              Paid {formatCurrency(snap.paid)} / {formatCurrency(snap.due)}
            </p>
          </div>
        )
      },
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (student) => (
        <Button
          variant="secondary"
          className="px-3 py-1.5"
          onClick={() => setSelectedStudentId(student._id)}
        >
          Manage Fees &amp; Hostel
        </Button>
      ),
    },
  ]

  const receiptColumns = [
    {
      key: 'receiptNo',
      label: 'Receipt / Type',
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-bold text-slate-900 dark:text-[#f1f3f6]">
            {row.receiptNo || 'COMPLAINT / QUERY'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8a919e]">
            {row.source === 'student_claim'
              ? row.requestType === 'fee_complaint'
                ? 'Student Fee Complaint'
                : 'Student Receipt Claim'
              : 'Admin Submission'}
          </p>
        </div>
      ),
    },
    {
      key: 'student',
      label: 'Student',
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-[#f1f3f6]">
            {row.student?.name || 'Student'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8a919e]">
            {row.student?.rollNo || '—'} · {row.student?.class?.name || ''}
          </p>
        </div>
      ),
    },
    {
      key: 'semester',
      label: 'Sem & Mode',
      render: (row) => (
        <div className="text-xs">
          <Badge color="blue">Sem {row.semester}</Badge>
          <p className="mt-1 text-slate-500 dark:text-[#8a919e]">
            {getPaymentModeLabel(row.paymentMode)} · {formatShortDate(row.paidDate || row.createdAt)}
          </p>
        </div>
      ),
    },
    {
      key: 'totalAmount',
      label: 'Amount & Notes',
      render: (row) => (
        <div className="max-w-xs text-xs">
          <p className="font-bold tabular-nums text-slate-900 dark:text-white">
            {formatCurrency(row.totalAmount || 0)}
          </p>
          {row.remarks && (
            <p className="mt-0.5 line-clamp-2 text-slate-500 dark:text-[#8a919e]">{row.remarks}</p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <div>
          <Badge color={row.status === 'approved' ? 'green' : row.status === 'pending' ? 'amber' : 'red'}>
            {row.status === 'approved' ? 'Verified & Paid' : row.status === 'pending' ? 'Pending Check' : 'Rejected'}
          </Badge>
          {row.adminRemarks && (
            <p className="mt-1 text-[11px] text-slate-500 dark:text-[#8a919e]">{row.adminRemarks}</p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="flex flex-wrap gap-2">
          {row.status === 'pending' && (
            <Button className="px-3 py-1.5" onClick={() => setReviewingReceipt(row)}>
              Review &amp; Verify
            </Button>
          )}
          <Button variant="secondary" className="px-3 py-1.5" onClick={() => setSlipReceipt(row)}>
            View Slip
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-950 dark:text-[#f1f3f6]">
            Fees, Concessions &amp; Hostel Management
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[#8a919e]">
            Standard plan: Academic ₹50,000 · Hostel ₹20,000 · Transport ₹15,000 · Exam ₹1,500 per sem. Manage concessions (No Father ₹25,000, No Parent ₹10,000, 10%/20% off), unique offline receipts, and student claims.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
            Students &amp; Concessions
          </p>
          <p className="mt-2 text-2xl font-extrabold text-slate-950 dark:text-[#f1f3f6]">
            {kpiStats.totalStudents}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
            {kpiStats.concessionCount} with concession / discount plan
          </p>
        </Card>
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
            Collected (Up to Current Sem)
          </p>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatCurrency(kpiStats.totalPaidUpToSem)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
            Out of {formatCurrency(kpiStats.totalDueUpToSem)} assessed
          </p>
        </Card>
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
            Current Sem Pending Dues
          </p>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-amber-700 dark:text-amber-400">
            {formatCurrency(kpiStats.totalBalanceUpToSem)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8a919e]">
            {kpiStats.unpaidCurrentCount} students with current sem due
          </p>
        </Card>
        <Card
          className={`cursor-pointer transition hover:border-blue-500/60 ${
            pendingCount > 0 ? 'border-amber-300 dark:border-amber-500/40' : ''
          }`}
          onClick={() => setActiveTab('receipts')}
        >
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8a919e]">
            Student Receipt Claims
          </p>
          <p className="mt-2 text-2xl font-extrabold text-slate-950 dark:text-[#f1f3f6]">
            {pendingCount} Pending
          </p>
          <p className="mt-1 text-xs font-medium text-blue-700 dark:text-blue-400">
            Click to verify offline receipts &rarr;
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-[#242730]">
        <button
          type="button"
          onClick={() => setActiveTab('students')}
          className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === 'students'
              ? 'bg-slate-900 text-white dark:bg-blue-600'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#1a1d24] dark:text-[#b5bcc9]'
          }`}
        >
          Student Fees &amp; Hostel ({filteredStudents.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('receipts')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === 'receipts'
              ? 'bg-slate-900 text-white dark:bg-blue-600'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#1a1d24] dark:text-[#b5bcc9]'
          }`}
        >
          <span>Offline Receipts &amp; Student Claims</span>
          {pendingCount > 0 && (
            <Badge color="amber">{pendingCount}</Badge>
          )}
        </button>
      </div>

      {activeTab === 'students' ? (
        <>
          <Card className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Select
                id="fee-dept-filter"
                label="Department"
                value={departmentFilter}
                onChange={(event) => {
                  setDepartmentFilter(event.target.value)
                  setClassFilter('')
                  setPage(1)
                }}
                options={[
                  { value: '', label: 'All departments' },
                  ...departments.map((d) => ({ value: d._id, label: d.name })),
                ]}
              />
              <Select
                id="fee-class-filter"
                label="Class"
                value={classFilter}
                disabled={!departmentFilter}
                onChange={(event) => {
                  setClassFilter(event.target.value)
                  setPage(1)
                }}
                options={[
                  { value: '', label: departmentFilter ? 'All classes' : 'Choose department first' },
                  ...filteredClasses.map((c) => ({
                    value: c._id,
                    label: `${c.name} · Sem ${c.semester}${c.section ? ` · Sec ${c.section}` : ''}`,
                  })),
                ]}
              />
              <Select
                id="fee-plan-filter"
                label="Fee Plan / Discount"
                value={planFilter}
                onChange={(event) => {
                  setPlanFilter(event.target.value)
                  setPage(1)
                }}
                options={[
                  { value: '', label: 'All fee plans' },
                  { value: 'standard', label: 'Standard Plan (₹50,000)' },
                  { value: 'no_father', label: 'No Father (₹25,000)' },
                  { value: 'no_parent', label: 'No Parent (₹10,000)' },
                  { value: '10', label: '10% Discount Eligible' },
                  { value: '20', label: '20% Discount Eligible' },
                ]}
              />
              <Select
                id="fee-status-filter"
                label="Current Sem Status"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value)
                  setPage(1)
                }}
                options={[
                  { value: '', label: 'All fee statuses' },
                  { value: 'unpaid', label: 'Unpaid current sem' },
                  { value: 'partial', label: 'Partially paid' },
                  { value: 'paid', label: 'Paid in full' },
                ]}
              />
            </div>
            <Input
              id="fee-student-search"
              label="Search student"
              type="search"
              placeholder="Search by roll number, student name, or email..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
            />
          </Card>

          {loading ? (
            <Card><Loader label="Loading student fee and hostel records..." /></Card>
          ) : error ? (
            <EmptyState title="Student records unavailable" message={error} />
          ) : paginatedStudents.length ? (
            <div className="space-y-4">
              <Card className="overflow-hidden p-0">
                <Table
                  borderless
                  stickyFirstCol
                  columns={studentColumns}
                  rows={paginatedStudents}
                  getRowKey={(student) => student._id}
                />
              </Card>
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600 dark:text-[#8a919e]">
                <p>
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredStudents.length)} of {filteredStudents.length} students
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <span className="px-2 font-semibold text-slate-900 dark:text-white">
                    Page {safePage} / {totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <EmptyState title="No students match your filters" message="Adjust the department, plan, status, or search term." />
          )}
        </>
      ) : (
        <div className="space-y-4">
          <Card className="grid gap-4 sm:grid-cols-3">
            <Select
              id="receipt-status-filter"
              label="Verification Status"
              value={receiptStatusFilter}
              onChange={(event) => setReceiptStatusFilter(event.target.value)}
              options={[
                { value: 'pending', label: 'Pending Admin Verification' },
                { value: 'approved', label: 'Verified & Paid' },
                { value: 'rejected', label: 'Rejected' },
                { value: 'all', label: 'All statuses' },
              ]}
            />
            <Select
              id="receipt-source-filter"
              label="Source"
              value={receiptSourceFilter}
              onChange={(event) => setReceiptSourceFilter(event.target.value)}
              options={[
                { value: 'all', label: 'All sources' },
                { value: 'student_claim', label: 'Student Claims & Complaints' },
                { value: 'admin', label: 'Admin Entries' },
              ]}
            />
            <Input
              id="receipt-search"
              label="Search Receipt / Student"
              type="search"
              placeholder="Receipt no, student name, or roll no..."
              value={receiptSearch}
              onChange={(event) => setReceiptSearch(event.target.value)}
            />
          </Card>

          <Card className="overflow-hidden p-0">
            <Table
              borderless
              stickyFirstCol
              columns={receiptColumns}
              rows={receipts}
              getRowKey={(row) => row._id}
              emptyMessage="No matching fee receipts or student requests found."
            />
          </Card>
        </div>
      )}

      {selectedStudent && (
        <StudentFeesHostelModal
          key={selectedStudent._id}
          student={selectedStudent}
          defaultSemester={selectedStudent.currentSemester || 1}
          onClose={() => setSelectedStudentId(null)}
          onStudentUpdated={updateStudentInList}
          onReceiptSaved={loadReceipts}
          onViewSlip={setSlipReceipt}
        />
      )}

      {reviewingReceipt && (
        <ReviewReceiptModal
          key={reviewingReceipt._id}
          receipt={reviewingReceipt}
          onClose={() => setReviewingReceipt(null)}
          onReviewed={handleRequestReviewed}
        />
      )}

      <AdminReceiptSlipModal
        receipt={slipReceipt}
        onClose={() => setSlipReceipt(null)}
      />
    </div>
  )
}

export default FeesHostelPage
