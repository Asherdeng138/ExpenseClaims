// Merchant buttons by country on the Windows UI (built ui/app.js, simulated Desktop bridge).
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
 try{const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const report=path.resolve(__dirname,'../verification');fs.mkdirSync(report,{recursive:true});
  await page.addInitScript(()=>{
   const receipt=id=>({id,filename:id+'.png',mime:'image/png',size:2048,category:'出差餐补',date:'2026-10-15',amountMinor:null,currency:'GBP',merchant:'',location:'',note:'',ocrText:'',warnings:[],confirmed:false,status:'review'});
   const state={version:1,settings:{language:'zh',currency:'GBP'},merchants:{},days:{'2026-10-06':'business','2026-10-07':'business','2026-10-08':'business'},tripCountries:{'2026-10-06':'DE','2026-10-07':'FR','2026-10-08':'CN'},receipts:[receipt('one'),receipt('two')]};
   window.__state=state;
   window.Desktop={list:async()=>structuredClone(state),read:async()=>({bytes:Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j/a0AAAAASUVORK5CYII='),c=>c.charCodeAt(0)),mime:'image/png'}),
    settings:async s=>{state.settings=s;return structuredClone(state);},merchants:async m=>{state.merchants=m;return structuredClone(state);}};
  });
  await page.clock.setFixedTime(new Date('2026-10-20T12:00:00'));
  await page.goto(pathToFileURL(path.resolve(__dirname,'../ui/index.html')).href);await page.waitForSelector('body[data-ready=true]');await page.locator('button[data-tab=inbox]').click();await page.locator('[data-row=one]').click();
  const buttons=()=>page.locator('#mealMerchantChoices [data-mealmerchant]').allInnerTexts(),country=()=>page.locator('#mealCountry').inputValue();
  const date=async d=>{await page.locator('#editDate').fill(d);await page.locator('#editDate').dispatchEvent('change');};
  assert.equal(await country(),'GB');assert.deepEqual(await buttons(),['Tesco','麦当劳',"Sainsbury's",'ASDA','Costco']);
  // Switching the country by hand is not an edit: another receipt opens without a "discard changes?" prompt.
  await page.locator('#mealCountry').selectOption('NL');assert.ok((await buttons()).includes('Albert Heijn'));assert.equal(await page.locator('#editCurrency').inputValue(),'GBP');
  await page.locator('[data-row=two]').click();await page.locator('[data-row=two].focus').waitFor();assert.equal(await page.locator('#confirmDialog[open]').count(),0);assert.equal(await country(),'GB','The choice belongs to one receipt');
  // The buttons follow the trip country.
  await date('2026-10-06');assert.equal(await country(),'DE');assert.deepEqual(await buttons(),['麦当劳','REWE','EDEKA','Lidl','Aldi']);
  await date('2026-10-07');assert.equal(await country(),'FR');
  await date('2026-10-08');assert.equal(await country(),'CN');assert.deepEqual(await buttons(),['麦当劳','肯德基','瑞幸咖啡','全家','罗森']);
  await page.locator('#editConfirmed').check();await page.getByRole('button',{name:'全家',exact:true}).click();assert.equal(await page.locator('#editMerchant').inputValue(),'全家');assert.equal(await page.locator('#editConfirmed').isChecked(),false);
  await page.locator('#editorPanel').screenshot({path:path.join(report,'merchants-editor.png')});
  // Editing the list in Settings keeps the unsaved receipt form as it is and updates its buttons.
  await page.locator('#editNote').fill('未保存的备注');
  await page.locator('#settingsBtn').click();await page.locator('#merchantCountry').selectOption('CN');await page.locator('#merchantName').fill('老王面馆 <b>');await page.locator('#merchantName').press('Enter');
  await page.locator('#merchantList').filter({hasText:'老王面馆 <b>'}).waitFor();assert.equal(await page.locator('#settingsDialog[open]').count(),1,'Enter adds the merchant and leaves Settings open');assert.equal(await page.locator('#merchantList b').count(),0);
  await page.locator('#merchantName').fill('KFC');await page.locator('#addMerchant').click();await page.locator('#toast').filter({hasText:'已经在列表里'}).waitFor();
  await page.getByRole('button',{name:'删除商家 罗森',exact:true}).click();await page.locator('#restoreMerchants:not(.hidden)').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__state.merchants),{CN:{add:['老王面馆 <b>'],hide:['罗森']}});
  await page.locator('#settingsDialog').screenshot({path:path.join(report,'merchants-settings.png')});
  await page.locator('#closeSettings').click();assert.equal(await page.locator('#editNote').inputValue(),'未保存的备注');assert.equal(await page.locator('#editMerchant').inputValue(),'全家');
  assert.deepEqual(await buttons(),['麦当劳','肯德基','瑞幸咖啡','全家','老王面馆 <b>']);
  await page.locator('#settingsBtn').click();await page.locator('#merchantCountry').selectOption('CN');await page.locator('#restoreMerchants').click();await page.locator('#restoreMerchants.hidden').waitFor({state:'attached'});assert.match(await page.locator('#merchantList').innerText(),/罗森/);await page.locator('#closeSettings').click();
  // Euros outside a trip: the user chooses, and the choice is remembered.
  await date('2026-10-15');await page.locator('#editCurrency').selectOption('EUR');assert.equal(await country(),'');assert.match(await page.locator('.merchant-none').innerText(),/选择国家后显示/);await page.locator('#mealCountry').selectOption('IE');assert.ok((await buttons()).includes('SuperValu'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('bz-euro-country')),'IE');
  assert.deepEqual(errors,[]);console.log('Desktop merchants UI PASS: country follows the trip, manual switch, add, remove, restore, unsaved form kept (simulated bridge).');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
