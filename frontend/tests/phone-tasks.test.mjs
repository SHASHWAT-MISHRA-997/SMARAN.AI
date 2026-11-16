import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePhoneTask, pickPerson, handlePhoneTask, resetPhoneTask } from '../src/utils/phoneTasks.js';

test('messages, payments and screen requests are recognised', () => {
  assert.deepEqual(parsePhoneTask('Ramesh ko WhatsApp karo ki main late hoon'), { kind: 'message', name: 'Ramesh', text: 'main late hoon' });
  assert.deepEqual(parsePhoneTask('send a whatsapp message to Rahul Sharma saying hi'), { kind: 'message', name: 'Rahul Sharma', text: 'hi' });
  assert.deepEqual(parsePhoneTask('Ramesh ko 200 rupaye bhejo'), { kind: 'pay', name: 'Ramesh', vpa: '', amount: '200' });
  assert.equal(parsePhoneTask('pay 500 to shop@okaxis').vpa, 'shop@okaxis');
  assert.equal(parsePhoneTask('screen par kya hai').readOnly, true);
  assert.equal(parsePhoneTask('Wi-Fi par tap karo').readOnly, false);
  for (const other of ['chrome kholo', 'weather kya hai', 'pc par message karo']) assert.equal(parsePhoneTask(other), null, other);
});

test('which person: number, ordinal word or part of the name', () => {
  const people = [{ name: 'Rahul A', numbers: ['1'] }, { name: 'Rahul B', numbers: ['2'] }];
  assert.equal(pickPerson(people, 'dusra').name, 'Rahul B');
  assert.equal(pickPerson(people, '1').name, 'Rahul A');
  assert.equal(pickPerson(people, 'b').name, 'Rahul B');
  assert.equal(pickPerson(people, 'rahul'), null);
});

function fakePhone(people) {
  const calls = [];
  return { calls,
    findContacts: async (a) => { calls.push(['find', a]); return { people }; },
    whatsappDraft: async (a) => { calls.push(['draft', a]); return { opened: true }; },
    upiPay: async (a) => { calls.push(['upi', a]); return { opened: true }; } };
}

test('asks who, which and what, then only opens a draft', async () => {
  resetPhoneTask();
  const phone = fakePhone([{ name: 'Rahul A', numbers: ['9876543210'] }, { name: 'Rahul B', numbers: ['9123456789'] }]);
  assert.match((await handlePhoneTask('WhatsApp message karo', { phone })).spoken, /Kisko/);
  assert.match((await handlePhoneTask('Rahul', { phone })).spoken, /Kaun sa/);
  assert.match((await handlePhoneTask('2', { phone })).spoken, /kya likhna/);
  const done = await handlePhoneTask('kal milte hain', { phone });
  assert.match(done.spoken, /Send aap dabaiye/);
  assert.deepEqual(phone.calls.at(-1), ['draft', { number: '9123456789', text: 'kal milte hain' }]);
});

test('payment asks UPI ID and amount; the PIN stays with the person', async () => {
  resetPhoneTask();
  const phone = fakePhone([]);
  assert.match((await handlePhoneTask('Ramesh ko 200 rupaye bhejo', { phone })).spoken, /UPI ID/);
  const done = await handlePhoneTask('ramesh@okaxis', { phone });
  assert.match(done.spoken, /PIN aap daaliye/);
  assert.equal(phone.calls.at(-1)[1].amount, '200');
});

test('asking again starts over instead of being taken as the name', async () => {
  resetPhoneTask();
  const phone = fakePhone([]);
  assert.match((await handlePhoneTask('whatsapp message karo', { phone })).spoken, /Kisko/);
  assert.match((await handlePhoneTask('whatsapp message karo', { phone })).spoken, /Kisko message/);
  assert.equal(phone.calls.length, 0);
});

test('a person with two numbers is asked about', async () => {
  resetPhoneTask();
  const phone = fakePhone([{ name: 'Papa', numbers: ['9000000001', '9000000002'] }]);
  assert.match((await handlePhoneTask('papa ko whatsapp karo ki hi', { phone })).spoken, /Kaun sa/);
  await handlePhoneTask('2', { phone });
  assert.equal(phone.calls.at(-1)[1].number, '9000000002');
});

test('a screen step is asked about before anything is pressed', async () => {
  resetPhoneTask();
  const steps = [];
  const phone = {
    readScreen: async () => ({ available: true, app: 'com.android.settings', fingerprint: 7, items: [{ i: 3, text: 'Wi-Fi', click: true }] }),
    screenStep: async (a) => { steps.push(a); return { ok: true, said: 'Pressed' }; },
  };
  let calls = 0;
  const ai = async () => (calls++ === 0 ? '{"action":"tap","index":3,"say":"Wi-Fi khol raha hoon"}' : '{"say":"Wi-Fi khul gaya"}');
  const asked = await handlePhoneTask('Wi-Fi par tap karo', { phone, ai });
  assert.match(asked.spoken, /"Wi-Fi" dabaun\? \(haan \/ nahi\)/);
  assert.equal(steps.length, 0);
  const done = await handlePhoneTask('haan', { phone, ai });
  assert.deepEqual(steps, [{ action: 'tap', index: 3, text: '', fingerprint: 7 }]);
  assert.match(done.spoken, /Wi-Fi khul gaya/);
});

test('saying no to a screen step presses nothing', async () => {
  resetPhoneTask();
  const steps = [];
  const phone = {
    readScreen: async () => ({ available: true, app: 'x', fingerprint: 1, items: [{ i: 0, text: 'OK', click: true }] }),
    screenStep: async (a) => { steps.push(a); return { ok: true }; },
  };
  await handlePhoneTask('OK par tap karo', { phone, ai: async () => '{"action":"tap","index":0}' });
  assert.match((await handlePhoneTask('nahi', { phone })).spoken, /rehne diya|nahi kiya/);
  assert.equal(steps.length, 0);
});

test('cancel stops without opening anything', async () => {
  resetPhoneTask();
  const phone = fakePhone([]);
  await handlePhoneTask('WhatsApp message karo', { phone });
  assert.match((await handlePhoneTask('rehne do', { phone })).spoken, /Kuch nahi bheja/);
  assert.equal(phone.calls.length, 0);
});
