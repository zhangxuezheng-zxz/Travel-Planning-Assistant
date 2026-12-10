import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = readFileSync(
  new URL('../src/features/trip-create/trip-draft-client.ts', import.meta.url),
  'utf8',
);
const module = { exports: {} };
new Function(
  'module',
  'exports',
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
)(module, module.exports);
test('交通票新增编辑删除、约束读取和重新规划使用带认证的约定接口', async () => {
  const calls = [];
  const api = module.exports.createTripDraftApi({
    getAccessToken: () => 'verified-token',
    fetcher: async (url, options) => {
      calls.push({ url, ...options });
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    },
  });
  await api.saveTransportTicket('trip', { expectedRevision: 0 });
  await api.saveTransportTicket('trip', { expectedRevision: 2 }, 'ticket');
  await api.removeTransportTicket('trip', 'ticket', 3);
  await api.getLogistics('trip');
  await api.replan('trip', 7);
  assert.deepEqual(
    calls.map((c) => [c.method, c.url]),
    [
      ['POST', '/api/trips/trip/transport-tickets'],
      ['PATCH', '/api/trips/trip/transport-tickets/ticket'],
      ['DELETE', '/api/trips/trip/transport-tickets/ticket?expectedRevision=3'],
      ['GET', '/api/trips/trip/logistics'],
      ['POST', '/api/trips/trip/replan'],
    ],
  );
  assert.ok(calls.every((c) => c.headers.Authorization === 'Bearer verified-token'));
  assert.deepEqual(JSON.parse(calls[4].body), { expectedRevision: 7 });
});
