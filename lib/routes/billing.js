const express = require('express');
const { Item, DailyRecord } = require('../models');

/**
 * Create router for catalog items and daily billing records.
 * @param {Function} requireDB Middleware that ensures MongoDB is connected.
 */
function createBillingRouter(requireDB) {
    const router = express.Router();
    router.use(requireDB);

    router.get('/items', async (req, res) => {
        try {
            const items = await Item.find({}).sort({ order: 1 });
            res.json(items);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/items', async (req, res) => {
        try {
            const { name, price } = req.body;
            const lastItem = await Item.findOne().sort({ order: -1 });
            const nextOrder = lastItem ? lastItem.order + 1 : 999;

            const newItem = new Item({ name, price, order: nextOrder });
            await newItem.save();
            res.json(newItem);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.delete('/items/:id', async (req, res) => {
        try {
            const { id } = req.params;
            await Item.findByIdAndDelete(id);
            res.json({ message: 'Item deleted', id });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/record/:monthId/:day', async (req, res) => {
        try {
            const { monthId, day } = req.params;
            const record = await DailyRecord.findOne({ monthId, day: Number(day) });
            res.json(record ? record.quantities : []);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/record', async (req, res) => {
        try {
            const { monthId, day, quantities } = req.body;
            const dayNum = Number(day);

            let record = await DailyRecord.findOne({ monthId, day: dayNum });
            if (record) {
                record.quantities = quantities;
                await record.save();
            } else {
                record = new DailyRecord({ monthId, day: dayNum, quantities });
                await record.save();
            }
            res.json({ message: 'Saved successfully', record });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/summary/:monthId', async (req, res) => {
        try {
            const { monthId } = req.params;
            const summary = await DailyRecord.aggregate([
                { $match: { monthId } },
                { $unwind: '$quantities' },
                {
                    $group: {
                        _id: '$quantities.itemId',
                        totalQty: { $sum: '$quantities.qty' }
                    }
                }
            ]);
            res.json(summary);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    return router;
}

module.exports = { createBillingRouter };
