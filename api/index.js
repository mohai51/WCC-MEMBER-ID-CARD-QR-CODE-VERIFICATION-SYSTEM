const { createApp } = require('../server');

let cachedApp;

module.exports = (req, res) => {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp(req, res);
};
