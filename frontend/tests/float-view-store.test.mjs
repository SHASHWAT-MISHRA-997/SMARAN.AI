import assert from 'node:assert/strict';
import { test } from 'node:test';
const saved=new Map([['sm_float_view','amarya'],['sm_avatar_id','evelyn']]);
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
const views=await import('../src/utils/floatView.js');
test('owner-authorized store visuals retain all three choices',()=>{
  assert.equal(views.getFloatView(),'amarya');
  for(const id of ['core','myra','amarya']) assert.ok(views.FLOAT_VIEWS.some(v=>v.id===id)&&views.drawsFigure(id));
});
