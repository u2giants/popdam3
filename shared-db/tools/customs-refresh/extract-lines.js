// Reads each pdftotext -layout .txt in <txtdir> with gpt-6-luna through the signed-in Codex CLI
// (`codex exec`, ChatGPT subscription, no API key) and writes
// {file: {entry_number, summary_date, lines:[{style,description,hts,materials,po}]}}. Resumable.
// Needs: `codex login status` = "Logged in using ChatGPT". Runs locally only (not in CI/Cloud Run).
// build-dataset.py rejects any line whose style or code is not literally in the PDF.
// node extract-lines.js txtdir outfile
const fs=require('fs'),os=require('os'),path=require('path'),{spawn}=require('child_process');
const dir=process.argv[2],out=process.argv[3];const done=fs.existsSync(out)?JSON.parse(fs.readFileSync(out)):{};
for(const k of Object.keys(done))if(done[k].error)delete done[k]; // retry earlier failures
const MODEL='gpt-6-luna',EFFORT='medium',WORKERS=3; // 3 keeps within subscription rate limits
const PROMPT=`You read a US customs packet (freight invoice + CBP Form 7501 entry summary + commercial invoice + packing list) as plain text.
Return JSON: {"entry_number":"xxx-xxxxxxx-x or null","summary_date":"MM/DD/YY or null","lines":[{"style":"","description":"","hts":"dddd.dd.dddd","materials":"","po":""}]}
One line per product style that the commercial invoice or packing list ties to an HTS code. style = POP style/item number exactly as printed (e.g. BGX52MVSP03); if a row shows both an assortment code and a master style, emit both as separate lines. hts = the 10-digit code printed on that same row. Copy strings exactly; never guess. Empty string when absent.
Do not run commands or read files: the packet text is below. Answer with the JSON only.`;
const S={type:'string'},N={type:['string','null']};
const LINE={type:'object',additionalProperties:false,required:['style','description','hts','materials','po'],properties:{style:S,description:S,hts:S,materials:S,po:S}};
const SCHEMA={type:'object',additionalProperties:false,required:['entry_number','summary_date','lines'],properties:{entry_number:N,summary_date:N,lines:{type:'array',items:LINE}}};
const work=fs.mkdtempSync(path.join(os.tmpdir(),'customs-codex-'));const schemaFile=path.join(work,'schema.json');fs.writeFileSync(schemaFile,JSON.stringify(SCHEMA));
function codex(input,outFile){return new Promise((res,rej)=>{
 const p=spawn('codex',['exec','-m',MODEL,'-c',`model_reasoning_effort="${EFFORT}"`,'-s','read-only','--ephemeral','--skip-git-repo-check','--output-schema',schemaFile,'-o',outFile,'-'],{cwd:work,shell:process.platform==='win32',stdio:['pipe','ignore','pipe']});
 let err='';p.stderr.on('data',d=>{err=(err+d).slice(-2000)});p.on('error',rej);
 p.on('close',c=>c===0?res():rej(new Error(`codex exit ${c}: ${err.trim().split('\n').pop()}`)));p.stdin.end(input);});}
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.txt')&&!done[f]);
async function one(f){const t=fs.readFileSync(path.join(dir,f),'utf8').slice(0,400000);const o=path.join(work,f+'.json');
 for(let i=0;i<3;i++){try{await codex(PROMPT+'\n\n--- PACKET ---\n'+t,o);return JSON.parse(fs.readFileSync(o,'utf8'))}catch(e){if(i==2)return {error:e.message}}}}
(async()=>{let k=0;const q=[...files];await Promise.all(Array.from({length:WORKERS},async()=>{while(q.length){const f=q.shift();done[f]=await one(f);k++;if(k%10==0){fs.writeFileSync(out,JSON.stringify(done));console.log(k)}}}));fs.writeFileSync(out,JSON.stringify(done));fs.rmSync(work,{recursive:true,force:true});console.log('done',k,'errors',Object.values(done).filter(v=>v.error).length)})();
