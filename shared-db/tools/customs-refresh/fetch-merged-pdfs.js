#!/usr/bin/env node
// Read-only Microsoft Graph pull of customs packets from Albert's mailbox.
// Folder: Inbox/Shipping/Customs. Files: PDF attachments whose name contains "Merged"
// (C-Air "INVOICE Bxxxxxxxx ... - Merged.PDF"). Nothing else in the mailbox is read.
// Usage: node fetch-merged-pdfs.js <outdir> [skip-invoices.json]
// Env: MAILBOX = Albert's mailbox address (see the 1Password item notes); PEM = op://vibe_coding/Azure CLI mailbox read — Albert/Certificate PEM including private key
const crypto=require('crypto'),fs=require('fs'),path=require('path');
const T='1caeb1c0-a087-4cb9-b046-a5e22404f971',C='07b6902d-741a-4897-9dc1-4f685faa550f',U=process.env.MAILBOX;
const pem=process.env.PEM;const key=crypto.createPrivateKey(pem);
const cert=pem.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/)[1].replace(/\s/g,'');
const x5t=crypto.createHash('sha1').update(Buffer.from(cert,'base64')).digest('base64url');
const b=o=>Buffer.from(JSON.stringify(o)).toString('base64url');const now=Math.floor(Date.now()/1000);
const aud=`https://login.microsoftonline.com/${T}/oauth2/v2.0/token`;
const h=b({alg:'RS256',typ:'JWT',x5t}),p=b({aud,iss:C,sub:C,jti:crypto.randomUUID(),nbf:now,exp:now+600});
const jwt=h+'.'+p+'.'+crypto.sign('RSA-SHA256',Buffer.from(h+'.'+p),key).toString('base64url');
(async()=>{
  const tr=await (await fetch(aud,{method:'POST',body:new URLSearchParams({client_id:C,scope:'https://graph.microsoft.com/.default',grant_type:'client_credentials',client_assertion_type:'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',client_assertion:jwt})})).json();
  if(!tr.access_token)throw new Error('token: '+tr.error);
  const H={Authorization:'Bearer '+tr.access_token};
  const g=async u=>{const r=await fetch(u.startsWith('http')?u:'https://graph.microsoft.com/v1.0'+u,{headers:H});const j=await r.json();if(j.error)throw new Error(j.error.code);return j};
  const all=async u=>{let out=[],n=u;while(n){const j=await g(n);out=out.concat(j.value);n=j['@odata.nextLink']}return out};
  const inbox=(await all(`/users/${U}/mailFolders?$top=100`)).find(f=>f.displayName==='Inbox');
  const ship=(await all(`/users/${U}/mailFolders/${inbox.id}/childFolders?$top=200`)).find(f=>/^shipping$/i.test(f.displayName));
  const cus=(await all(`/users/${U}/mailFolders/${ship.id}/childFolders?$top=100`)).find(f=>/^customs$/i.test(f.displayName));
  // skip.json entries may be invoice numbers or whole attachment names.
  const skip=new Set((process.argv[3]?JSON.parse(fs.readFileSync(process.argv[3])):[]).map(s=>(String(s).match(/B\d+/)||[])[0]).filter(Boolean));const out=process.argv[2];fs.mkdirSync(out,{recursive:true});
  const msgs=await all(`/users/${U}/mailFolders/${cus.id}/messages?$top=100&$select=id,receivedDateTime&$filter=hasAttachments eq true`);
  const index=[];
  for(const m of msgs){for(const x of await all(`/users/${U}/messages/${m.id}/attachments?$select=id,name,size,contentType`)){
    const inv=(x.name.match(/INVOICE (B\d+)/)||[])[1];
    if(!/merged/i.test(x.name)||!/pdf/i.test(x.name+x.contentType)||!inv||skip.has(inv))continue;
    const r=await fetch(`https://graph.microsoft.com/v1.0/users/${U}/messages/${m.id}/attachments/${x.id}/$value`,{headers:H});
    if(!r.ok)throw new Error(`attachment download failed: HTTP ${r.status} for ${inv}`);
    const bytes=Buffer.from(await r.arrayBuffer());
    if(bytes.subarray(0,5).toString('latin1')!=='%PDF-')throw new Error(`attachment for ${inv} is not a PDF`);
    const id=crypto.createHash('sha256').update(m.id+'\n'+x.id).digest('hex').slice(0,12);
    const file=`${inv}__${m.receivedDateTime.slice(0,10)}__${x.size}__${id}.pdf`;fs.writeFileSync(path.join(out,file),bytes,{flag:'wx'});
    index.push({file,name:x.name,invoice:inv,received:m.receivedDateTime,size:x.size});}}
  fs.writeFileSync(path.join(out,'index.json'),JSON.stringify(index,null,1));console.log('downloaded',index.length);
})().catch(e=>{console.error('ERR',e.message);process.exit(1)});
