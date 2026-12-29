// Real Electron, bridge and OCR: a PDF with a different receipt on each page is split, read and confirmed one by one.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {_electron:electron}=require('playwright'),{PDFDocument,StandardFonts}=require('pdf-lib');
(async()=>{
 const root=path.resolve(__dirname,'..'),report=path.join(root,'verification'),temp=await fs.mkdtemp(path.join(os.tmpdir(),'baozhang-split-')),file=path.join(temp,'four.pdf');
 await fs.mkdir(report,{recursive:true});
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
 for(const [shop,date,total] of [['TESCO','10 Oct 2026','8.20'],['ASDA','11 Oct 2026','12.50'],['ASDA','continued items','' ],['Costco','12 Oct 2026','30.00']]){
  const page=pdf.addPage([420,595]);[shop,'Store receipt, thank you for shopping',date,total&&'TOTAL £'+total].filter(Boolean).forEach((line,i)=>page.drawText(line,{x:40,y:520-i*50,size:20,font}));
 }
 await fs.writeFile(file,await pdf.save());
 let app;const errors=[];
 try{
  const data=path.join(temp,'data'),docs=path.join(data,'data','documents');
  let page;
  async function launch(files){
   if(app)await app.close();
   app=await electron.launch({...(process.env.BAOZHANG_PACKAGED==='1'?{executablePath:path.join(root,'release/win-unpacked/iClaim.exe'),args:[]}:{args:[root]}),env:{...process.env,BAOZHANG_TEST_MODE:'1',BAOZHANG_TEST_DATA:data,BAOZHANG_TEST_OUTPUT:temp,BAOZHANG_TEST_FILES:JSON.stringify(files)}});
   page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));await page.waitForSelector('body[data-ready=true]');
  }
  const list=()=>page.evaluate(async()=>(await Desktop.list()).receipts);
  async function choose(){
   await page.locator('#addBtn').click();await page.locator('[data-importcat="2"]').click();await page.locator('#chooseFiles').click();
   await page.locator('#splitDialog[open]').waitFor();
  }
  const skips=[];
  for(const title of ['skip','close','escape']){
   pdf.setTitle(title);
   const f=path.join(temp,title+'.pdf');await fs.writeFile(f,await pdf.save());skips.push(f);
  }
  await launch(skips);await choose();
  for(const [i,action] of ['#splitDiscard','#closeSplit','Escape'].entries()){
   await page.waitForFunction(name=>document.querySelector('#splitName').textContent.startsWith(name),path.basename(skips[i]));
   assert.equal(await page.isVisible('#splitDiscard'),true);
   assert.equal(await page.locator('[data-join]:checked').count(),0);
   await page.locator('[data-join="2"]').check();
   if(action==='Escape')await page.keyboard.press('Escape');else await page.click(action);
  }
  await page.waitForFunction(()=>!document.querySelector('#splitDialog').open&&!document.querySelector('.list-row'));
  assert.deepEqual(await list(),[]);assert.deepEqual(await fs.readdir(docs),[]);
  for(const f of skips)assert.ok((await fs.stat(f)).size>0);
  await launch([skips[0],file]);assert.deepEqual(await list(),[]);
  console.log('Skip button, close and Escape: 0 records after restart, 0 copied originals, source files intact.');
  await choose();await page.click('#splitDiscard');
  await page.waitForFunction(()=>document.querySelector('#splitName').textContent.startsWith('four.pdf'));
  assert.match(await page.locator('#splitTitle').innerText(),/4 页/);assert.match(await page.locator('#splitApply').innerText(),/拆成 4 张/);
  await page.waitForFunction(()=>document.querySelectorAll('.split-thumb canvas').length===4);
  // Keeping the PDF whole changes nothing, and the editor offers the split again.
  await page.locator('#splitWhole').click();assert.equal(await page.locator('.list-row').count(),1);
  const [kept]=await list();assert.equal(kept.filename,'four.pdf');
  const reopen=async()=>{await page.click('#splitReceipt');await page.locator('#splitDialog[open]').waitFor();assert.equal(await page.isVisible('#splitDiscard'),false);};
  await reopen();await page.click('#closeSplit');await reopen();await page.keyboard.press('Escape');
  assert.deepEqual(await list(),[kept]);
  // Re-importing a duplicate must not turn an existing receipt into a skippable one.
  await launch([file,skips[1]]);await choose();
  assert.match(await page.innerText('#splitName'),/^close\.pdf/);
  await page.click('#closeSplit');await page.waitForFunction(()=>document.querySelectorAll('.list-row').length===1);
  assert.deepEqual(await list(),[kept]);assert.deepEqual(await fs.readdir(docs),[kept.blob]);
  await page.click('.list-row .meta');await reopen();
  console.log('Keep whole, cancel re-split and skip next to duplicate: existing receipt unchanged.');

  await page.locator('[data-join="3"]').check();assert.match(await page.locator('#splitApply').innerText(),/拆成 3 张/);
  await launch([]);await page.click('nav [data-tab="inbox"]');await page.click('.list-row .meta');await reopen();
  assert.equal(await page.isChecked('[data-join="3"]'),true);
  assert.match(await page.innerText('#splitApply'),/拆成 3 张/);
  console.log('Page 3 joined to page 2 after Electron restart.');
  await page.locator('[data-page="2"] .split-thumb').click();assert.equal(await page.locator('.split-page.zoomed').count(),1);await page.locator('[data-page="2"] .split-thumb').click();
  await page.waitForFunction(()=>document.querySelectorAll('.split-thumb canvas').length===4);await page.screenshot({path:path.join(report,'desktop-split.png')});
  await page.locator('#splitApply').click();
  await page.waitForFunction(async()=>{const {receipts}=await Desktop.list();return receipts.length===3&&receipts.every(r=>r.status==='review');},{},{timeout:120000,polling:500});
  await page.waitForFunction(()=>document.querySelector('#activity').classList.contains('hidden'));
  const {receipts}=await page.evaluate(()=>Desktop.list());
  assert.deepEqual(receipts.map(r=>[r.merchant,r.date,r.amountMinor]),[['Tesco','2026-10-10',820],['ASDA','2026-10-11',1250],['Costco','2026-10-12',3000]]);
  // Confirming one moves to the next page's receipt.
  for(const r of receipts){
   await page.waitForFunction(name=>document.querySelector('.editor-head h2')?.textContent===name,r.filename);
   assert.equal(await page.locator('#editAmount').inputValue(),(r.amountMinor/100).toFixed(2));
   await page.locator('#editConfirmed').check();await page.locator('#saveReceipt').click();
   await page.waitForFunction(async id=>(await Desktop.list()).receipts.find(x=>x.id===id).confirmed,r.id);
  }
  assert.equal(await page.locator('#splitReceipt').count(),0);assert.deepEqual(errors,[]);
  console.log('Windows PDF split PASS: keep whole, split again, joined pages, real recognition, confirm one by one.');
 }finally{if(app)await app.close();await fs.rm(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
