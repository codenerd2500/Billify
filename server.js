const { createApp } = require('./lib/app');
const { connectDB } = require('./lib/db');
const express = require('express');
const path = require('path');

// Load local .env if present (Node 20.12+ built-in; no extra dependency needed)
if (typeof process.loadEnvFile === 'function') {
    try {
        process.loadEnvFile();
    } catch (err) {
        if (err.code !== 'ENOENT') throw err;
    }
}

const PORT = process.env.PORT || 3000;
const app = createApp({ requireMongoUri: false, mountLegacyRootRoutes: false });
app.use(express.static(path.join(__dirname), {
    extensions: ['html']
}));

connectDB({ requireUri: false })
    .then(() => {
        console.log('Connected to MongoDB');
    })
    .catch(err => console.error('MongoDB connection error:', err));

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
