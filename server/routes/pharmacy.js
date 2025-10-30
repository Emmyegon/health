const express = require('express');
const InventoryItem = require('../models/InventoryItem');
const InventoryTransaction = require('../models/InventoryTransaction');
const { protect, authorize } = require('../middleware/auth');
const {
  validateInventoryItemCreate,
  validateInventoryItemUpdate,
  validateInventoryAdjustment,
  validatePagination,
  validateObjectId
} = require('../middleware/validation');

const router = express.Router();

// Protect all pharmacy routes and restrict to admins and doctors
router.use(protect);
router.use(authorize('admin', 'doctor'));

// @desc    Get inventory summary metrics
// @route   GET /api/pharmacy/inventory/summary
// @access  Private (Admin/Doctor)
router.get('/inventory/summary', async (req, res) => {
  try {
    const [totals, lowStockCount, expiredCount, inventoryValue] = await Promise.all([
      InventoryItem.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 }
          }
        }
      ]),
      InventoryItem.countDocuments({
        status: 'active',
        $expr: { $lte: ['$quantity', '$reorderLevel'] }
      }),
      InventoryItem.countDocuments({
        status: 'active',
        expiryDate: { $exists: true, $ne: null, $lt: new Date() }
      }),
      InventoryItem.aggregate([
        {
          $group: {
            _id: null,
            totalQuantity: { $sum: '$quantity' },
            totalValue: { $sum: { $multiply: ['$quantity', '$price'] } }
          }
        }
      ])
    ]);

    const summary = {
      totalActiveItems: totals.find(item => item._id === 'active')?.count || 0,
      totalInactiveItems: totals.find(item => item._id === 'inactive')?.count || 0,
      lowStockCount,
      expiredCount,
      totalQuantity: inventoryValue[0]?.totalQuantity || 0,
      totalValue: inventoryValue[0]?.totalValue || 0
    };

    res.json({
      success: true,
      data: summary
    });
  } catch (error) {
    console.error('Get inventory summary error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching inventory summary'
    });
  }
});

// @desc    Get inventory items
// @route   GET /api/pharmacy/inventory
// @access  Private (Admin/Doctor)
router.get('/inventory', validatePagination, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      status,
      search,
      lowStock,
      expired,
      sortBy,
      sortOrder = 'asc'
    } = req.query;

    const pageNumber = parseInt(page, 10) || 1;
    const limitNumber = parseInt(limit, 10) || 20;
    const skip = (pageNumber - 1) * limitNumber;

    const filter = {};

    if (status && ['active', 'inactive'].includes(status)) {
      filter.status = status;
    }

    if (lowStock === 'true') {
      filter.$expr = { $lte: ['$quantity', '$reorderLevel'] };
    }

    if (expired === 'true') {
      const today = new Date();
      filter.expiryDate = { $exists: true, $ne: null, $lt: today };
    }

    if (search) {
      filter.$text = { $search: search };
    }

    let sort = { name: sortOrder === 'desc' ? -1 : 1 };

    if (search) {
      sort = { score: { $meta: 'textScore' }, name: 1 };
    } else if (sortBy && ['name', 'quantity', 'expiryDate', 'reorderLevel', 'price', 'updatedAt'].includes(sortBy)) {
      sort = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };
    }

    const query = InventoryItem.find(filter);

    if (search) {
      query.select({ score: { $meta: 'textScore' } });
    }

    const itemsPromise = query
      .sort(sort)
      .skip(skip)
      .limit(limitNumber)
      .lean();

    const totalPromise = InventoryItem.countDocuments(filter);

    const [items, total] = await Promise.all([itemsPromise, totalPromise]);

    res.json({
      success: true,
      count: items.length,
      total,
      page: pageNumber,
      pages: Math.ceil(total / limitNumber) || 1,
      data: items
    });
  } catch (error) {
    console.error('Get inventory items error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching inventory list'
    });
  }
});

// @desc    Create new inventory item
// @route   POST /api/pharmacy/inventory
// @access  Private (Admin/Doctor)
router.post('/inventory', validateInventoryItemCreate, async (req, res) => {
  try {
    const payload = { ...req.body };

    if (payload.expiryDate === '') {
      payload.expiryDate = null;
    }

    const item = await InventoryItem.create({
      ...payload,
      createdBy: req.user._id,
      updatedBy: req.user._id,
      lastRestockedAt: payload.quantity && payload.quantity > 0 ? new Date() : undefined
    });

    if (item.quantity > 0) {
      await InventoryTransaction.create({
        item: item._id,
        type: 'restock',
        quantity: item.quantity,
        quantityChange: item.quantity,
        previousQuantity: 0,
        newQuantity: item.quantity,
        note: 'Initial stock added',
        batchNumber: item.batchNumber,
        expiryDate: item.expiryDate,
        createdBy: req.user._id
      });
    }

    res.status(201).json({
      success: true,
      message: 'Inventory item created successfully',
      data: item
    });
  } catch (error) {
    console.error('Create inventory item error:', error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'An inventory item with this SKU already exists'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Server error while creating inventory item'
    });
  }
});

// @desc    Get single inventory item
// @route   GET /api/pharmacy/inventory/:id
// @access  Private (Admin/Doctor)
router.get('/inventory/:id', validateObjectId('id'), async (req, res) => {
  try {
    const item = await InventoryItem.findById(req.params.id).lean();

    if (!item) {
      return res.status(404).json({
        success: false,
        message: 'Inventory item not found'
      });
    }

    res.json({
      success: true,
      data: item
    });
  } catch (error) {
    console.error('Get inventory item error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching inventory item'
    });
  }
});

// @desc    Update inventory item details (excluding quantity)
// @route   PUT /api/pharmacy/inventory/:id
// @access  Private (Admin/Doctor)
router.put('/inventory/:id', validateObjectId('id'), validateInventoryItemUpdate, async (req, res) => {
  try {
    const updates = { ...req.body };

    if (updates.sku) {
      updates.sku = updates.sku.toUpperCase();
    }

    if (updates.expiryDate === '') {
      updates.expiryDate = null;
    }

    updates.updatedBy = req.user._id;

    // Clean up supplier object if provided
    if (updates.supplier) {
      Object.keys(updates.supplier).forEach((key) => {
        if (updates.supplier[key] === '') {
          updates.supplier[key] = undefined;
        }
      });
    }

    const item = await InventoryItem.findByIdAndUpdate(
      req.params.id,
      updates,
      {
        new: true,
        runValidators: true
      }
    );

    if (!item) {
      return res.status(404).json({
        success: false,
        message: 'Inventory item not found'
      });
    }

    res.json({
      success: true,
      message: 'Inventory item updated successfully',
      data: item
    });
  } catch (error) {
    console.error('Update inventory item error:', error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'An inventory item with this SKU already exists'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Server error while updating inventory item'
    });
  }
});

// @desc    Adjust inventory stock level
// @route   PATCH /api/pharmacy/inventory/:id/adjust-stock
// @access  Private (Admin/Doctor)
router.patch('/inventory/:id/adjust-stock', validateObjectId('id'), validateInventoryAdjustment, async (req, res) => {
  try {
    const item = await InventoryItem.findById(req.params.id);

    if (!item) {
      return res.status(404).json({
        success: false,
        message: 'Inventory item not found'
      });
    }

    const quantityChange = Number(req.body.quantityChange);
    if (Number.isNaN(quantityChange)) {
      return res.status(400).json({
        success: false,
        message: 'Quantity change must be a valid number'
      });
    }

    const transactionType = req.body.type || (quantityChange > 0 ? 'restock' : 'dispense');

    if (transactionType === 'restock' && quantityChange < 0) {
      return res.status(400).json({
        success: false,
        message: 'Restock adjustments must increase quantity'
      });
    }

    if (transactionType === 'dispense' && quantityChange > 0) {
      return res.status(400).json({
        success: false,
        message: 'Dispense adjustments must decrease quantity'
      });
    }

    const previousQuantity = item.quantity;
    const newQuantity = previousQuantity + quantityChange;

    if (newQuantity < 0) {
      return res.status(400).json({
        success: false,
        message: 'Adjustment would result in negative stock'
      });
    }

    item.quantity = newQuantity;
    item.updatedBy = req.user._id;

    const now = new Date();
    if (quantityChange > 0) {
      item.lastRestockedAt = now;
    } else {
      item.lastDispensedAt = now;
    }

    if (req.body.batchNumber !== undefined) {
      item.batchNumber = req.body.batchNumber || undefined;
    }

    if (req.body.expiryDate !== undefined) {
      item.expiryDate = req.body.expiryDate || null;
    }

    await item.save();

    const transaction = await InventoryTransaction.create({
      item: item._id,
      type: transactionType,
      quantity: Math.abs(quantityChange),
      quantityChange,
      previousQuantity,
      newQuantity,
      note: req.body.note,
      batchNumber: req.body.batchNumber,
      expiryDate: req.body.expiryDate,
      createdBy: req.user._id
    });

    res.json({
      success: true,
      message: 'Inventory stock adjusted successfully',
      data: {
        item,
        transaction
      }
    });
  } catch (error) {
    console.error('Adjust inventory stock error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while adjusting inventory stock'
    });
  }
});

// @desc    Get inventory adjustment history for an item
// @route   GET /api/pharmacy/inventory/:id/transactions
// @access  Private (Admin/Doctor)
router.get('/inventory/:id/transactions', validateObjectId('id'), validatePagination, async (req, res) => {
  try {
    const itemExists = await InventoryItem.exists({ _id: req.params.id });

    if (!itemExists) {
      return res.status(404).json({
        success: false,
        message: 'Inventory item not found'
      });
    }

    const { page = 1, limit = 20, type } = req.query;
    const pageNumber = parseInt(page, 10) || 1;
    const limitNumber = parseInt(limit, 10) || 20;
    const skip = (pageNumber - 1) * limitNumber;

    const filter = { item: req.params.id };

    if (type && ['restock', 'dispense', 'adjustment'].includes(type)) {
      filter.type = type;
    }

    const transactionsPromise = InventoryTransaction.find(filter)
      .populate('createdBy', 'name email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNumber)
      .lean();

    const totalPromise = InventoryTransaction.countDocuments(filter);

    const [transactions, total] = await Promise.all([transactionsPromise, totalPromise]);

    res.json({
      success: true,
      count: transactions.length,
      total,
      page: pageNumber,
      pages: Math.ceil(total / limitNumber) || 1,
      data: transactions
    });
  } catch (error) {
    console.error('Get inventory transactions error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching inventory transactions'
    });
  }
});

// @desc    Deactivate an inventory item
// @route   DELETE /api/pharmacy/inventory/:id
// @access  Private (Admin/Doctor)
router.delete('/inventory/:id', validateObjectId('id'), async (req, res) => {
  try {
    const item = await InventoryItem.findById(req.params.id);

    if (!item) {
      return res.status(404).json({
        success: false,
        message: 'Inventory item not found'
      });
    }

    item.status = 'inactive';
    item.updatedBy = req.user._id;
    await item.save();

    res.json({
      success: true,
      message: 'Inventory item deactivated successfully'
    });
  } catch (error) {
    console.error('Deactivate inventory item error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while deactivating inventory item'
    });
  }
});

module.exports = router;
