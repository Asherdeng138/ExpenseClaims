// Merchant buttons by country on the Android UI (browser demo mode). The native preference store is not executed here.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{}),args:['--disable-gpu']});
 try{const page=await browser.newPage({viewport:{width:360,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  const report=path.resolve(__dirname,'../verification');fs.mkdirSync(report,{recursive:true});
  await page.clock.setFixedTime(new Date('2026-10-20T12:00:00'));
  const url=pathToFileURL(path.resolve(__dirname,'../app/src/main/assets/index.html')).href,home=()=>page.locator('button[data-tab=calendar]').waitFor();
  await page.goto(url);await home();
  await page.evaluate(()=>{localStorage.clear();const days={},countries={};for(const [d,c] of [['06','DE'],['07','FR'],['08','CN']]){days['2026-10-'+d]='business';countries['2026-10-'+d]=c;}
   localStorage.setItem('baozhang-demo',JSON.stringify({receipts:[],days,countries,draft:null}));});await page.reload();await home();
  const buttons=()=>page.locator('#mealMerchantChoices [data-mealmerchant]').allInnerTexts(),country=()=>page.locator('#mealCountry').inputValue();
  const date=async d=>{await page.locator('#editDate').fill(d);await page.locator('#editDate').dispatchEvent('change');};
  await page.locator('#addReceipt').click();await page.locator('[data-choose="2"]').click();await page.locator('#importNew').click();await page.waitForSelector('#editDate');
  // Pounds outside a trip: the UK list, exactly as before.
  await date('2026-10-15');assert.equal(await country(),'GB');assert.deepEqual(await buttons(),['Tesco','麦当劳',"Sainsbury's",'ASDA','Costco']);
  // The buttons follow the trip country, also between two euro countries.
  await date('2026-10-06');assert.equal(await country(),'DE');assert.deepEqual(await buttons(),['麦当劳','REWE','EDEKA','Lidl','Aldi']);
  await date('2026-10-07');assert.equal(await country(),'FR');assert.ok((await buttons()).includes('Carrefour'));
  await date('2026-10-08');assert.equal(await country(),'CN');assert.equal(await page.locator('#editCurrency').inputValue(),'CNY');assert.deepEqual(await buttons(),['麦当劳','肯德基','瑞幸咖啡','全家','罗森']);
  await page.locator('#editMerchant').fill('');await page.locator('#editConfirmed').check();await page.getByRole('button',{name:'瑞幸咖啡',exact:true}).click();
  assert.equal(await page.locator('#editMerchant').inputValue(),'瑞幸咖啡');assert.equal(await page.locator('#editConfirmed').isChecked(),false);
  // Switching by hand changes the buttons only.
  await page.locator('#editConfirmed').check();await page.locator('#mealCountry').selectOption('NL');assert.ok((await buttons()).includes('Albert Heijn'));
  assert.equal(await page.locator('#editCurrency').inputValue(),'CNY');assert.equal(await page.locator('#editMerchant').inputValue(),'瑞幸咖啡');assert.equal(await page.locator('#editConfirmed').isChecked(),true);assert.equal(await page.evaluate(()=>S.countries['2026-10-08']),'CN');
  await page.locator('#editAmount').fill('35');await page.locator('#editAmount').dispatchEvent('change');assert.equal(await country(),'NL','Other edits keep the choice');
  await date('2026-10-06');assert.equal(await country(),'DE','A new trip country takes over again');
  await page.locator('#mealMerchantChoices').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(report,'merchants-editor-360.png')});
  // Euros outside a trip: ask once, then remember the answer.
  await date('2026-10-15');assert.equal(await page.locator('#editCurrency').inputValue(),'EUR');assert.equal(await country(),'');assert.deepEqual(await buttons(),[]);assert.match(await page.locator('.merchant-none').innerText(),/选择国家后显示/);
  await page.locator('#mealCountry').selectOption('IE');assert.ok((await buttons()).includes('SuperValu'));
  await page.locator('#editMerchant').fill('SuperValu');await page.locator('#editConfirmed').check();await page.locator('#saveReceipt').click();await page.waitForFunction(()=>S.receipts.length===1);
  await page.evaluate(()=>{S.settings.currency='EUR';});await page.locator('#addReceipt').click();await page.locator('[data-choose="2"]').click();await page.locator('#importNew').click();await page.waitForSelector('#editDate');
  await date('2026-10-16');await page.locator('#editCurrency').selectOption('EUR');assert.equal(await country(),'IE');await page.locator('#discardDraft').click();await page.waitForFunction(()=>!S.draft);
  // Settings: add and remove for a chosen country.
  await page.locator('#settingsButton').click();await page.locator('#merchantCountry').selectOption('CN');
  await page.locator('#merchantName').fill('老王面馆 <b>');await page.locator('#merchantName').press('Enter');assert.match(await page.locator('.merchant-list').innerText(),/老王面馆 <b>/);assert.equal(await page.locator('.merchant-list b').count(),0,'Names are escaped');
  await page.locator('#merchantName').fill('肯德基');await page.locator('#addMerchant').click();assert.match(await page.locator('#toast').innerText(),/已经在列表里/);assert.equal(await page.locator('#merchantName').inputValue(),'肯德基','A refused name stays for correction');
  await page.getByRole('button',{name:'删除商家 全家',exact:true}).click();assert.doesNotMatch(await page.locator('.merchant-list').innerText(),/全家/);assert.equal(await page.locator('#restoreMerchants').isVisible(),true);
  await page.locator('#merchantSettings').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(report,'merchants-settings-360.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'No sideways scrolling');
  // Kept after a restart, after a language change, and used in the editor.
  await page.reload();await home();await page.locator('#settingsButton').click();await page.locator('#settingLanguage').selectOption('en');await page.waitForFunction(()=>document.documentElement.lang==='en-GB');
  await page.locator('#merchantCountry').selectOption('CN');const list=await page.locator('.merchant-list').innerText();assert.match(list,/McDonald's/);assert.match(list,/Lawson/);assert.match(list,/老王面馆/);assert.doesNotMatch(list,/FamilyMart/);
  await page.locator('#merchantSettings').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(report,'merchants-settings-en-360.png')});
  await page.locator('#restoreMerchants').click();assert.match(await page.locator('.merchant-list').innerText(),/FamilyMart/);assert.equal(await page.locator('#restoreMerchants').count(),0);await page.locator('#closeModal').click();
  await page.locator('#addReceipt').click();await page.locator('[data-choose="2"]').click();await page.locator('#importNew').click();await page.waitForSelector('#editDate');await date('2026-10-08');
  assert.deepEqual(await buttons(),["McDonald's",'KFC','Luckin Coffee','FamilyMart','Lawson','老王面馆 <b>']);
  assert.deepEqual(errors,[]);console.log('Android merchants UI PASS: country follows the trip, manual switch, euro choice remembered, add, remove, restore, restart (demo mode).');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
