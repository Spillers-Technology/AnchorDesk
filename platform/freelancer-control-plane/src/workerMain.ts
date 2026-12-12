import { workerConfig } from './workerConfig.js';
import { provisionNext, syncReadyWorkspaces } from './worker.js';

// A slow Kubernetes rollout must not pause revocations for existing tenants.
async function loop(task: () => Promise<void>) {
  for (;;) {
    try { await task(); }
    catch { console.error(JSON.stringify({ event: 'worker_iteration_failed', task: task.name })); }
    await new Promise((resolve) => setTimeout(resolve, workerConfig.intervalMs));
  }
}

async function main() {
  console.log(JSON.stringify({ event: 'workspace_worker_started', interval_ms: workerConfig.intervalMs }));
  await Promise.all([loop(provisionNext), loop(syncReadyWorkspaces)]);
}
main().catch((error) => { console.error(JSON.stringify({ event: 'workspace_worker_failed', type: error?.name ?? 'Error' })); process.exitCode = 1; });
