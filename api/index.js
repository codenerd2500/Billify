const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json());

// Serverless DB Connection Caching
let isConnected = false;

async function connectDB() {
    if (isConnected && mongoose.connection.readyState === 1) return;
    const MONGODB_URI = process.env.MONGODB_URI;
    if (!MONGODB_URI) {
        throw new Error('MONGODB_URI environment variable is missing in Vercel settings.');
    }
    await mongoose.connect(MONGODB_URI, {
        serverSelectionTimeoutMS: 5000
    });
    isConnected = true;
}

// Schemas & Models
const itemSchema = new mongoose.Schema({
    name: String,
    price: Number,
    order: { type: Number, default: 999 }
});
const dailyRecordSchema = new mongoose.Schema({
    monthId: String,
    day: Number,
    quantities: [{ itemId: { type: String, required: true }, qty: Number }]
});

const Item = mongoose.models.Item || mongoose.model('Item', itemSchema);
const DailyRecord = mongoose.models.DailyRecord || mongoose.model('DailyRecord', dailyRecordSchema);

// DB Middleware for Serverless execution
app.use(async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (err) {
        console.error('DB Connection error:', err);
        res.status(500).json({ error: 'DB Connection Error: ' + err.message });
    }
});

// Routes
app.get('/api/items', async (req, res) => {
    try {
        const items = await Item.find({}).sort({ order: 1 });
        res.json(items);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/items', async (req, res) => {
    try {
        const { name, price } = req.body;
        // Get the highest order number and add 1 (new items go to the end)
        const lastItem = await Item.findOne().sort({ order: -1 });
        const nextOrder = lastItem ? lastItem.order + 1 : 999;

        const newItem = new Item({ name, price, order: nextOrder });
        await newItem.save();
        res.json(newItem);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/items/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await Item.findByIdAndDelete(id);
        res.json({ message: 'Item deleted', id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/record/:monthId/:day', async (req, res) => {
    try {
        const { monthId, day } = req.params;
        const record = await DailyRecord.findOne({ monthId, day: Number(day) });
        res.json(record ? record.quantities : []);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/record', async (req, res) => {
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

app.get('/api/summary/:monthId', async (req, res) => {
    try {
        const { monthId } = req.params;
        const summary = await DailyRecord.aggregate([
            { $match: { monthId: monthId } },
            { $unwind: "$quantities" },
            {
                $group: {
                    _id: "$quantities.itemId",
                    totalQty: { $sum: "$quantities.qty" }
                }
            }
        ]);
        res.json(summary);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = app;
