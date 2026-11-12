import test from 'node:test';
import assert from 'node:assert/strict';
import { removeRetiredProviderSettings } from '../src/utils/providerMigration.js';
import { isChatProvider } from '../src/utils/providerKinds.js';
import { PROVIDERS, listModels, setProvider, setModel, getModel } from '../src/utils/standalone.js';

test('retired provider migration removes only their keys, caches and selections', () => {
  const data = new Map();
  const storage = {getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,String(v)), removeItem: k => data.delete(k)};
  for (const key of ['sm_cloud_keys','sm_cloud_api_keys','sm_cloud_model_choice','sm_cloud_provider_models']) {
    storage.setItem(key,JSON.stringify({together:'dummy-old',mistral:'dummy-old',cerebras:'dummy-old',groq:'dummy-retained',cohere:'dummy-retained'}));
  }
  storage.setItem('sm_direct_provider','cerebras'); storage.setItem('sm_direct_model','old-model');
  storage.setItem('sm_selected_model','cloud:mistral:old-model');
  storage.setItem('sm_cloud_selected_models',JSON.stringify({provider:'together',model:'old-model'}));
  storage.setItem('chat-history','untouched');
  removeRetiredProviderSettings(storage);
  removeRetiredProviderSettings(storage);
  assert.deepEqual(JSON.parse(storage.getItem('sm_cloud_keys')),{groq:'dummy-retained',cohere:'dummy-retained'});
  assert.equal(storage.getItem('sm_selected_model'),'auto');
  assert.equal(storage.getItem('sm_direct_model'),null);
  assert.equal(storage.getItem('sm_cloud_selected_models'),null);
  assert.equal(storage.getItem('chat-history'),'untouched');
  for (const id of ['together','mistral','cerebras']) {
    assert.equal(isChatProvider(id),false);
    assert.ok(!PROVIDERS.some(p => p.id===id));
  }
  assert.equal(isChatProvider('cohere'),true);
});

test('retired provider model listing fails before a network request', async () => {
  globalThis.fetch=()=>{throw new Error('must not contact retired provider')};
  await assert.rejects(listModels('together','dummy'),/removed/);
});

test('Cohere catalog uses its native model response, skips deprecated and non-chat entries', async () => {
  const seen=[];
  globalThis.fetch=async url => {seen.push(url); return new Response(JSON.stringify({models:[
    {name:'command-a-plus-05-2026',endpoints:['chat']},
    {name:'old-command',endpoints:['chat'],is_deprecated:true},
    {name:'embed-v4',endpoints:['embed']}
  ]}),{status:200})};
  assert.deepEqual(await listModels('cohere','dummy'),[{id:'command-a-plus-05-2026'}]);
  assert.match(seen[0],/^https:\/\/api.cohere.com\/v1\/models\?/);
});

test('switching providers restores only each provider’s own model', () => {
  const data=new Map();
  globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
  setProvider('cohere'); setModel('command-a-plus-05-2026');
  setProvider('groq'); assert.equal(getModel(),''); setModel('llama-3.3-70b-versatile');
  setProvider('cohere'); assert.equal(getModel(),'command-a-plus-05-2026');
  setProvider('groq'); assert.equal(getModel(),'llama-3.3-70b-versatile');
});

test('audio-only OpenRouter models cannot be selected as chat models', async () => {
  globalThis.fetch=async()=>new Response(JSON.stringify({data:[
    {id:'chat-model:free',architecture:{output_modalities:['text']},pricing:{prompt:'0'}},
    {id:'music-model',architecture:{output_modalities:['audio']},pricing:{prompt:'0'}}
  ]}),{status:200});
  assert.deepEqual((await listModels('openrouter','dummy')).map(m=>m.id),['chat-model:free']);
});
