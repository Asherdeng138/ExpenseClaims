// Android demo storage and simulated Windows bridge. Native storage is tested separately.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
 try{
  for(const mobile of [true,false]){
   const page=await browser.newPage({viewport:mobile?{width:320,height:720}:{width:1280,height:800}});
   page.setDefaultTimeout(6000);
   const errors=[],answers=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('dialog',async dialog=>{
    if(!answers.length)errors.push('Unexpected dialog: '+dialog.message());
    if(answers.shift())await dialog.accept();else await dialog.dismiss();
   });
   await page.addInitScript(mobile=>{
    const state={days:{},receipts:['a','b','c','live'].map(id=>({
     id,merchant:'Cafe '+id,date:'2026-10-12',category:'出差餐补',location:'York',currency:'GBP',amountMinor:1200,confirmed:true,
     filename:'receipt.jpg',documents:[{name:'receipt.jpg',mime:'image/jpeg',pages:1}],archivedAt:id==='live'?0:Date.now()
    }))};
    if(mobile){localStorage.setItem('baozhang-demo',JSON.stringify(state));return;}
    window.testData=state;
    window.Desktop={
     list:async()=>structuredClone(state),
     trash:async ids=>{state.receipts.forEach(r=>{if(ids.includes(r.id))r.deletedAt=Date.now();});return structuredClone(state);},
     recover:async ids=>{state.receipts.forEach(r=>{if(ids.includes(r.id))delete r.deletedAt;});return structuredClone(state);},
     purgeTrash:async ids=>{state.receipts=state.receipts.filter(r=>!ids.includes(r.id));return structuredClone(state);}
    };
   },mobile);
   await page.goto(pathToFileURL(path.resolve(__dirname,mobile?'../app/src/main/assets/index.html':'../desktop/ui/index.html')).href);
   if(!mobile)await page.waitForSelector('body[data-ready=true]');
   await page.click('button[data-tab=archive]');
   const group=name=>page.locator('[data-group='+name+']'),bin=group('trash'),archive=group('archive');
   const click=async(action,...decisions)=>{
    if(mobile)answers.push(...decisions);
    await page.click('[data-batch='+action+']');
    if(!mobile)for(const yes of decisions)await page.click(yes?'#confirmYes':'#confirmNo');
    await page.waitForFunction(()=>!document.querySelector('dialog[open]'));
    assert.equal(answers.length,0);
   };
   await archive.locator('[data-all]').check();
   assert.equal(await archive.locator('[data-pick]:checked').count(),3);
   await click('trash',true);
   if(mobile)await page.click('[data-pane=trash]');
   await bin.locator('[data-all]').check();
   await bin.locator('[data-pick=c]').uncheck();
   assert.equal(await bin.locator('[data-all]').evaluate(e=>e.indeterminate),true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await click('recover');
   if(mobile)await page.click('[data-pane=archive]');
   await archive.locator('[data-pick=a]').waitFor();
   assert.equal(await archive.locator('[data-pick]').count(),2);
   await archive.locator('[data-all]').check();
   await click('trash',true);
   if(mobile)await page.click('[data-pane=trash]');
   await bin.locator('[data-pick=a]').check();
   await bin.locator('[data-pick=b]').check();
   for(const choices of [[false],[true,false]]){
    await click('purgeTrash',...choices);
    assert.equal(await bin.locator('[data-pick]').count(),3);
    assert.equal(await bin.locator('[data-pick]:checked').count(),2);
   }
   await click('purgeTrash',true,true);
   await bin.locator('[data-pick=a]').waitFor({state:'detached'});
   assert.deepEqual(await page.evaluate(()=>(window.testData||JSON.parse(localStorage.getItem('baozhang-demo'))).receipts.map(r=>r.id).sort()),['c','live']);
   assert.deepEqual(errors,[]);
   console.log(mobile?'Android':'Windows','archive batch PASS');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
