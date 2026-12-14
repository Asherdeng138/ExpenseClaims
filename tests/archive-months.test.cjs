'use strict';
// Android asset UI with a month-spanning demo ledger, independent of today's date.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
  try{
    const page=await browser.newPage({viewport:{width:360,height:800}});
    page.setDefaultTimeout(6500);
    const errors=[],answers=[],messages=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',async d=>{
      if(!answers.length)errors.push('Unexpected dialog: '+d.message());
      messages.push(d.message());
      if(answers.shift())await d.accept();else await d.dismiss();
    });
    await page.addInitScript(()=>{
      if(localStorage.getItem('baozhang-demo'))return;
      const receipts=[
        ['a','2026-12-12','出差餐补'],['b','2026-12-01','市内交通（地铁）'],
        ['c','2026-11-08','出差餐补'],['d','2025-12-02','办公用品'],['live','2026-12-22','出差餐补']
      ].map(([id,date,category])=>({
        id,date,category,merchant:'Cafe '+id,location:'York',currency:'GBP',amountMinor:1200,confirmed:true,
        filename:'receipt.jpg',documents:[{name:'receipt.jpg',mime:'image/jpeg',pages:1}],archivedAt:id==='live'?0:Date.now()
      }));
      localStorage.setItem('baozhang-demo',JSON.stringify({days:{},receipts}));
    });
    await page.goto(pathToFileURL(path.resolve(__dirname,'../app/src/main/assets/index.html')).href);
    const tap=s=>page.locator(s).click();
    const picked=()=>page.locator('[data-pick]:checked').evaluateAll(els=>els.map(el=>el.dataset.pick));
    const ids=()=>page.locator('[data-pick]').evaluateAll(els=>els.map(el=>el.dataset.pick));
    const month=m=>'[data-pick-month="'+m+'"]';
    const changeMonth=m=>page.selectOption('#archiveMonth',m);
    const monthBox=month('2026-12');
    const noOverflow=async()=>{
      for(const width of [320,412,360]){
        await page.setViewportSize({width,height:800});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      }
    };
    assert.deepEqual(await page.locator('#bottomNav button').evaluateAll(els=>els.map(b=>b.dataset.tab||b.id)),['home','calendar','addReceipt','export','archive']);
    assert.equal(await page.locator('#archiveShortcut').count(),0);
    await tap('[data-tab=archive]');
    assert.deepEqual(await ids(),['a','b','c','d']);
    await tap(monthBox);
    assert.deepEqual(await picked(),['a','b']);
    await noOverflow();
    if(process.env.FILING_CAPTURE){
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:path.join(process.env.FILING_CAPTURE,'mobile-archive.jpg'),quality:88});
    }
    await tap('[data-pick=b]');
    assert.ok(await page.locator(monthBox).evaluate(el=>el.indeterminate));
    await tap(month('2025-12'));
    assert.deepEqual(await picked(),['a','d']);
    await page.selectOption('#archiveCategory','出差餐补');
    assert.deepEqual(await picked(),[]);
    assert.deepEqual(await ids(),['a','c']);
    await tap('[data-all]');
    await changeMonth('2026-12');
    assert.deepEqual(await picked(),[]);
    assert.deepEqual(await ids(),['a']);
    await tap('#resetFiling');
    await tap(monthBox);
    answers.push(false);
    await tap('[data-batch=trash]');
    assert.match(messages.at(-1),/2026.*12/);
    assert.deepEqual(await ids(),['a','b','c','d']);
    await tap(month('2026-11'));
    answers.push(true);
    await tap('[data-batch=trash]');
    await page.waitForSelector('[data-pick=a]',{state:'detached'});
    assert.deepEqual(await ids(),['d']);
    await page.reload();
    await tap('[data-tab=archive]');
    await tap('[data-pane=trash]');
    assert.deepEqual(await ids(),['a','b','c']);
    await changeMonth('2026-12');
    await tap('[data-all]');
    assert.deepEqual(await picked(),['a','b']);
    await noOverflow();
    if(process.env.FILING_CAPTURE)await page.screenshot({path:path.join(process.env.FILING_CAPTURE,'mobile-trash.jpg'),quality:88});
    answers.push(true,false);
    await tap('[data-batch=purgeTrash]');
    assert.deepEqual(await ids(),['a','b']);
    assert.match(messages.at(-1),/最后确认/);
    answers.push(true,true);
    await tap('[data-batch=purgeTrash]');
    await page.waitForSelector('[data-pick=a]',{state:'detached'});
    assert.deepEqual(await ids(),[]);
    await tap('#resetFiling');
    assert.deepEqual(await ids(),['c']);
    await tap('[data-all]');
    await tap('[data-batch=recover]');
    await tap('[data-pane=archive]');
    assert.deepEqual(await ids(),['c','d']);
    await tap('[data-tab=home]');
    await tap('#allSaved');
    await tap('#batchManage');
    assert.deepEqual(await ids(),['live','c','d']);
    await tap(monthBox);
    await tap(month('2026-11'));
    answers.push(true);
    await tap('[data-batch=trash]');
    await page.waitForSelector('[data-pick=live]',{state:'detached'});
    assert.deepEqual(await ids(),['d']);
    await tap('#finishManage');
    await tap('[data-tab=archive]');
    await tap('[data-pane=trash]');
    assert.deepEqual(await ids(),['live','c']);
    await tap('[data-all]');
    await tap('[data-batch=recover]');
    await tap('[data-pane=archive]');
    assert.deepEqual(await ids(),['c','d']);
    await tap('[data-tab=home]');
    await tap('#allSaved');
    await page.fill('#receiptSearch','Cafe live');
    await tap('#batchManage');
    assert.deepEqual(await ids(),['live']);
    await noOverflow();
    await page.evaluate(()=>localStorage.setItem('baozhang-settings','{"language":"en","currency":"GBP"}'));
    await page.reload();
    await tap('[data-tab=archive]');
    await noOverflow();
    assert.match(await page.locator('[data-pane=trash]').innerText(),/Recycle Bin/);
    assert.deepEqual(await ids(),['c','d']);
    // Native operations accept up to 1,000 ids. A split month must never
    // implicitly include receipts on another page.
    await page.evaluate(()=>{
      const state=JSON.parse(localStorage.getItem('baozhang-demo'));
      const sample=state.receipts.find(r=>r.id==='c');
      state.receipts=Array.from({length:1001},(_,i)=>({...sample,id:'id-'+String(i).padStart(4,'0')}));
      localStorage.setItem('baozhang-demo',JSON.stringify(state));
    });
    await page.reload();
    await tap('[data-tab=archive]');
    assert.equal(await page.locator('[data-pick]').count(),1000);
    assert.match(await page.locator('.month-pick').innerText(),/This page/);
    await tap(month('2026-11'));
    assert.equal((await picked()).length,1000);
    await tap('[data-step="1"]');
    assert.deepEqual(await picked(),[]);
    assert.deepEqual(await ids(),['id-1000']);
    await tap('[data-all]');
    answers.push(true);
    await tap('[data-batch=trash]');
    await page.waitForSelector('[data-pick="id-1000"]',{state:'detached'});
    assert.equal(await page.locator('[data-pick]').count(),1000);
    assert.deepEqual(await picked(),[]);
    await tap('[data-pane=trash]');
    assert.deepEqual(await ids(),['id-1000']);
    assert.deepEqual(errors,[]);
    assert.deepEqual(answers,[]);
    console.log('PASS Android: month, year, category, search, selection, purge, restore, persistence, navigation and layout');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
