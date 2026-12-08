import { createServer } from 'node:http';

const shell = (content: string) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Demo Video sample</title><link rel="stylesheet" href="/sample.css">
<main>${content}</main></html>`;

export async function startSampleSite({ strict = false } = {}) {
  const server = createServer((req, res) => {
    if (strict) {
      res.setHeader('Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self'; require-trusted-types-for 'script'");
    }
    switch (req.url) {
      case '/':
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end(shell('<h1>Orders</h1><p>Scroll to the sample order, then open its details.</p>' +
          '<section><h2>Sample order</h2><button id="open-detail">Open details</button></section>' +
          '<script src="/sample.js" defer></script>'));
        return;
      case '/detail':
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end(shell('<h1>Order details</h1><p>Sample order · Ready to ship</p>'));
        return;
      case '/sample.css':
        res.setHeader('content-type', 'text/css; charset=utf-8');
        res.end('body{margin:0;color:#101114;background:#f3f5f8;font:16px/1.5 system-ui}' +
          'main{max-width:40rem;margin:auto;padding:2rem 1.25rem}' +
          'section{margin-block-start:52rem;padding:1.25rem;background:white;border:1px solid #d8dbe3}' +
          'button{padding:.75rem 1rem;border:0;border-radius:.5rem;background:#204cfc;color:white;font:inherit}');
        return;
      case '/sample.js':
        res.setHeader('content-type', 'text/javascript; charset=utf-8');
        res.end("document.querySelector('#open-detail').onclick=()=>window.open('/detail','_blank')");
        return;
      default:
        res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as { port: number };
  return {
    url: 'http://127.0.0.1:' + port,
    close: () => new Promise<void>((resolve, reject) => {
      server.closeAllConnections?.();
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}
