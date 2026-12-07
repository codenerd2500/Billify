const { createApp } = require('../lib/app');

const app = createApp({ requireMongoUri: true, mountLegacyRootRoutes: false });

module.exports = app;
