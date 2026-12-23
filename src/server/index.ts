import path from 'node:path';
import { CreatorDeskStore } from '../core/store.ts';
import { createCreatorDeskServer } from './httpServer.ts';

const args = process.argv.slice(2);
let port = 43240;
let dataDir = path.resolve(process.cwd(), 'data');
let selfCheck = false;
let seedSample = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' && args[i + 1]) port = Number(args[++i]);
  else if (args[i] === '--data-dir' && args[i + 1]) dataDir = path.resolve(args[++i]);
  else if (args[i] === '--self-check') { selfCheck = true; port = 0; }
  else if (args[i] === '--seed-sample') seedSample = true;
}

const store = new CreatorDeskStore(path.join(dataDir, 'creatordesk.db'));
if (seedSample) store.seedSampleStudio();

const server = createCreatorDeskServer(store);
server.listen(port, '127.0.0.1', async () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://127.0.0.1:${actualPort}`;
  console.log(`CreatorDesk running at ${url}`);

  if (selfCheck) {
    try {
      const r = await fetch(`${url}/api/state`);
      const data = (await r.json()) as { version?: string };
      if (!r.ok || data.version !== '1.1.0') throw new Error('Self-check failed');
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
