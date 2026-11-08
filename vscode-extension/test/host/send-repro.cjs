// Sends a task the way the panel's Send button does (a 'task' message), with
// whatever provider/model/key the env names, and logs every message the
// webview would receive, with timings. Answers "what does the person see".
const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');

exports.run = async function () {
  const out = process.env.REPRO_OUT;
  const log = [];
  const t0 = Date.now();
  const save = () => fs.writeFileSync(out, JSON.stringify(log, null, 1));
  const extension = vscode.extensions.getExtension('ShashwatMishra.smaran-ai-codex');
  await extension.activate();
  const loaded = (rel) => { const f = path.join(extension.extensionPath, rel); return Object.values(require.cache).find((m) => m.filename.toLowerCase() === f.toLowerCase())?.exports || require(f); };
  const { AgentPanel } = loaded('out/agentPanel.js');
  const { Keys } = loaded('out/settings.js');
  if (process.env.REPRO_KEEP) process.env.REPRO_KEEP = process.env.REPRO_KEEP;
  let panel;
  // The NVIDIA code path, unchanged, against OpenRouter's copy of the same
  // model - for when only an OpenRouter key is at hand.
  if (process.env.REPRO_NVIDIA_VIA) loaded('out/agent/models.js').OPENAI_COMPATIBLE.nvidia = process.env.REPRO_NVIDIA_VIA;
  // Every raw reply, as the model wrote it.
  for (const transport of [require('node:https'), require('node:http')]) {
  const request = transport.request;
  transport.request = function (...args) {
    const r = request.apply(this, args);
    r.on('response', (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => {
      try { const d = JSON.parse(Buffer.concat(c).toString('utf8')); const m = d.choices?.[0]?.message;
        if (m) log.push({ s: ((Date.now() - t0) / 1000).toFixed(1), type: 'RAW', body: JSON.stringify({ content: m.content, tool_calls: m.tool_calls }).slice(0, 1500) });
        else if (d.error) log.push({ type: 'RAW-ERR', body: JSON.stringify(d.error).slice(0, 400) });
      } catch {} }); });
    return r;
  };
  }
  const resolve = AgentPanel.prototype.resolveWebviewView;
  AgentPanel.prototype.resolveWebviewView = function (view) { resolve.call(this, view); panel = this; };
  const post = AgentPanel.prototype.post;
  AgentPanel.prototype.post = function (m) {
    const e = m.entry || {};
    log.push({ s: ((Date.now() - t0) / 1000).toFixed(1), type: m.type, kind: e.kind, title: e.title, body: (e.body || m.reason || '').slice(0, process.env.REPRO_FULL ? 1500 : 300) });
    save();
    return post.call(this, m);
  };
  AgentPanel.prototype.ask = async function (call) {
    log.push({ s: ((Date.now() - t0) / 1000).toFixed(1), type: 'APPROVED', title: call.name, body: String(call.args.path || call.args.command || '').slice(0, 200) });
    return true;
  };
  Keys.prototype.get = async (p) => (p === process.env.REPRO_PROVIDER ? (process.env.REPRO_KEY || '') : '');
  const config = vscode.workspace.getConfiguration('smaran');
  for (const [n, v] of Object.entries({ provider: process.env.REPRO_PROVIDER, model: process.env.REPRO_MODEL, reach: 'workspace', approval: 'always' })) {
    await config.update(n, v, vscode.ConfigurationTarget.Workspace);
  }
  await vscode.commands.executeCommand('smaran.startAgent');
  for (let i = 0; i < 150 && !panel; i += 1) await new Promise((r) => setTimeout(r, 100));
  if (!panel) throw new Error('panel never opened');
  await new Promise((r) => setTimeout(r, 1500));
  log.push({ s: 'send', type: 'TASK SENT' });
  const run = panel.handle({ type: 'task', text: process.env.REPRO_TASK || 'create index.html with a scientific calculator' });
  // A second Send while the first is running - what the person gets.
  if (process.env.REPRO_SECOND) {
    await new Promise((r) => setTimeout(r, 4000));
    log.push({ s: 'send2', type: 'SECOND TASK SENT' });
    void panel.handle({ type: 'task', text: 'hello again' });
  }
  await Promise.race([run, new Promise((r) => setTimeout(r, Number(process.env.REPRO_WAIT || 60000)))]);
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
  log.push({ s: ((Date.now() - t0) / 1000).toFixed(1), type: 'END', body: fs.readdirSync(root).map((f) => f + ' ' + fs.statSync(path.join(root, f)).size).join(', ') });
  save();
};
