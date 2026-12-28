const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')

// Run Aspire's real functions with the startup call disabled. No external packages,
// personal browser storage, network calls or copies of the scheduling logic.
function planner() {
  const element = { innerHTML: '', textContent: '', style: {}, setAttribute() {}, before() {}, remove() {} }
  const context = vm.createContext({
    document: {
      body: {}, addEventListener() {}, querySelectorAll: () => [],
      querySelector: s => ['main','dialog','nav','.notice','#snapshot'].includes(s) ? element : null,
      createElement: () => ({...element})
    },
    window: { addEventListener() {} }, localStorage: {getItem: () => null, setItem() {}},
    indexedDB: {open() { throw Error('Browser storage unavailable') }},
    navigator: {}, console: {warn() {}}, setInterval() {}, setTimeout, clearTimeout,
    crypto: globalThis.crypto || require('node:crypto').webcrypto,
    TextEncoder, Blob, Response, CompressionStream, DecompressionStream
  })
  const code = source('app.js').trimEnd()
  const startup = 'loadPlanner().then(checkSpace)'
  assert.ok(code.endsWith(startup))
  vm.runInContext(code.slice(0,-startup.length), context)
  return expr => vm.runInContext(expr, context)
}

test('a target produces five linked revision dates, even across a month boundary', () => {
  const run = planner()
  run("data=normalise({}); nextId=2; temporary=true; const t={id:1,title:'Directive Principles',subject:'Polity',date:'2027-04-02',min:40}; appendRow('tasks',t); schedule(t)")
  assert.equal(run('data.tasks.slice(1).map(t=>t.date).join()'), '2027-04-03,2027-04-05,2027-04-08,2027-04-16,2027-05-01')
  assert.equal(run('data.tasks.slice(1).every((t,i)=>t.rev && t.parent===1 && t.round===i+1)'), true)
  run('schedule(data.tasks[1])')
  assert.equal(run('data.tasks.length'),6)
})

test('revision dates handle leap days and new years', () => {
  const run = planner()
  assert.equal(run("reviewDate('2028-02-28',1)"),'2028-02-29')
  assert.equal(run("reviewDate('2026-12-31',2)"),'2027-01-03')
})

test('a blank offline file can recycle and restore an item when IndexedDB is unavailable', async () => {
  const run = planner()
  await run('loadPlanner()')
  assert.equal(run('temporary && !stored'),true)
  run("appendRow('notes',{date:today,text:'Example'}); recycle('notes',spliceRows('notes',0,1),0)")
  assert.equal(run('data.bin.length'),1)
  assert.equal(run('restoreItem(0,true)'),true)
  assert.equal(run('data.notes[0].text'),'Example')
  assert.equal(run('data.bin.length'),0)
})

test('study time is measured using start and end times', () => {
  assert.equal(planner()("sessionMinutes({start:'08:45',end:'10:10'})"), 85)
})

test('backup round trip preserves notes and linked revisions', async () => {
  const run = planner()
  run("data=normalise({notes:[{date:today,text:'Example note'}]}); nextId=11; temporary=true; const t={id:10,title:'Parliament',subject:'Polity',date:today,min:30}; appendRow('tasks',t); schedule(t)")
  const output = await run('makeBackup().then(parseBackup)')
  assert.equal(output.notes[0].text,'Example note')
  assert.equal(output.tasks.length,6)
  assert.equal(output.tasks[5].parent,10)
  await assert.rejects(run(`parseBackup(new Blob(['{"aspire":2,"sha256":"invalid","data":{}}']))`), /Checksum failed/)
})

test('merging skips identical and overlapping study sessions', () => {
  const run = planner()
  run("data=normalise({sessions:[{date:today,start:'08:00',end:'09:00',subject:'Polity'}]}); const incoming=normalise({sessions:[...data.sessions,{date:today,start:'08:30',end:'09:45',subject:'Economy'},{date:today,start:'09:00',end:'09:45',subject:'History'}]}); const result=mergePlan(incoming)")
  assert.equal(run('result.report.duplicates'),1)
  assert.equal(run('result.report.conflicts'),1)
  assert.equal(run('result.x.sessions.length'),2)
  assert.equal(run('data.sessions.length'),1)
})

test('the standalone file embeds current code and ships without personal records', () => {
  const html = source('offline.html')
  assert.ok(html.includes('<template id="snapshot"></template>'))
  assert.ok(html.includes(source('app.js')))
  assert.doesNotMatch(html, /<script[^>]+src=|<script type="application\/json" id="seed" data-key="\d+"/)
})

test('an empty due list does not imply there are no scheduled reviews', () => {
  const run = planner()
  assert.match(run("rows([],true,'revDue')"),/up to date/)
  assert.match(run("rows([],true,'upcoming')"),/No upcoming/)
  assert.match(run("rows([],true,'completed')"),/No revisions completed/)
})

test('shared links with query parameters use only the scoped app cache', async () => {
  const origin = 'https://example.org'
  const scope = origin + '/planner/'
  const self = {registration:{scope}}
  const seen = []
  const caches = {open: async key => ({match: async path => {
    seen.push([key,path])
    return {ok:true}
  }})}
  vm.runInNewContext(source('sw.js'),{self,caches,URL,location:{origin}})
  function open(url,method='GET') {
    let response
    self.onfetch({request:{url,method},respondWith:p=>response=p})
    return response
  }
  assert.ok((await open(scope+'?ref=sample')).ok)
  assert.ok((await open(scope+'index.html?ref=sample')).ok)
  assert.equal(open(scope+'private-file.json'),undefined)
  assert.equal(open(origin+'/another/'),undefined)
  assert.equal(open('https://example.net/planner/'),undefined)
  assert.equal(open(scope,'POST'),undefined)
  assert.deepEqual(seen.map(s=>s[1]),['./','./'])
  assert.ok(source('app.js').includes(seen[0][0]))
})

test('first use offers a preview without adding sample records', () => {
  const run = planner()
  run('data=normalise({})')
  assert.match(run('hero([],0)'),/See example/)
  assert.equal(run('data.tasks.length'),0)
  assert.doesNotMatch(run('hero([],1)'),/Add first target/)
})
