let cachedApp = null;
let loadError = null;

try {
  const { createApp } = require('../server');
  cachedApp = createApp();
} catch (err) {
  loadError = err;
  console.error('Failed to initialize Express app:', err);
}

module.exports = (req, res) => {
  if (loadError) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    return res.end(
      JSON.stringify({
        error: 'Server initialization failed',
        details: loadError.message,
      })
    );
  }

  try {
    return cachedApp(req, res);
  } catch (err) {
    console.error('Unhandled request error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      return res.end(
        JSON.stringify({
          error: 'Internal server error',
          details: err.message,
        })
      );
    }
  }
};
