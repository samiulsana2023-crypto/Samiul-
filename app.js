const $=s=>document.querySelector(s),main=$('main'),d=$('dialog'),date=(n=0)=>{let a=new Date();a.setDate(a.getDate()+n);return a.toLocaleDateString('sv-SE')},esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const paths=['M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M3 5h18v16H3z M7 3v4m10-4v4M3 10h18','M4 10a8 8 0 1 1 1 7M4 4v6h6 M12 8v5l3 2','M5 3h14v18H5z M9 8h6M9 12h6M9 16h3','M4 20v-6m7 6V4m7 16V9','M4 17h16l-2-4V9a6 6 0 0 0-12 0v4z M10 20q2 3 4 0','M4 16L16 4l4 4L8 20H4zM14 6l4 4']
const icon=i=>'<svg viewBox="0 0 24 24"><path d="'+paths[i]+'"/></svg>'
let today=date(),page=0,day=today,timer
const names=['Dashboard','Planner','Revision','Mock Tests','Progress','Due'],subjects=['Polity','History','Geography','Economy','Environment','Current Affairs','Mains','Ethics','Essay','CSAT','Science','Optional','Other']
const seed=document.querySelector('#seed')
const key=seed?'aspire-copy-'+seed.dataset.key:$('#snapshot')?'aspire-standalone':'aspire'
let recoveryMode=false
let saved,stored=true,historyInfo=[],temporary=false
try{saved=localStorage.getItem(key)}catch{stored=false}
let data,nextId,db,revision,writing=false
const gaps=[1,3,6,14,29]
function reviewDate(original,round){
 const due=new Date(original+'T00:00:00Z')
 due.setUTCDate(due.getUTCDate()+gaps[round-1])
 return due.toISOString().split('T')[0]
}
let linkedRounds
function schedule(t){
  if(t.rev)return
  const existing=linkedRounds?.get(t.id)||new Set()
  t.scheduled=true
  gaps.forEach((gap,i)=>{
    if(existing.has(i+1))return
    appendRow('tasks',{id:nextId++,parent:t.id,round:i+1,rev:true,title:t.title,
      subject:t.subject,min:t.min,date:reviewDate(t.date,i+1)})
  })
}
// Composite keys keep the original store and isolate standalone copies.
// Only the head pointer makes a staged generation visible.
const kinds=['tasks','routines','mocks','sessions','notes','scores','bin']
const headKey=[key,'head'], slot=(g,k,i)=>[key,g,k,i], undoKey=n=>[key,'undo',n]
let head,orders={},dirty=new Map(),legacyHistory=[],failure='',sessionCache,routineCache
function request(q){return new Promise((ok,no)=>{q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)})}
function read(k){return request(db.transaction('records').objectStore('records').get(k))}
function atomic(fn){
 return new Promise((ok,no)=>{
  let tx,error
  try{tx=db.transaction('records','readwrite',{durability:'strict'})}catch{tx=db.transaction('records','readwrite')}
  tx.oncomplete=()=>ok()
  tx.onabort=()=>no(error||tx.error||Error('Save interrupted'))
  const stop=e=>{error=e;try{tx.abort()}catch{}}
  try{fn(tx.objectStore('records'),stop)}catch(e){stop(e)}
 })
}
function guard(table,stop,run){
 const q=table.get(key+'-version')
 q.onsuccess=()=>{
  if(q.result!==revision)return stop(Error('Another tab changed your planner'))
  try{run()}catch(e){stop(e)}
 }
}
function checksum(s){
 let h=2166136261
 for(let j=0;j<s.length;j++)h=Math.imul(h^s.charCodeAt(j),16777619)
 return h>>>0
}
async function encode(k,i,s){
 let v=s
 if(s.length>=8192){
  const zip=await compress(s)
  if(zip.byteLength<new Blob([s]).size)v=zip
 }
 return {i,v,c:checksum(k+i+':'+s),b:v===s?new TextEncoder().encode(s).length:v.byteLength}
}
async function decode(k,r){
 const s=typeof r.v==='string'?r.v:await unpack(r.v)
 if(checksum(k+r.i+':'+s)!==r.c)throw Error('Damaged '+k+' record')
 return JSON.parse(s)
}
function tally(h,k,r,sign){
 if(!r)return
 h.bytes+=sign*r.b
 h.count[k]+=sign
 h.sum[k]=(h.sum[k]+sign*r.c)>>>0
}
function resetIndexes(){byDay=sessionCache=routineCache=null}
function normalise(x){
 for(const k of kinds)x[k]??=[]
 return x
}
async function stage(x){
 const g='g'+crypto.randomUUID(),extra=JSON.stringify(Object.fromEntries(Object.entries(x).filter(([k])=>!kinds.includes(k))))
 const h={g,extra,hash:checksum(extra),count:{},sum:{},bytes:0}
 const ids={}
 try{
 for(const k of kinds){
  h.count[k]=h.sum[k]=0
  ids[k]=[]
  for(let p=0;p<x[k].length;p+=1500){
   const rows=[]
   for(let j=p;j<Math.min(p+1500,x[k].length);j++){
    ids[k].push(j)
    const s=JSON.stringify(x[k][j])
    const r=await encode(k,j,s)
    tally(h,k,r,1);rows.push(r)
   }
   await atomic(t=>{for(const r of rows)t.add(r,slot(g,k,r.i))})
   const check=await batch(g,k,p,rows.length)
   if(check.length!==rows.length)throw Error('Incomplete migration')
   for(let j=0;j<rows.length;j++){
    if(check[j].i!==p+j||JSON.stringify(await decode(k,check[j]))!==JSON.stringify(x[k][p+j]))throw Error('Verification failed')
   }
  }
 }
 return {h,ids}
 }catch(e){await dropStage(g).catch(()=>{});throw e}
}
function dropStage(g){return atomic(t=>t.delete(IDBKeyRange.bound([key,g],[key,g,[]])))}
function batch(g,k,from,n){
 return request(db.transaction('records').objectStore('records').getAll(IDBKeyRange.bound(slot(g,k,from),slot(g,k,Infinity)),n))
}
async function loadGeneration(h,undo=[],lazy=false){
 if(checksum(h.extra)!==h.hash)throw Error('Settings damaged')
 const x=JSON.parse(h.extra),ids={}
 for(const k of kinds){
  const patch=new Map()
  for(const list of undo)for(const [type,i,row] of list)if(type===k)patch.set(i,row)
  const values=x[k]=[],keys=ids[k]=[]
  if(lazy&&k==='notes'&&h.count.notes>2000){
   const first=await batch(h.g,k,-Infinity,61)
   if(first.length!==61)throw Error('Incomplete notes')
   for(const r of first){keys.push(r.i);values.push(await decode(k,r))}
   continue
  }
  let from=-Infinity,sum=0
  const replacements=[...patch.keys()].sort((a,b)=>a-b)
  let j=0
  async function add(r){
   if(!r)return
   keys.push(r.i);values.push(await decode(k,r));sum=(sum+r.c)>>>0
  }
  while(true){
   const rows=await batch(h.g,k,from,2000)
   for(const row of rows){
    while(j<replacements.length&&replacements[j]<=row.i)await add(patch.get(replacements[j++]))
    if(!patch.has(row.i))await add(row)
   }
   if(rows.length<2000)break
   from=rows.at(-1).i
   const next=await request(db.transaction('records').objectStore('records').getKey(IDBKeyRange.bound(slot(h.g,k,from),slot(h.g,k,Infinity),true)))
   if(!next)break
   from=next[3]
  }
  while(j<replacements.length)await add(patch.get(replacements[j++]))
  if(values.length!==h.count[k]||sum!==h.sum[k])throw Error('Incomplete '+k)
 }
 if(await read(key+'-version')!==revision)throw Error('Reload after changes in another tab')
 return {x:validateBackup({aspire:1,data:x}),ids}
}
async function activate(x,initial=false){
 normalise(x)
 validateBackup({aspire:1,data:x})
 const {h,ids}=await stage(x)
 const next=(revision||0)+1
 h.version=next
 const list=head&&!recoveryMode?[{id:next,protected:true,at:Date.now(),day:date(),state:head},...historyInfo]:historyInfo
 try{
 await atomic((t,stop)=>guard(t,stop,()=>{
  t.put(h,headKey);t.put(true,[key,'migrated']);t.put(next,key+'-version');t.put(list,[key,'history'])
 }))
 }catch(e){await dropStage(h.g).catch(()=>{});throw e}
 head=h;orders=ids;revision=next;historyInfo=list;dirty.clear();resetIndexes()
}
function mark(k,i,value){
 if(k==='tasks')byDay=null
 if(k==='sessions')sessionCache=null
 if(k==='routines')routineCache=null
 if(!temporary&&head)dirty.set(k+':'+i,[k,i,value])
}
function touch(k,item){
 const j=k==='tasks'&&taskIndex?.positions?.has(item)?taskIndex.positions.get(item):data[k].indexOf(item)
 if(j<0)throw Error('Missing record')
 mark(k,orders[k]?.[j],item)
}
function spliceRows(k,start,count,...items){
 const a=data[k],indexes=orders[k]
 start=Math.min(start,a.length)
 if(head&&!temporary){
  const removed=indexes.splice(start,count)
  for(const i of removed)mark(k,i,null)
  let left=indexes[start-1]??((indexes[start]??0)-items.length-1)
  let right=indexes[start]??(left+items.length+1)
  let insert=items.map((_,j)=>left+(right-left)*(j+1)/(items.length+1))
  if(insert.some((v,j)=>v<=(insert[j-1]??left)||v>=right)){
   // Exhausted fractional positions. Reindex this collection once.
   for(const i of indexes)mark(k,i,null)
   const out=a.splice(start,count,...items)
   orders[k]=a.map((v,i)=>{mark(k,i,v);return i})
   return out
  }
  indexes.splice(start,0,...insert)
  items.forEach((v,j)=>mark(k,insert[j],v))
 }else resetIndexes()
 return a.splice(start,count,...items)
}
function appendRow(k,v){spliceRows(k,data[k].length,0,v)}
function retention(entries){
 const keep=new Set(entries.slice(0,8))
 for(const [limit,group] of [[7,h=>h.day],[6,h=>Math.floor((Date.parse(h.day)+259200000)/604800000)],[12,h=>h.day.slice(0,7)]]){
  const seen=new Set()
  for(const h of entries){
   const id=group(h)
   if(seen.size<limit&&!seen.has(id)){keep.add(h);seen.add(id)}
  }
 }
 return entries.filter(h=>keep.has(h)||h.protected)
}
async function commit(changes){
 const next=revision+1,h=structuredClone(head)
 h.version=next
 const updates=[]
 for(const [k,i,s] of changes)updates.push([k,i,s===null?null:await encode(k,i,s)])
 let list
 await atomic((t,stop)=>guard(t,stop,()=>{
  const undo=[],entry={state:head,at:Date.now(),id:next,day:date(),bytes:0}
  const entries=[entry,...historyInfo]
  list=retention(entries)
  let remaining=updates.length
  for(const [k,i,r] of updates){
   const address=slot(h.g,k,i),q=t.get(address)
   q.onsuccess=()=>{
    try{
     const old=q.result
     undo.push([k,i,old||null]);entry.bytes+=old?.b||0
     tally(h,k,old,-1);tally(h,k,r,1)
     if(r)t.put(r,address);else t.delete(address)
     if(--remaining)return
     t.put(undo,undoKey(next))
     t.put(h,headKey);t.put(next,key+'-version')
     // Fold discarded deltas into the next older retained point.
     const groups=new Map()
     for(let j=1;j<entries.length;j++){
      const e=entries[j]
      if(list.includes(e))continue
      const older=entries.slice(j+1).find(a=>list.includes(a))
      if(older&&older.state.g===e.state.g&&!older.protected){
       if(!groups.has(older))groups.set(older,[])
       groups.get(older).push(e)
      }else t.delete(undoKey(e.id))
     }
     let left=groups.size
     if(!left)t.put(list,[key,'history'])
     for(const [older,expired] of groups){
      const merged=new Map()
      for(const point of [...expired,older]){
       const get=t.get(undoKey(point.id))
       get.onsuccess=()=>{
        if(!get.result)return stop(Error('Recovery history incomplete'))
        for(const u of get.result)merged.set(u[0]+':'+u[1],u)
        if(point!==older)t.delete(undoKey(point.id))
        else{
         const rows=[...merged.values()]
         const copy={...older,bytes:rows.reduce((a,u)=>a+(u[2]?.b||0),0)}
         list=list.map(x=>x===older?copy:x)
         t.put(rows,undoKey(point.id))
         if(!--left)t.put(list,[key,'history'])
        }
       }
      }
     }
    }catch(e){stop(e)}
   }
  }
 }))
 head=h;revision=next;historyInfo=list
}
function persist(){
 if(!persist.requested&&navigator.storage?.persist&&navigator.userActivation?.isActive){
  persist.requested=true;navigator.storage.persist().catch(()=>{})
 }
 if(temporary)return statusMessage()
 if(!writing&&dirty.size)flush()
}
async function flush(){
 if(writing||!dirty.size)return
 writing=true;statusMessage()
 while(dirty.size){
  const changes=[...dirty.values()]
  dirty.clear()
  try{
   const rows=changes.map(([k,i,v])=>[k,i,v===null?null:JSON.stringify(v)])
   try{await commit(rows)}catch(e){
    if(!['AbortError','UnknownError','TimeoutError'].includes(e.name))throw e
    await new Promise(r=>setTimeout(r,250));await commit(rows)
   }
   stored=true;failure=''
  }catch(e){
   for(const row of changes){const id=row[0]+':'+row[1];if(!dirty.has(id))dirty.set(id,row)}
   stored=false;failure=e.name==='QuotaExceededError'?'Storage full. ':'';break
  }
 }
 writing=false;statusMessage();checkSpace()
 if(stored)scheduleExternal()
}
async function loadPlanner(){
 document.body.inert=true
 try{
  const record=await new Promise((resolve,reject)=>{
   const open=indexedDB.open('AspirePlanner',1)
   open.onupgradeneeded=()=>open.result.createObjectStore('records')
   open.onerror=open.onblocked=reject
   open.onsuccess=()=>{
    db=open.result
    db.onversionchange=()=>db.close()
    const tx=db.transaction('records')
    const table=tx.objectStore('records')
    const hist=table.get(key+'-history'),version=table.get(key+'-version'),marker=table.get(headKey)
    let content
    marker.onsuccess=()=>{head=marker.result;content=head?table.getKey(key):table.get(key)}
    tx.onabort=reject
    tx.oncomplete=()=>{historyInfo=hist.result||[];revision=version.result;resolve(content.result)}
   }
  })

  legacyHistory=historyInfo
  hasLegacy=record!==undefined||!!saved
  historyInfo=await read([key,'history'])||[]

  if(head){
   if(head.version!==revision)throw Error('Version conflict')
   const loaded=await loadGeneration(head,[],true)
   deferredNotes=head.count.notes>loaded.x.notes.length
   data=loaded.x;orders=loaded.ids
  }else{
  if(await read([key,'migrated']))throw Error('Missing database header')
  if(record===undefined&&(legacyHistory.length||historyInfo.length||revision!==undefined))throw Error()

  if(record!==undefined)saved=await unpack(record)
  else saved??=null
  data=JSON.parse(saved||seed?.textContent||'null')||{tasks:[],scores:[]}
nextId=nextTaskId()
if(!data.spaced){
  linkedRounds=new Map()
  for(const x of data.tasks)if(x.parent!=null){
    if(!linkedRounds.has(x.parent))linkedRounds.set(x.parent,new Set())
    linkedRounds.get(x.parent).add(x.round)
  }
  data.tasks.filter(t=>!t.rev&&t.id>4).forEach(schedule)
  linkedRounds=null
  data.spaced=true
}
data.routines??=[]
data.mocks??=[]
for(const h of data.routines){
 if(!h.single&&!h.cutoff)h.cutoff=today
}


  normalise(data)
  try{await activate(data,true)}catch(e){
   temporary=true;stored=false
   failure=e.name==='QuotaExceededError'?'Storage full. Original records preserved. ':'Upgrade could not be verified. Original records preserved. '
  }
  }
  nextId=nextTaskId()
  document.body.inert=false
  if(!temporary){stored=true;packedCleanup()}
  render(false);statusMessage()
 }catch(e){
  console.warn(e)
  if((seed||$('#snapshot'))&&!db){
    // Standalone copies may run with IndexedDB blocked. Set up the same
    // optional collections (including the Recycle Bin) as the saved planner.
    data=normalise(validateBackup({aspire:1,data:JSON.parse(saved||seed?.textContent||'{"tasks":[],"routines":[],"mocks":[],"scores":[]}')}))
    nextId=nextTaskId()
    temporary=true
    stored=false
    document.body.inert=false
    render()
    return
  }
  main.textContent='Could not open your records. Allow site storage and reload. Your saved data has not been replaced.'
  document.body.inert=false
  $('header').inert=true
  if(/another tab|Version conflict/.test(e.message)){
   main.innerHTML='<section>Another tab updated Aspire. <button class=link onclick="location.reload()">Reload latest planner</button></section>'
   return
  }
  if(db&&(revision!==undefined||legacyHistory.length)){
   data=normalise({});stored=false
   recoveryMode=true
   main.innerHTML='<section><h2>Recover your planner</h2><p>Your current records could not be opened. Review an earlier save or choose a backup file.</p><button class=link onclick="backups()">Review backups</button></section>'
  }
 }
}
function readLegacyKey(){return request(db.transaction('records').objectStore('records').getKey(key))}
function packedCleanup(){if(hasLegacy&&saved&&head)readLegacyKey().then(raw=>{if(raw!==undefined)saved=null}).catch(()=>{})}
async function unpack(record){
 if(typeof record==='string')return record
 return new Response(new Blob([record]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}
async function compress(value){
 if(value.length<8192||!window.CompressionStream||!window.DecompressionStream)return value
 try{return await new Response(new Blob([value]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()}catch{return value}
}
window.addEventListener('beforeunload',e=>{
 if(writing||!stored||timer){e.preventDefault();e.returnValue=true}
})
function saveLabel(){return writing?'Saving…':stored?'Saved in this browser':'Unsaved changes — download a backup'}
function statusMessage(){
  document.querySelectorAll('.saveState').forEach(el=>el.textContent=saveLabel())
  let warning=$('#saveWarning')
  if(!stored&&!warning&&!recoveryMode){
    warning=document.createElement('section')
    warning.id='saveWarning'
    warning.setAttribute('role','alert')
    warning.innerHTML=temporary?(failure||'Browser storage is blocked. ')+' Download a new copy after every change. <button class=link onclick="downloadCopy()">Save offline planner</button>':failure+'Changes are unsaved. Storage is unavailable or another tab changed your records. Save a backup before reloading. <button class=link onclick="persist()">Retry</button> <button class=link onclick="exportRecords()">Full Data Backup</button>'
    main.before(warning)
  }
  if(stored)warning?.remove()
}
async function downloadCopy(){
  if(!await completeNotes())return
  try{
    let html
    if(seed||$('#snapshot')){
      const copy=document.documentElement.cloneNode(true)
      for(const el of copy.querySelectorAll('main,dialog,nav,.notice'))el.replaceChildren()
      for(const el of copy.querySelectorAll('dialog:not(body > dialog:first-of-type),#reminder,#lowSpace'))el.remove()
      copy.querySelector('body').removeAttribute('inert')
      copy.querySelector('#saveWarning')?.remove()
      copy.querySelector('dialog').removeAttribute('open')
      copy.querySelector('#seed,#snapshot').outerHTML='<template id="snapshot"></template>'
      html='<!doctype html>'+copy.outerHTML
    }else{
      const res=await fetch('offline.html')
      if(!res.ok)throw Error()
      html=await res.text()
    }
    const marker='<template id="snapshot"></template>'
    if(!html.includes(marker))throw Error()
    const payload=JSON.stringify(data).replaceAll('<',String.fromCharCode(92)+'u003c')
    html=html.replace(marker,()=>'<script type="application/json" id="seed" data-key="'+Date.now()+'">'+payload+'</scr'+'ipt>')
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}))
    a.download='Aspire-'+date()+'.html'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  }catch{alert('Could not download your planner. Please try again.')}
}
const done=a=>a.filter(t=>t.done).length,mins=a=>a.reduce((s,t)=>s+t.min,0),duration=n=>(n>=60?Math.floor(n/60)+'h ':'')+(n%60||!n?n%60+'m':''),percent=a=>a.length?Math.round(done(a)*100/a.length):0
function go(i){if(timer&&!confirm('Leave this test and discard answers?'))return;clearInterval(timer);timer=null;page=i;limits.clear();render(false);scrollTo(0,0)}
const binIcon='<svg viewBox="0 0 24 24"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>'
function actions(kind,editCall,deleteCall){
 return `<aside class="taskActions"><button type=button title="Edit ${kind}" aria-label="Edit ${kind}" onclick="${editCall}">${icon(6)}</button><button type=button class=remove title="Delete ${kind}" aria-label="Delete ${kind}" onclick="${deleteCall}">${binIcon}</button></aside>`
}
const limits=new Map()
const emptyLists={
 revDue:'You’re up to date with revisions.',
 upcoming:'No upcoming revisions.',
 completed:'No revisions completed yet.',
 dailyRevisions:'No revisions for this date.'
}
function expandList(key){
 limits.set(key,(limits.get(key)||60)+60)
 render(false)
}
function rows(a,dated=false,key='daily'){
 const limit=limits.get(key)||60
 const more=a.length>limit?'<button class=link onclick="expandList(\x27'+key+'\x27)">Show more ('+(a.length-limit)+' remaining)</button>':''
 return a.slice(0,limit).map(t=>`<div class="task ${t.done?'done':''}"><input type=checkbox aria-label="Complete ${esc(t.title)}" ${t.done?'checked':''} onchange="toggle(${t.id})"><div><strong>${esc(t.title)}</strong><br><em class="${t.subject}">${t.subject}</em><small>${t.round?'Review '+t.round+'/5 · ':''}${dated?'Due '+pretty(t.date)+' · ':t.rev?(t.date===today?'Today':t.date)+' · ':''}${t.min} min</small></div>${actions(t.rev?'revision':'target', 'edit('+t.id+')','deleteTask('+t.id+')')}</div>`).join('')+more||'<p>'+(emptyLists[key]||'Nothing scheduled. Add a topic to get started.')+'</p>'}
function toggle(id){
 const t=taskIndex.byId.get(id)
 t.done=!t.done
 const index=byDay
 touch('tasks',t)
 byDay=index
 if(t.date<=today){
  const pending=t.rev?taskIndex.due:taskIndex.pending
  if(!t.done)pending.push(t)
  else{const i=pending.indexOf(t);if(i>=0)pending.splice(i,1)}
 }
 render()
}
function stats(a){return `<div class=ring style="background:conic-gradient(#3e60dc ${percent(a)}%,#edf0fa 0)"><div><b>${percent(a)}%</b><small>Completed</small></div></div><div class=stats><div><b>${done(a)} / ${a.length}</b><small>Targets done</small></div><div><b>${duration(mins(a.filter(t=>t.done)))}</b><small>Planned time of done targets</small></div></div>`}
function pick(x){
 if(x&&!/^\d{4}-\d{2}-\d{2}$/.test(x))return
 day=x||date()
 render(false)
}
function calendar(){
let shift=n=>{let x=new Date(day+'T12:00:00');x.setDate(x.getDate()+n);return x.toLocaleDateString('sv-SE')}
let label=['Day before yesterday','Yesterday','Today','Tomorrow','Day after tomorrow'].find((_,i)=>date(i-2)===day)
return `<section class=cal><div class=row><strong aria-live=polite>${label?label+' · ':''}${new Date(day+'T12:00:00').toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</strong><div class=ctrl><button aria-label="Previous day" onclick="pick('${shift(-1)}')">‹</button><input type=date min=0001-01-01 max=9999-12-31 aria-label="Plan date" value="${day}" onchange="pick(this.value)"><button aria-label="Next day" onclick="pick('${shift(1)}')">›</button><button class=link onclick="pick()">Today</button></div></div><div class=days>${Array.from({length:7},(_,i)=>{
let x=shift(i-3),a=byDay.get(x)||[]
return `<button aria-pressed="${x===day}" onclick="pick('${x}')">${x===today?'Today':new Date(x+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short'})}<b>${Number(x.slice(-2))}</b><span>${a.length?done(a)+'/'+a.length:'–'}</span></button>`
}).join('')}</div></section>`}
function rollover(){
 if(!data||timer||$('dialog[open]')||today===date())return
 if(day===today)day=date()
 today=date()
 render(false)
}
setInterval(rollover,15000)
window.addEventListener('pageshow',rollover)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)rollover()})
function routinesOn(x){
 if(!routineCache){
 routineCache=new Map([['legacy',[]]])
 for(const h of data.routines){
 const k=h.single?h.start:'legacy'
 if(!routineCache.has(k))routineCache.set(k,[])
 routineCache.get(k).push(h)
 }
 }
 return [...routineCache.get('legacy'),...routineCache.get(x)||[]].filter(h=>!h.removed?.[x]&&(h.single?h.start===x:h.start<=x&&(!h.end||x<h.end)&&(x<h.cutoff||x===h.start||Object.hasOwn(h.checks,x)))).map(h=>({...h,done:!!h.checks[x]}))
}
function markRoutine(id,checked){
 const h=data.routines.find(h=>h.id===id);h.checks[day]=checked;touch('routines',h)
 render()
}
function stopRoutine(id){
 const h=data.routines.find(h=>h.id===id)
 const selected=day
 if(h)askDelete('daily task',h.title+' · '+pretty(selected),()=>{
  recycle('routines',[{single:true,id:h.id,title:h.title,start:selected,checks:{[selected]:!!h.checks[selected]}}],data.routines.indexOf(h))
  if(h.single)spliceRows('routines',data.routines.indexOf(h),1)
  else{h.removed??={};h.removed[selected]=true;touch('routines',h)}
 },'Only this date will change.')
}
function addRoutine(id){
 const selected=day
 const task=data.routines.find(h=>h.id===id)
 if(id!=null&&!task)return
 d.innerHTML=`<form><div class=row><h2>${task?'Edit':'Add'} daily task</h2><button type=button onclick="d.close()">Close</button></div><label>Task<input name=topic required maxlength=150 placeholder="Read the newspaper"></label><p>Only on ${pretty(selected)}</p><div class=row><button class=primary>Save</button>${task?'<button type=button class=remove onclick="stopRoutine('+task.id+')">'+binIcon+' Delete</button>':''}</div></form>`
 d.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const title=e.target.elements.topic.value.trim()
  if(!title)return
  if(routinesOn(selected).some(h=>h.id!==id&&same(h.title,title)))return duplicate()
  if(task?.single){task.title=title;touch('routines',task)}
  else{
   const checks={}
   if(task){
    checks[selected]=!!task.checks[selected]
    task.removed??={}
    task.removed[selected]=true;touch('routines',task)
   }
   const newId=data.routines.reduce((n,h)=>Math.max(n,h.id+1),0)
   appendRow('routines',{title,single:true,start:selected,id:newId,checks})
  }
  d.close()
  render()
 }
 const field=d.querySelector('input')
 field.value=task?.title||''
 field.oninput=()=>field.setCustomValidity(field.value.trim()?'':'Enter a task first.')
 d.showModal()
 field.focus()
}
const pretty=x=>new Date(x+'T12:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})
function mockForm(i){
 const m=data.mocks[i]||{title:'',date:today,time:'',syllabus:''}
 d.innerHTML=`<form><div class=row><h2>${i==null?'Schedule':'Edit'} mock test</h2><button type=button onclick="d.close()">Close</button></div>
 <label>Test name (optional)<input name=title maxlength=120 placeholder="GS Paper I" value="${esc(m.title)}"></label>
 <label>Test date<input required type=date min=0001-01-01 max=9999-12-02 name=when value="${m.date}"></label>
 <label>Start time<input required type=time name=start value="${m.time}"></label>
 <label>Syllabus<textarea name=topics rows=4 required placeholder="Polity, Economy and Current Affairs">${esc(m.syllabus)}</textarea></label>
 <div class=row><button class=primary>Save test</button>${i==null?'':'<button type=button id=removeMock>'+binIcon+' Delete</button>'}</div></form>`
 if(i!=null)$('#removeMock').onclick=()=>deleteMock(i)
 d.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const f=e.target.elements
  if(!f.topics.value.trim()){f.topics.value='';f.topics.reportValidity();return}
  if(data.mocks.some((m,j)=>j!==i&&m.date===f.when.value&&m.time===f.start.value&&same(m.title,f.title.value)&&same(m.syllabus,f.topics.value)))return duplicate()
  spliceRows('mocks',i??data.mocks.length,1,{...data.mocks[i],title:f.title.value.trim(),date:f.when.value,time:f.start.value,syllabus:f.topics.value.trim()})
  d.close();render()
 }
 d.showModal()
}
function mockList(){
 return data.mocks.map((m,i)=>({...m,i})).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)).map(m=>
 `<article><div class=row><strong>${esc(m.title)||'Mock test'}</strong>${actions('scheduled test','mockForm('+m.i+')','deleteMock('+m.i+')')}</div>
 <b class=spacing>${pretty(m.date)} · ${m.time}</b><p style="white-space:pre-wrap">${esc(m.syllabus)}</p></article>`).join('')||'<p>No tests scheduled yet.</p>'
}
function logSession(i=-1){
 const s=data.sessions[i]||{subject:'',date:day>date()?date():day,start:'',end:''}
 d.innerHTML=`<form><div class=row><h2>${i<0?'Log':'Edit'} study session</h2><button type=button onclick="d.close()">Close</button></div>
 <label>Subject<input required name=subject list=choices maxlength=100 placeholder="e.g. Indian Polity" value="${esc(s.subject)}"></label><datalist id=choices>${subjects.map(x=>'<option>'+esc(x)+'</option>').join('')}</datalist>
 <label>Study date<input required type=date name=date max="${date()}" value="${s.date}"></label>
 <label>Start time<input required type=time name=start value="${s.start}"></label>
 <label>End time<input required type=time name=end value="${s.end}"></label>
 <p role=status></p><button class=primary>Save session</button></form>`
 const f=d.querySelector('form'),msg=f.querySelector('p')
 function check(save){
 const x=Object.fromEntries(new FormData(f))
 x.subject=x.subject.trim()
 if(!x.subject&&save)return msg.textContent='Enter a subject.'
 if(!x.start||!x.end||!x.date)return msg.textContent=''
 if(x.end<=x.start)return msg.textContent='Choose an end time after the start on the same date.'
 if(new Date(x.date+'T'+x.end)>new Date())return msg.textContent='Log the session after it ends.'
 if(data.sessions.some((y,j)=>j!==i&&x.date===y.date&&x.start<y.end&&x.end>y.start))return msg.textContent='This overlaps another session on this date.'
 msg.textContent='Duration · '+duration(sessionMinutes(x))
 if(save){spliceRows('sessions',i<0?data.sessions.length:i,1,x);day=x.date;d.close();render()}
 }
 f.oninput=()=>check(false)
 f.onsubmit=e=>{e.preventDefault();check(true)}
 check(false);d.showModal()
}
function sessionMinutes(x){
 const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3))
 return minutes(x.end)-minutes(x.start)
}
function removeSession(i){
 const s=data.sessions[i]
 if(s)askDelete('study session',s.subject+' · '+pretty(s.date)+' · '+s.start+' – '+s.end,()=>recycle('sessions',spliceRows('sessions',i,1),i))
}
function clockTime(m){
 return Math.floor(m/60)+':'+String(m%60).padStart(2,'0')
}
function studyPanel(){
 if(!sessionCache){
 const totals={},byDate=new Map()
 data.sessions.forEach((x,i)=>{
 totals[x.date]=(totals[x.date]||0)+sessionMinutes(x)
 if(!byDate.has(x.date))byDate.set(x.date,[])
 byDate.get(x.date).push({...x,i})
 })
 const days=Object.keys(totals).sort()
 let best=0,run=0,prev
 for(const x of days){
 const n=Date.parse(x)
 run=n-prev===86400000?run+1:1
 best=Math.max(best,run);prev=n
 }
 sessionCache={totals,days,best,run,byDate}
 }
 const {totals,days,best,run,byDate}=sessionCache
 const streak=days.at(-1)>=date(-1)?run:0
 const month=day.slice(0,7),first=new Date(month+'-01T12:00:00')
 const move=n=>new Date(first.getFullYear(),first.getMonth()+n,1,12).toLocaleDateString('sv-SE')
 const active=days.filter(x=>x.startsWith(month))
 const rows=(byDate.get(day)||[]).sort((a,b)=>a.start.localeCompare(b.start))
 return `<section><div class=row><h2><span aria-hidden=true class=sticker>⏱️</span>Actual study time</h2><button class=primary onclick="logSession()">＋ Log session</button></div>
 <div class=row><strong>${pretty(day)}</strong><b style="color:#3858d5;font-size:21px">${duration(totals[day]||0)}</b></div>
 ${rows.map(x=>`<div class="row entry"><div><strong>${esc(x.subject)}</strong><br><small>${x.start} – ${x.end} · ${duration(sessionMinutes(x))}</small></div>${actions('study session','logSession('+x.i+')','removeSession('+x.i+')')}</div>`).join('')||'<p>No sessions logged for this date.</p>'}</section>
 <section><div class=row><h2><span aria-hidden=true class=sticker>🔥</span>Study streak</h2><strong>Best · ${best} day${best===1?'':'s'}</strong></div>
 <b style="color:#3858d5;font-size:24px">${streak} day${streak===1?'':'s'}</b>
 <p>${totals[today]?'Today counts towards your streak.':streak?'Log a session today to keep your streak.':'Log a session today to start your streak.'}</p>
 <h3><span aria-hidden=true class=sticker>🗓️</span>Consistency calendar</h3><div class=row><button aria-label="Previous month" onclick="pick('${move(-1)}')">‹</button><strong>${first.toLocaleDateString('en-IN',{month:'long',year:'numeric'})}</strong><button aria-label="Next month" onclick="pick('${move(1)}')">›</button></div>
 <div class="row monthly"><div>Month total<br><strong>${duration(active.reduce((a,x)=>a+totals[x],0))}</strong></div><div>${active.length} study day${active.length===1?'':'s'}</div></div>
 <small>Daily study time in hours:minutes</small>
 <div class=heat>${'Mon Tue Wed Thu Fri Sat Sun'.split(' ').map(x=>'<span>'+x+'</span>').join('')}
 ${Array.from({length:new Date(first.getFullYear(),first.getMonth()+1,0).getDate()},(_,i)=>{
 const x=month+'-'+String(i+1).padStart(2,'0')
 return `<button style="${i?'':'grid-column:'+((first.getDay()+6)%7+1)}" class="${totals[x]?'studied':''}" aria-pressed="${x===day}" aria-label="${x}, ${duration(totals[x]||0)}" onclick="pick('${x}')"><span>${i+1}</span><small>${totals[x]?clockTime(totals[x]):x<=today?"0:00":""}</small></button>`
 }).join('')}</div>
 <small>Green indicates a study day.</small>
 <button class=link onclick="pick(date())">Today</button></section>`
}
let deferredNotes=false,noteRead,searchTimer
async function completeNotes(){
 if(!deferredNotes)return true
 if(noteRead)return noteRead
 noteRead=(async()=>{
  const g=head.g,rows=[],ids=[]
  let sum=0,after=-Infinity
  const indicator=document.createElement('p')
  indicator.role='status';indicator.textContent='Reading notes…'
  ;(d.open?d:$('#notes')||main).prepend(indicator)
  try{
   for(;;){
    const list=await request(db.transaction('records').objectStore('records').getAll(
      IDBKeyRange.bound(slot(g,'notes',after),slot(g,'notes',Infinity),true),3000))
    for(const r of list){
     ids.push(r.i);rows.push(await decode('notes',r));sum=(sum+r.c)>>>0
    }
    if(list.length<3000)break
    after=list.at(-1).i
   }
   if(g!==head.g||!deferredNotes)return false
   if(rows.length!==head.count.notes||sum!==head.sum.notes)throw Error()
   validateBackup({aspire:1,data:normalise({notes:rows})})
   data.notes=rows;orders.notes=ids;deferredNotes=false
   return true
  }catch{alert('Could not verify all notes. Reopen Aspire or review recovery history before continuing.');return false}
  finally{noteRead=null;indicator.remove()}
 })()
 return noteRead
}
function notesPanel(){
 return `<section id="notes"><div class=row><h2><span aria-hidden=true class=sticker>📝</span>My Notes</h2><button class=link onclick="editNote()">＋ Add note</button></div>
 ${data.notes.length?'<input type=search aria-label="Search notes" placeholder="Search notes or dates" oninput="filterNotes(this.value)">':''}
 <div class=noteList>${noteRows()}</div></section>`
}
function filterNotes(q){
 clearTimeout(searchTimer)
 searchTimer=setTimeout(async()=>{
  if(q&&deferredNotes&&!await completeNotes())return
  if($('#notes input')?.value===q)$('.noteList').innerHTML=noteRows(q)
 },150)
}
async function moreNotes(){if(!await completeNotes()||!$('.noteList'))return;const el=$('.noteList');el.innerHTML=noteRows($('#notes input').value,el.querySelectorAll('article').length+30)}
function noteRows(query='',limit=30){
 const q=query.toLowerCase().trim()
 let hits=0
 let html=''
 for(const [i,n] of data.notes.entries()){
  if(q&&!n.date.includes(q)&&!n.text.toLowerCase().includes(q))continue
  if(++hits>limit)break
  html+=`<article><p dir=auto>${esc(n.text)}</p><div class=row><small>${esc(n.date)}</small>${actions('note','editNote('+i+')','deleteNote('+i+')')}</div></article>`
 }
 return (html|| (q?'<p>No matching notes.</p>':'<p>Keep key facts, questions and revision reminders here.</p>'))+(hits>limit?'<button class=link onclick="moreNotes()">Show more notes</button>':'')
}
function refreshNotes(){
 persist()
 if(!stored){render();alert('Storage unavailable. Save a backup before closing.');return}
 $('#notes').outerHTML=notesPanel()
}
function askDelete(kind,label,action,detail=''){
 const panel=document.createElement('dialog')
 panel.setAttribute('aria-labelledby','deleteHeading')
 panel.innerHTML='<h2 id="deleteHeading"></h2><p dir="auto" style="overflow-wrap:anywhere"></p><p class="detail"></p><div class="row"><button type="button" autofocus>Cancel</button><button type="button" class="primary danger">'+binIcon+' Delete</button></div>'
 panel.querySelector('h2').textContent='Move '+kind+' to Recycle Bin?'
 panel.querySelector('p').textContent=label.length>160?label.slice(0,160)+'…':label
 panel.querySelector('.detail').textContent=detail
 panel.querySelector('button').onclick=()=>panel.close()
 panel.querySelector('.danger').onclick=()=>{
   panel.close()
   if(d.open)d.close()
   action()
   render()
 }
 panel.onclose=()=>panel.remove()
 document.body.append(panel)
 panel.showModal()
}
async function deleteNote(i){
 if(deferredNotes&&(!await completeNotes()||d.open||!$('#notes')))return
 const note=data.notes[i]
 if(note)askDelete('note',note.text,()=>{recycle('notes',[note],i);spliceRows('notes',i,1)})
}
function deleteTask(id){
 const t=data.tasks.find(x=>x.id===id)
 if(!t)return
 const count=data.tasks.filter(x=>x.parent===id&&!x.done).length
 askDelete(t.rev?'revision':'target',t.title+' · '+pretty(t.date),()=>{
   recycle('tasks',[t,...data.tasks.filter(x=>x.parent===id&&!x.done)],data.tasks.indexOf(t))
   for(let j=data.tasks.length-1;j>=0;j--){
    const x=data.tasks[j]
    if(x===t||x.parent===id&&!x.done)spliceRows('tasks',j,1)
   }
 },count?'Also moves '+count+' unfinished automatic revision'+(count===1?'':'s')+'. Completed revisions stay in your history.':'')
}
function deleteMock(i){
 const m=data.mocks[i]
 if(m)askDelete('scheduled test',(m.title||'Mock test')+' · '+pretty(m.date)+' · '+m.time,()=>recycle('mocks',spliceRows('mocks',i,1),i))
}
async function editNote(i){
 if(deferredNotes&&(!await completeNotes()||d.open||!$('#notes')))return
 d.innerHTML=`<form><h2>${i==null?'Add':'Edit'} note</h2><label>Note<textarea required autofocus rows="8" dir="auto"></textarea></label><div class=row><button type=button onclick="d.close()">Cancel</button><button class=primary>Save note</button></div></form>`
 const field=d.querySelector('textarea')
 field.value=data.notes[i]?.text||''
 field.oninput=()=>field.setCustomValidity(field.value.trim()?'':'Write a note first.')
 d.querySelector('form').onsubmit=e=>{
   e.preventDefault()
   if(data.notes.some((n,j)=>i!==j&&n.date===(data.notes[i]?.date||day)&&n.text.trim()===field.value.trim()))return duplicate()
   if(i!=null){data.notes[i].text=field.value;touch('notes',data.notes[i])}
   else spliceRows('notes',0,0,{text:field.value,date:day})
   d.close()
   refreshNotes()
 }
 d.showModal()
}
let byDay,taskIndex,indexedDate
const byDate=(a,b)=>a.date<b.date?-1:a.date>b.date?1:0
function indexTasks(){
 byDay=new Map()
 indexedDate=today
 taskIndex={positions:new WeakMap(),byId:new Map(),all:[],reviews:[],due:[],pending:[]}
 for(const t of data.tasks){
   taskIndex.positions.set(t,taskIndex.byId.size)
   taskIndex.byId.set(t.id,t)
   if(!byDay.has(t.date))byDay.set(t.date,[])
   byDay.get(t.date).push(t)
   taskIndex[t.rev?'reviews':'all'].push(t)
   if(!t.done&&t.date<=today)taskIndex[t.rev?'due':'pending'].push(t)
 }
}
function hero(tasks,total){
 const start=day<='9999-12-02' && total===0 && !data.routines.length && !data.notes.length && !data.sessions.length && !data.mocks.length && !data.scores.length
 const left=tasks.filter(t=>!t.done)
 return `<div class="hero ${start?'firstUse':''}">
  <aside>${icon(1)}${start?'UPSC study planner':'Aspire'} · ${pretty(day)}</aside>
  <h1>${start?'Plan your study day':day===today?'Welcome back!':'Study plan'}</h1>
  <p>${start?'Add a topic and Aspire will schedule five revisions.':left.length+' study target'+(left.length===1?'':'s')+' remaining · '+duration(mins(left))+' planned'}</p>
  ${start?'<div class=quick><button onclick="edit()">Add first target</button><button onclick="examplePlan()">See example</button></div>':''}
 </div>`
}
function examplePlan(){
 const sample='Fundamental Rights'
 d.innerHTML=`<div class=row><h2>One topic, five revisions</h2><button onclick="d.close()">Close</button></div>
 <p>Study <strong>${sample}</strong> for 30 minutes on ${pretty(day)}. Here is when Aspire will bring it back.</p>
 <ol class=rounds>${gaps.map((gap,i)=>`<li><span>Review ${i+1}</span><strong>${pretty(reviewDate(day,i+1))}</strong><span>+${gap} ${gap===1?'day':'days'}</span></li>`).join('')}</ol>
 <p>You can change the topic or date before saving.</p>
 <button class=primary id=useExample>Try this target</button>`
 d.querySelector('#useExample').onclick=()=>{
   d.close()
   edit()
   const topic=d.querySelector('[name=topic]')
   topic.value=sample
   topic.select()
 }
 d.showModal()
}
const projectURL='https://github.com/samiulsana2023-crypto/Samiul-'
function sharePlanner(){
 // Never copy a downloaded file URL, a personal backup or the current query string.
 const url=location.protocol==='https:'&&!seed&&!$('#snapshot')?new URL('./',location.href).href:projectURL
 d.innerHTML=`<div class=row><h2>Share Aspire</h2><button onclick="d.close()">Close</button></div>
 <p>Only the public link is shared. Your targets, notes and backups stay on this device.</p>
 <input id=shareAddress readonly aria-label="Public link">
 <div class=row><button class=primary id=copyAddress>Copy link</button><span role=status id=copyResult></span></div>`
 const field=d.querySelector('#shareAddress')
 field.value=url
 d.querySelector('#copyAddress').onclick=async()=>{
   try{await navigator.clipboard.writeText(url);d.querySelector('#copyResult').textContent='Link copied'}
   catch{field.select();d.querySelector('#copyResult').textContent='Select Copy on your device.'}
 }
 d.showModal()
}
function render(changed=true){
data.notes??=[]
data.sessions??=[]
if(changed)persist()
remind()
if(!byDay||indexedDate!==today)indexTasks()
const {all,reviews,due,pending}=taskIndex
const a=(byDay.get(day)||[]).filter(t=>!t.rev)
const r=page===2?reviews.slice().sort(byDate):reviews
if(page===5||page===2){due.sort(byDate);pending.sort(byDate)}
$('nav').innerHTML=names.map((n,i)=>`<button class="${page===i?'active':''}" onclick="go(${i})"><span class=navIcon aria-hidden=true>${['🏠','🎯','📆','📝','📊','⏳'][i]}</span>${n}</button>`).join('')
$('.notice').innerHTML=icon(5)+(due.length+pending.length?'<i></i>':'')
let targets,revisions,routine
if(page<2){
targets=`<section><div class=row><h2><span aria-hidden=true class=sticker>🎯</span>${page||day!==today?'Study targets':'Today’s targets'}</h2><button class=primary onclick="edit()">＋ Add target</button></div><div class="revisionBody revisions"><div>${rows(a)}</div><div class=summary><strong><span aria-hidden=true class=sticker>📊</span>Daily progress</strong>${stats(a)}<button class=link onclick="go(4)">Details</button></div></div></section>`
let daily=(byDay.get(day)||[]).filter(t=>t.rev)
let habits=routinesOn(day)
let routineRows=habits.map(h=>`<div class="task ${h.done?'done':''}"><input type=checkbox aria-label="Complete ${esc(h.title)}" ${h.done?'checked':''} onchange="markRoutine(${h.id},this.checked)"><div><strong style="overflow-wrap:anywhere">${esc(h.title)}</strong></div>${actions('daily task','addRoutine('+h.id+')','stopRoutine('+h.id+')')}</div>`).join('')||'<p>No must-dos for this date.</p>'
routine=`<section class=revisions><div class=row><h2><span aria-hidden=true class=sticker>✅</span>Daily must-do</h2><button class=link onclick="addRoutine()">＋ Add task</button></div><p class=spacing>Only for ${pretty(day)} · Starts fresh each day</p><div class=revisionBody><div>${routineRows}</div><div class=ring style="background:conic-gradient(#3e60dc ${percent(habits)}%,#edf0fa 0)"><div><b>${percent(habits)}%</b><small>${done(habits)}/${habits.length} done</small></div></div></div></section>`
revisions=`<section class=revisions><div class=row><h2><span aria-hidden=true class=sticker>📆</span>Daily revisions</h2><button class=link onclick="edit(null,true)">＋ Add revision</button></div><p class=spacing>Spaced repetition · 1, 3, 6, 14 and 29 days after each target</p><div class=revisionBody><div>${rows(daily,false,'dailyRevisions')}</div><div class=ring style="background:conic-gradient(#3e60dc ${percent(daily)}%,#edf0fa 0)"><div><b>${percent(daily)}%</b><small>${done(daily)}/${daily.length} done</small></div></div></div>${page===0?'<button class=link onclick="go(2)">View all revisions</button>':''}</section>`
}
main.innerHTML=[()=>`${hero(a,data.tasks.length)}${calendar()}<div class=grid><div>${targets}${revisions}${routine}</div><div>${notesPanel()}${studyPanel()}</div></div>`,
()=>`<h1><span aria-hidden=true class=sticker>📚</span>Study planner</h1>${calendar()}<p>${done(a)} of ${a.length} targets completed · ${duration(mins(a))} planned</p>${targets}${revisions}${routine}`,
()=>`<section><div class=row><h2><span aria-hidden=true class=sticker>📆</span>Revision · ${due.length} due</h2><button class=primary onclick="edit()">＋ Add revision</button></div>${rows(due,true,'revDue')||''}<h3><span aria-hidden=true class=sticker>🔜</span>Upcoming</h3>${rows(r.filter(t=>!t.done&&t.date>today),true,'upcoming')}<h3>Completed</h3>${rows(r.filter(t=>t.done).reverse(),true,'completed')}</section>`,
()=>`<h1><span aria-hidden=true class=sticker>📝</span>Mock tests</h1><section style="overflow-wrap:anywhere"><div class=row style="flex-wrap:wrap"><h2><span aria-hidden=true class=sticker>📝</span>My test schedule</h2><button class=primary onclick="mockForm()">＋ Add test</button></div>${mockList()}</section><h2><span aria-hidden=true class=sticker>✍️</span>Prelims practice</h2><p>Original mini tests · 5 minutes each · One point per correct answer, no penalty.</p>${tests.map(([n,q],i)=>`<section class=row><h2>${n} · ${q.length} questions</h2><button class=primary onclick="start(${i})">Start test</button></section>`).join('')}`,
()=>`<h1><span aria-hidden=true class=sticker>📊</span>Progress</h1><div class=grid>${studyPanel()}</div><div class=grid><section><h2><span aria-hidden=true class=sticker>📈</span>Last seven days</h2>${Array.from({length:7},(_,i)=>{let x=date(-i),b=(byDay.get(x)||[]).filter(t=>!t.rev);return `<p class=row>${x.slice(5)} <progress value="${percent(b)}" max=100></progress> ${done(b)}/${b.length}</p>`}).join('')}<small>By scheduled date. Time credited uses planned minutes for completed targets.</small></section><section><h2><span aria-hidden=true class=sticker>🎯</span>All study targets</h2>${stats(all)}<h3><span aria-hidden=true class=sticker>✅</span>Revisions completed · ${done(r)}</h3></section></div><section><h2><span aria-hidden=true class=sticker>✅</span>Daily must-do · Last seven days</h2>${Array.from({length:7},(_,i)=>{let x=date(-i),b=routinesOn(x);return `<p class=row>${x} <progress value="${percent(b)}" max=100></progress> ${done(b)}/${b.length}</p>`}).join('')}</section><section><h2><span aria-hidden=true class=sticker>🏆</span>Mock test history</h2>${data.scores.map(s=>'<p>'+esc(s)+'</p>').join('')||'<p>No tests taken yet.</p>'}</section>`,
()=>`<h1><span aria-hidden=true class=sticker>⏳</span>Due</h1><p>Unfinished work through ${pretty(today)}, oldest first.</p>
<section><h2><span aria-hidden=true class=sticker>🎯</span>Targets due · ${pending.length}</h2>${pending.length?rows(pending,true,'targets'):'<p>No targets due.</p>'}</section>
<section><h2><span aria-hidden=true class=sticker>📆</span>Revisions due · ${due.length}</h2>${due.length?rows(due,true,'reviews'):'<p>No revisions due.</p>'}</section>`][page]()+`<footer><span class=saveState role=status>${saveLabel()}</span>
 <div class=projectLinks><button class=link onclick="sharePlanner()">Share Aspire</button>
 ${seed||$('#snapshot')?'':'<a href="./docs/aspire-demo.mp4" target="_blank" rel="noopener noreferrer">Video guide</a>'}
 <a href="${projectURL}/issues/new/choose" target="_blank" rel="noopener noreferrer">Give feedback</a>
 <a href="${projectURL}" target="_blank" rel="noopener noreferrer">GitHub</a></div></footer>`

}
const same=(a,b)=>a.trim().toLowerCase().replace(/\s+/g,' ')===b.trim().toLowerCase().replace(/\s+/g,' ')
function duplicate(){
 let warning=d.querySelector('[role=alert]')
 if(!warning){warning=document.createElement('p');warning.role='alert';d.querySelector('form').prepend(warning)}
 warning.textContent='This entry already exists for that date.'
 warning.scrollIntoView({block:'nearest'})
}
function edit(id,revision=false){let t=data.tasks.find(t=>t.id===id)||{rev:revision||page===2,date:page<2?day:today,title:'',min:30}
d.innerHTML=`<form><div class=row><h2>${id==null?'Add':'Edit'} ${t.rev?'revision':'target'}</h2><button type=button onclick="d.close()">Close</button></div><label>Topic<input required pattern=".*[^ ].*" name=topic maxlength=150 value="${esc(t.title)}"></label><label>Subject<select name=sub>${subjects.map(s=>'<option '+(s===t.subject?'selected':'')+'>'+s+'</option>').join('')}</select></label><label>Date<input required type=date min=0001-01-01 max=9999-12-02 name=when value="${t.date}"></label><label>Minutes<input required type=number min=1 max=1440 name=minutes value=${t.min}></label>${t.rev?'':'<p class=spacing>Automatic revisions</p><output id=dates></output>'}<div class=row><button class=primary>Save</button>${id==null?'':'<button type=button id=del>'+binIcon+' Delete</button>'}</div></form>`;d.showModal()
if(!t.rev){
  const when=$('form').elements.when
  when.oninput=()=>{
    $('#dates').textContent=when.value&&when.validity.valid?gaps.map((_,i)=>{
      const next=reviewDate(when.value,i+1)
      return new Date(next+'T12:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'})
    }).join(' · '):''
  }
  when.oninput()
}
if(id!=null)$('#del').onclick=()=>deleteTask(id)
$('form').onsubmit=e=>{e.preventDefault();let f=e.target.elements;const old={...t}
const changes={title:f.topic.value.trim(),subject:f.sub.value,min:+f.minutes.value,date:f.when.value}
if(!changes.title)return
if(!t.rev&&(id==null||t.date!==changes.date||t.subject!==changes.subject||!same(t.title,changes.title))){
 const children=data.tasks.filter(x=>id!=null&&x.parent===id&&!x.done)
 const rounds=id==null||t.id<=4&&!t.scheduled&&!children.length?gaps.map((_,i)=>({round:i+1})):children
 for(const child of rounds){
  const due=child.date&&old.date===changes.date?child.date:reviewDate(changes.date,child.round)
  const name=child.title&&old.title===changes.title?child.title:changes.title
  const subject=child.subject&&old.subject===changes.subject?child.subject:changes.subject
  if((byDay.get(due)||[]).some(x=>x.rev&&!children.includes(x)&&same(x.title,name)&&x.subject===subject)){
   duplicate()
   d.querySelector('[role=alert]').textContent='A matching revision already exists on '+pretty(due)+'. Check it before scheduling this target.'
   return
  }
 }
}
if((byDay.get(changes.date)||[]).some(x=>x!==t&&!!x.rev===!!t.rev&&same(x.title,changes.title)&&x.subject===changes.subject))return duplicate()
Object.assign(t,changes);if(id!=null)touch('tasks',t)
if(id==null){t.id=nextId++;appendRow('tasks',t);schedule(t)}
else if(!t.rev){
  if(t.id<=4&&!t.scheduled&&!data.tasks.some(x=>x.parent===id))schedule(t)
  t.scheduled=true
  for(const x of data.tasks.filter(x=>x.parent===id&&!x.done)){
    touch('tasks',x)
    for(const k of ['title','subject','min'])if(t[k]!==old[k])x[k]=t[k]
    if(t.date!==old.date){
      if(x.round)x.date=reviewDate(t.date,x.round)
    }
  }
}
if(page<2)day=t.date;d.close();render()}}
const tests=[['Indian polity',[
['Which House can initiate a Money Bill?','Rajya Sabha|Lok Sabha|Either House',1,'Article 109 bars introduction in the Rajya Sabha.'],
['Which writ challenges unlawful detention?','Habeas corpus|Mandamus|Quo warranto',0,'Habeas corpus requires production of the detained person.'],
['Which Part contains Directive Principles?','III|IVA|IV',2,'Part IV covers Articles 36–51.'],
['Who appoints the Comptroller and Auditor General?','Prime Minister|President|Speaker',1,'Article 148 assigns appointment to the President.'],
['Which amendment introduced Fundamental Duties?','42nd|44th|73rd',0,'The 42nd Amendment added Part IVA in 1976.']]],
['Indian geography',[
['Which river flows through a rift valley?','Godavari|Narmada|Mahanadi',1,'The Narmada flows between the Vindhya and Satpura ranges.'],
['Which soil is especially suited to cotton?','Laterite|Desert|Black',2,'Black soil retains moisture well.'],
['Which coast receives substantial retreating monsoon rainfall?','Coromandel|Konkan|Malabar',0,'Northeasterly winds gather moisture over the Bay of Bengal.'],
['Which state does the Tropic of Cancer cross?','Odisha|Tripura|Bihar',1,'Tripura lies along the tropic in northeastern India.'],
['Which river forms the Dhuandhar Falls?','Krishna|Kaveri|Narmada',2,'The falls lie near Bhedaghat in Madhya Pradesh.']]]]
function start(i){let [name,q]=tests[i],end=Date.now()+300000
main.innerHTML=`<section><div class=row><h2>${name}</h2><b id=time>5:00</b></div>${q.map(([s,o],j)=>`<article><strong>${j+1}. ${s}</strong>${o.split('|').map((v,k)=>`<label><input type=radio name=q${j} value=${k}> ${v}</label>`).join('')}</article>`).join('')}<button class=primary id=submit>Submit test</button></section>`
function finish(){clearInterval(timer);timer=null;let score=0,html=q.map(([s,o,k,x],j)=>{let a=$('input[name=q'+j+']:checked')?.value;score+=Number(a==k);return `<article><strong>${s}</strong><p>Your answer — ${o.split('|')[a]||'Skipped'}<br>Correct answer — ${o.split('|')[k]}</p>${x}</article>`}).join('');spliceRows('scores',0,0,date()+' · '+name+' · '+score+'/'+q.length);persist();main.innerHTML='<section><h1>Score '+score+'/'+q.length+'</h1>'+html+'<button class=primary onclick="go(3)">Back to tests</button></section>';scrollTo(0,0)}
$('#submit').onclick=finish;timer=setInterval(()=>{let n=Math.ceil((end-Date.now())/1000);if(n<=0)return finish();$('#time').textContent=Math.floor(n/60)+':'+String(n%60).padStart(2,'0')},500);scrollTo(0,0)}
function remind(){
 try{
  const stamp=key+'-backup'
  const last=localStorage.getItem(stamp)
  if(!last){localStorage.setItem(stamp,date());return}
  if(last>date(-7)||$('#reminder')||temporary)return
  const banner=document.createElement('section')
  banner.id='reminder'
  banner.innerHTML='<span>Weekly reminder · Keep a backup outside this browser.</span><button class=link onclick="exportRecords()">Full Data Backup</button>'
  main.before(banner)
 }catch{}
}
async function checkSpace(){
 try{
  const {quota,usage}=await navigator.storage.estimate()
  if(!quota||usage==null)return
  if(quota-usage>Math.max(quota*.1,5242880))return $('#lowSpace')?.remove()
  if($('#lowSpace'))return
  const warning=document.createElement('section')
  warning.id='lowSpace'
  warning.role='alert'
  warning.innerHTML='Low storage. Back up your records and free device space. <button class=link onclick="exportRecords()">Full Data Backup</button>'
  main.before(warning)
 }catch{}
}


function sizeOf(n){
 const unit=Math.max(0,Math.min(3,Math.floor(Math.log2(n||1)/10)))
 return (n/1024**unit).toFixed(1)+' '+['B','KB','MB','GB'][unit]
}
function backups(){
 if(timer)return alert('Finish the test before managing backups.')
 const ready=seed||$('#snapshot')?'Standalone file':'Checking offline files…'
 d.innerHTML=`<div class=row><h2><span aria-hidden=true class=sticker>💾</span>Backups</h2><button onclick="d.close()">Close</button></div>
 <button class=link onclick="openBin()">🗑️ Recycle Bin (${data.bin?.length||0})</button>
 <b id=offlineState class=spacing>${ready}</b>
 <p class=saveState>${saveLabel()}</p>
 <small id=capacity>${head?'Record payload · '+sizeOf(head.bytes)+' · Recovery payload · '+sizeOf(historyInfo.reduce((n,h)=>n+(h.protected?h.state.bytes:h.bytes||0),0)):''}</small>
 ${externalUI()}
 <p id=protection></p>
 <div class="backupActions"><button class=primary onclick="exportRecords()">Full Data Backup</button><button class=link onclick="document.getElementById('restoreFile').click()">Restore</button></div>
 <input hidden id=restoreFile type=file accept=".gz,.json,application/json,application/gzip" onchange="restoreRecords(this.files[0]);this.value=''">
 <p>Keep the backup file somewhere safe outside this browser. To move devices, open Backups, select Restore and choose that file. Check the counts before replacing your records.</p>
 <hr><button class=link onclick="downloadCopy()">Download offline copy</button>
 <p>Open the HTML file in a browser without ChatGPT or internet. It includes your current records. Copies do not sync.</p>
 <small>Choose Merge or Replace after previewing the file. Keep your files private.</small>
 <hr><h3>Recovery history</h3><p>Local only · Recent, daily, weekly and monthly recovery points share browser storage. Clearing site data can remove them all. Keep a separate full backup.</p>
 ${legacyUI()}${historyInfo.map(h=>`<div class="row recovery"><small>${h.protected?'Before restore · ':''}${new Date(h.at).toLocaleString('en-IN')}</small><button class=link onclick="recover(${h.id})">Review</button></div>`).join('')||''}`
 if(recoveryMode){
  for(const el of d.querySelectorAll('button'))if(/openBin|exportRecords|downloadCopy/.test(el.getAttribute('onclick')))el.remove()
  d.querySelector('.saveState').textContent='Recovery mode'
  $('#capacity').hidden=true
 }
 d.scrollTop=0
 protectionStatus()
 if(!d.open)d.showModal()
 const info=$('#capacity')
 navigator.storage?.estimate?.().then(({quota,usage,usageDetails})=>{
  if(quota&&usage!=null)info.textContent+=' · Site quota '+sizeOf(quota)+' · Used '+sizeOf(usage)+(usageDetails?.indexedDB?' · IndexedDB '+sizeOf(usageDetails.indexedDB):'')+' · Available '+sizeOf(Math.max(0,quota-usage))
 }).catch(()=>{})
 if(!seed&&!$('#snapshot'))checkOffline($('#offlineState'))
}
async function protectionStatus(request=false){
 const el=$('#protection')
 if(temporary||!navigator.storage?.persisted)return
 try{
 const ok=await (request?navigator.storage.persist():navigator.storage.persisted())
 el.innerHTML=ok?'Persistent storage enabled':request?'Browser declined persistent storage. Keep separate backups.':'<button class=link onclick="protectionStatus(true)">Request persistent storage</button>'
 }catch{el.textContent='Storage protection unavailable'}
}
let externalId,externalFolder,externalTimer,externalBusy=false,externalMessage='',hasLegacy=false
function externalUI(){
 if(!window.showDirectoryPicker||temporary||recoveryMode)return ''
 return `<p><button class=link onclick="externalToggle()">${externalFolder?'Stop automatic copies':'Choose automatic backup folder'}</button><br><small id=externalStatus>${esc(externalMessage||'Optional · One dated copy updated after changes while this tab stays open.')}</small></p>`
}
async function externalToggle(){
 if(externalFolder){externalFolder=null;clearTimeout(externalTimer);externalMessage='';backups();return}
 try{
  externalId=crypto.randomUUID().slice(0,8);externalFolder=await window.showDirectoryPicker({mode:'readwrite'})
  externalMessage='Preparing backup…';backups();await writeExternal()
 }catch(e){if(e.name!=='AbortError')alert('Folder access unavailable. Use Full Data Backup.')}
}
function scheduleExternal(){
 if(!externalFolder)return
 clearTimeout(externalTimer);externalTimer=setTimeout(writeExternal,30000)
}
async function writeExternal(){
 const folder=externalFolder
 if(!folder||!stored||recoveryMode)return
 if(externalBusy||writing)return scheduleExternal()
 externalBusy=true
 try{
  const stamp=revision,blob=await makeBackup()
  if(stamp!==revision||writing||!stored||folder!==externalFolder)return scheduleExternal()
  const name='Aspire-'+key+'-'+externalId+'-'+date()+(blob.type==='application/gzip'?'.json.gz':'.json')
  const handle=await folder.getFileHandle(name,{create:true})
  const writer=await handle.createWritable()
  await writer.write(blob);await writer.close()
  externalMessage='Last folder copy · '+new Date().toLocaleString()
 }catch{externalMessage='Folder backup failed. Download a full backup.'}
 finally{
  externalBusy=false
  if($('#externalStatus'))$('#externalStatus').textContent=externalMessage
 }
}
async function digest(s){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))
 return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
}
async function makeBackup(){
 if(!await completeNotes())throw Error()
 const s=JSON.stringify(data)
 const hash=await digest(s)
 const raw=new Blob(['{"aspire":2,"sha256":"',hash,'","data":',s,'}'],{type:'application/json'})
 if(!window.CompressionStream||!window.DecompressionStream)return raw
 const zip=await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
 return zip.byteLength<raw.size?new Blob([zip],{type:'application/gzip'}):raw
}
async function exportRecords(){
 try{
 const file=await makeBackup(),a=document.createElement('a')
 a.href=URL.createObjectURL(file)
 a.download='Aspire-'+date()+(file.type==='application/gzip'?'.json.gz':'.json')
 a.click()
 try{localStorage.setItem(key+'-backup',date())}catch{}
 $('#reminder')?.remove()
 setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }catch{alert('Backup failed. Keep Aspire open and try Download offline copy.')}
}
async function parseBackup(file){
 const sig=new Uint8Array(await file.slice(0,2).arrayBuffer())
 const s=sig[0]===31&&sig[1]===139?await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text():await file.text()
 let obj=JSON.parse(s)
 if(obj.aspire===2){
  if(obj.sha256!==await digest(JSON.stringify(obj.data)))throw Error('Checksum failed')
  obj.aspire=1
 }
 return normalise(validateBackup(obj))
}
async function restoreRecords(file){
 if(!file)return
 try{preview(await parseBackup(file))}catch{alert('Invalid or damaged Aspire backup. Your records are unchanged.')}
}
function legacyUI(){
 return (hasLegacy?'<button class=link onclick="legacy()">Review pre-upgrade planner</button>':'')+legacyHistory.map(h=>`<div class=row><small>${new Date(h.at).toLocaleString()}</small><button class=link onclick="legacy(${h.id})">Review older save</button></div>`).join('')
}
async function legacy(id){
 try{
  const raw=await read(id==null?key:key+'-copy-'+id)
  const x=normalise(JSON.parse(await unpack(raw??saved)))
  preview(validateBackup({aspire:1,data:x}))
 }catch{alert('This older copy could not be validated. Try another recovery point.')}
}
async function snapshotAt(id){
 const pos=historyInfo.findIndex(e=>e.id===id)
 const target=historyInfo[pos].state,undo=[]
 for(const h of historyInfo.slice(0,pos+1)){
  if(h.state.g!==target.g||h.protected)continue
  const patch=await read(undoKey(h.id))
  if(!patch)throw Error('Missing recovery data')
  undo.push(patch)
 }
 return (await loadGeneration(target,undo)).x
}
async function recover(id){
 try{preview(await snapshotAt(id))}
 catch{alert('This recovery point did not pass verification. Try an earlier copy or an external backup.')}
}
const labels={tasks:'Targets and revisions',routines:'Daily tasks',mocks:'Mock tests',sessions:'Study sessions',notes:'Notes',scores:'Results',bin:'Recycle Bin'}
function mergePlan(incoming){
 const x={...data},report={added:0,duplicates:0,conflicts:0}
 const blocked=new Set(),trashed=new Set()
 for(const e of data.bin)if(e.type==='tasks')for(const v of e.items)trashed.add(v.id)
 for(const k of kinds){
  const rows=x[k]=data[k].slice(),exact=new Map(),used=new Set()
  const identity=v=>k==='tasks'||k==='routines'?v.id:k==='mocks'?v.date+v.time:k==='bin'?v.at+'-'+v.type:null
  const times=new Map()
  function track(v){
   used.add(identity(v))
   if(k==='sessions'){
    if(!times.has(v.date))times.set(v.date,[])
    times.get(v.date).push(v)
   }
  }
  for(const v of rows){
   const s=JSON.stringify(v);exact.set(s,(exact.get(s)||0)+1);track(v)
  }
  if(k==='tasks'){
   const ids=new Map(rows.map(r=>[r.id,r]))
   for(const t of incoming.tasks)if(!t.rev&&ids.has(t.id)&&JSON.stringify(ids.get(t.id))!==JSON.stringify(t))blocked.add(t.id)
  }
  for(const v of incoming[k]){
   const s=JSON.stringify(v)
   if(exact.get(s)>0){exact.set(s,exact.get(s)-1);report.duplicates++;continue}
   const id=identity(v)
   if(id!=null&&used.has(id)||k==='sessions'&&times.get(v.date)?.some(t=>v.start<t.end&&v.end>t.start)||
     k==='tasks'&&(blocked.has(v.parent)||trashed.has(v.id)||trashed.has(v.parent))){
    report.conflicts++;continue
   }
   track(v);rows.push(v);report.added++
  }
 }
 return {x,report}
}
async function applyRestore(x){
 if(writing||(!stored&&!temporary&&!recoveryMode))return alert('Save your changes first. If saving failed, export a backup before reloading.')
 x.spaced=true
 if(!temporary){
  d.inert=true;writing=true;d.oncancel=e=>e.preventDefault()
  try{
   await activate(x)
   stored=true;recoveryMode=false;$('header').inert=false
  }catch{return alert('Restore cancelled. Check available storage and reload if another tab made changes.')}
  finally{writing=false;d.inert=false;d.oncancel=null}
 }
 deferredNotes=false;data=x;resetIndexes();nextId=nextTaskId();d.close();render(false);statusMessage();scheduleExternal()
}
function preview(x){
 d.innerHTML=`<div class=row><h2>Recovery preview</h2><button class=link onclick="backups()">Back</button></div>
 <p>${kinds.map(k=>labels[k]+' · '+x[k].length).join('<br>')}</p>
 <p>Replace keeps a local recovery point when current storage is healthy. Merge keeps your current settings and skips conflicts.</p>
 <div class=row><button class=link id=merge>Review merge</button><button class=primary id=replace>Replace all</button></div>
 <hr><h3>Recover one item</h3><select id=kind aria-label="Record type">${kinds.map(k=>'<option value="'+k+'">'+labels[k]+'</option>').join('')}</select>
 <input id=findItem type=search placeholder="Search by date or text"><div id=candidates></div>`
 d.scrollTop=0
 if(!d.open)d.showModal()
 $('#replace').onclick=()=>{if(confirm('Replace your planner with this copy?'))applyRestore(x)}
 async function merge(source){
  if(!await completeNotes())return
  const {x:combined,report:r}=mergePlan(source)
  if(!r.added)return alert('Nothing to add. '+r.duplicates+' duplicates and '+r.conflicts+' conflicts. Current records are unchanged.')
  if(confirm('Add '+r.added+' records? '+r.duplicates+' duplicates and '+r.conflicts+' conflicts will be skipped.'))applyRestore(combined)
 }
 $('#merge').onclick=()=>merge(x)
 function show(limit=20){
  const k=$('#kind').value,q=$('#findItem').value.toLowerCase(),el=$('#candidates')
  el.replaceChildren()
  let count=0
  for(const row of x[k]){
   const label=typeof row==='string'?row:JSON.stringify(row)
   if(q&&!label.toLowerCase().includes(q))continue
   const button=document.createElement('button')
   button.className='link';el.append(button)
   if(++count>limit){button.textContent='Show more';button.onclick=()=>show(limit+20);break}
   button.textContent='Recover';button.hidden=recoveryMode
   const v=k==='bin'?row.items[0]:row
   const text=document.createElement('p');text.dir='auto';text.style.overflowWrap='anywhere'
   text.textContent=typeof v==='string'?v:[v.date||v.start,v.title||v.text||v.subject,v.time,v.end].filter(Boolean).join(' · ')
   button.before(text)
   button.onclick=()=>{
    const subset=normalise({[k]:[row]})
    if(k==='tasks'&&!row.rev)subset.tasks.push(...x.tasks.filter(t=>t.parent===row.id))
    merge(subset)
   }
  }
 }
 if(recoveryMode){$('#merge').hidden=true;$('#kind').parentElement.querySelector('h3').textContent='Browse backup contents'}
 $('#kind').onchange=$('#findItem').oninput=()=>show()
 show()
}
function validateBackup({aspire,data:x}){
 const str=v=>typeof v==='string',dt=v=>str(v)&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
 const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)
 const item=t=>Number.isSafeInteger(t.id)&&str(t.title)
 if(aspire!==1||!obj(x)||!['tasks','scores','routines','mocks'].every(k=>Array.isArray(x[k]))||
 new Set(x.tasks.map(t=>t.id)).size!==x.tasks.length||
 new Set(x.routines.map(h=>h.id)).size!==x.routines.length||
 !x.tasks.every(t=>item(t)&&(t.parent==null||Number.isSafeInteger(t.parent)&&t.parent!==t.id)&&dt(t.date)&&subjects.includes(t.subject)&&Number.isInteger(t.min)&&t.min>0&&(t.round==null||gaps[t.round-1]&&Number.isInteger(t.round)))||
 !x.routines.every(h=>item(h)&&dt(h.start)&&obj(h.checks)&&(!h.removed||obj(h.removed)))||
 !x.mocks.every(m=>str(m.title)&&dt(m.date)&&str(m.time)&&/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(m.time)&&str(m.syllabus))||
 (x.sessions!==undefined&&(!Array.isArray(x.sessions)||!x.sessions.every(s=>str(s.subject)&&dt(s.date)&&[s.start,s.end].every(t=>str(t)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t))&&s.end>s.start)))||
 (x.notes!==undefined&&(!Array.isArray(x.notes)||!x.notes.every(n=>obj(n)&&str(n.text)&&dt(n.date))))||
 (x.bin!==undefined&&(!Array.isArray(x.bin)||!x.bin.every(validBinEntry)))||
 !x.scores.every(str))throw Error()
 const roots=new Map(x.tasks.map(t=>[t.id,t]))
 for(const t of x.tasks)if(t.parent!=null&&(!t.rev||roots.get(t.parent)?.rev))throw Error('Invalid revision link')
 return x
}
async function checkOffline(label){
 try{
   if(!navigator.serviceWorker)throw Error()
   await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,5000))])
   const cache=await caches.open('aspire-shell-21')
   const entries=await Promise.all(['./','./app.js','./install.js','./offline.html','./hills.svg'].map(path=>cache.match(path)))
   if(!entries.every(entry=>entry?.ok))throw Error()
   label.textContent='✓ Ready offline in this browser'
 }catch{label.textContent='Offline access unconfirmed. Reopen online or download the planner below.'}
}

function recycle(type,items,index=0){
 ;spliceRows('bin',0,0,{type,items,index,at:Date.now()})
}
const binNames={tasks:'Target',notes:'Note',sessions:'Study session',mocks:'Mock test',routines:'Daily must-do'}
function binLabel({type,items:[x]}){
 return type==='tasks'&&x.rev?'Revision':binNames[type]
}
async function openBin(message='',limit=25){
 if(deferredNotes&&data.bin.some(e=>e.type==='notes')&&!await completeNotes())return
 if(timer)return alert('Finish the test before opening the Recycle Bin.')
 const list=data.bin||[]
 d.innerHTML=`<div class=row><h2>🗑️ Recycle Bin</h2><button onclick="d.close()">Close</button></div>
 <p role=status>${esc(message)}</p>
 <p>${list.length?'Items stay here until you restore or remove them.':'Your Recycle Bin is empty.'}</p>
 ${list.length?'<button class=link onclick="restoreMany()">Restore selected</button>':''}
 ${list.slice(0,limit).map((entry,i)=>{
 const {type,items,at}=entry,x=items[0]
 const title=x.text||x.title||x.subject||'Mock test'
 const extra=type==='sessions'?x.start+' – '+x.end:type==='mocks'?x.time:items.length>1?(items.length-1)+' linked revisions':''
 return `<article style="overflow-wrap:anywhere"><input type=checkbox aria-label="Select item ${i+1}" value="${i}"> <strong>${binLabel(entry)} · ${esc(x.date||x.start)}</strong>
 <p dir=auto>${esc(title.slice(0,180))}${title.length>180?'…':''}</p>
 <small>${esc(extra)}${extra?' · ':''}Deleted ${new Date(at).toLocaleString('en-IN')}</small>
 <div class=row><button class=link onclick="restoreItem(${i})">Restore</button><button class=remove onclick="discardItem(${i})">Remove from bin</button></div></article>`
 }).join('')}
 ${list.length>limit?'<button class=link onclick="openBin(&quot;&quot;,'+(limit+25)+')">Show more</button>':''}
 <button class=link onclick="backups()">Backups</button>`
 if(!d.open)d.showModal()
 d.scrollTop=0
}
function restoreItem(i,multi=false){
 const entry=data.bin[i],{type,items,index}=entry,x=items[0]
 const conflict=()=>multi?false:openBin('A matching or overlapping entry already exists. Resolve it first. This item is still in the bin.')
 if(type==='tasks'&&items.some(t=>data.tasks.some(y=>t.id===y.id||t.date===y.date&&!!t.rev===!!y.rev&&t.subject===y.subject&&same(t.title,y.title))))return conflict()
 if(type==='notes'&&data.notes.some(y=>x.date===y.date&&x.text.trim()===y.text.trim()))return conflict()
 if(type==='sessions'&&data.sessions.some(y=>x.date===y.date&&x.start<y.end&&x.end>y.start))return conflict()
 if(type==='mocks'&&data.mocks.some(y=>x.date===y.date&&x.time===y.time&&same(x.title,y.title)&&same(x.syllabus,y.syllabus)))return conflict()
 if(type==='routines'){
  if(routinesOn(x.start).some(y=>same(x.title,y.title)))return conflict()
  x.id=data.routines.reduce((n,h)=>Math.max(n,h.id+1),0)
 }
 spliceRows(type,index,0,...items)
 spliceRows('bin',i,1)
 if(multi)return true
 render()
 openBin(binLabel(entry)+' restored to '+(x.date||x.start)+'.')
}
function discardItem(i){
 d.innerHTML='<h2>Remove from Recycle Bin?</h2><p>This item cannot be restored from the bin afterwards. Older backups may still contain it.</p><div class=row><button autofocus onclick="openBin()">Cancel</button><button class="primary danger">Remove</button></div>'
 d.querySelector('.danger').onclick=()=>{spliceRows('bin',i,1);render();openBin('Item removed.')}
}
function validBinEntry(e){
 if(!e||!Object.hasOwn(binNames,e.type)||!Array.isArray(e.items)||!e.items.length||!Number.isSafeInteger(e.at)||!Number.isSafeInteger(e.index)||e.index<0)return false
 if(e.type==='tasks'?e.items.length>6:e.items.length!==1)return false
 validateBackup({aspire:1,data:{tasks:[],scores:[],routines:[],mocks:[],[e.type]:e.items}})
 return e.type!=='routines'||e.items[0].single===true
}
function nextTaskId(){
 let id=data.tasks.reduce((n,t)=>Math.max(n,t.id+1),Date.now())
 for(const e of data.bin||[])if(e.type==='tasks')for(const t of e.items)id=Math.max(id,t.id+1)
 return id
}

function restoreMany(){
 const selected=[...d.querySelectorAll('input:checked')].map(el=>+el.value).reverse()
 let n=0
 for(const i of selected)if(restoreItem(i,true))n++
 if(n)render()
 openBin(n+' restored. '+(selected.length-n)+' conflicts left in the bin.')
}
loadPlanner().then(checkSpace)
