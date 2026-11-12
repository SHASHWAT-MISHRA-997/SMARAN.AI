import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validSavedProfile } from '../src/utils/savedProfile.js';
test('explicit guest persists only for standalone phones',()=>{
 const guest={id:'guest',provider:'guest',email:''};
 assert.equal(validSavedProfile(guest,true),true);
 assert.equal(validSavedProfile(guest,false),false);
 assert.equal(validSavedProfile({...guest,id:'local_guest'},true),false);
});
test('invalid identities do not become authenticated profiles',()=>{
 for(const x of [null,{}, {id:'local',email:'local@example.com'}, {id:'local_guest',email:'local@example.com'}]) assert.equal(validSavedProfile(x),false);
 assert.equal(validSavedProfile({id:'google_123',email:'person@example.com',provider:'google'}),true);
});
