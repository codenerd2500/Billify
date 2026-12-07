const mongoose = require('mongoose');

const itemSchema = new mongoose.Schema({
    name: String,
    price: Number,
    order: { type: Number, default: 999 }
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

const Item = mongoose.models.Item || mongoose.model('Item', itemSchema);
const DailyRecord = mongoose.models.DailyRecord || mongoose.model('DailyRecord', dailyRecordSchema);

module.exports = { Item, DailyRecord };
