import http from 'node:http';import{randomUUID}from'node:crypto';const records=new Map();
const server=http.createServer(async(req,res)=>{const url=new URL(req.url,'http://local');let text='';for await(const b of req)text+=b;let data={};try{data=JSON.parse(text||'{}')}catch{res.writeHead(400);res.end();return;}
res.setHeader('content-type','application/json');res.setHeader('x-api','fresh-inventory');const send=(status,value)=>{res.statusCode=status;res.end(JSON.stringify(value))};
if(url.pathname==='/session'&&req.method==='POST')return data.email==='operator@example.test'&&data.password==='synthetic-password'?send(200,{access:'synthetic-access',role:'operator'}):send(401,{error:'invalid login'});
if(url.pathname==='/catalogue')return send(200,{items:[{sku:'lamp',price:18},{sku:'desk',price:90}]});
if(url.pathname==='/records'&&req.method==='POST'){if(req.headers.authorization!=='Bearer synthetic-access')return send(401,{error:'login required'});const r={id:randomUUID(),name:data.name,quantity:data.quantity};records.set(r.id,r);return send(201,r)}
if(url.pathname.startsWith('/records/')){const id=url.pathname.split('/')[2],r=records.get(id);if(!r)return send(404,{error:'record missing'});if(req.method==='DELETE'){records.delete(id);res.statusCode=204;res.end();return;}if(req.method==='PUT')records.set(id,{id,name:data.name,quantity:data.quantity});if(req.method==='PATCH')Object.assign(r,data);return send(200,records.get(id));}return send(404,{error:'not found'});});
server.listen(Number(process.env.PORT||0),'127.0.0.1',()=>console.log(JSON.stringify({url:'http://127.0.0.1:'+server.address().port})));process.on('SIGTERM',()=>server.close(()=>process.exit(0)));

