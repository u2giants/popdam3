#!/usr/bin/env python3
"""Build a loader-ready customs dataset from fetched Merged PDFs.

Usage: python -X utf8 build-dataset.py <pdfdir> <extracted.json> <master.json> <outroot> <YYYYMMDD>
pdfdir holds the PDFs and index.json from fetch-merged-pdfs.js and the pdftotext -layout
.txt files; extracted.json comes from extract-lines.js. A line is kept only when its style
and its HTS code both appear literally in that PDF's text. Writes <outroot>/merged_pdfs/ and
<outroot>/intelligence_<date>/intelligence.json in the sections load-customs-benchmark.py reads.
"""
import json,hashlib,os,re,shutil,sys,warnings
warnings.filterwarnings('ignore')
import fitz
pdfdir,extracted,master_path,root,day=sys.argv[1:6]
ex=json.load(open(extracted));index={r['file']:r for r in json.load(open(os.path.join(pdfdir,'index.json')))}
master={r['style'] for r in json.load(open(master_path))['rows']}
shutil.rmtree(root,ignore_errors=True);os.makedirs(root+'/merged_pdfs');os.makedirs(f'{root}/intelligence_{day}')
HTS=re.compile(r'^\d{4}\.\d{2}\.\d{4}$')
matches,unmatched,coverage,anomalies,seen=[],[],[],[],set()
for txt in sorted(ex):
    pdf=txt[:-4]+'.pdf';meta=index[pdf];v=ex[txt];raw=open(os.path.join(pdfdir,pdf),'rb').read();h=hashlib.sha256(raw).hexdigest()
    shutil.copyfile(os.path.join(pdfdir,pdf),f"{root}/merged_pdfs/{h[:12]}__{meta['name']}")
    text=open(os.path.join(pdfdir,txt),encoding='utf-8',errors='replace').read();doc=fitz.open(os.path.join(pdfdir,pdf))
    pages=lambda s:', '.join(str(i+1) for i,p in enumerate(doc) if s in p.get_text())
    kept=0
    for l in v.get('lines') or []:
        if not (l.get('style') and l['style'] in text and HTS.match(l.get('hts','')) and l['hts'] in text):continue
        k=(v.get('entry_number'),l['style'],l['hts'])
        if k in seen:continue
        seen.add(k);kept+=1
        row=dict(style=l['style'],hts=l['hts'],entry=v.get('entry_number') or '',packet=meta['invoice'],po=l.get('po',''),description=l.get('description',''),
                 materials=l.get('materials',''),source=meta['name'],source_sha256=h,summary_date=v.get('summary_date') or '',code_pages=pages(l['hts']),
                 style_pages=pages(l['style']),basis=f'Extracted style/code link; both values found in source PDF (AI read of Outlook Shipping/Customs Merged PDF, {day})',flags='',group='')
        if not row['entry']:row['flags']='entry number not read';anomalies.append(dict(row,status='Source anomaly'))
        if l['style'] in master:matches.append(dict(row,status='Historical link candidate' if row['entry'] else 'Packet-level candidate'))
        else:unmatched.append(dict(row,status='Unmatched source style'))
    coverage.append(dict(packet=meta['invoice'],source=meta['name'],source_sha256=h,entry=v.get('entry_number'),summary_date=v.get('summary_date'),received=meta['received'][:10],
                         linked_lines=kept,status='Packet coverage',note='' if kept else 'No style rows in packet (freight bill and entry summary only)'))
data=dict(summary=dict(master_sha256=hashlib.sha256(open(master_path,'rb').read()).hexdigest(),built=day,source='Albert's mailbox Inbox/Shipping/Customs, attachments named *Merged*.pdf',
                       packets=len({c['packet'] for c in coverage}),files=len(coverage)),matches=matches,suggestions=[],code_checks=[],unmatched=unmatched,coverage=coverage,anomalies=anomalies)
json.dump(data,open(f'{root}/intelligence_{day}/intelligence.json','w'),indent=1)
print({k:len(v) for k,v in data.items() if isinstance(v,list)})
