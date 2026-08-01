const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bodyParser = require('body-parser');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());

// MongoDB Connection (uses process.env.MONGODB_URI if provided, or fallback to local DB)
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/bill_maker_db';

mongoose.connect(MONGODB_URI)
    .then(async () => {
        console.log('Connected to MongoDB');
        await seed();
    })
    .catch(err => console.error('MongoDB connection error:', err));

// Schemas
const itemSchema = new mongoose.Schema({
    name: String,
    price: Number,
});

// Using String for itemId so both MongoDB ObjectIds and custom/offline string IDs validate cleanly
const dailyRecordSchema = new mongoose.Schema({
    monthId: String, // e.g., "August-2026"
    day: Number,
    quantities: [{
        itemId: { type: String, required: true },
        qty: Number
    }]
});

const Item = mongoose.model('Item', itemSchema);
const DailyRecord = mongoose.model('DailyRecord', dailyRecordSchema);

// Seed Data
const seedItems = [
    { name: "Manager coat", price: 75.0 },
    { name: "Manager pant", price: 10.0 },
    { name: "Manager shirt", price: 10.0 },
    { name: "Blackpant", price: 10.0 },
    { name: "Chef coat", price: 10.0 },
    { name: "Chef apron", price: 4.0 },
    { name: "Wrapping sheet", price: 4.0 },
    { name: "Ut shirt", price: 6.0 },
    { name: "Jeans pant", price: 10.0 },
    { name: "t-shirt", price: 6.0 },
    { name: "Blue shirt", price: 10.0 },
    { name: "Chef pant", price: 10.0 }
];

async function seed() {
    try {
        const count = await Item.countDocuments();
        if (count === 0) {
            await Item.insertMany(seedItems);
            console.log('Database seeded with initial items');
        }
    } catch (err) {
        console.error('Error seeding database:', err);
    }
}

// --- Routes ---

app.get('/items', async (req, res) => {
    try {
        const items = await Item.find({});
        res.json(items);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/items', async (req, res) => {
    try {
        const items = await Item.find({});
        res.json(items);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/items', async (req, res) => {
    try {
        const { name, price } = req.body;
        const newItem = new Item({ name, price });
        await newItem.save();
        res.json(newItem);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/items', async (req, res) => {
    try {
        const { name, price } = req.body;
        const newItem = new Item({ name, price });
        await newItem.save();
        res.json(newItem);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/items/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await Item.findByIdAndDelete(id);
        res.json({ message: 'Item deleted successfully', id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/items/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await Item.findByIdAndDelete(id);
        res.json({ message: 'Item deleted successfully', id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/record/:monthId/:day', async (req, res) => {
    try {
        const { monthId, day } = req.params;
        const record = await DailyRecord.findOne({ monthId, day: Number(day) });
        res.json(record ? record.quantities : []);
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

app.post('/record', async (req, res) => {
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

app.get('/summary/:monthId', async (req, res) => {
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

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
