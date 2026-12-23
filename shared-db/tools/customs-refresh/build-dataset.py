#!/usr/bin/env python3
"""Build a loader-ready customs dataset from fetched Merged PDFs.

Usage: python -X utf8 build-dataset.py <pdfdir> <extracted.json> <master.json> <outroot> <YYYYMMDD>
pdfdir holds the PDFs and index.json from fetch-merged-pdfs.js and the pdftotext -layout
.txt files; extracted.json comes from extract-lines.js; master.json is
{"rows":[{"style":"..."}]}. Every indexed PDF needs a successful extraction, and outroot
must be new or empty: nothing is ever deleted. A line is kept only when its exact style and
its HTS code appear in that PDF's text; it is an exact historical candidate only when both
are on one text row and the entry number is in the PDF. Writes <outroot>/merged_pdfs/,
<outroot>/extraction_inputs/ and <outroot>/intelligence_<date>/intelligence.json.
"""
import json,hashlib,os,re,shutil,sys,warnings
warnings.filterwarnings('ignore')
import fitz

HTS=re.compile(r'\d{4}\.\d{2}\.\d{4}')
ENTRY=re.compile(r'[A-Z0-9]{3}-\d{7}-\d')

def die(message):
    sys.exit('build-dataset: '+message)

def has_style(style,text):
    return re.search(r'(?<![A-Za-z0-9-])'+re.escape(style)+r'(?![A-Za-z0-9-])',text) is not None

def has_code(code,text):
    return re.search(r'(?<!\d)(?<!\d\.)'+re.escape(code)+r'(?!\.?\d)',text) is not None

def usable(extraction):
    if not isinstance(extraction,dict) or 'error' in extraction or not isinstance(extraction.get('lines'),list):
        return False
    return all(isinstance(l,dict) and isinstance(l.get('style'),str) and isinstance(l.get('hts'),str) for l in extraction['lines'])

def check_inputs(pdfdir,ex,index):
    """Return every reason the fetch index, PDFs, text and extractions do not reconcile."""
    problems=[]
    on_disk={f for f in os.listdir(pdfdir) if f.lower().endswith('.pdf')}
    problems+=[f'indexed PDF is missing: {f}' for f in sorted(set(index)-on_disk)]
    problems+=[f'PDF is not in index.json: {f}' for f in sorted(on_disk-set(index))]
    texts={f[:-4]+'.txt' for f in index}
    problems+=[f'extraction has no indexed PDF: {f}' for f in sorted(set(ex)-texts)]
    for txt in sorted(texts):
        if not os.path.isfile(os.path.join(pdfdir,txt)):problems.append(f'PDF text is missing: {txt}')
        if txt not in ex:problems.append(f'not extracted: {txt}')
        elif not usable(ex[txt]):problems.append(f'failed or malformed extraction: {txt}')
    return problems

def main(argv):
    if len(argv)!=5:die('usage: <pdfdir> <extracted.json> <master.json> <outroot> <YYYYMMDD>')
    pdfdir,extracted,master_path,root,day=argv
    if not re.fullmatch(r'\d{8}',day):die('date must be YYYYMMDD')
    if os.path.lexists(root) and (not os.path.isdir(root) or os.listdir(root)):
        die('output folder must be new or empty; choose another one (nothing was deleted)')
    ex=json.load(open(extracted,encoding='utf-8'))
    index={r['file']:r for r in json.load(open(os.path.join(pdfdir,'index.json'),encoding='utf-8'))}
    try:
        master={r['style'] for r in json.load(open(master_path,encoding='utf-8'))['rows']}
    except (KeyError,TypeError):
        die('master.json must be {"rows":[{"style":"..."}]}')
    if not index:die('index.json lists no PDFs')
    problems=check_inputs(pdfdir,ex,index)
    if problems:die('inputs do not reconcile; nothing was written:\n  '+'\n  '.join(problems))

    for sub in ('merged_pdfs','extraction_inputs',f'intelligence_{day}'):os.makedirs(os.path.join(root,sub),exist_ok=True)
    shutil.copyfile(extracted,f'{root}/extraction_inputs/extracted.json')
    shutil.copyfile(os.path.join(pdfdir,'index.json'),f'{root}/extraction_inputs/index.json')
    matches,unmatched,coverage,anomalies,seen=[],[],[],[],set()
    for pdf in sorted(index):
        meta=index[pdf];v=ex[pdf[:-4]+'.txt'];raw=open(os.path.join(pdfdir,pdf),'rb').read();h=hashlib.sha256(raw).hexdigest()
        shutil.copyfile(os.path.join(pdfdir,pdf),f"{root}/merged_pdfs/{h[:12]}__{os.path.basename(meta['name'])}")
        text=open(os.path.join(pdfdir,pdf[:-4]+'.txt'),encoding='utf-8',errors='replace').read();doc=fitz.open(os.path.join(pdfdir,pdf))
        pages=lambda has:', '.join(str(i+1) for i,p in enumerate(doc) if has(p.get_text()))
        entry=v.get('entry_number') or ''
        entry=entry if ENTRY.fullmatch(entry) and entry in text else ''
        linked=loose=rejected=0
        for l in v['lines']:
            style,code=l['style'],l['hts']
            if not (style and HTS.fullmatch(code) and has_style(style,text) and has_code(code,text)):
                rejected+=1;continue
            # One observation per source PDF; scoring deduplicates separately.
            k=(h,style,code,l.get('po',''))
            if k in seen:continue
            seen.add(k)
            same_row=any(has_style(style,line) and has_code(code,line) for line in text.splitlines())
            flags=[f for f,on in (('entry number not read',not entry),('style and code not on one source row',not same_row)) if on]
            row=dict(style=style,hts=code,entry=entry,packet=meta['invoice'],po=l.get('po',''),description=l.get('description',''),
                     materials=l.get('materials',''),source=meta['name'],source_sha256=h,summary_date=v.get('summary_date') or '',
                     code_pages=pages(lambda t:has_code(code,t)),style_pages=pages(lambda t:has_style(style,t)),
                     basis=f"Extracted style/code link; both values found {'on one row of' if same_row else 'somewhere in'} the source PDF (AI read of Outlook Shipping/Customs Merged PDF, {day})",
                     flags='; '.join(flags),group='')
            if not entry:anomalies.append(dict(row,status='Source anomaly'))
            if style in master:
                linked+=1;matches.append(dict(row,status='Historical link candidate' if not flags else 'Packet-level candidate'))
            else:
                loose+=1;unmatched.append(dict(row,status='Unmatched source style'))
        note='' if linked or loose else ('No extracted row was confirmed in the PDF text' if rejected else 'No style rows in packet (freight bill and entry summary only)')
        coverage.append(dict(packet=meta['invoice'],source=meta['name'],source_sha256=h,entry=v.get('entry_number'),summary_date=v.get('summary_date'),received=meta['received'][:10],
                             linked_lines=linked,unmatched_lines=loose,rejected_lines=rejected,status='Packet coverage',note=note))
    data=dict(summary=dict(master_sha256=hashlib.sha256(open(master_path,'rb').read()).hexdigest(),built=day,source="Albert's mailbox Inbox/Shipping/Customs, attachments named *Merged*.pdf",
                           packets=len({c['packet'] for c in coverage}),files=len(coverage)),matches=matches,suggestions=[],code_checks=[],unmatched=unmatched,coverage=coverage,anomalies=anomalies)
    json.dump(data,open(f'{root}/intelligence_{day}/intelligence.json','w',encoding='utf-8'),indent=1)
    print({k:len(v) for k,v in data.items() if isinstance(v,list)})

if __name__=='__main__':main(sys.argv[1:])
