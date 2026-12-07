import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readJSONBody } from '../src/server/http-transport.mjs';

test('oversized requests receive 413 and the next request still works', async t => {
  const server = createServer(async (req, res) => {
    try { await readJSONBody(req, 2); res.end('ok'); }
    catch (error) { res.writeHead(error.status); res.end(error.code); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const post = body => fetch('http://127.0.0.1:' + server.address().port, { method: 'POST', body });
  const large = await post('{"big":true}');
  assert.equal(large.status, 413);
  assert.equal(await large.text(), 'package.too_large');
  assert.equal(await (await post('{}')).text(), 'ok');
});
