const { mcpConfig } = require('../mcp-server/dist/server.js');
const { createMcpExpressApp } = require('../mcp-server/dist/httpHandler.js');

let cachedApp = null;

module.exports = (req, res) => {
  if (!process.env.BACKEND_URL && req.headers && req.headers.host) {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    mcpConfig.backendUrl = `${proto}://${req.headers.host}`;
  }

  if (!cachedApp) {
    cachedApp = createMcpExpressApp();
  }
  return cachedApp(req, res);
};
