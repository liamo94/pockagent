import { parentPort } from 'node:worker_threads'
import { runJavaScript, type JavaScriptJob } from './run-code'

/**
 * Runs a run_code JavaScript job (9.11) in a worker thread for `inWorker` (run-code.ts). QuickJS
 * runs a program to its end without letting go, so in main a loop would hold up everything else,
 * streamed replies and Stop included. One worker per run; main ends it on Stop. main starts it
 * (main/index.ts).
 */
parentPort!.on('message', (job: JavaScriptJob) => {
  runJavaScript(job).then(
    (ran) => parentPort!.postMessage({ ran }),
    (error: unknown) => parentPort!.postMessage({ error: error instanceof Error ? error.message : String(error) }),
  )
})
