import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inspectorAsset } from './inspector';
import type { ExternalMeasurement } from '../shared/external-inspector';
import { acceptDisplayHints, displayHintHeaders } from '../shared/display-hints';
import { acceptAgentHints, agentHeaders } from '../shared/browser-identity';

export async function serveInspector(meta: ExternalMeasurement) {
  const prefix = '/' + randomUUID() + '/';
  const server = createServer(async (req, res) => {
    const path = req.url ?? '';
    if (req.method !== 'GET' || req.headers.host !== authority || !path.startsWith(prefix)) {
      res.writeHead(404).end(); return;
    }
    try {
      const file = path.slice(prefix.length);
      if(file==='charset.html'){
        const page=Buffer.concat([Buffer.from('<!doctype html><p>'),Buffer.from([0xe9]),Buffer.from('</p>')]);
        res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'",
          'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'}).end(page);
        return;
      }
      if (file === 'agent.json') {
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store',
          'Accept-CH':acceptAgentHints,'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(agentHeaders(req.headers)));
        return;
      }
      if (file === 'Ahem.ttf') {
        const bytes = await readFile(join(__dirname,'Ahem.ttf'));
        res.writeHead(200,{'Content-Type':'font/ttf','Cache-Control':'no-store',
          'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'}).end(bytes);
        return;
      }
      if (file === 'geometry.json') {
        const readings = Object.fromEntries(Object.entries(displayHintHeaders).map(([key,name])=>{
          const raw=req.headers[name];
          return [key,typeof raw==='string' && /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : null];
        }));
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store',
          'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(readings));
        return;
      }
      if (file === 'region.json') {
        res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store',
          'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'})
          .end(JSON.stringify(req.headers['accept-language'] ?? null));
        return;
      }
      const asset = await inspectorAsset(new Request('app://inspector/' + file), name => readFile(join(__dirname, name), 'utf8'));
      let body = await asset.text();
      const headers = Object.fromEntries(asset.headers);
      if (asset.ok && file === 'index.html') {
        headers['accept-ch'] = acceptDisplayHints + ', ' + acceptAgentHints;
        headers['content-security-policy'] += "; connect-src 'self'; font-src 'self'";
        const encoded = Buffer.from(JSON.stringify({ ...meta, receivedDnt:req.headers.dnt==='1'?'1':null, initialHeaders:agentHeaders(req.headers), observedLanguage: req.headers['accept-language'] ?? null })).toString('base64');
        body = body.replace('<div id="root"', '<div data-measurement="' + encoded + '" id="root"');
      }
      res.writeHead(asset.status, { ...headers, 'Referrer-Policy': 'no-referrer',
        'Cross-Origin-Resource-Policy': 'same-origin' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  let authority = '';
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Inspector local indisponível.');
  authority = '127.0.0.1:' + address.port;
  return { authority, url: 'http://' + authority + prefix + 'index.html',
    close() { server.close(); server.closeAllConnections(); } };
}
