# Changelog

## 2.35.1

- **The agent works in the folder you opened.** The folder picked for the
  agent was remembered for every window, so a folder chosen once elsewhere
  followed each project: VS Code open on a git repository, and Changes said it
  was not one. It is now remembered per workspace.
- **Restricted Mode says why.** VS Code now explains that the extension needs
  a trusted folder, because it reads, edits and runs code there.

## 2.35.0

- **Context meter.** A ring in the header shows how full the model's context
  is. Click it for the breakdown: messages, system prompt, built-in tools, MCP
  tools, project instructions, attached files, and free space. Choose when
  auto-compact runs (70, 80 or 90%, or off), or compact now. Token counts are
  estimates; local models use the window their host reports.
- **Panes menu.** The grid button opens six panes, each one live:
  - **Changes:** uncommitted files with line counts; click one to open its diff.
  - **Files:** search the project, open a file, or @-mention it.
  - **Terminal:** opens VS Code's own terminal in the project folder.
  - **Side chat:** ask about the work without adding to the agent's history.
  - **Background tasks:** agent runs and their commands, with live output and
    a Stop button for each.
  - **Environment:** folder, branch, instructions, learned memory, model and
    MCP servers, with Add, Edit and Open buttons.
- **History search.** Past conversations can be searched by anything said in
  them, not only by their title.
- **Liquid glass and spring motion.** Popovers and panes are frosted glass with
  a highlight that follows the pointer. They open with a spring, lists arrive
  in a short stagger, and buttons answer a press with a ripple. All of this
  turns off when the system asks for reduced motion or reduced transparency.

## 2.34.1

- **Security:** `ws` updated past a known high-severity issue.

## 2.34.0

- **/swarm runs real parallel agents in the panel.** The request is split into
  parts that touch separate files, one agent works on each part at the same
  time, the panel shows a live row per agent, and when they finish the whole
  result is checked and the seams fixed. Uses the model chosen in the panel; the
  SMARAN.AI app no longer has to be open.
- **Enhance is honest.** With the SMARAN.AI app closed it falls back to the
  chosen model, then to a model in Ollama. When nothing can answer it says why,
  instead of showing "Prompt enhanced" over an unchanged draft.
- The welcome pill shows whole phrases instead of half-typed text.

## 2.33.2

- **Apple Liquid Glass UI & interactive highlights.** Added translucent optical
  glass surfaces with specular rim lighting, pointer-tracked caustic glints,
  staggered card entrances, and a clickable glowing typewriter prompt pill in
  the SMARAN.AI Codex panel.

## 2.33.1

- **Neural Engine UI redesign.** Upgraded the SMARAN.AI Codex panel with a
  glassmorphic hero card, 2x2 capability grid, quick-launch prompt cards, and a
  frosted glowing composer capsule.

## 2.33.0

- **Always findable.** A `SMARAN.AI` item in the status bar opens the panel from
  anywhere, and the first run of a new version opens the panel once — which also
  brings back the activity-bar icon if it had been hidden.

## 2.32.2

- **Antigravity-style input bar.** `+` menu with `@` Mentions and `/` Actions
  (including `/swarm`), a model pill, the Local Permissions pill (Request Review,
  Default, Auto, Turbo) and a collapsible "Worked for Xs · done/total steps" card.

## 2.31.0

- **The Browser tab is safer.** Addresses are checked before the agent's browser
  opens them, and what a page says is shown as text, never run.
- The website link in the extension points to the new site.

## 2.30.0

- **A Browser tab in the panel.** Open a dev server or any page, see a picture
  of it, the things on it you can press, and the errors the page logged; press,
  type, scroll and reload from the panel, or send the errors to the agent to fix.
  The agent's own browser steps (open, click, type, reload, and now
  `browser_scroll`) show up there as they happen.
- **Everything from 2.28 and 2.29 is back.** A build made from an older copy of
  the source had gone out as 2.26/2.27 and dropped them: the open-model tool-call
  formats, the model filtering, the "ran out of room" retry, the host's own error
  words, 60 steps, and the preview path alias.
- A second message sent while a run is going is answered ("Still working on the
  previous request") instead of dropped; the waiting line names the model and step.

## 2.29.0

Three things free models on OpenRouter and NVIDIA did to real runs:

- **Only models that can do the work are listed.** google/lyria-3-pro-preview
  - a music model - was in OpenRouter's free list, and every task sent to it
  came back "returned an empty reply". OpenRouter models that make sound or
  pictures, or that take no tools, are left out. From NVIDIA's list (and every
  other OpenAI-style host's) embedding, reranking, safety, reward, parsing,
  speech and image models are left out: 18 of NVIDIA's 84.
- **"Ran out of room" is asked again with more room.** openrouter/free routes to
  thinking models, which spent the whole 4K reply budget on hidden reasoning
  and wrote nothing. A reply that ends like that is asked again with twice the
  room - 8K, 16K, up to 32K - before it is reported.
- **What the host actually said.** OpenRouter's "Provider returned error" now
  shows the host's own words ("temporarily rate-limited upstream"), and a
  429 says plainly that the free model is busy and to try again or pick
  another.

## 2.28.0

- **Nemotron and other open models can run commands again.** Asked for
  `<tool_call name="run_command">` with tags inside, nemotron on NVIDIA wrote
  the arguments as JSON - `{"command": "..."}` - which was read as no
  arguments: "run_command failed: it needs command" three times, then the run
  stopped with nothing done. JSON arguments are read now, and so are the other
  formats open models use: the Qwen3-Coder / Nemotron `<function=…>
  <parameter=…>` template, Hermes JSON in `<tool_call>`, NeMo
  `<TOOLCALL>[…]`, attributes, a command given as a list of words, and
  `command_line` / `input` for `command`. 16 new tests, one per format.
- **`preview` accepts `path`.** qwen2.5-coder:7b called it with
  `path: index.html` and was refused three times. Found in a live run.
- **Found by giving the real extension your calculator prompt in a real VS
  Code** with Ollama, LM Studio (qwen2.5-coder 7B) and Gemini, and fixing
  every place it stopped:
  - a call written inside a code fence (```` ```tool_call name="preview"> ````,
    even with the `>` and the `<content>` tag missing) is read, and a
    `write_file` written that way saves the rest of the fence as the file;
  - code shown in a message while a different tool is called is pointed out
    ("that was not saved - call write_file"); before, it was only noticed when
    no tool was called at all;
  - a page asking for a file that does not exist ("404 for /app.js") is said
    in those words, with "create app.js"; a 7B model had edited the script tag
    to the same text three times;
  - the browser's own `/favicon.ico` request is not reported as a failure -
    a model "fixed" it by writing an HTML comment into favicon.ico;
  - opening or checking the page again after a file changed is not counted as
    a loop; the run was stopped for "the same open_browser three times" while
    it was writing the missing files in between;
  - a file wrapped in `<![CDATA[ ... ]]>` (Gemini) is saved without the
    wrapper; it was saved with it, and the page began with `<![CDATA[`;
  - a provider's "high demand" (503) is waited out longer: 5, 15, 30, then
    60 s.
- **Room to finish.** The step limit is 60 (was 24). "Build me a scientific
  calculator" stopped at 24 halfway through. Looping is still stopped by the
  repeat checks, not by this number.
- **A slow model no longer looks like a dead one.** The strip above the box
  says which model it is waiting for, the step, and the seconds.
- **No silent messages.** A message sent while a run is going says it was
  not sent and why; a panel moved to another side bar mid-run gets its Stop
  button back.
- **A model your account cannot use is said so.** NVIDIA's "Function '<id>':
  Not found for account '<id>'" now reads "That model is listed, but your
  account cannot use it. Pick another model."
- README rewritten to match the panel: the presets and the two dials behind
  them, every tool, preview and browser testing, settings, privacy.

## 2.27.0

- **Choose the folder from the panel.** The folder name at the top of the
  agent panel is a button: click it to pick the folder the agent works in.
  A window with no folder open works too, and the choice is remembered.
- **A dropped connection is retried.** "read ECONNRESET" and similar network
  drops are asked again (after 2, 5 and 10 seconds) instead of ending the run.

## 2.26.0

- **Rename everywhere in one edit.** `edit_file` takes an optional
  `replace_all` ("true"): every occurrence is replaced. Without it a text that
  appears more than once is still refused, and the message now says how to
  replace them all. Found by giving the agent a real task in a real VS Code:
  a model renaming `expect` in a test file was refused seven times and never
  finished.
- Tested in VS Code 1.141 (7/7 inside the editor) and with a live model:
  Groq `openai/gpt-oss-120b` built the requested library, ran its tests and
  wrote the README in 6 steps; the library passed independent checks.

## 2.25.0

- **No usage counts.** The extension no longer counts installs and launches,
  and the `smaran.usageReporting` setting is gone. The published 2.24.0 had
  no address to send them to, so it never sent any - the code and the
  setting were removed so nothing can.

## 2.24.0

Tested the way it was reported - "Create a snake game", then "CONTINUE" - in
a real VS Code, and fixed what went wrong:

- **A free model that can do the job: "SMARAN.AI app".** A new provider at
  the top of Setup. It uses the free keys already saved in the SMARAN.AI
  app (Groq, Gemini, NVIDIA, Mistral, OpenRouter...), picks the best one
  that is answering, and moves to another when one fails; the chip shows
  which model answered. The keys stay in the app; only this computer may
  ask. With it, a snake game was written, opened, played with the arrow
  keys and fixed by the agent - checked by hand afterwards.
- **It remembers.** A run that stopped (step limit, unusable calls, Stop)
  was forgotten, so "continue" reached a model that asked what to work on.
  Every run is now kept with what was done and why it stopped.
- **Play-testing.** `browser_key` presses keys on the page (arrows, Space,
  Enter). `browser_check` describes canvases - painted or empty, and whether
  the picture changed since the last check - shows console.log lines, and
  answers alert() dialogs instead of freezing for 20 s.
- **Pages open from disk.** `open_browser index.html` opens the file; it
  used to try localhost:8000 with no server running.
- **Fewer wasted steps.** A file written in a ``` block beside the call is
  used; common wrong argument names (path for url, cmd for command) are
  accepted; a cycle of identical calls stops even when they alternate; a
  blank command is a failure, not a tick.
- The agent may only say "tested" or "works" for what a tool showed, and
  may not fix a check by removing the rule it tests.

## 2.23.1

- **"Hi" is answered, not turned into work.** A greeting got its reply, and
  then the "act, do not describe" rule pushed the model to call a tool; it
  listed the project 24 times until the step limit. That rule now applies
  only when the message asks for work (build, fix, create, run, a file
  name - Hinglish too), and it no longer prints a line about itself.
- **The same call with the same result, three times, stops the run** - not
  only failing ones. The second time the model is told to use what it has.
- **Copy and Edit** on your messages, **Copy** on replies - on hover.
- Formatting inside formatting (**`file.js`**) no longer shows backticks,
  and the spacing between messages is tighter.
- Replicate: requests carry a named client; "Python-urllib" was refused
  with 403 by providers behind Cloudflare.

## 2.23.0

**One history with the SMARAN.AI app.** A coding task begun in the app's
Code section is in the extension's History, and can be carried on here from
where it stopped; carry it on here and the new turns are in the app; a task
begun here is listed in the app's Code section. Deleting one in either place
deletes it in both. History shows whether it is shared, and marks tasks that
came from the app. It needs the app running on this computer (version 1.0.31
or later) - it is the app that holds the shared copy; nothing goes to a
server of ours. The sync was in 2.22 but never worked: the app refused the
extension on its own machine (HTTP 401) and the app's Code conversations
were a separate store it never read. "Clear all" clears this project's
tasks only, not the app's.

**Replies that read like a conversation.** Reported as unclear, boring, and
repeating itself:

- Each action is one line in words - "Read server.js", "Created
  public/app.js +118", "Ran `node --test`" - with a spinner that becomes a
  tick, a cross, or a declined mark, and opens to show the coloured diff or
  the output. A call and its result were two unrelated boxes.
- Every file edit was shown twice: once as "Proposed edit" squashed into a
  heading, then again as its result. Now once.
- Replies are formatted: headings, lists, bold, `code`. They were raw
  markdown.
- The end of a run is one line - "Done · 13 steps · 7 file changes" - instead
  of a list of function names.
- Small, purposeful motion (entries arrive, actions finish, details unfold),
  off entirely when the system asks for reduced motion. A reopened
  conversation no longer shows a "Writing an answer" timer that never stops.

**Finishing what was asked.** A Notes app came back "finished" with no
index.html: "Node.js" in the task had been taken for a file, and a declined
command switched the missing-file check off. Runtimes are not files now, the
check runs twice, and only a declined write excuses a missing file. The
agent is also told to treat each listed requirement as a checklist item and
to test each named case.

**Gemma's third spelling.** Gemma 4 in LM Studio also writes calls as
`call:write_file(path="a.js", content="...")`; those are read now too.

## 2.22.2

Every provider was put through the same real task in a real VS Code - build a
library with tests and a README, run the tests - and each failure found was
fixed:

- **Ollama forgot the task.** The extension never set Ollama's context size,
  so the default small window silently dropped the instructions and the tool
  list. It now asks for 16K, and every provider's conversation is kept inside
  the model's real window (older tool output is shortened first).
- **LM Studio ran out of room** after a few steps: models load at 8K there.
  The window is read from LM Studio and replies are sized to fit. When the
  server is not running, the message now says how to start it instead of
  "connect ECONNREFUSED".
- **Gemma's own tool-call syntax** (`<|tool_call>call:...`), the mixed form
  it also writes (that opening, then `<path>` and ``content=`...` ``) and a
  bare `content=` after the path are understood; files written that way were
  lost. Gemma 4 in LM Studio now finishes the whole task.
- **Groq:** gpt-oss is offered native tools on every step (Groq rejected its
  calls with "Tool choice is none"), and rate limits are waited out as long as
  Groq asks, up to 90 s, instead of ending the run. A request over Groq's
  per-minute size ("Request too large", HTTP 413) is shrunk and sent again,
  and a written file's diff is no longer echoed back to the model in full -
  that doubled every later request. A call the model garbled (HTTP 400
  "Failed to parse tool call", or raw newlines inside its JSON) is asked for
  again instead of ending the run.
- **Finished means finished.** A reply that only announces the work ("Let's
  start by...") is asked to act; files the task names are checked on disk
  before a run calls itself done; the same failing call three times stops the
  run with a reason instead of looping to the step limit; an edit whose find
  and replace are identical is refused.

## 2.22.1

**"ollama" works as Ollama's name in settings.** Ollama's provider id is
empty, and `"smaran.provider": "ollama"` written by hand made the model list
fail with "not a provider this knows" while chat through it worked. Both
names now mean Ollama. A new test runs chat and the model list against
stand-ins for Ollama and LM Studio on every build.

## 2.22.0

**A live preview beside the editor, that updates as the agent works.** The
first HTML page the agent writes in a run opens in VS Code's own browser in
the column next to the code, and reloads by itself on every later change - so
you watch the page being built, the way Claude Code and Codex show it. The
agent can also open it for any page or a local dev server with the new
`preview` tool, and test the same address in its own Chrome window
(`open_browser`, `browser_check`, `browser_click`, `browser_type`).

The preview is served from 127.0.0.1 only, never outside the workspace, and
never anything under a dot-name - `.env` and `.git` stay unreadable from a
browser tab. Verified in a real VS Code: the preview opens in column 2 and
the code stays in column 1.

**LM Studio, end to end.** Tested with Gemma through LM Studio's CUDA engine:
the agent wrote a library that passes independent checks. When a model runs
out of room mid-run, the message now says so and that the files it already
wrote are kept - it used to say it had written nothing.

## 2.21.0

Found by giving the extension a real task in a real VS Code - build a small
library with tests and a README - with qwen2.5-coder:7b through Ollama, and
reading every step.

**A file wrapped in a Markdown fence is written without it.** The model sent
```` ```javascript ```` around the file and the fence went to disk, so
`stats.cjs` began with a fence and could not load. A fence around the whole
file is removed; Markdown files, and code that merely contains a fence, are
left alone.

**"Finished" means the files exist.** A model that typed out what a tool
result looks like ("Created stats.test.cjs." and a diff), or showed a file in
its reply ("Here's the content for `stats.cjs`:") without calling a tool,
ended the run as finished with nothing on disk. Now, when a file it claims to
have written does not exist, it is told so and asked for the real call. Judged
against the disk, so a true summary is never mistaken for one - and never in
Plan mode, where showing code is the right answer.

**A complete write missing only `</tool_call>` is run.** The same model closed
`</content>` and stopped, three times running; the rule against running a
cut-off write refused it every time. A write whose content closed and whose
arguments are all present is complete; one cut off inside the content, or
missing its content, is still refused.

**LM Studio with no engine installed says what to do.** Its own message named
the problem but not the fix; the fix is now appended.

**Documentation.** The key setting still claimed keys stay in settings.json
and that the desktop app's keys are picked up - neither has been true since
keys moved to the keychain. Corrected, and LM Studio is described in the
README.

## 2.20.0

**It works with models that spell the tag differently.** nemotron-3-super
sends `<toolcall name="read_file">` with no underscore, closed with `</tool>`.
The parser required both to be exact, so every call was rejected, the panel
said "that tool call did not arrive in a form it could run" and asked again,
and the model sent the same thing back. The agent did nothing at all for the
whole run while looking busy.

Being strict there bought nothing: there is no other thing a message shaped
like that could be, and refusing it does not make the model change - it only
makes the extension useless with that model. The underscore is optional now, a
hyphen works, and the close may be `</tool_call>`, `</toolcall>`, `</tool>` or
missing because the reply ran out.

A call that was cut off is still run when it only reads. When it writes it is
not: the content is exactly the part that went missing, and running it would
put half a file on disk and report success.

**The caution under the mode menu is gone.** It sat beneath four plain choices
and made them read as a caveat rather than an answer.
## 2.19.0

**One question instead of a form.** The mode menu was two headings, seven
options with a sentence under each, and a three-sentence warning - it asked
you to compose your own combination of two dials. It is now one question and
four one-line answers: Plan only, Ask me first, Work on its own, Full access.
The dials are still there underneath, so anything set before still works; what
went is having to build the pairing yourself.

**Bare markup can no longer reach the screen.** `<tool_calls>` was still
appearing even after the parser was taught to drop it, so it was arriving by a
path that check does not sit on. Rather than guess which, the panel now
refuses anything whose entire content is a tag, at the single point every
entry passes through. A sentence that mentions a tag is still a sentence.
## 2.18.0

**`<tool_calls>` no longer appears in the transcript.** Several models wrap
their call in a container and put the real call inside it. The parser found
the inner one, and everything before it was treated as something the model had
said - so the opening tag was printed at you, in the middle of a run that was
working perfectly. A line that is nothing but a tag is dropped now; a sentence
that mentions one is kept.

**An action is a line.** Every step was a bordered, blurred card headed
"Step 1 - LIST_FILES" with its arguments underneath: four lines of panel for
one word, and a run of twenty steps was twenty of them stacked down the
sidebar. Now it is the tool's own name and what it was given, on one line, in
the editor's code font. The step number is gone - it counted requests to the
model, which nobody was following.

**The mode menu says a third as much.** Seven options each carried a full
sentence, under two headings, under a three-sentence warning. Seventy-three
words of explanation for a control you touch rarely, now twenty-six, and the
warning is the one line it was actually about: a command can reach outside the
folder whatever the setting is.
## 2.17.0

**It can hand a question to a second agent.** The reason is the context
window, not cleverness. "Find where the login redirect is decided" means
reading twenty files to quote three lines - and done in the main conversation,
all twenty stay in it: every later step re-reads them, the actual task drifts,
and on a small model the window fills and the task falls out of it. What looks
like a model getting worse as a run goes on is usually it being asked to hold
a filing cabinet.

`delegate` runs a second agent in a conversation nobody keeps, with the same
tools and the same permissions, and hands back the answer with a note of which
files it looked at - not their contents, which would undo the point.

A delegate cannot delegate. The first attempt at that limit did not work:
"only the outermost run registers a handler" left the handler registered while
the sub-agent ran, so a sub-agent asked to delegate nested five levels deep
and was still going when its step budget stopped it. The handler is now
removed for the duration of a delegated run and put back afterwards, so the
nesting is one level and the main run can still delegate more than once.
## 2.16.0

**It can press things and fill them in.** Reading a page tells you it loaded;
half of what a page does only happens after somebody presses something. The
agent can now click and type, so it can submit the form, open the menu, and
read back what the page did about it.

Things are found by the words a person would read on them - `browser_click`
with "Save", not a CSS selector a model is guessing at. When nothing matches
it says so and lists what is actually on the page; when several match it
presses none of them and names them. An exact label wins over a partial one,
so "Sign in" does not become ambiguous just because "Sign in again" exists.

`browser_type` selects what is already in the field before typing, so it
replaces rather than appends, and can press Enter afterwards.

The click is a real mouse event at the element's position rather than
`element.click()`, so hover, focus and anything listening for a genuine press
behave as they would for a person.

Exercised against a real form: pressing Sign in with the field empty produced
"Name is required", typing a name and pressing it produced "Welcome,
Shashwat", and asking for a button that does not exist refused and listed the
ones that do.
## 2.15.0

**You can see what it changed.** An edit used to be reported as
`Wrote src/panel.ts (412 lines).` - which says a file was touched and nothing
about what happened to it. A one-character fix and a rewrite read identically,
and the only way to tell them apart was to open the file and compare it
against a version you no longer had.

Every write and every edit now comes back as a diff: the changed lines with a
few either side, `+3 -1` at the top, and the untouched middle collapsed to
`… 40 unchanged lines`. Added and removed rows are tinted in the editor's own
diff colours, so it matches a diff anywhere else in the window.

**And you can put it back.** Every change is kept with what was there before,
so *SMARAN.AI Codex: Undo the last file change* restores it - or deletes the
file, if the agent was the one that created it. It refuses when the file has
changed since the agent wrote it, because restoring an older version over your
own edit is worse than the change staying.

The diff is computed here rather than pulled in: the common start and end are
cut away first, so a one-line change in a long file stays cheap, and a rewrite
too large to line up honestly is summarised instead of freezing the panel.
## 2.14.0

**The agent can open a browser and read what the page says.** It could build
a web page and never once find out whether it worked: it wrote the code, said
it was done, and you opened the page and found it broken. What was missing was
not cleverness, it was eyes.

Three tools: `open_browser` opens a real Chrome or Edge window you can watch,
`browser_check` reports what the page says about itself, and `browser_reload`
does it again after a fix. What comes back is uncaught errors with the file and
line, console errors and warnings, requests that failed with their status, and
the text the page actually rendered.

Proven on a page built to be broken in three ways at once. It reported the
ReferenceError and where it was thrown, both console lines, and the 404 for a
missing image; after the fixes, the reload said there was nothing left.

It uses the Chrome DevTools Protocol, which is how Puppeteer and Playwright
work, so nothing is downloaded - the browser is already on the machine. It
opens its own empty profile rather than attaching to yours: your tabs, cookies
and logins are not in reach of a model.

It reads and does not click. Reading is what closes the loop between making a
change and knowing whether it worked, and reading cannot break anything.
## 2.6.0

**Install and remove Ollama models without leaving the panel.** Type a name,
watch it download, delete one you no longer want. Only Ollama: LM Studio's
local server speaks the chat API and nothing else — it has no endpoint for
fetching or deleting a model, so the buttons are not offered where they cannot
work.

**The model list is at the top of Setup**, not underneath eight provider
cards. Choosing a model is the thing people come here to do most often, and it
was the furthest thing to reach.

The model chip in the composer showed "Ollama (on this machine) · qwen2.5-…"
and was cut mid-word. It shows the model; the pair is on the tooltip.

## 2.5.0

**Your own message was missing from every saved conversation.** The panel drew
it and posted the task; nothing wrote it down. Reopening from History showed
the answers with no sign of what they were answering.

**Ollama and LM Studio are both listed, with what each one currently has** —
"3 models", "not running". Plenty of people have both installed, and until now
the list said the same thing about both either way.

## 2.4.0

**LM Studio.** No key; start its local server and whatever you have loaded
appears in the model list. `smaran.lmStudioUrl` if it is not on the default
port.

**Keys were being wiped as you typed them.** The Setup screen is rebuilt
whenever anything changes, and a rebuild replaced every input — so a key
pasted before selecting the provider vanished, and Save then stored nothing.
What you have typed now survives the redraw, there is a Show button because a
password field hides a bad paste, and saving says so.

Nothing suggests a particular model to install any more. Whatever you have in
Ollama is what the list offers.

## 2.3.0

**A look of its own.**

The panel used the editor's own colours, which made it correct and forgettable
— a grey box among grey boxes. It has its own now: neon on deep blue, glass
panels over a drifting wash of colour, a perspective grid, a slow scanline, and
a glow on whatever you are touching.

Every state has a colour that means something. Your message is violet, a tool
call is magenta, its output is dimmed because it is the longest thing on screen
and the least often read in full, a finished run is green, and anything waiting
for your approval is amber. A run in flight draws a light along the top, so
"is it doing anything" is never answered by watching for text to appear.

It is all CSS. There is no canvas and no timer — a panel that sits open all day
should not spend a core on its own wallpaper — and every animation stops when
your operating system says you do not want motion.

## 2.2.0

**A panel you can actually use, and four modes that are real.**

2.1.0 had one text box. Everything else — which provider, which key, which
model — was in `settings.json`, which is a fine place for a preference and a
poor place for the first five minutes of using something.

* **Modes: Plan, Manual, Edit automatically, Auto.** How much it may do
  without asking. Enforced where the tool would run, not asked of the model:
  in Plan mode the tools that change things refuse, whatever the model tries.
  Auto pauses for the handful of things that are hard to undo — deleting
  recursively, force-pushing, piping a download into a shell.
* **Setup, in the panel.** Eight providers, a field for each key, and a model
  list fetched from the provider you picked — 420 from OpenRouter with the
  free ones marked, 38 from Google, 82 from NVIDIA. Coding models sort first.
* **Keys moved to the OS keychain.** `smaran.apiKeys` put them in a plain text
  file that Settings Sync copies to every machine you sign in on. Anything
  already there is moved across once and the setting is emptied.
* **History.** Every conversation, saved per project, reopenable.
* **Attach a file.** One inside the project is named for the agent to read;
  one from outside is included, because no tool can reach it.
* **Approval is a real pause.** The run stops on the question. Nothing is
  written and no command runs until you answer.
* Code blocks with a copy button, a link straight to any file a step touched,
  and the folder always in view.

`smaran.planFirst` is replaced by `smaran.mode`.

## 2.1.0

**It no longer needs anything else installed or open.**

2.0.0 put the agent in the SMARAN.AI desktop app and had the extension call
it. That made a 266 MB install, left running, the price of using this in the
editor — the wrong trade for something most people will try before they have
ever heard of the app. If the app was not running, the panel said so and
stopped, which was the feature working exactly as designed and still being the
wrong answer.

The agent runs in the extension now. All you need is a model:

* one in [Ollama](https://ollama.com) on your machine — nothing leaves it; or
* a provider key. Groq, Google Gemini, OpenRouter and NVIDIA all have free
  tiers.

Your key goes straight to the provider. There is no server of ours in between.

Keys already entered in the SMARAN.AI app are picked up if it happens to be
installed, so you do not type them twice — but it never has to be running.

`smaran.backendUrl` is gone; `smaran.ollamaUrl` replaces it.

## 2.0.0

**A rewrite, because 1.5.0 was not an agent.**

It sent your question, took the one reply, scanned it with two regular
expressions for a `create_file` or a `run_command`, did whatever matched, and
stopped. The model never found out whether the file was written, whether the
command failed, or whether the test it had just written passes. One guess, and
nothing to correct it if the guess was wrong. No API key or prompt could fix
that — the shape was wrong, not the model.

2.0.0 runs the loop: ask, run the tool, feed the result back, ask again. So it
can read a file, notice the function is not where it assumed, search for it,
edit the right place, run the tests, see one fail, and fix it.

* Seven tools instead of two: `list_files`, `read_file`, `write_file`,
  `edit_file`, `search`, `run_command`, `git`.
* Everything is confined to the folder you have open. Paths are resolved and
  then checked to still be inside it, so `../` and a symlink pointing out of
  the tree both fail as a message.
* It says what it intends to do and waits, unless you turn `smaran.planFirst`
  off. Every step appears as it happens, and **Stop** ends a run where it is.
* Each run ends with the tools that **actually ran**. A small model will write
  one file and report that it wrote three; you should not have to take its
  word.
