'use strict';

module.exports = async (request, response) => {
  if (!process.env.DATABASE_URL) {
    response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return response.end(JSON.stringify({ error: 'The server database is not configured.' }));
  }

  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/api/homeledger' && url.searchParams.has('__homeledger_path')) {
    url.pathname = '/' + url.searchParams.get('__homeledger_path');
    url.searchParams.delete('__homeledger_path');
    request.url = url.pathname + url.search;
  }
  return require('../server.cjs')(request, response);
};
