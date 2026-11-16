/**
 * WhatsApp messages, UPI payments and steps on the screen, asked for in words.
 *
 * It asks what it does not know - who, what to write, which of several people
 * with that name, how much - and then opens the app with everything filled in.
 * THE LAST STEP IS ALWAYS THE PERSON'S: Send in WhatsApp, the PIN in the UPI
 * app. The native side (PhoneTasks.java) refuses to press anything that sends,
 * pays, deletes or grants permissions, whatever is asked here.
 *
 * The parsing below is pure and tested (phoneTasks.test.js); `handlePhoneTask`
 * is the only part that touches the phone.
 */

const ASK_MS = 90 * 1000;
const CANCEL = /^(cancel|stop|rehne do|chhodo|chodo|nahi|no|mat karo|band karo)[.!।]?$/i;
const UPI_ID = /\b([a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,63})\b/i;

/** "Ramesh ko WhatsApp karo ki main late hoon" -> {kind, name, text}. */
export function parseMessage(said) {
  const s = String(said || '').trim();
  if (!/\b(whats\s?app|message|msg|text|sandesh)\b/i.test(s)) return null;
  if (/\b(pc|computer|laptop|desktop|email|mail|sms)\b/i.test(s)) return null;
  if (!/\b(karo|kar do|kardo|bhejo|bhej do|send|bolo|likho|to|ko|message\s+\w)/i.test(s)) return null;
  let name = '';
  let text = '';
  const textMatch = s.match(/(?:\bki\b|\bthat\b|\bsaying\b|\blikho\b|\bbolo\b|:)\s*["'“]?(.+?)["'”]?$/i);
  if (textMatch && !/^(karo|kar do|bhejo)$/i.test(textMatch[1].trim())) text = textMatch[1].trim();
  const head = textMatch ? s.slice(0, textMatch.index) : s;
  const ko = head.match(/([\p{L}.]+(?:\s+[\p{L}.]+)?)\s+(?:ko|se)\b/iu);
  const to = head.match(/\b(?:to|message|msg|text)\s+(?!to\b|on\b|karo\b|kar\b|bhejo\b|send\b|whatsapp\b|ko\b)([\p{L}.]+(?:\s+(?!on\b|karo\b|kar\b|ko\b|ki\b|that\b|whatsapp\b)[\p{L}.]+)?)/iu);
  if (ko) name = ko[1];
  else if (to) name = to[1];
  name = name.replace(/\b(whats\s?app|par|pe|on|please|plz|ek|a)\b/gi, '').trim();
  if (/^(mujhe|me|mere|apne|kisi|kisiko|someone)$/i.test(name)) name = '';
  return { kind: 'message', name, text };
}

/** "Ramesh ko 200 rupaye bhejo" / "pay 500 to shop@okaxis" -> {kind, name, vpa, amount}. */
export function parsePayment(said) {
  const s = String(said || '').trim();
  const money = /\b(pay|payment|upi|rupay\w*|rupees?|rs\.?|inr)\b|₹/i.test(s)
    || (/\b\d+\b/.test(s) && /\b(bhejo|bhej do|send)\b/i.test(s) && !/\b(message|msg|whats\s?app|photo|file)\b/i.test(s));
  if (!money) return null;
  if (/\b(pc|computer|laptop)\b/i.test(s)) return null;
  const amount = (s.match(/(?:₹|rs\.?\s*)?\b(\d{1,6}(?:\.\d{1,2})?)\b/i) || [])[1] || '';
  const vpa = (s.match(UPI_ID) || [])[1] || '';
  const named = s.replace(UPI_ID, '').match(/([\p{L}.]+(?:\s+[\p{L}.]+)?)\s+ko\b/iu)
    || s.replace(UPI_ID, '').match(/\bto\s+([\p{L}.]+(?:\s+[\p{L}.]+)?)/iu);
  let name = named ? named[1].replace(/\b(rupay\w*|rupees?|rs|upi|payment|pay)\b/gi, '').trim() : '';
  if (/^(mujhe|me|kisi|kisiko)$/i.test(name)) name = '';
  return { kind: 'pay', name, vpa, amount };
}

/** "screen par kya hai", "Settings kholo aur Wi-Fi par tap karo" -> {kind, goal}. */
export function parseScreen(said) {
  const s = String(said || '').trim();
  if (/\b(pc|computer|laptop|desktop)\b/i.test(s)) return null;
  if (/\b(screen|is page|is app|yahan)\b.*\b(kya|what|padho|read|batao|dikh)/i.test(s)
    || /\b(what'?s|what is|read)\b.*\b(on )?(my |the )?screen\b/i.test(s)) return { kind: 'screen', goal: s, readOnly: true };
  if (/\b(tap|click|press|dabao|scroll|neeche|upar|type karo|likh do|search karo)\b/i.test(s)
    && /\b(screen|par|pe|on|button|app)\b/i.test(s)) return { kind: 'screen', goal: s, readOnly: false };
  return null;
}

export function parsePhoneTask(said) {
  return parsePayment(said) || parseMessage(said) || parseScreen(said);
}

/** Which person: "2", "dusra", "second", or a word from their name. */
export function pickPerson(people, answer) {
  const a = String(answer || '').trim().toLowerCase();
  const words = { pehla: 1, pahla: 1, first: 1, ek: 1, dusra: 2, doosra: 2, second: 2, do: 2, teesra: 3, tisra: 3, third: 3, teen: 3, chautha: 4, fourth: 4 };
  const n = Number((a.match(/\d+/) || [])[0]) || words[a.split(/\s+/)[0]] || 0;
  if (n >= 1 && n <= people.length) return people[n - 1];
  const hit = people.filter((p) => a && p.name.toLowerCase().includes(a));
  return hit.length === 1 ? hit[0] : null;
}

function listPeople(people) {
  return people.map((p, i) => `${i + 1}. ${p.name} (${p.numbers[0]})`).join('\n');
}

// ── the conversation ────────────────────────────────────────────────────────

let pending = null; // { task, waiting: 'name'|'text'|'pick'|'amount'|'vpa', people?, at }

export function resetPhoneTask() { pending = null; }

/**
 * Handle `said` if it is (or answers a question about) a phone task.
 * Returns { spoken } or null. `phone` is the SmaranDevice plugin;
 * `ai(messages)` returns the model's reply text (for the screen).
 */
export async function handlePhoneTask(said, { phone, ai } = {}) {
  let task;
  // A whole new request ("WhatsApp message karo" again) starts over; it is
  // not the answer to "Kisko?".
  const fresh = parsePhoneTask(said);
  if (fresh && pending && pending.waiting !== 'text') pending = null;
  if (pending && Date.now() - pending.at < ASK_MS) {
    if (CANCEL.test(String(said).trim())) { pending = null; return { spoken: 'Theek hai, rehne diya. Kuch nahi bheja.' }; }
    task = { ...pending.task };
    const field = pending.waiting;
    const people = pending.people;
    pending = null;
    if (field === 'approve') {
      // Every step on the screen is asked about first (the in-app
      // disclosure promises this).
      if (!/^(haan|ha|han|yes|ok|okay|kar do|karo|theek hai|हाँ|हां)\b/i.test(String(said).trim())) {
        return { spoken: 'Theek hai, wo step nahi kiya.' };
      }
      const move = task.step;
      const result = await phone.screenStep({ action: move.action, index: Number(move.index ?? -1), text: move.text || '', fingerprint: task.fingerprint });
      task.done = [...(task.done || []), `${move.action} ${move.index ?? ''} -> ${result?.said}`];
      delete task.step;
      if (!result?.ok) return { spoken: result?.said || 'Wo step nahi ho paaya.' };
      await new Promise((r) => setTimeout(r, 900));
    } else if (field === 'pick') {
      const person = pickPerson(people, said);
      if (!person) { pending = { task, waiting: 'pick', people, at: Date.now() }; return { spoken: `Kaun sa? Number boliye:\n${listPeople(people)}` }; }
      task.person = person;
    } else if (field === 'amount') {
      const amount = (String(said).match(/\d{1,6}(?:\.\d{1,2})?/) || [])[0];
      if (!amount) { pending = { task, waiting: 'amount', at: Date.now() }; return { spoken: 'Kitne rupaye? Sirf amount boliye, jaise 200.' }; }
      task.amount = amount;
    } else if (field === 'vpa') {
      const vpa = (String(said).match(UPI_ID) || [])[1];
      if (!vpa) { pending = { task, waiting: 'vpa', at: Date.now() }; return { spoken: 'UPI ID boliye ya likhiye, jaise naam@okaxis.' }; }
      task.vpa = vpa;
    } else {
      task[field] = String(said).trim();
    }
  } else {
    task = fresh;
    if (!task) return null;
  }
  if (task.kind === 'message') return message(task, phone);
  if (task.kind === 'pay') return pay(task, phone);
  return screen(task, phone, ai);
}

function ask(task, waiting, spoken, people) {
  pending = { task, waiting, people, at: Date.now() };
  return { spoken };
}

async function choosePerson(task, phone) {
  if (task.person) return { person: task.person };
  const found = await phone.findContacts({ name: task.name });
  if (found?.error === 'no-permission') return { reply: { spoken: 'Contacts dekhne ki permission nahi mili, isliye naam nahi dhoondh paaya.' } };
  // One choice per number: a person saved with two numbers is asked about
  // too, instead of the first number being used silently.
  const people = (found?.people || []).filter((p) => p.numbers?.length)
    .flatMap((p) => p.numbers.map((n) => ({ name: p.name, numbers: [n] })));
  if (!people.length) { task.name = ''; return { reply: ask(task, 'name', `"${task.name || 'Us naam'}" contacts mein nahi mila. Kisko? Poora naam boliye.`) }; }
  if (people.length > 1) {
    return { reply: ask(task, 'pick', `${people.length} log mile. Kaun sa?\n${listPeople(people)}`, people) };
  }
  return { person: people[0] };
}

async function message(task, phone) {
  if (!task.name && !task.person) return ask(task, 'name', 'Kisko message karna hai?');
  if (!task.person) {
    const lookedFor = task.name;
    const got = await choosePerson(task, phone);
    if (got.reply) {
      if (pending?.waiting === 'name') got.reply.spoken = `"${lookedFor}" contacts mein nahi mila. Kisko? Poora naam boliye.`;
      return got.reply;
    }
    task.person = got.person;
  }
  if (!task.text) return ask(task, 'text', `${task.person.name} ko kya likhna hai?`);
  const opened = await phone.whatsappDraft({ number: task.person.numbers[0], text: task.text });
  if (!opened?.opened) {
    return { spoken: opened?.reason === 'no-whatsapp' ? 'Is phone par WhatsApp nahi mila.' : `${task.person.name} ka number sahi nahi lag raha.` };
  }
  return { spoken: `WhatsApp mein ${task.person.name} ki chat khol di, message likh diya hai: "${task.text}". Check karke Send aap dabaiye - main khud nahi bhejta.` };
}

async function pay(task, phone) {
  if (!task.vpa && !task.name) return ask(task, 'vpa', 'Kisko payment karna hai? Unki UPI ID boliye.');
  if (!task.vpa) {
    // A contact's number is not their UPI ID; the payee has to be exact.
    return ask(task, 'vpa', `${task.name} ki UPI ID kya hai? (jaise ${task.name.split(' ')[0].toLowerCase()}@okaxis)`);
  }
  if (!task.amount) return ask(task, 'amount', 'Kitne rupaye bhejne hain?');
  const opened = await phone.upiPay({ vpa: task.vpa, name: task.name || task.vpa, amount: task.amount, note: 'SMARAN.AI' });
  if (!opened?.opened) {
    const why = { 'no-upi-app': 'Is phone par koi UPI app nahi mila.', 'bad-amount': 'Amount sahi nahi hai (1 se 1,00,000 tak).', 'bad-upi-id': 'UPI ID sahi nahi lag rahi.' };
    return { spoken: why[opened?.reason] || 'UPI app nahi khul paaya.' };
  }
  return { spoken: `₹${task.amount} ${task.vpa} ko - UPI app chuniye, naam aur amount check kariye, phir PIN aap daaliye. Main payment khud nahi karta.` };
}

const SCREEN_RULES = `You help someone use their Android phone. You see the app in front as a numbered list of items.
Reply with ONE JSON object only:
{"say": "short reply in the user's language"} when the goal is to read, describe or answer, or it is done;
{"action": "tap"|"type"|"scroll"|"back", "index": N, "text": "...", "say": "what you are doing"} for one step.
Never tap anything that sends, pays, posts, deletes, installs, buys or grants a permission - stop and tell the person to press it.
Never type passwords, PINs, OTPs or card numbers.`;

async function screen(task, phone, ai) {
  if (!ai) return { spoken: 'Screen samajhne ke liye Settings mein ek AI chuniye.' };
  const done = task.done || [];
  if (done.length >= 6) return { spoken: `Ye kiya: ${done.join('; ')}. Aage ka aap boliye.` };
  const seen = await phone.readScreen();
  if (!seen?.available) {
    const why = { 'not-enabled': 'Screen dekhne ke liye Accessibility settings mein SMARAN.AI on kariye.',
      sensitive: 'Is screen par password ya code hai - main ise nahi padhta.', 'no-app': 'Abhi koi app saamne nahi hai.' };
    return { spoken: why[seen?.reason] || 'Screen nahi padh paaya.' };
  }
  const reply = await ai([
    { role: 'system', content: SCREEN_RULES },
    { role: 'user', content: `Goal: ${task.goal}\nApp: ${seen.app}\nDone so far: ${done.join('; ') || 'nothing'}\nItems: ${JSON.stringify(seen.items)}` },
  ]);
  let move;
  try { move = JSON.parse(String(reply).match(/\{[\s\S]*\}/)[0]); } catch { return { spoken: String(reply || '').slice(0, 600) || 'Samajh nahi aaya.' }; }
  if (!move.action || task.readOnly) return { spoken: move.say || (done.length ? `Ho gaya: ${done.join('; ')}.` : 'Ho gaya.') };
  // Nothing is pressed until the person says yes to this step.
  const label = seen.items.find((it) => it.i === Number(move.index));
  const what = { tap: `"${label?.text || label?.desc || move.index}" dabaun`, type: `"${move.text || ''}" likhun`,
    scroll: 'scroll karun', back: 'peeche jaun' }[move.action] || move.action;
  return ask({ ...task, done, step: move, fingerprint: seen.fingerprint }, 'approve', `${move.say ? move.say + ' - ' : ''}${what}? (haan / nahi)`);
}
