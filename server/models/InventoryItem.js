const mongoose = require('mongoose');

const inventoryItemSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Medication name is required'],
    trim: true,
    maxlength: [150, 'Medication name cannot exceed 150 characters']
  },
  sku: {
    type: String,
    required: [true, 'SKU is required'],
    unique: true,
    trim: true,
    uppercase: true,
    maxlength: [50, 'SKU cannot exceed 50 characters']
  },
  description: {
    type: String,
    maxlength: [1000, 'Description cannot exceed 1000 characters']
  },
  category: {
    type: String,
    trim: true,
    maxlength: [100, 'Category cannot exceed 100 characters']
  },
  unit: {
    type: String,
    default: 'unit',
    trim: true,
    maxlength: [50, 'Unit cannot exceed 50 characters']
  },
  quantity: {
    type: Number,
    default: 0,
    min: [0, 'Quantity cannot be negative']
  },
  reorderLevel: {
    type: Number,
    default: 0,
    min: [0, 'Reorder level cannot be negative']
  },
  price: {
    type: Number,
    default: 0,
    min: [0, 'Price cannot be negative']
  },
  batchNumber: {
    type: String,
    trim: true,
    maxlength: [100, 'Batch number cannot exceed 100 characters']
  },
  expiryDate: {
    type: Date
  },
  supplier: {
    name: {
      type: String,
      trim: true,
      maxlength: [150, 'Supplier name cannot exceed 150 characters']
    },
    contact: {
      type: String,
      trim: true,
      maxlength: [150, 'Supplier contact cannot exceed 150 characters']
    },
    phone: {
      type: String,
      trim: true,
      maxlength: [30, 'Supplier phone cannot exceed 30 characters']
    },
    email: {
      type: String,
      trim: true,
      match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please enter a valid supplier email']
    }
  },
  status: {
    type: String,
    enum: ['active', 'inactive'],
    default: 'active'
  },
  lastRestockedAt: {
    type: Date
  },
  lastDispensedAt: {
    type: Date
  },
  notes: {
    type: String,
    maxlength: [1000, 'Notes cannot exceed 1000 characters']
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

inventoryItemSchema.virtual('isLowStock').get(function() {
  if (this.reorderLevel === undefined || this.reorderLevel === null) {
    return false;
  }
  return this.quantity <= this.reorderLevel;
});

inventoryItemSchema.virtual('isExpired').get(function() {
  if (!this.expiryDate) {
    return false;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return this.expiryDate < today;
});

inventoryItemSchema.index({ sku: 1 }, { unique: true });
inventoryItemSchema.index({ status: 1 });
inventoryItemSchema.index({ expiryDate: 1 });
inventoryItemSchema.index({ name: 'text', sku: 'text', category: 'text' });

module.exports = mongoose.model('InventoryItem', inventoryItemSchema);
