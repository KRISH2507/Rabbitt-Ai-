const { createApp } = require('../backend/dist/index.js');

let cachedApp = null;

module.exports = (req, res) => {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp(req, res);
};
