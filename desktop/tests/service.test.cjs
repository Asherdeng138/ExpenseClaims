const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');const {Store}=require('../service.cjs'),P=require('../parser.cjs'),{PDFDocument}=require('pdf-lib'),ExcelJS=require('exceljs'),{zipSync,unzipSync}=require('fflate');
async function setup(){const root=await fs.mkdtemp(path.join(os.tmpdir(),'baozhang-test-'));const store=await new Store(path.join(root,'data')).init();const pdf=await PDFDocument.create();pdf.addPage();pdf.addPage();const file=path.join(root,'invoice.pdf');await fs.writeFile(file,await pdf.save());return {root,store,file};}
test('virtual drag and clipboard data preserve bytes and deduplicate with file imports',async()=>{const {root,store,file}=await setup();try{const bytes=new Uint8Array(await fs.readFile(file));const first=await store.importSources([{name:'微信发票.pdf',bytes}],P.CATEGORIES[2]);assert.equal(first.added.length,1);assert.deepEqual(Buffer.from((await store.read(first.added[0])).bytes),Buffer.from(bytes));assert.equal((await store.importFiles([file],P.CATEGORIES[2])).duplicates.length,1);const invalid=await store.importSources([{name:'bad.png',bytes:new Uint8Array([1,2,3])},{name:'empty.png',bytes:new Uint8Array()}],P.CATEGORIES[2]);assert.equal(invalid.added.length,0);assert.equal(invalid.errors.length,2);const reloaded=await new Store(store.root).init();assert.equal(reloaded.list().receipts.length,1);assert.equal(reloaded.get(first.added[0]).filename,'微信发票.pdf');}finally{await fs.rm(root,{recursive:true,force:true});}});
test('batch import preserves originals, skips duplicates and persists manual correction',async()=>{const {root,store,file}=await setup();try{const r=await store.importFiles([file,file],P.CATEGORIES[0]);assert.equal(r.added.length,1);assert.equal(r.duplicates.length,1);const id=r.added[0];await store.recognized(id,{text:'TEST SHOP\n10 Oct 2026\nTOTAL £24.80'});assert.equal(store.get(id).amountMinor,2480);await store.save(id,{category:P.CATEGORIES[2],date:'2026-10-11',amount:'25.90',merchant:'Costco',location:'London',note:'Manual edit',confirmed:false});await store.recognized(id,{text:'OTHER SHOP\n12 Oct 2026\nTOTAL £99.00'});assert.equal(store.get(id).amountMinor,2590);assert.equal(store.get(id).merchant,'Costco');assert.equal(store.get(id).category,P.CATEGORIES[2]);const reloaded=await new Store(path.join(root,'data')).init();assert.equal(reloaded.get(id).date,'2026-10-11');assert.deepEqual(Buffer.from((await reloaded.read(id)).bytes),await fs.readFile(file));}finally{await fs.rm(root,{recursive:true,force:true});}});
test('exports only confirmed matching category/date, includes every PDF page and accurate Excel',async()=>{const {root,store,file}=await setup();try{const {added:[id]}=await store.importFiles([file],P.CATEGORIES[0]);const q={ids:[id],category:P.CATEGORIES[0],from:'2026-10-10',to:'2026-10-10'};assert.throws(()=>store.exportRows(q));await store.save(id,{category:P.CATEGORIES[0],date:'2026-10-10',amount:'24.80',merchant:'=NOT_A_FORMULA()',location:'London',note:'test',confirmed:true});assert.throws(()=>store.exportRows({...q,category:P.CATEGORIES[1]}));assert.throws(()=>store.exportRows({...q,from:'2026-10-11',to:'2026-10-12'}));const chosen={...q,from:'2026-10-01',to:'2026-10-31'},out=await store.export(chosen,root);assert.equal(out.pdfName,'2026年10月_市内交通报账_发票合集.pdf');assert.equal(out.xlsxName,'2026年10月_市内交通报账_明细汇总.xlsx');assert.deepEqual((await fs.readdir(out.folder)).sort(),[out.pdfName,out.xlsxName].sort());const repeated=await store.export(chosen,root);assert.notEqual(repeated.folder,out.folder);const merged=await PDFDocument.load(await fs.readFile(path.join(out.folder,out.pdfName)));assert.equal(merged.getPageCount(),2);const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(path.join(out.folder,out.xlsxName));const sheet=wb.getWorksheet('发票明细');assert.equal(sheet.columnCount,8);assert.ok(!sheet.getRow(1).values.includes('所在地'));assert.equal(sheet.autoFilter,'A1:H2');assert.equal(sheet.getCell('D2').value,24.8);assert.equal(sheet.getCell('E2').value,'GBP');assert.equal(sheet.getCell('C2').value,'=NOT_A_FORMULA()');assert.equal(sheet.getCell('H2').value,'1–2');assert.equal(sheet.getCell('D3').value,24.8);}finally{await fs.rm(root,{recursive:true,force:true});}});
test('backup restores originals and calendar, deduplicates, rejects tampering without mutation',async()=>{const {root,store,file}=await setup();try{await store.importFiles([file],P.CATEGORIES[2]);await store.mark('2026-10-10','2026-10-12','business');const backup=path.join(root,'backup.zip');await store.backup(backup);const restored=await new Store(path.join(root,'restore')).init();assert.equal((await restored.restore(backup)).count,1);assert.equal(restored.state.days['2026-10-11'],'business');assert.equal((await restored.restore(backup)).count,0);const files=unzipSync(await fs.readFile(backup));const name=Object.keys(files).find(k=>k.startsWith('documents/'));files[name]=Buffer.from('corrupt');const bad=path.join(root,'bad.zip');await fs.writeFile(bad,zipSync(files));await assert.rejects(()=>restored.restore(bad));assert.equal(restored.state.receipts.length,1);}finally{await fs.rm(root,{recursive:true,force:true});}});
test('validation rejects invalid amount, date and arbitrary attachment paths',async()=>{const {root,store,file}=await setup();try{const {added:[id]}=await store.importFiles([file],P.CATEGORIES[0]);await assert.rejects(()=>store.save(id,{category:P.CATEGORIES[0],date:'2026-02-30',amount:'1.00',merchant:'x',confirmed:true}));await assert.rejects(()=>store.save(id,{category:P.CATEGORIES[0],date:'2026-10-10',amount:'1.001',merchant:'x',confirmed:true}));assert.throws(()=>store.attachment({blob:'../../private.pdf'}));}finally{await fs.rm(root,{recursive:true,force:true});}});
test('OCR dates fill missing fields, reject expiry-only dates and preserve manual corrections',async()=>{
 const {root,store,file}=await setup();try{
  const {added:[id]}=await store.importFiles([file],P.CATEGORIES[2]);
  await store.recognized(id,{text:'Costco\nValid until 31/12/2026\nTOTAL £12.80'});assert.equal(store.get(id).date,'');
  await store.recognized(id,{text:'Costco\nDate: O9 / IO / 2O26\nTOTAL £12.80'});assert.equal(store.get(id).date,'2026-10-09');
  await store.save(id,{category:P.CATEGORIES[2],date:'2026-10-08',amount:'12.80',merchant:'Costco',confirmed:false});
  await store.recognized(id,{text:'Costco\nTransaction date: 9th Oct. 2026\nTOTAL £12.80'});assert.equal(store.get(id).date,'2026-10-08');
  const reloaded=await new Store(path.join(root,'data')).init();assert.equal(reloaded.get(id).date,'2026-10-08');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('business calendar persists and meal budget warnings do not prevent valid exports',async()=>{
 const {root,store,file}=await setup();try{
  const {added:[id]}=await store.importFiles([file],P.CATEGORIES[2]);await store.mark('2026-10-09','2026-10-11','business');
  await store.save(id,{category:P.CATEGORIES[2],date:'2026-10-09',amount:'160.00',merchant:'Costco',confirmed:true});
  assert.equal(P.tripBudgets(store.list().receipts,store.list().days)[0].overMinor,1000);
  const out=await store.export({category:P.CATEGORIES[2],from:'2026-10-09',to:'2026-10-11',ids:[id]},root);assert.equal(out.totalMinor,16000);
  await store.mark('2026-10-10','2026-10-10','office');assert.equal(P.tripBudgets(store.list().receipts,store.list().days).length,2);
  await store.mark('2026-10-11','2026-10-11','holiday');await store.mark('2026-10-11','2026-10-11','');
  const reloaded=await new Store(path.join(root,'data')).init();assert.equal(reloaded.list().days['2026-10-10'],'office');assert.equal(reloaded.list().days['2026-10-11'],undefined);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('archive retains normal exports and budget; trash preserves originals and restores archive state',async()=>{
 const {root,store,file}=await setup();try{const {added:[id]}=await store.importFiles([file],P.CATEGORIES[2]);await store.mark('2026-10-09','2026-10-09','business');await store.save(id,{category:P.CATEGORIES[2],date:'2026-10-09',amount:'24.80',merchant:'Costco',confirmed:true});const q={category:P.CATEGORIES[2],from:'2026-10-09',to:'2026-10-09',ids:[id]},out=await store.export(q,root);assert.deepEqual(out.receiptIds,[id]);assert.equal(store.get(id).archivedAt,undefined);await store.archive(out.receiptIds);const archived=store.get(id).archivedAt;assert.equal(store.exportRows(q).length,1);assert.equal(P.tripBudgets(store.list().receipts,store.list().days)[0].totalMinor,2480);
 await store.trash([id]);const deleted=store.get(id).deletedAt;await store.trash([id]);assert.equal(store.get(id).deletedAt,deleted);assert.throws(()=>store.exportRows(q));assert.equal(P.tripBudgets(store.list().receipts,store.list().days)[0].totalMinor,0);await assert.rejects(()=>store.save(id,{category:P.CATEGORIES[2],date:'2026-10-09',amount:'25.00',merchant:'x',confirmed:true}));assert.deepEqual(Buffer.from((await store.read(id)).bytes),await fs.readFile(file));const restarted=await new Store(store.root).init();assert.equal(restarted.get(id).deletedAt,deleted);await restarted.recover([id],deleted+30*86400000-1);assert.equal(restarted.get(id).archivedAt,archived);assert.equal(restarted.get(id).deletedAt,undefined);await restarted.unarchive([id]);await assert.rejects(()=>restarted.trash([id]));await restarted.remove([id]);await assert.rejects(()=>fs.stat(store.attachment(store.get(id))));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('30 day expiry is exact, retains backup deadlines, clears originals and never deletes shared files',async()=>{
 const {root,store,file}=await setup();try{const {added:[id]}=await store.importFiles([file],P.CATEGORIES[0]);await store.archive([id]);const stamp=Date.now()-10000;await store.trash([id],stamp);const backup=path.join(root,'trash.zip');await store.backup(backup);const restored=await new Store(path.join(root,'restore-trash')).init();await restored.restore(backup);const row=restored.list().receipts[0];assert.equal(row.deletedAt,stamp);const deadline=stamp+30*86400000;assert.equal(await restored.purgeExpired(deadline-1),false);await assert.rejects(()=>restored.recover([row.id],deadline));assert.equal(await restored.purgeExpired(deadline),true);assert.equal(restored.list().receipts.length,0);await assert.rejects(()=>fs.stat(restored.attachment(row)));
 const original=store.get(id);const next=store.list();next.receipts.push({...original,id:'shared-copy',deletedAt:undefined});await store.commit(next);await store.purgeExpired(deadline);assert.equal(store.list().receipts.length,1);assert.equal((await fs.stat(store.attachment(original))).isFile(),true);
 const entries=unzipSync(await fs.readFile(backup)),data=JSON.parse(Buffer.from(entries['receipts.json']).toString());data.receipts[0].deletedAt=Date.now()-31*86400000;entries['receipts.json']=Buffer.from(JSON.stringify(data));const expired=path.join(root,'expired.zip');await fs.writeFile(expired,zipSync(entries));assert.equal((await restored.restore(expired)).count,0);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('startup purges expired trash and purge retries failed file cleanup without extending retention',async()=>{
 const {root,store,file}=await setup();try{const {added:[id]}=await store.importFiles([file],P.CATEGORIES[0]);await store.archive([id]);await store.trash([id],Date.now()-31*86400000);const r=store.get(id);const rm=fs.rm;fs.rm=async()=>{throw Error('simulated locked file');};try{await assert.rejects(()=>store.purgeExpired());assert.equal(store.get(id).deletedAt,r.deletedAt);}finally{fs.rm=rm;}const restarted=await new Store(store.root).init();assert.equal(restarted.list().receipts.length,0);assert.equal(JSON.parse(await fs.readFile(restarted.file+'.bak','utf8')).receipts.length,0);await assert.rejects(()=>fs.stat(store.attachment(r)));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('city exports are month named, respect chosen dates, retain receipt dates and remain allowed above monthly limit',async()=>{
 const {root,store,file}=await setup();try{const {added:[id]}=await store.importFiles([file],P.CATEGORIES[0]);await store.save(id,{category:P.CATEGORIES[0],date:'2026-10-09',amount:'150.01',merchant:'TfL',confirmed:true});assert.equal(P.monthlyTransportBudgets(store.list().receipts)[0].overMinor,1);
 const out=await store.export({category:P.CATEGORIES[0],from:'2026-10-01',to:'2026-10-31',ids:[id]},root);assert.equal(out.pdfName,'2026年10月_市内交通报账_发票合集.pdf');assert.equal(out.xlsxName,'2026年10月_市内交通报账_明细汇总.xlsx');assert.equal(out.totalMinor,15001);const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(path.join(out.folder,out.xlsxName));assert.equal(wb.getWorksheet('发票明细').getCell('A2').value,'2026-10-09');assert.equal(wb.getWorksheet('分类汇总').getCell('B2').value,'2026-10-01');assert.equal(wb.getWorksheet('分类汇总').getCell('C2').value,'2026-10-31');
 const cross=await store.export({category:P.CATEGORIES[0],from:'2026-09-01',to:'2026-10-31',ids:[id]},root);assert.equal(cross.pdfName,'2026年9月至10月_市内交通报账_发票合集.pdf');const year=await store.export({category:P.CATEGORIES[0],from:'2026-12-01',to:'2027-01-31',ids:[id]},root).then(()=>false,()=>true);assert.equal(year,true,'Month naming must not bypass the chosen date range');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('old data without settings or currency loads as pounds, keeps version 1 and loses nothing',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'baozhang-old-'));try{const dir=path.join(root,'data');await fs.mkdir(dir,{recursive:true});const old={version:1,days:{'2026-10-09':'business'},receipts:[{id:'11111111-1111-1111-1111-111111111111',blob:'11111111-1111-1111-1111-111111111111.pdf',sha256:'a'.repeat(64),filename:'old.pdf',mime:'application/pdf',size:1,category:P.CATEGORIES[2],date:'2026-10-09',amountMinor:1280,merchant:'Tesco',location:'London',note:'keep me',ocrText:'',warnings:[],status:'confirmed',confirmed:true,createdAt:'2026-10-09T00:00:00.000Z'}]};await fs.writeFile(path.join(dir,'receipts.json'),JSON.stringify(old));
 const store=await new Store(dir).init(),state=store.list();assert.deepEqual(state.settings,{language:'zh',currency:'GBP'});assert.equal(state.version,1);const {currency,...rest}=state.receipts[0];assert.equal(currency,'GBP');assert.deepEqual(rest,old.receipts[0]);assert.equal(state.days['2026-10-09'],'business');
 assert.equal(JSON.parse(await fs.readFile(path.join(dir,'receipts.json'),'utf8')).settings,undefined,'Loading alone does not rewrite the file');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('settings persist across restart, reject bad values and new receipts use the chosen currency',async()=>{
 const {root,store,file}=await setup();try{const dir=store.root;await assert.rejects(()=>store.setSettings({language:'fr',currency:'GBP'}));await assert.rejects(()=>store.setSettings({language:'en',currency:'USD'}));assert.deepEqual(store.settings(),{language:'zh',currency:'GBP'});
 const {added:[oldId]}=await store.importFiles([file],P.CATEGORIES[2]);await store.save(oldId,{category:P.CATEGORIES[2],date:'2026-10-09',amount:'12.80',merchant:'Tesco',confirmed:true});assert.equal(store.get(oldId).currency,'GBP');
 await store.setSettings({language:'en',currency:'EUR'});const restarted=await new Store(dir).init();assert.deepEqual(restarted.settings(),{language:'en',currency:'EUR'});assert.equal(restarted.get(oldId).currency,'GBP','Confirmed receipts keep their own currency');assert.equal(restarted.get(oldId).amountMinor,1280,'Nothing is converted');
 const other=path.join(root,'other.pdf');const pdf=await PDFDocument.create();pdf.addPage();pdf.setTitle('other');await fs.writeFile(other,await pdf.save());const {added:[newId]}=await restarted.importFiles([other],P.CATEGORIES[2]);assert.equal(restarted.get(newId).currency,'EUR');
 await restarted.setSettings({language:'en',currency:'GBP'});assert.equal(restarted.get(newId).currency,'GBP','Unconfirmed receipts follow the setting');assert.equal(restarted.get(oldId).currency,'GBP');
 await restarted.save(newId,{category:P.CATEGORIES[2],date:'2026-10-10',amount:'5.00',merchant:'x',currency:'EUR',confirmed:true});assert.equal(restarted.get(newId).currency,'EUR');await restarted.setSettings({language:'zh',currency:'GBP'});assert.equal(restarted.get(newId).currency,'EUR','A confirmed euro receipt stays in euros');
 await assert.rejects(()=>restarted.save(newId,{category:P.CATEGORIES[2],date:'2026-10-10',amount:'5.00',merchant:'x',currency:'USD',confirmed:true}));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('OCR on a receipt follows that receipt currency; manual amounts stay',async()=>{
 const {root,store,file}=await setup();try{await store.setSettings({language:'en',currency:'EUR'});const {added:[id]}=await store.importFiles([file],P.CATEGORIES[2]);await store.recognized(id,{text:"McDonald's\n09.10.2026\nSumme 1.234,56 EUR"});let r=store.get(id);assert.equal(r.amountMinor,123456);assert.equal(r.date,'2026-10-09');assert.equal(r.merchant,"McDonald's");
 await store.setSettings({language:'zh',currency:'GBP'});await store.save(id,{category:P.CATEGORIES[2],date:'',amount:'',merchant:'',confirmed:false});await store.recognized(id,{text:'Shop\nSumme 1.234,56 EUR'});r=store.get(id);assert.equal(r.currency,'GBP');assert.equal(r.amountMinor,null,'Pound mode does not read the euro total');
 await store.recognized(id,{text:'Shop\nTotal €12.50'});r=store.get(id);assert.equal(r.amountMinor,1250);assert.ok(r.warnings.some(w=>w.includes('标着 €')));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('renminbi is stored, scanned, exported and restored like the other currencies',async()=>{
 const {root,store,file}=await setup();try{await store.setSettings({language:'zh',currency:'CNY'});await store.mark('2026-10-09','2026-10-09','business','CN');await store.mark('2026-10-08','2026-10-08','business','GB');
 const {added:[id]}=await store.importFiles([file],P.CATEGORIES[2]);assert.equal(store.get(id).currency,'CNY');
 await store.recognized(id,{text:'测试饭店\n合计：138.00\n优惠：10.00\n实付：￥128.00\n2026年10月9日 12:30'});let r=store.get(id);assert.deepEqual([r.currency,r.date,r.amountMinor,r.merchant],['CNY','2026-10-09',12800,'测试饭店'],'A receipt on a China trip day is in yuan');
 const fields={category:r.category,amount:'128.00',merchant:r.merchant,confirmed:true};await assert.rejects(()=>store.save(id,{...fields,date:'2026-10-08',currency:'CNY'}),/汇率功能还未上线/);await assert.rejects(()=>store.save(id,{...fields,date:'2026-10-08'}),/汇率功能还未上线/);assert.equal(store.get(id).confirmed,false,'A refused save changes nothing');
 await store.save(id,{category:r.category,date:r.date,amount:'128.00',merchant:r.merchant,confirmed:true});assert.equal((await new Store(store.root).init()).get(id).currency,'CNY');
 const out=await store.export({category:P.CATEGORIES[2],from:'2026-10-01',to:'2026-10-31',ids:[id]},root);assert.deepEqual(out.totals,{CNY:12800});
 const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(path.join(out.folder,out.xlsxName));const sheet=wb.getWorksheet('发票明细');for(const row of [2,3])assert.deepEqual([sheet.getCell('D'+row).value,sheet.getCell('E'+row).value,sheet.getCell('D'+row).numFmt],[128,'CNY','"¥"#,##0.00']);
 const backup=path.join(root,'cny.zip');await store.backup(backup);const target=await new Store(path.join(root,'restore')).init();await target.restore(backup);assert.equal(target.list().receipts[0].currency,'CNY');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('China trips use yuan; yuan on any other trip day goes back to that country with a notice',async()=>{
 const {root,store,file}=await setup();try{await store.mark('2026-10-08','2026-10-08','business','GB');await store.mark('2026-10-09','2026-10-09','business','CN');
 const {added:[id]}=await store.importFiles([file],P.CATEGORIES[2]);await store.recognized(id,{text:'测试饭店\n合计：￥128.00\n2026年10月9日'});let r=store.get(id);assert.deepEqual([r.currency,r.amountMinor,r.merchant],['CNY',12800,'测试饭店'],'Pounds in the settings, but the date is on a China trip');assert.ok(!r.warnings.includes(P.YUAN_TRIP_NOTICE));
 await store.setSettings({language:'zh',currency:'CNY'});await store.save(id,{category:r.category,date:'',amount:'',merchant:'',confirmed:false});await store.recognized(id,{text:'Tesco\n08/10/2026\nTOTAL £12.80'});r=store.get(id);assert.deepEqual([r.currency,r.date,r.amountMinor],['GBP','2026-10-08',1280]);assert.ok(r.warnings.includes(P.YUAN_TRIP_NOTICE));
 await store.setSettings({language:'zh',currency:'CNY'});assert.equal(store.get(id).currency,'GBP','Choosing yuan in the settings leaves a UK trip receipt in pounds');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('mixed-currency export totals each currency separately and follows the language',async()=>{
 const {root,store,file}=await setup();try{const other=path.join(root,'other.pdf');const second=await PDFDocument.create();second.addPage();second.setTitle('other');await fs.writeFile(other,await second.save());const {added:[a,b]}=await store.importFiles([file,other],P.CATEGORIES[2]);await store.save(a,{category:P.CATEGORIES[2],date:'2026-10-09',amount:'10.00',merchant:'Tesco',confirmed:true});await store.save(b,{category:P.CATEGORIES[2],date:'2026-10-10',amount:'7.50',merchant:'REWE',currency:'EUR',confirmed:true});
 const q={category:P.CATEGORIES[2],from:'2026-10-01',to:'2026-10-31',ids:[a,b]};let out=await store.export(q,root);assert.deepEqual(out.totals,{GBP:1000,EUR:750});assert.equal(out.totalMinor,null,'No mixed grand total');
 let wb=new ExcelJS.Workbook();await wb.xlsx.readFile(path.join(out.folder,out.xlsxName));let sheet=wb.getWorksheet('发票明细');assert.deepEqual([sheet.getCell('D2').value,sheet.getCell('E2').value,sheet.getCell('D2').numFmt],[10,'GBP','"£"#,##0.00']);assert.deepEqual([sheet.getCell('D3').value,sheet.getCell('E3').value,sheet.getCell('D3').numFmt],[7.5,'EUR','"€"#,##0.00']);assert.deepEqual([sheet.getCell('C4').value,sheet.getCell('D4').value,sheet.getCell('E4').value],['合计',10,'GBP']);assert.deepEqual([sheet.getCell('C5').value,sheet.getCell('D5').value,sheet.getCell('E5').value],['合计',7.5,'EUR']);assert.equal(sheet.getCell('D6').value,null);
 let summary=wb.getWorksheet('分类汇总');assert.deepEqual([summary.getCell('D2').value,summary.getCell('E2').value,summary.getCell('F2').value],[1,10,'GBP']);assert.deepEqual([summary.getCell('D3').value,summary.getCell('E3').value,summary.getCell('F3').value],[1,7.5,'EUR']);
 await store.setSettings({language:'en',currency:'GBP'});out=await store.export(q,root);assert.equal(out.pdfName,'2026-10-01_to_2026-10-31_Travel_Subsistence_Receipts.pdf');assert.equal(out.xlsxName,'2026-10-01_to_2026-10-31_Travel_Subsistence_Summary.xlsx');wb=new ExcelJS.Workbook();await wb.xlsx.readFile(path.join(out.folder,out.xlsxName));sheet=wb.getWorksheet('Receipts');assert.deepEqual(sheet.getRow(1).values.slice(1),['Date','Expense type','Merchant','Amount','Currency','Notes','Original file name','Merged PDF page(s)']);assert.equal(sheet.getCell('B2').value,'Travel subsistence');assert.equal(sheet.getCell('C2').value,'Tesco','Merchants stay as entered');assert.equal(sheet.getCell('C4').value,'Total');summary=wb.getWorksheet('Summary');assert.deepEqual(summary.getRow(1).values.slice(1),['Expense type','Start date','End date','Receipts','Total','Currency']);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('backup keeps each receipt currency, restores old backups as pounds and rejects tampered currency',async()=>{
 const {root,store,file}=await setup();try{const {added:[id]}=await store.importFiles([file],P.CATEGORIES[2]);await store.save(id,{category:P.CATEGORIES[2],date:'2026-10-09',amount:'7.50',merchant:'REWE',currency:'EUR',confirmed:true});await store.setSettings({language:'en',currency:'EUR'});const backup=path.join(root,'b.zip');await store.backup(backup);
 const target=await new Store(path.join(root,'restore')).init();await target.restore(backup);assert.equal(target.list().receipts[0].currency,'EUR');assert.deepEqual(target.settings(),{language:'zh',currency:'GBP'},'Restoring does not change this device settings');
 const entries=unzipSync(await fs.readFile(backup)),data=JSON.parse(Buffer.from(entries['receipts.json']).toString());data.receipts[0].currency='USD';entries['receipts.json']=Buffer.from(JSON.stringify(data));const bad=path.join(root,'bad.zip');await fs.writeFile(bad,zipSync(entries));const clean=await new Store(path.join(root,'clean')).init();await assert.rejects(()=>clean.restore(bad));assert.equal(clean.list().receipts.length,0);
 delete data.receipts[0].currency;delete data.settings;entries['receipts.json']=Buffer.from(JSON.stringify(data));const old=path.join(root,'old.zip');await fs.writeFile(old,zipSync(entries));await clean.restore(old);assert.equal(clean.list().receipts[0].currency,'GBP');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('trip countries persist, OCR on a trip day uses that country currency, backups keep countries',async()=>{
 const {root,store,file}=await setup();try{
  await assert.rejects(()=>store.mark('2026-10-06','2026-10-07','business','XX'));
  await store.mark('2026-10-06','2026-10-07','business','DE');await store.mark('2026-10-08','2026-10-08','business');assert.deepEqual(store.list().tripCountries,{'2026-10-06':'DE','2026-10-07':'DE','2026-10-08':'GB'});
  const {added:[id]}=await store.importFiles([file],P.CATEGORIES[2]);assert.equal(store.get(id).currency,'GBP');
  await store.recognized(id,{text:'REWE\n06.10.2026\nSumme 1.234,56 EUR'});let r=store.get(id);assert.equal(r.currency,'EUR','A receipt on a German trip day switches to euros');assert.equal(r.amountMinor,123456,'and is read with euro rules');
  await store.save(id,{category:P.CATEGORIES[2],date:'2026-10-06',amount:'60.00',merchant:'REWE',currency:'EUR',confirmed:true});
  const [de]=P.tripBudgets(store.list().receipts,store.list().days,store.list().tripCountries);assert.deepEqual([de.country,de.currency,de.limitMinor,de.totalMinor],['DE','EUR',10000,6000]);
  await store.mark('2026-10-07','2026-10-07','office');assert.deepEqual(store.list().tripCountries,{'2026-10-06':'DE','2026-10-08':'GB'},'Unmarking a day drops its country');
  const restarted=await new Store(store.root).init();assert.deepEqual(restarted.list().tripCountries,{'2026-10-06':'DE','2026-10-08':'GB'});
  const backup=path.join(root,'trip.zip');await store.backup(backup);const other=await new Store(path.join(root,'other')).init();await other.mark('2026-10-08','2026-10-08','holiday');await other.restore(backup);assert.deepEqual(other.list().tripCountries,{'2026-10-06':'DE'},'Restore adds countries only for days it adds');assert.equal(other.list().days['2026-10-08'],'holiday');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('old data with business days but no countries reads them as UK days',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'baozhang-old-trip-'));try{const dir=path.join(root,'data');await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,'receipts.json'),JSON.stringify({version:1,receipts:[],days:{'2026-10-09':'business'},tripCountries:{'2026-10-10':'DE','2026-10-09':'ZZ'}}));
 const store=await new Store(dir).init();assert.deepEqual(store.list().tripCountries,{},'Countries for non-business days or unknown codes are dropped');assert.equal(P.tripBudgets([],store.list().days,store.list().tripCountries)[0].country,'GB');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('large imports hash all chunks, yield, and deduplicate within the same batch', async()=>{
 const {root,store}=await setup();
 try {
  const bytes=Buffer.alloc(5*1024*1024+1,42);
  bytes.write('%PDF-1.7');
  const expected=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  const input={name:'large.pdf',bytes};
  let yielded=false;
  setImmediate(()=>{yielded=true;});
  const result=await store.importSources([input,input],P.CATEGORIES[0]);
  assert.equal(yielded,true);
  assert.equal(result.added.length,1);
  assert.deepEqual(result.duplicates,['large.pdf']);
  assert.equal(store.get(result.added[0]).sha256,expected);
 } finally {await fs.rm(root,{recursive:true,force:true});}
});

test('batch trash validates every item, preserves shared originals and cleans backup on final deletion',async()=>{
 const {root,store,file}=await setup();
 try{
  const {added:[id]}=await store.importFiles([file],P.CATEGORIES[0]);
  const original=store.attachment(store.get(id)),next=store.list();
  next.receipts.push(...['second','third'].map(other=>({...next.receipts[0],id:other})));
  await store.commit(next);
  await store.archive([id,'second','third']);
  await store.trash([id,'second']);
  const before=store.list();
  for(const bad of [[],[id,'third'],[id,'missing']]){
   await assert.rejects(()=>store.purgeTrash(bad));
   assert.deepEqual(store.list(),before);
  }
  await store.recover([id,'second']);
  assert.ok(store.list().receipts.every(r=>!r.deletedAt&&r.archivedAt));
  await store.trash([id,'second']);
  await store.purgeTrash([id,'second']);
  assert.deepEqual(store.list().receipts.map(r=>r.id),['third']);
  assert.deepEqual(await fs.readFile(original),await fs.readFile(file));
  await store.trash(['third']);
  await store.purgeTrash(['third']);
  await assert.rejects(fs.stat(original),{code:'ENOENT'});
  assert.equal(JSON.parse(await fs.readFile(store.file+'.bak','utf8')).receipts.length,0);
  const reopened=await new Store(path.join(root,'data')).init();
  assert.equal(reopened.list().receipts.length,0);
  await fs.access(file);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('ledger writes recover from brief locks and preserve the previous ledger on failure',async t=>{
 const {root,store}=await setup();
 try{
  await store.setSettings({language:'zh',currency:'GBP'});
  const rename=fs.rename;
  let attempts=0,permanent=false;
  t.mock.method(fs,'rename',async(from,to)=>{
   if(to===store.file){
    attempts++;
    if(permanent||attempts<=2)throw Object.assign(Error('simulated lock'),{code:attempts===1?'EPERM':'EBUSY'});
   }
   return rename(from,to);
  });
  const updated={language:'en',currency:'EUR'};
  await store.setSettings(updated);
  assert.equal(attempts,3);
  assert.deepEqual(store.settings(),updated);
  const committed=await fs.readFile(store.file);
  permanent=true;
  attempts=0;
  await assert.rejects(store.setSettings({language:'zh',currency:'GBP'}),{code:'EBUSY'});
  assert.equal(attempts,5);
  assert.deepEqual(store.settings(),updated);
  assert.deepEqual(await fs.readFile(store.file),committed);
  assert.deepEqual((await new Store(store.root).init()).settings(),updated);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

// Pages of different sizes make it possible to tell which page ended up in which receipt.
async function threePages(root){const pdf=await PDFDocument.create();for(const w of [300,400,500])pdf.addPage([w,600]);const file=path.join(root,'receipts.pdf');await fs.writeFile(file,await pdf.save());return file;}
const widths=async(store,id)=>(await PDFDocument.load((await store.read(id)).bytes)).getPages().map(p=>p.getWidth());
test('a PDF splits into one receipt per page, in order, and exports with matching page numbers',async()=>{
 const {root,store,file}=await setup();try{
  const {added:[other]}=await store.importFiles([file],P.CATEGORIES[2]),{added:[id]}=await store.importFiles([await threePages(root)],P.CATEGORIES[2]),old=store.attachment(store.get(id));
  const result=await store.splitPdf(id,[1,1,1]);
  assert.equal(result.added.length,3);assert.equal(result.duplicates,0);
  assert.deepEqual(result.data.receipts.map(r=>r.id),[...result.added,other]);
  assert.deepEqual(await Promise.all(result.added.map(i=>widths(store,i))),[[300],[400],[500]]);
  assert.deepEqual(result.added.map(i=>store.get(i).filename),['receipts_第1页.pdf','receipts_第2页.pdf','receipts_第3页.pdf']);
  for(const i of result.added){const r=store.get(i);assert.equal(r.status,'pending');assert.equal(r.confirmed,false);assert.equal(r.category,P.CATEGORIES[2]);}
  await assert.rejects(()=>fs.access(old));
  // Every receipt is recognised and confirmed by itself.
  for(const [n,i] of result.added.entries()){await store.recognized(i,{text:'Tesco\n1'+n+'/10/2026\nTOTAL £'+(n+1)+'.50'});const r=store.get(i);assert.equal(r.amountMinor,(n+1)*100+50);await store.save(i,{category:r.category,date:r.date,amount:P.money(r.amountMinor),merchant:r.merchant,confirmed:true});}
  const out=await store.export({category:P.CATEGORIES[2],from:'2026-10-10',to:'2026-10-12',ids:result.added},root);assert.equal(out.pages,3);assert.equal(out.totalMinor,150+250+350);
  const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(path.join(out.folder,out.xlsxName));assert.deepEqual([2,3,4].map(n=>wb.worksheets[0].getCell('H'+n).value),['1','2','3']);
  const reloaded=await new Store(path.join(root,'data')).init();assert.equal(reloaded.list().receipts.length,4);
  const backup=path.join(root,'split.zip');await store.backup(backup);assert.equal((await (await new Store(path.join(root,'other')).init()).restore(backup)).count,4);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('consecutive pages can stay together; splitting the same PDF again skips the known pages',async()=>{
 const {root,store}=await setup();try{
  const file=await threePages(root),{added:[id]}=await store.importFiles([file],P.CATEGORIES[0]);await store.setSettings({language:'en',currency:'GBP'});
  const first=await store.splitPdf(id,[1,2]);assert.deepEqual(await widths(store,first.added[1]),[400,500]);assert.equal(store.get(first.added[1]).filename,'receipts_pages 2-3.pdf');
  const {added:[again]}=await store.importFiles([file],P.CATEGORIES[0]),second=await store.splitPdf(again,[1,1,1]);
  assert.equal(second.duplicates,1);assert.equal(second.added.length,2);assert.equal(store.list().receipts.length,4);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('an invalid split or a failed save leaves the combined PDF untouched',async()=>{
 const {root,store}=await setup();try{
  const {added:[id]}=await store.importFiles([await threePages(root)],P.CATEGORIES[2]),before=JSON.stringify(store.list()),files=await fs.readdir(store.docs);
  for(const sizes of [null,[],[3],[1,1],[1,1,2],[0,3],[1.5,1.5],['1',2]])await assert.rejects(()=>store.splitPdf(id,sizes),/拆分方式无效/);
  const commit=store.commit;store.commit=async()=>{throw Error('disk full');};await assert.rejects(()=>store.splitPdf(id,[1,1,1]),/disk full/);store.commit=commit;
  assert.equal(JSON.stringify(store.list()),before);assert.deepEqual(await fs.readdir(store.docs),files);assert.deepEqual(await widths(store,id),[300,400,500]);
  await store.save(id,{category:P.CATEGORIES[2],date:'2026-10-10',amount:'5.00',merchant:'Tesco',confirmed:true});await assert.rejects(()=>store.splitPdf(id,[1,1,1]),/尚未确认/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('merchant lists survive a restart and an update, and never touch receipts or settings',async()=>{
 const {root,store,file}=await setup();try{
  const {added:[id]}=await store.importFiles([file],P.CATEGORIES[2]);await store.save(id,{category:P.CATEGORIES[2],date:'2026-10-09',amount:'12.80',merchant:'dm',currency:'EUR',confirmed:false});
  const before=store.list();assert.deepEqual(before.merchants,{},'Older data starts with the built-in lists');
  await store.setMerchants(P.removeMerchant(P.addMerchant({},'DE','dm'),'GB','Costco'));
  const {merchants,...rest}=store.list(),{merchants:_,...old}=before;assert.deepEqual(rest,old);assert.deepEqual(merchants,{DE:{add:['dm'],hide:[]},GB:{add:[],hide:['Costco']}});
  await store.setSettings({language:'en',currency:'EUR'});const again=await new Store(store.root).init();
  assert.deepEqual(again.list().merchants,merchants);assert.deepEqual(P.merchantsFor(again.list().merchants,'DE').at(-1),'dm');assert.equal(again.list().version,1);
  for(const bad of [null,'x',[]])await assert.rejects(()=>again.setMerchants(bad));assert.deepEqual(again.list().merchants,merchants);
  await again.setMerchants({XX:{add:['a']},FR:{add:[1,'Franprix'],hide:['nobody']}});assert.deepEqual(again.list().merchants,{FR:{add:['Franprix'],hide:[]}});
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
