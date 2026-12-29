// Browser regression of the shipped Android UI: a multi-page PDF is split, then checked receipt by receipt.
// The native bridge is simulated with the same queue rules as MainActivity.splitPending/advanceBatch.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const assets=path.resolve(__dirname,'../app/src/main/assets'),report=path.resolve(__dirname,'../verification'),requested=[];fs.mkdirSync(report,{recursive:true});
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),name=decodeURIComponent(url.pathname);
  if(name.startsWith('/preview/')){requested.push(name.slice(9)+url.search);const n=Number(url.searchParams.get('page')||0)+1;res.setHeader('Content-Type','image/svg+xml');res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="${200+n}" height="400"><rect width="100%" height="100%" fill="white"/><text x="20" y="60" font-size="24">Page ${n}</text></svg>`);return;}
  const file=path.join(assets,name==='/'?'index.html':name);if(!file.startsWith(assets+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':'text/html');res.end(fs.readFileSync(file));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
  const page=await browser.newPage({viewport:{width:360,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.addInitScript(()=>{
   const pdf=name=>({name,mime:'application/pdf',pages:4,sha256:name});
   const waiting=(pending,index,total)=>({category:'出差餐补',currency:'GBP',pendingId:'wait-'+index,date:'',amount:'',merchant:'',location:'',note:'',ocr:'',documents:[],batchPending:pending,batchIndex:index,batchTotal:total,needsSplit:true});
   const state=JSON.parse(localStorage.getItem('split-state')||'null')||{receipts:[],days:{},draft:waiting([pdf('one.pdf'),pdf('two.pdf'),{name:'photo.jpg',mime:'image/jpeg',pages:1,sha256:'p'}],0,3)};window.__state=state;window.__calls=[];
   const emit=(type,data)=>{localStorage.setItem('split-state',JSON.stringify(state));window.onNative({type,data:structuredClone(data)});},data=()=>emit('data',state);
   function advance(){
    const {batchPending:queue,batchIndex:index,batchTotal:total}=state.draft;if(!queue.length){state.draft=null;data();return;}
    if(queue[0].pages>1&&!queue[0].splitDecided){state.draft=waiting(queue,index,total);data();return;}
    const doc={...queue.shift()},n=(doc.firstPage||0)+1,text='Tesco\n0'+n+'/10/2026\nTOTAL £'+n+'.20';delete doc.splitDecided;
    state.draft={category:'出差餐补',currency:'GBP',pendingId:doc.name+n,date:'',amount:'',merchant:'',location:'',note:'',ocr:text,documents:[doc],batchPending:queue,batchIndex:index+1,batchTotal:total};
    emit('scan',{draft:state.draft,text,first:true,duplicate:false,message:''});
   }
   window.Native={settings:()=>'{}',ready:()=>data(),updateDraft:json=>{if(state.draft)Object.assign(state.draft,JSON.parse(json));},setCrop:()=>window.__calls.push('setCrop'),
    splitPdf:json=>{const sizes=JSON.parse(json),d=state.draft,source=d.batchPending.shift();window.__calls.push(sizes);let first=0;const parts=sizes.map(n=>{const part={...source,splitDecided:true,...(sizes.length>1?{firstPage:first,pages:n,sha256:source.sha256+first}:{})};first+=n;return part;});d.batchPending.unshift(...parts);d.batchTotal+=sizes.length-1;advance();},
    open:(owner,i)=>emit('preview',state.draft.documents[i]),
    save:json=>{const f=JSON.parse(json);state.receipts.push({...state.draft,...f,id:'r'+state.receipts.length,amountMinor:Math.round(Number(f.amount)*100)});advance();emit('toast','发票已保存');},
    discardDraft:()=>{const d=state.draft;if(d.needsSplit){d.batchPending.shift();d.batchTotal--;}advance();},quit:()=>{}};
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.locator('#splitApply').waitFor();
  assert.match(await page.locator('#modalTitle').innerText(),/4 页/);assert.equal(await page.locator('.split-page').count(),4);assert.match(await page.locator('#splitApply').innerText(),/拆成 4 张/);
  // Closing keeps the PDF waiting; the home page brings the question back with the ticked pages.
  await page.locator('[data-join="4"]').check();assert.match(await page.locator('#splitApply').innerText(),/拆成 3 张/);
  await page.locator('#closeModal').click();assert.match(await page.locator('#resumeDraft').innerText(),/多页 PDF/);assert.equal(await page.locator('.pending-total').innerText(),'3');
  await page.locator('#resumeDraft').click();assert.equal(await page.locator('[data-join="4"]').isChecked(),true);
  await page.reload();await page.locator('#splitApply').waitFor();
  assert.equal(await page.locator('[data-join="4"]').isChecked(),true,'restore pending page groups after restart');
  assert.match(await page.locator('#splitApply').innerText(),/拆成 3 张/);
  await page.locator('[data-splitview="2"]').click();await page.waitForFunction(()=>S.viewer?.image);assert.equal(await page.locator('#viewerPage').innerText(),'2 / 4');await page.locator('#viewerClose').click();
  for(const width of [320,360,412]){await page.setViewportSize({width,height:800});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.ok((await page.locator('.split-page label').first().boundingBox()).height>=44);}
  await page.screenshot({path:path.join(report,'android-pdf-split.png')});
  // Four pages, the last two on one receipt.
  await page.locator('#splitApply').click();
  for(let n=1;n<=3;n++){
   await page.waitForFunction(n=>document.querySelector('#modalTitle').textContent.includes(n+' / 5'),n);
   assert.equal(await page.locator('#editAmount').inputValue(),n+'.20');assert.equal(await page.locator('#editDate').inputValue(),'2026-10-0'+n);
   assert.match(await page.locator('.attachments').innerText(),n<3?new RegExp('PDF 第 '+n+' 页'):/PDF 第 3–4 页/);
   assert.equal((await page.locator('#scanNotes').innerText()).includes('多页PDF'),false);
   assert.equal(await page.locator('[data-crop]').count(),0);
   assert.equal(await page.inputValue('#mealCountry'),'GB','receipt '+n+' must start with its own country');
   assert.equal(await page.inputValue('#editCurrency'),'GBP');
   if(n===3){await page.locator('.attachment-preview').click();await page.waitForFunction(()=>S.viewer?.image);await page.locator('#viewerNext').click();await page.waitForFunction(()=>S.viewer?.image?.naturalWidth===204);assert.equal(await page.locator('#viewerPage').innerText(),'2 / 2');await page.locator('#viewerClose').click();}
   if(n===2){await page.reload();await page.locator('#editAmount').waitFor();assert.match(await page.locator('#modalTitle').innerText(),/2 \/ 5/);}
   await page.locator('#editConfirmed').check();
   if(n<3){
    const country=n===1?'FR':'GR';
    await page.selectOption('#mealCountry',country);
    assert.equal(await page.inputValue('#mealCountry'),country);
    assert.equal(await page.inputValue('#editCurrency'),'GBP');
    assert.equal(await page.inputValue('#editAmount'),n+'.20');
    assert.equal(await page.isChecked('#editConfirmed'),true);
    console.log('Receipt',n,'GB ->',country);
   }else console.log('Receipt 3 GB');
   await page.locator('#saveReceipt').click();
  }
  assert.ok(requested.some(u=>u.startsWith('one.pdf?raw=1&page=1')),'the detailed scan reads the page of this receipt');
  // The second PDF is asked about separately and can be kept whole.
  await page.locator('#splitWhole').waitFor();assert.equal(await page.locator('[data-join]:checked').count(),0);assert.equal(await page.evaluate(()=>window.__state.receipts.length),3);
  await page.locator('#splitWhole').click();await page.waitForFunction(()=>document.querySelector('#modalTitle').textContent.includes('4 / 5'));assert.match(await page.locator('.attachments').innerText(),/PDF · 4 页/);
  await page.locator('#editConfirmed').check();await page.locator('#saveReceipt').click();await page.waitForFunction(()=>document.querySelector('#modalTitle').textContent.includes('5 / 5'));
  await page.locator('#editConfirmed').check();await page.locator('#saveReceipt').click();await page.waitForFunction(()=>window.__state.draft===null);
  assert.deepEqual(await page.evaluate(()=>window.__calls.filter(Array.isArray)),[[4]]);
  // Skipping a PDF continues with the rest of the batch.
  await page.evaluate(()=>{const s=window.__state;s.draft={category:'出差餐补',currency:'GBP',documents:[],batchPending:[{name:'three.pdf',mime:'application/pdf',pages:2,sha256:'3'},{name:'last.jpg',mime:'image/jpeg',pages:1,sha256:'l'}],batchIndex:0,batchTotal:2,needsSplit:true};window.onNative({type:'data',data:structuredClone(s)});});
  await page.locator('#splitDiscard').click();await page.waitForFunction(()=>document.querySelector('#modalTitle').textContent.includes('1 / 1'));
  // English layout
  await page.evaluate(()=>{const s=window.__state;S.settings.language='en';s.draft={category:'出差餐补',currency:'GBP',documents:[],batchPending:[{name:'en.pdf',mime:'application/pdf',pages:3,sha256:'e'}],batchIndex:0,batchTotal:1,needsSplit:true};applySettings();window.onNative({type:'data',data:structuredClone(s)});});
  await page.setViewportSize({width:320,height:800});assert.match(await page.locator('#splitApply').innerText(),/Split into 3 receipts/);assert.equal(/[\u4e00-\u9fff]/.test(await page.locator('.modal').innerText()),false);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);console.log('Android PDF split PASS: per page, joined pages, whole, skip, close/resume, restart, page previews, English and narrow layouts (native bridge simulated)');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
