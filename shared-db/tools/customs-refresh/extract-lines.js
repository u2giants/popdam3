// Reads each pdftotext -layout .txt in <txtdir> with gpt-6-luna (OpenAI direct) and writes
// {file: {entry_number, summary_date, lines:[{style,description,hts,materials,po}]}}. Resumable.
// Env: OPENAI_API_KEY. build-dataset.py rejects any line whose style or code is not literally in the PDF.
// node ext.js txtdir outfile  (OPENAI_API_KEY env)
const fs=require('fs'),path=require('path');
const dir=process.argv[2],out=process.argv[3];const done=fs.existsSync(out)?JSON.parse(fs.readFileSync(out)):{};
const PROMPT=`You read a US customs packet (freight invoice + CBP Form 7501 entry summary + commercial invoice + packing list) as plain text.
Return JSON: {"entry_number":"xxx-xxxxxxx-x or null","summary_date":"MM/DD/YY or null","lines":[{"style":"","description":"","hts":"dddd.dd.dddd","materials":"","po":""}]}
One line per product style that the commercial invoice or packing list ties to an HTS code. style = POP style/item number exactly as printed (e.g. BGX52MVSP03); if a row shows both an assortment code and a master style, emit both as separate lines. hts = the 10-digit code printed on that same row. Copy strings exactly; never guess. Empty string when absent.`;
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.txt')&&!done[f]);
async function one(f){const t=fs.readFileSync(path.join(dir,f),'utf8').slice(0,400000);
 for(let i=0;i<3;i++){try{const r=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'gpt-6-luna',reasoning_effort:'medium',response_format:{type:'json_object'},messages:[{role:'system',content:PROMPT},{role:'user',content:t}]})});
  const j=await r.json();if(j.error)throw new Error(j.error.message);return JSON.parse(j.choices[0].message.content)}catch(e){if(i==2)return {error:e.message}}}}
(async()=>{let k=0;const q=[...files];await Promise.all(Array.from({length:6},async()=>{while(q.length){const f=q.shift();done[f]=await one(f);k++;if(k%10==0){fs.writeFileSync(out,JSON.stringify(done));console.log(k)}}}));fs.writeFileSync(out,JSON.stringify(done));console.log('done',k,'errors',Object.values(done).filter(v=>v.error).length)})();
