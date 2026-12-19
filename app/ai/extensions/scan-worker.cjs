'use strict';
// Keep parsing off Electron's main thread and release parser memory after the scan.
const { Worker, workerData, parentPort, isMainThread } = require('node:worker_threads');

function scan(name, args, ctx) {
  const { projectDir, access, folders, reach, config, signal } = ctx;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Error('Tarama durduruldu.'));
    const tsPath = name === 'find_symbol' || name === 'read_symbol'
      ? ctx.installer?.binaryPath?.('lsp_symbols') || '' : '';
    const worker = new Worker(__filename, {
      workerData: { name, args, ctx: { projectDir, access, folders, reach, config }, tsPath },
    });
    let done = false;
    function finish(error, result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      void worker.terminate();
      if (error) reject(error);
      else resolve(result);
    }
    const abort = () => finish(Error('Tarama durduruldu.'));
    const timer = setTimeout(() => finish(Error('Tarama zaman aşımına uğradı.')), 30000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.once('message', ({ error, result }) => finish(error ? Error(error) : null, result));
    worker.once('error', finish);
    worker.once('exit', () => finish(Error('Tarama işlemi beklenmedik şekilde sonlandı.')));
  });
}

async function run({ name, args, ctx, tsPath }) {
  if (tsPath) ctx.installer = { binaryPath: () => tsPath };
  switch (name) {
    case 'get_repo_map':
      return require('./repomap.cjs').execute(name, args, ctx);
    case 'query_knowledge_graph':
    case 'graph_impact_analysis':
      return require('./graphify.cjs').execute(name, args, ctx);
    case 'find_symbol':
    case 'find_references':
    case 'read_symbol':
      return require('./symbols.cjs').execute(name, args, ctx);
    default:
      throw Error('Bilinmeyen tarama işlemi.');
  }
}

if (!isMainThread && require.main === module) {
  run(workerData).then(
    (result) => parentPort.postMessage({ result }),
    (err) => parentPort.postMessage({ error: err.message }),
  );
}
module.exports = { scan };
