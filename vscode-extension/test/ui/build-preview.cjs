/* Renders the panel outside VS Code, for looking at: the real panel.js and
 * panel.css, the real markup (read from agentPanel.ts), a stand-in for the
 * VS Code API, a dark theme, and a transcript recorded from a real run
 * replayed into it. `node test/ui/build-preview.cjs <scenario.json>` writes
 * test/ui/preview.html; serve the extension folder and open it. */
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(root, 'src', 'agentPanel.ts'), 'utf8');
const body = src.slice(src.indexOf('<body>') + 6, src.indexOf('<script nonce='))
    .replace(/\$\{asset\('([^']+)'\)\}/g, '../../media/$1?v=' + Date.now());
const scenario = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : { entries: [] };
const shown = new Set(['you', 'says', 'tool', 'result', 'done', 'error', 'note', 'plan', 'steps']);
const entries = (scenario.entries || []).filter((e) => shown.has(e.kind));
const theme = `
  --vscode-font-family: "Segoe WPC", "Segoe UI", sans-serif; --vscode-font-size: 13px;
  --vscode-editor-font-family: Consolas, "Courier New", monospace;
  --vscode-foreground: #cccccc; --vscode-descriptionForeground: #9d9d9d;
  --vscode-disabledForeground: #6b6b6b; --vscode-errorForeground: #f85149;
  --vscode-sideBar-background: #181818; --vscode-editor-background: #1f1f1f;
  --vscode-editorWidget-background: #202020; --vscode-input-background: #313131;
  --vscode-menu-background: #1f1f1f; --vscode-widget-border: #313131;
  --vscode-panel-border: #2b2b2b; --vscode-focusBorder: #0078d4;
  --vscode-textLink-foreground: #4daafc; --vscode-textLink-activeForeground: #4daafc;
  --vscode-diffEditor-insertedLineBackground: rgba(155,185,85,.2);
  --vscode-diffEditor-removedLineBackground: rgba(255,0,0,.2);
  --vscode-charts-yellow: #cca700; --vscode-charts-purple: #b180d7; --vscode-charts-green: #89d185;`;
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<link href="../../media/panel.css?v=${Date.now()}" rel="stylesheet">
<style>html{${theme}} body{width:420px;height:100vh;margin:0 auto;background:var(--vscode-sideBar-background);color:var(--vscode-foreground);font-family:var(--vscode-font-family);font-size:13px}</style>
<script>
window.sent = [];
window.acquireVsCodeApi = () => ({ postMessage: (m) => window.sent.push(m), getState: () => ({}), setState: () => {} });
</script></head><body>${body}
<script src="../../media/panel.js?v=${Date.now()}"></script>
<script>
const post = (data) => window.dispatchEvent(new MessageEvent('message', { data }));
post({ type: 'ready', folder: 'D:/work/notes-app', folderName: 'notes-app', provider: 'Groq', model: 'openai/gpt-oss-120b', mode: 'auto' });
const entries = ${JSON.stringify(entries).replace(/</g, '\\u003c')};
window.replay = async (live) => {
  post({ type: 'cleared' });
  if (!live) { post({ type: 'restore', entries, title: 'Replay' }); return; }
  post({ type: 'started' });
  for (const entry of entries) {
    if (entry.kind !== 'you') { post({ type: 'entry', entry: { kind: 'thinking', title: 'Thinking…' } }); await new Promise((r) => setTimeout(r, 350)); }
    post({ type: 'entry', entry });
    await new Promise((r) => setTimeout(r, 250));
  }
  post({ type: 'finished' });
};
if (entries.length > 0) replay(new URLSearchParams(location.search).has('live'));
</script></body></html>`;
fs.writeFileSync(path.join(__dirname, 'preview.html'), html);
console.log(`preview.html: ${entries.length} entries`);
