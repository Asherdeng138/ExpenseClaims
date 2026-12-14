// Confirmed totals, active work and calendar budgets must remain separate.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
 try{
  for(const mobile of [true,false]){
   const page=await browser.newPage({viewport:mobile?{width:320,height:740}:{width:1050,height:720},reducedMotion:'reduce'});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(12000);
   await page.clock.setFixedTime(new Date('2026-12-09T12:00:00'));
   await page.addInitScript(mobile=>{
    const date='2026-12-09';
    const receipt={date,currency:'GBP',confirmed:true,merchant:'Cafe',filename:'bill.jpg',documents:[{name:'bill.jpg',mime:'image/jpeg',pages:1}],location:'',note:'',status:'confirmed'};
    const state={days:{[date]:'business'},receipts:[{...receipt,id:'a',category:'出差餐补',amountMinor:3750},{...receipt,id:'b',merchant:'Rail',category:'市内交通（地铁）',amountMinor:15860}]};
    const draft={...receipt,id:'',merchant:'Pending sample',category:'出差餐补',confirmed:false,amount:'12.30',amountMinor:1230,status:'pending',batchPending:[{name:'second.jpg'}],batchTotal:2,batchIndex:1};
    if(mobile){
     state.draft=draft;localStorage.setItem('baozhang-demo',JSON.stringify(state));
    }else{
     state.receipts.push({...draft,id:'c'},{...draft,id:'d'});
     window.Desktop={monoIcon:true,list:async()=>structuredClone(state)};
    }
   },mobile);
   await page.goto(pathToFileURL(path.resolve(__dirname,mobile?'../app/src/main/assets/index.html':'../desktop/ui/index.html')).href);
   await page.waitForSelector('.pending-total');
   if(mobile){page.once('dialog',dialog=>dialog.accept());await page.click('#closeModal');}
   assert.equal(await page.locator('.pending-total').textContent(),'2');
   assert.match(await page.locator(mobile?'.hero h1':'.stat-number').innerText(),/£196\.10/);
   assert.equal(await page.locator('main .calendar-grid,main .calendar-budgets,main .trip-budget').count(),0);
   assert.match(await page.locator('.brand').innerText(),/iClaim/);
   assert.match(await page.locator('#brandIcon').getAttribute('src'),mobile?/blue/:/mono/);
   const home=await page.locator('main').innerText();
   assert.ok(home.indexOf('待确认')<home.indexOf('Pending sample')&&home.indexOf('Pending sample')<home.indexOf('最近已确认'));
   assert.equal(await page.locator(mobile?'#resumeDraft':'.home-tile').count(),mobile?1:2);
   for(const tab of ['home','calendar']){
    await page.click('button[data-tab='+tab+']');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   assert.equal(await page.locator('.home-block').count(),0);
   assert.equal(await page.locator('.calendar-budgets progress').count(),2);
   assert.equal(await page.locator('.calendar-budgets .under .budget-reminder').textContent(),'剩余 £12.50');
   assert.equal(await page.locator('.calendar-budgets .over .budget-reminder').textContent(),'超出 £8.60');
   assert.deepEqual(await page.locator('.calendar-budgets progress').evaluateAll(els=>els.map(el=>el.position)),[.75,1]);
   await page.click('#prevMonth');
   assert.equal(await page.locator('.calendar-budgets').count(),0);
   await page.click('#todayMonth');
   assert.equal(await page.locator('.calendar-budgets progress').count(),2);
   await page.click('button[data-tab=home]');
   assert.equal(await page.locator('.calendar-grid').count(),0);
   if(mobile){
    await page.click('#resumeDraft');
    assert.equal(await page.inputValue('#editMerchant'),'Pending sample');
    await page.fill('#editMerchant','Updated merchant');
    page.once('dialog',dialog=>dialog.accept());await page.click('#closeModal');
    assert.match(await page.innerText('#resumeDraft'),/Updated merchant/);
   }else{
    await page.click('#viewPending');
    assert.equal(await page.locator('.list-row').count(),2);
   }
   assert.deepEqual(errors,[]);
   console.log(mobile?'Android':'Windows','iClaim home and calendar PASS');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
