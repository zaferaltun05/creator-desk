import path from 'node:path';
import { CreatorDeskStore } from '../core/store.ts';
import { createCreatorDeskServer, VERSION } from './httpServer.ts';

const args = process.argv.slice(2);
let port = 43240;
// Next to the program, so that the studio does not depend on the folder of the terminal.
let dataDir = path.resolve(import.meta.dirname, '../../data');
let selfCheck = false;
let seedSample = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' && args[i + 1]) port = Number(args[++i]);
  else if (args[i] === '--data-dir' && args[i + 1]) dataDir = path.resolve(args[++i]);
  else if (args[i] === '--self-check') { selfCheck = true; port = 0; }
  else if (args[i] === '--seed-sample') seedSample = true;
}

if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('--port needs a number from 0 to 65535.');
  process.exit(2);
}

const store = new CreatorDeskStore(path.join(dataDir, 'creatordesk.db'));
if (seedSample) store.seedSampleStudio();

const server = createCreatorDeskServer(store);
server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${port} is in use. Is CreatorDesk running already? Another one: --port <number>` : err.message);
  store.close();
  process.exit(1);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    store.close();
    process.exit(0);
  });
}
server.listen(port, '127.0.0.1', async () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://127.0.0.1:${actualPort}`;
  console.log(`CreatorDesk running at ${url}`);

  if (selfCheck) {
    try {
      const r = await fetch(`${url}/api/state`);
      const data = (await r.json()) as { version?: string };
      if (!r.ok || data.version !== VERSION) throw new Error('Self-check failed');
      console.log('CREATORDESK_SELF_CHECK_OK');
      server.close();
      store.close();
      process.exit(0);
    } catch (e) {
      console.error(e);
      server.close();
      store.close();
      process.exit(1);
    }
  }
});
