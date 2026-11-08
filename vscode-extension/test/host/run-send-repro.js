/**
 * Send one task to the real extension, in a real VS Code, exactly as the
 * panel's Send button does, and log every message the panel receives with
 * its time - so "nothing happens" can be seen rather than guessed at.
 *
 *     REPRO_PROVIDER=lmstudio REPRO_MODEL=qwen2.5-coder-7b-instruct  *     REPRO_TASK="build a calculator" node test/host/run-send-repro.js <folder>
 *
 * REPRO_PROVIDER empty means Ollama. REPRO_KEY is the key for a cloud
 * provider. Every change is approved, inside a throwaway workspace.
 * The log is <folder>/log.json.
 */
const fs = require('node:fs');
const path = require('node:path');
const { runTests } = require('@vscode/test-electron');
(async () => {
  const root = path.resolve(process.argv[2]);
  const ws = path.join(root, process.env.REPRO_WS || 'ws');
  fs.rmSync(ws, { recursive: true, force: true });
  fs.mkdirSync(ws, { recursive: true });
  await runTests({
    extensionDevelopmentPath: path.resolve(__dirname, '../../'),
    extensionTestsPath: path.resolve(__dirname, './send-repro.cjs'),
    extensionTestsEnv: { ...process.env, REPRO_OUT: path.join(root, 'log.json') },
    launchArgs: [ws, '--disable-workspace-trust', '--disable-extensions', '--user-data-dir', path.join(root, 'ud')],
  });
})().catch((e) => { console.error(e); process.exit(1); });
