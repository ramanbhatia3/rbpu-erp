const mongoose = require('mongoose')

const feeBreakdownSchema = new mongoose.Schema(
  {
    academic: { type: Number, default: 0, min: 0 },
    hostel: { type: Number, default: 0, min: 0 },
    transportation: { type: Number, default: 0, min: 0 },
    exam: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
)

// Records offline fee submission receipts and student receipt claims/complaints.
const feeReceiptSchema = new mongoose.Schema(
  {
    receiptNo: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 60,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    semester: {
      type: Number,
      required: true,
      min: 1,
      max: 8,
    },
    requestType: {
      type: String,
      enum: ['receipt_claim', 'fee_complaint', 'admin_entry'],
      default: 'admin_entry',
    },
    source: {
      type: String,
      enum: ['admin', 'student_claim'],
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    amounts: {
      type: feeBreakdownSchema,
      default: () => ({}),
    },
    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentMode: {
      type: String,
      enum: ['cash', 'challan', 'dd', 'upi_counter', 'card_counter', 'other'],
      default: 'cash',
    },
    paidDate: {
      type: Date,
      default: Date.now,
    },
    remarks: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    adminRemarks: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    verifiedAt: {
      type: Date,
    },
  },
  { timestamps: true },
)

feeReceiptSchema.index(
  { receiptNo: 1 },
  {
    unique: true,
    partialFilterExpression: {
      receiptNo: { $exists: true, $gt: '' },
      status: { $in: ['pending', 'approved'] },
    },
  },
)
feeReceiptSchema.index({ student: 1, semester: 1, createdAt: -1 })
feeReceiptSchema.index({ status: 1, createdAt: -1 })

module.exports = mongoose.model('FeeReceipt', feeReceiptSchema)
