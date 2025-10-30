const mongoose = require('mongoose');

const inventoryTransactionSchema = new mongoose.Schema({
  item: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InventoryItem',
    required: true
  },
  type: {
    type: String,
    enum: ['restock', 'dispense', 'adjustment'],
    required: true
  },
  quantity: {
    type: Number,
    required: [true, 'Quantity is required'],
    min: [0, 'Quantity cannot be negative']
  },
  quantityChange: {
    type: Number,
    required: [true, 'Quantity change is required']
  },
  previousQuantity: {
    type: Number,
    min: [0, 'Previous quantity cannot be negative']
  },
  newQuantity: {
    type: Number,
    min: [0, 'New quantity cannot be negative']
  },
  note: {
    type: String,
    maxlength: [500, 'Note cannot exceed 500 characters']
  },
  batchNumber: {
    type: String,
    trim: true,
    maxlength: [100, 'Batch number cannot exceed 100 characters']
  },
  expiryDate: {
    type: Date
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

inventoryTransactionSchema.index({ item: 1, createdAt: -1 });
inventoryTransactionSchema.index({ type: 1, createdAt: -1 });

module.exports = mongoose.model('InventoryTransaction', inventoryTransactionSchema);
