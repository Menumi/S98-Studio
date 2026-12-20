const test=require('node:test'),assert=require('node:assert/strict');
const {validate,fromEvent,describe}=require('./remap.js');
const keys=require('./keys.json');
const profile={format:'S98-0104/v1',base:{'56':'k:3:6'},fn:{'58':'mute','59':'k:0:5'}};
test('physical codes, Russian layout, separate keypad',()=>{
 assert.equal(fromEvent({code:'KeyC',key:'с',shiftKey:true,ctrlKey:true}),'k:3:6');assert.equal(fromEvent({code:'NumpadSubtract'}),'k:0:86');assert.equal(fromEvent({code:'Minus'}),'k:0:45');assert.equal(fromEvent({code:'Fn'}),null);assert.equal(fromEvent({code:'F12'}),'k:0:69');
 assert.equal(describe('k:3:6'),'Ctrl + Shift + C');assert.equal(describe('k:0:70'),'Print Screen');
});
test('round trip and strict profile guard',()=>{
 assert.deepEqual(validate(JSON.parse(JSON.stringify(profile)),keys),profile);
 for(const fn of [{'96':'off'},{'1':'play'},{'32':'k:0:175'},{'32':'k:1:225'},{'32':'macro'},{'32':'multi:4:4'},null,[],{'32':1}])assert.throws(()=>validate({...profile,fn},keys));
 assert.throws(()=>validate({...profile,format:'bad'},keys));assert.throws(()=>validate({...profile,base:undefined},keys));
});