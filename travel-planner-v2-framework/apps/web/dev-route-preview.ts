import { createRequire } from 'node:module';
import type { Plugin } from 'vite';

// Shared test servers may run an older route API. For a loopback preview, run the
// current compiled route adapter locally after validating the existing session.
export function localRoutePreview(amapKey: string | undefined): Plugin {
  const require = createRequire(new URL('./package.json', import.meta.url));
  return {
    name: 'local-route-preview',
    apply: 'serve',
    configureServer(server) {
      if (!amapKey) return;
      server.middlewares.use(async (req, res, next) => {
        const explore = req.url === '/api/home/explore';
        if (!explore && req.url !== '/api/routes/preview') return next();
        const port = req.socket.localPort;
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(
          req.socket.remoteAddress ?? '',
        );
        if (
          !local ||
          req.method !== 'POST' ||
          ![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(
            req.headers.origin ?? '',
          )
        )
          return next();
        const authorization = req.headers.authorization;
        if (!authorization) return next();
        let adapter;
        try {
          adapter = require('../api/dist/integrations/amap/amap.client.js');
        } catch {
          return next();
        }
        try {
          const session = await fetch(`http://127.0.0.1:${port}/api/users/me`, {
            headers: { authorization },
            redirect: 'error',
            signal: AbortSignal.timeout(6000),
          });
          await session.body?.cancel();
          if (!session.ok) {
            res.statusCode = session.status;
            res.end();
            return;
          }
          let body = '';
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 4096) {
              res.statusCode = 413;
              res.end();
              return;
            }
          }
          if (explore) {
            const { homeExplore } = require('../api/dist/b/controllers.js');
            const client = new adapter.AmapClient(
              { values: { amapKey, externalTimeoutMs: 6000 } },
              fetch,
            );
            const result = await homeExplore(client, JSON.parse(body));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result));
            return;
          }
          const { from, to, transportMode, includePaths } = JSON.parse(body);
          const { coordinates } = require('../api/dist/b/validation.js');
          if (!['walking', 'driving', 'cycling', 'transit'].includes(transportMode))
            throw new Error('Invalid mode');
          const client = new adapter.AmapClient(
            { values: { amapKey, externalTimeoutMs: 6000 } },
            fetch,
          );
          const details = await client.routeDetails(
            coordinates(from),
            coordinates(to),
            transportMode,
            undefined,
            undefined,
            includePaths === true,
          );
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ...details, source: 'provider', warnings: [] }));
        } catch {
          res.statusCode = 503;
          res.end(JSON.stringify({ code: 'DEPENDENCY_UNAVAILABLE', message: '地图路线暂不可用' }));
        }
      });
    },
  };
}
