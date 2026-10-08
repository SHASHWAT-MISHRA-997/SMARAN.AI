"""The pages of the built-in chat apps (app/chat_apps.py).

Each is shown with srcdoc in a frame sandboxed without allow-same-origin, and
each forbids itself every network request (connect-src 'none'): it can only
talk to the chat around it, which checks every request.
"""

_HEAD = """<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#e4e4e7;background:#0b0b10}
.wrap{padding:12px}
h1{font-size:13px;margin:0 0 8px;display:flex;align-items:center;gap:6px;color:#fff}
button{font:inherit;border:1px solid #3f3f46;background:#18181b;color:#e4e4e7;border-radius:10px;padding:5px 10px;cursor:pointer}
button.primary{background:#4f46e5;border-color:#4f46e5;color:#fff;font-weight:700}
button:disabled{opacity:.45;cursor:default}
input,textarea,select{font:inherit;width:100%;background:#09090b;color:#fafafa;border:1px solid #3f3f46;border-radius:10px;padding:7px 9px;outline:none}
input:focus,textarea:focus{border-color:#6366f1}
.row{display:flex;gap:6px;align-items:center}
.muted{color:#a1a1aa;font-size:11px}
.err{color:#fca5a5;font-size:11px}
</style>
<script>
const app = (() => {
  let n = 0; const waiting = {};
  addEventListener('message', (e) => {
    const d = e.data; if (!d || d.smaran !== 1 || !waiting[d.id]) return;
    const w = waiting[d.id]; delete waiting[d.id];
    d.ok ? w.res(d.result) : w.rej(new Error(d.error || 'Refused'));
  });
  const ask = (type, payload) => new Promise((res, rej) => {
    const id = ++n; waiting[id] = { res, rej };
    parent.postMessage({ smaran: 1, id, type, ...payload }, '*');
  });
  const fit = () => parent.postMessage({ smaran: 1, type: 'resize', height: document.documentElement.scrollHeight }, '*');
  new ResizeObserver(fit).observe(document.documentElement);
  return { getState: () => ask('state.get', {}), setState: (state) => ask('state.set', { state }),
           call: (action, args) => ask('call', { action, args: args || {} }), send: (text) => ask('send', { text }), fit };
})();
</script></head><body><div class="wrap">"""

_TAIL = "</div></body></html>"

NOTES = _HEAD + """
<h1>📝 Notes</h1>
<textarea id="t" rows="7" placeholder="Write here. It is kept for this card."></textarea>
<div class="row" style="margin-top:6px;justify-content:space-between">
  <span class="muted" id="s">Loading…</span>
  <button class="primary" id="send" disabled>Put in the chat box</button>
</div>
<script>
const t = document.getElementById('t'), s = document.getElementById('s'), send = document.getElementById('send');
let timer;
app.getState().then((st) => { t.value = (st && st.text) || ''; s.textContent = t.value ? 'Saved' : 'Empty'; send.disabled = !t.value.trim(); })
  .catch((e) => { s.textContent = e.message; });
t.addEventListener('input', () => {
  send.disabled = !t.value.trim(); s.textContent = 'Saving…'; clearTimeout(timer);
  timer = setTimeout(() => app.setState({ text: t.value }).then(() => { s.textContent = 'Saved'; })
    .catch((e) => { s.textContent = e.message; }), 500);
});
send.onclick = () => app.send(t.value).then(() => { s.textContent = 'In the chat box - press send there'; });
</script>""" + _TAIL

TASKS = _HEAD + """
<h1>✅ Tasks</h1>
<form id="f" class="row"><input id="n" placeholder="Add a task" maxlength="200"><button class="primary">Add</button></form>
<div id="l" style="margin-top:8px"></div>
<p class="muted" id="s"></p>
<script>
let tasks = [];
const l = document.getElementById('l'), s = document.getElementById('s');
const count = () => `${tasks.filter(x => !x.done).length} to do, ${tasks.filter(x => x.done).length} done`;
const save = () => app.setState({ tasks }).then(() => { s.textContent = `${count()} - saved`; })
  .catch((e) => { s.textContent = e.message; });
const draw = () => {
  l.innerHTML = '';
  tasks.forEach((task, i) => {
    const row = document.createElement('div'); row.className = 'row'; row.style.margin = '3px 0';
    const box = document.createElement('input'); box.type = 'checkbox'; box.checked = task.done; box.style.width = 'auto';
    box.onchange = () => { task.done = box.checked; draw(); save(); };
    const text = document.createElement('span'); text.textContent = task.text; text.style.flex = '1';
    if (task.done) { text.style.textDecoration = 'line-through'; text.style.color = '#71717a'; }
    const del = document.createElement('button'); del.textContent = '✕'; del.title = 'Remove';
    del.onclick = () => { tasks.splice(i, 1); draw(); save(); };
    row.append(box, text, del); l.append(row);
  });
  if (!tasks.length) l.innerHTML = '<p class="muted">Nothing yet.</p>';
};
app.getState().then((st) => { tasks = (st && st.tasks) || []; draw(); s.textContent = tasks.length ? count() : ''; })
  .catch((e) => { s.textContent = e.message; });
document.getElementById('f').onsubmit = (e) => {
  e.preventDefault(); const n = document.getElementById('n'); const v = n.value.trim(); if (!v) return;
  tasks.push({ text: v, done: false }); n.value = ''; draw(); save();
};
</script>""" + _TAIL

SCHEDULE = _HEAD + """
<h1>⏰ Schedule <span class="muted" style="font-weight:400">- your SMARAN scheduled jobs</span></h1>
<div id="l"><p class="muted">Loading…</p></div>
<details style="margin-top:8px"><summary class="muted" style="cursor:pointer">Add a job</summary>
  <div style="display:grid;gap:6px;margin-top:6px">
    <input id="name" placeholder="Name - e.g. Morning news" maxlength="120">
    <input id="when" placeholder="When - e.g. daily at 08:30, every 2 hours, or cron" maxlength="120">
    <textarea id="what" rows="2" placeholder="What SMARAN should do" maxlength="4000"></textarea>
    <div class="row"><button class="primary" id="add">Add</button><span class="err" id="e"></span></div>
  </div>
</details>
<script>
const l = document.getElementById('l'), e = document.getElementById('e');
const when = (ts) => ts ? new Date(ts * 1000).toLocaleString() : '-';
const load = () => app.call('list_jobs').then(({ jobs }) => {
  l.innerHTML = '';
  if (!jobs.length) { l.innerHTML = '<p class="muted">No scheduled jobs yet.</p>'; return; }
  jobs.forEach((job) => {
    const card = document.createElement('div');
    card.style.cssText = 'border:1px solid #27272a;border-radius:12px;padding:8px;margin:5px 0';
    const title = document.createElement('div'); title.style.fontWeight = '700'; title.textContent = job.name;
    const info = document.createElement('div'); info.className = 'muted';
    info.textContent = `${job.schedule_expr} · next ${job.enabled ? when(job.next_run) : 'paused'} · last ${job.last_run ? `${when(job.last_run)} (${job.last_status || '?'})` : 'never run'}`;
    const row = document.createElement('div'); row.className = 'row'; row.style.marginTop = '6px';
    const run = document.createElement('button'); run.textContent = 'Run now';
    run.onclick = () => { run.disabled = true; app.call('run_job', { id: job.id }).then(load).catch((x) => { e.textContent = x.message; }); };
    const tog = document.createElement('button'); tog.textContent = job.enabled ? 'Pause' : 'Resume';
    tog.onclick = () => app.call('toggle_job', { id: job.id, enabled: !job.enabled }).then(load).catch((x) => { e.textContent = x.message; });
    row.append(run, tog); card.append(title, info, row); l.append(card);
  });
}).catch((x) => { l.innerHTML = ''; e.textContent = x.message; });
document.getElementById('add').onclick = () => {
  e.textContent = '';
  app.call('create_job', { name: document.getElementById('name').value, schedule: document.getElementById('when').value,
                           prompt: document.getElementById('what').value })
    .then(() => { ['name', 'when', 'what'].forEach((id) => { document.getElementById(id).value = ''; }); load(); })
    .catch((x) => { e.textContent = x.message; });
};
load();
</script>""" + _TAIL

PAGES = {"notes": NOTES, "tasks": TASKS, "schedule": SCHEDULE}
