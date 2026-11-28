import{Given,When,Then}from'@cucumber/cucumber';import assert from'node:assert/strict';import{InventoryWorld}from'./world.js';
When('I open an operator session',async function(this:InventoryWorld){this.response=await this.api.post('/session',{data:{email:'operator@example.test',password:'synthetic-password'}});if(this.response.status()===200)this.access=(await this.response.json()).access});
Given('an operator session is available',async function(this:InventoryWorld){const r=await this.api.post('/session',{data:{email:'operator@example.test',password:'synthetic-password'}});assert.equal(r.status(),200);this.access=(await r.json()).access});
When('I read the catalogue',async function(this:InventoryWorld){this.response=await this.api.get('/catalogue')});
When('I read a nonexistent record',async function(this:InventoryWorld){this.response=await this.api.get('/records/nonexistent')});
When('I create an inventory record',async function(this:InventoryWorld){this.response=await this.api.post('/records',{headers:{authorization:'Bearer '+this.access},data:{name:'Reading lamp',quantity:2}});this.recordId=(await this.response.json()).id});
Given('an inventory record exists',async function(this:InventoryWorld){const r=await this.api.post('/records',{headers:{authorization:'Bearer '+this.access},data:{name:'Reading lamp',quantity:2}});assert.equal(r.status(),201);this.recordId=(await r.json()).id});
When('I retrieve the record',async function(this:InventoryWorld){this.response=await this.api.get('/records/'+this.recordId)});
When('I replace the record',async function(this:InventoryWorld){this.response=await this.api.put('/records/'+this.recordId,{data:{name:'Desk lamp',quantity:3}})});
When('I patch the record quantity',async function(this:InventoryWorld){this.response=await this.api.patch('/records/'+this.recordId,{data:{quantity:5}})});
When('I delete the record',async function(this:InventoryWorld){this.response=await this.api.delete('/records/'+this.recordId)});
Then('the HTTP status equals {int}',function(this:InventoryWorld,n:number){assert.equal(this.response.status(),n)});
Then('JSON field {string} is {string}',async function(this:InventoryWorld,key:string,value:string){assert.equal((await this.response.json())[key],value)});
Then('JSON quantity is {int}',async function(this:InventoryWorld,n:number){assert.equal((await this.response.json()).quantity,n)});
Then('the catalogue has two entries',async function(this:InventoryWorld){assert.equal((await this.response.json()).items.length,2);assert.equal(this.response.headers()['x-api'],'fresh-inventory')});

