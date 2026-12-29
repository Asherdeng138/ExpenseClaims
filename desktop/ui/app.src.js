import { recognizeSource } from './recognition.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import P from '../parser.cjs';
import I18N from '../i18n.cjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdf.worker.min.mjs',location.href).href;
const D=window.Desktop,$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let settings={language:'zh',currency:'GBP'};
const lang=()=>settings.language,t=(zh,params)=>I18N.t(lang(),zh,params),tr=message=>I18N.translate(lang(),message),catName=c=>P.categoryLabel(c,lang()),gbp=n=>P.formatMoney(n,'GBP');
// Allowance reminders exist in pounds only (user-confirmed); choosing euros or renminbi hides them.
const limitsOn=()=>settings.currency==='GBP',sumText=rows=>P.formatTotals(P.totals(rows),settings.currency);
const money=(n,currency)=>n===null||n===undefined?t('待填写'):P.formatMoney(n,currency);
const currencyName=c=>t(P.CURRENCY_NAMES[P.normalizeCurrency(c)]);
const localDate=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=localDate(new Date()),symbols=["<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\"><path d=\"M6 4h12v13H6zM6 10h12M9 14h.1M15 14h.1M9 17l-3 4m9-4 3 4\"/></svg>","<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\"><path d=\"M3 7h18v13H3zM8 7V4h8v3M3 12h18M8 10v4m8-4v4\"/></svg>","<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\"><path d=\"M3 3v6h6V3M6 3v18M17 21V3q-5 4-4 11h4\"/></svg>","<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\"><path d=\"M3 8l9-5 9 5v10l-9 4-9-4zM3 8l9 5 9-5m-9 5v9\"/></svg>","<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\"><path d=\"M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h2a3 3 0 0 1 0 6h-2M7 3v3m5-3v3\"/></svg>"],types={business:'出差',office:'办公',holiday:'休假'};
const statusName={pending:'未识别',review:'待核对',confirmed:'已确认',failed:'识别失败'};
let data={receipts:[],days:{}},tab='home',month=today.slice(0,7),selectedDay=today,focusId='',selected=new Set(),importCategory='';
let filter={category:'all',status:'all',search:''},exportCategory='',exportFrom='',exportTo='',exportIds=new Set(),lastExport=null;
let pendingImport=[],pastePending=false,importing=false,dropQueue=Promise.resolve();
let pendingSave=null;
let dirty=false,scanning=false,stopRequested=false,previewToken=0,previewPDF=null,previewURL='',previewPage=1,toastTimer;
let splitting=false;
const MAX_SPLIT_PAGES=200;
const current=()=>data.receipts.find(r=>r.id===focusId);
function toast(message){$('#toast').textContent=message;$('#toast').classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.add('hidden'),6500);}
function failure(e){toast(tr(String(e.message||e).replace(/^Error invoking remote method '[^']+': Error: /,'')));}
async function ask(title,text,yes='确定'){return new Promise(resolve=>{const dialog=$('#confirmDialog');$('#confirmYes').classList.toggle('destructive',yes===t('永久删除'));$('#confirmTitle').textContent=title;$('#confirmText').textContent=text;$('#confirmYes').textContent=t(yes);$('#confirmNo').textContent=t('取消');
const done=value=>{dialog.close();$('#confirmYes').onclick=null;$('#confirmNo').onclick=null;dialog.oncancel=null;resolve(value);};$('#confirmYes').onclick=()=>done(true);$('#confirmNo').onclick=()=>done(false);dialog.oncancel=e=>{e.preventDefault();done(false);};dialog.showModal();});}
async function canLeave(){
 // A save in flight is not a request to discard the form. The submit handler
 // reports any error, leaving the form and its unsaved changes intact.
 if(pendingSave){
  try{await pendingSave;}catch{return false;}
 }
 if(!dirty)return true;
 if(await ask(t('还有未保存的修改'),t('离开会放弃当前表单中的修改。原来保存的发票不会改变。'),t('放弃修改'))){dirty=false;return true;}return false;}
function applySettings(){if(D.monoIcon)$('#brandIcon').src='iclaim-mono.svg';I18N.localizeStatic(document,lang());$('#toast').classList.add('hidden');$('#settingsStatus').textContent=currencyName(settings.currency)+t(' · 离线识别');}
let dataSnapshot='';
function setData(value){dataSnapshot=JSON.stringify(value);const previous=JSON.stringify(settings);settings={language:value.settings?.language==='en'?'en':'zh',currency:P.normalizeCurrency(value.settings?.currency)};if(JSON.stringify(settings)!==previous||!applySettings.done){applySettings.done=true;applySettings();}data={...value,trash:value.receipts.filter(r=>r.deletedAt),receipts:value.receipts.filter(r=>!r.deletedAt)};const activeIds=new Set(data.receipts.map(r=>r.id));selected=new Set([...selected].filter(id=>activeIds.has(id)));exportIds=new Set([...exportIds].filter(id=>activeIds.has(id)));$('#pendingBadge').textContent=data.receipts.filter(r=>!r.confirmed).length;}
function badge(r){return '<span class="badge '+r.status+'">'+t(statusName[r.status])+'</span>'+(r.archivedAt?'<span class="badge archived">'+t('已归档')+'</span>':'');}
function categoryButtons(active,mode,counts=false){return P.CATEGORIES.map((c,i)=>'<button type="button" class="category '+(active===c?'active':'')+'" data-'+mode+'="'+i+'"><span class="category-symbol">'+symbols[i]+'</span>'+esc(catName(c))+(counts?'<small>'+t('{n} 张已确认',{n:data.receipts.filter(r=>r.category===c&&r.confirmed).length})+'</small>':'')+'</button>').join('');}
// Home summary: the period/category shown in the headline total is chosen by the user and remembered on this computer.
function summaryPrefs(){try{const v=JSON.parse(localStorage.getItem('bz-summary')||'{}');return {period:v.period||'thisMonth',category:v.category||'all'};}catch(_){return {period:'thisMonth',category:'all'};}}
function summaryPicker(sm){return '<div class="summary-pick"><select id="summaryPeriod" aria-label="'+t('统计时间范围')+'">'+P.SUMMARY_PERIODS.map(([k,l])=>'<option value="'+k+'"'+(sm.period===k?' selected':'')+'>'+t(l)+'</option>').join('')+'</select><select id="summaryCategory" aria-label="'+t('统计费用类别')+'"><option value="all">'+t('全部类别')+'</option>'+P.CATEGORIES.map(c=>'<option value="'+esc(c)+'"'+(sm.category===c?' selected':'')+'>'+esc(catName(c))+'</option>').join('')+'</select></div>';}
document.addEventListener('change',e=>{const id=e.target&&e.target.id;if(id!=='summaryPeriod'&&id!=='summaryCategory')return;const p=summaryPrefs();p[id==='summaryPeriod'?'period':'category']=e.target.value;try{localStorage.setItem('bz-summary',JSON.stringify(p));}catch(_){}render();});
function cityForDate(date,rows=data.receipts){if(!P.validDate(date))return null;const month=date.slice(0,7);return P.monthlyTransportBudgets(rows).find(t=>t.month===month)||{month,totalMinor:0,limitMinor:P.CITY_MONTHLY_LIMIT_MINOR,remainingMinor:P.CITY_MONTHLY_LIMIT_MINOR,overMinor:0};}
function cityReminder(c){return c.overMinor?t('本月市内交通超出 {amount}，请核对',{amount:gbp(c.overMinor)}):c.remainingMinor?t('本月市内交通还有 {amount} 额度未使用',{amount:gbp(c.remainingMinor)}):t('本月市内交通额度已用满');}
function cityCard(c,preview=false){return '<div class="trip-budget city-budget '+(c.overMinor?'over':c.remainingMinor?'under':'full')+'" role="status"><strong>'+t('{month} · 市内交通',{month:I18N.monthTitle(lang(),Number(c.month.slice(0,4)),Number(c.month.slice(5,7)))})+'</strong><p>'+t('自然月额度 {amount}',{amount:gbp(c.limitMinor)})+'</p><p>'+t(preview?'本张确认后的预计全月市内交通 {amount}':'全月已确认市内交通 {amount}',{amount:gbp(c.totalMinor)})+'</p><p class="budget-reminder">'+cityReminder(c)+'</p><small>'+t('按全月全部已确认发票累计，包含归档发票；超出仍可保存和导出。')+'</small></div>';}
function exportNamesHint(category,from,to){try{const names=P.exportNames(category,from,to,lang());return '<p class="export-name-hint">'+t('将生成：')+esc(names.pdf)+'<br>'+esc(names.xlsx)+'</p>';}catch{return '';}}
// Trip allowances are in the trip country's currency: pounds in the UK, euros elsewhere.
const countryOf=date=>data.tripCountries?.[date]||'GB',countryName=code=>P.countryLabel(code,lang());
function inheritCountry(date){const before=new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);return data.tripCountries?.[date]||(data.days[before]==='business'?countryOf(before):'GB');}
function countryOptions(selected){return P.TRIP_COUNTRIES.map(c=>'<option value="'+c.code+'"'+(c.code===selected?' selected':'')+'>'+esc(countryName(c.code))+' · '+(c.dailyMinor?t('每天 {daily}',{daily:P.formatMoney(c.dailyMinor,c.currency)}):currencyName(c.currency))+'</option>').join('');}
function budgetReminder(b){const m=n=>P.formatMoney(n,b.currency);return b.noLimit?t('这段出差餐补累计 {amount}',{amount:m(b.totalMinor)}):b.overMinor?t('连续出差餐补超出 {amount}，请核对',{amount:m(b.overMinor)}):b.remainingMinor?t('还有 {amount} 额度未使用，请核对餐补票据是否已录入完整',{amount:m(b.remainingMinor)}):t('本段餐补额度已用满');}
function budgetCard(b,preview=false){const m=n=>P.formatMoney(n,b.currency),daily=m(b.dailyMinor),country=esc(countryName(b.country));return '<div class="trip-budget '+(b.overMinor?'over':b.remainingMinor?'under':'full')+'" role="status" data-country="'+b.country+'"><strong>'+t('{from} 至 {to} · {country} · 出差 {n} 天',{from:I18N.fmtDate(lang(),b.from),to:I18N.fmtDate(lang(),b.to),n:b.days,country})+'</strong>'+(b.noLimit?'':'<progress max="'+b.limitMinor+'" value="'+b.totalMinor+'"></progress><p>'+t('餐补总额度 {amount}（{country}每天 {daily}，可跨天使用）',{amount:m(b.limitMinor),daily,country})+'</p>')+'<p>'+t(preview?'本张确认后的预计餐补 {amount}':'整段已确认餐补 {amount}',{amount:m(b.totalMinor)})+'</p>'+(b.noLimit?'':'<p class="budget-reminder">'+budgetReminder(b)+'</p>')+(b.otherCurrencyIds.length?'<p class="budget-reminder">'+t('另有 {n} 张其他货币的餐补发票在这段出差内，未计入额度，请核对',{n:b.otherCurrencyIds.length})+'</p>':'')+'<small>'+(b.noLimit?t('暂未设置{country}的每日餐补标准，只显示累计金额。',{country}):b.overMinor?t('额度已超出，请核对。仍可保存和导出。'):t('按整段累计，单日超过 {daily} 不会单独报超额。',{daily}))+'</small></div>';}
function budgetForDate(date,rows=data.receipts){return P.tripBudgets(rows,data.days,data.tripCountries).find(t=>date>=t.from&&date<=t.to);}
function exportBudget(rows){if(!rows.length)return '';if(exportCategory===P.CATEGORIES[0]){const pounds=rows.filter(r=>P.currencyOf(r)==='GBP');if(!pounds.length||!limitsOn())return '';return P.monthlyTransportBudgets(data.receipts).filter(c=>pounds.some(r=>r.date.slice(0,7)===c.month)).map(c=>cityCard(c)).join('');}if(exportCategory!==P.CATEGORIES[2])return '';const trips=P.tripBudgets(data.receipts,data.days,data.tripCountries).filter(b=>rows.some(r=>r.date>=b.from&&r.date<=b.to)),unmarked=rows.filter(r=>data.days[r.date]!=='business').length;return trips.map(b=>budgetCard(b)).join('')+(unmarked?'<div class="warning">'+t('{n} 张所选餐补发票的日期未标记出差，未计入连续出差额度，请核对日程。',{n:unmarked})+'</div>':'');}
function updateEditorBudget(){const panel=$('#editorBudget');if(!panel)return;panel.innerHTML='';const currency=$('#editCurrency').value;if($('#editCategory').value===P.CATEGORIES[0]){if(!limitsOn()||currency!=='GBP')return;const date=$('#editDate').value;let amountMinor;try{amountMinor=P.minor($('#editAmount').value);}catch{return;}const rows=data.receipts.filter(r=>r.id!==focusId).concat({id:focusId,date,category:P.CATEGORIES[0],amountMinor,confirmed:true}),c=cityForDate(date,rows);if(c)panel.innerHTML=cityCard(c,true);return;}if($('#editCategory').value!==P.CATEGORIES[2])return;const date=$('#editDate').value;let amountMinor;try{amountMinor=P.minor($('#editAmount').value);}catch{return;}const rows=data.receipts.filter(r=>r.id!==focusId).concat({id:focusId,date,category:P.CATEGORIES[2],amountMinor,currency,confirmed:true}),trip=budgetForDate(date,rows);panel.innerHTML=trip?(trip.currency!==currency?'<div class="warning">'+t('这天在{country}出差，餐补按{currency}计算；这张发票是{own}，不计入额度。',{country:esc(countryName(trip.country)),currency:currencyName(trip.currency),own:currencyName(currency)})+'</div>':'')+budgetCard(trip,true):'<div class="notice">'+t('此日期未标记为出差，餐补额度暂未计算。可在日历中设置出差日期。')+'</div>';}
async function markSelectedDay(type){try{setData(await D.mark(selectedDay,selectedDay,type,type==='business'?inheritCountry(selectedDay):undefined));render();toast(t('已标记 {date}：{type}',{date:I18N.fmtDate(lang(),selectedDay),type:t(types[type]||'未标记')}));}catch(e){failure(e);}}
function dayControls(){return '<div class="day-status-controls" role="group" aria-label="'+t('选择当天状态')+'">'+[['business','出差'],['office','办公'],['holiday','休假'],['','清除']].map(([v,label])=>'<button type="button" data-daytype="'+v+'" class="'+v+' '+((data.days[selectedDay]||'')===v?'active':'')+'">'+t(label)+'</button>').join('')+'<button type="button" id="markRange">'+t('批量标记日期范围')+'</button></div>';}
function render() {
  $$('nav [data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
  document.body.dataset.page=tab;
  $('#pageTitle').textContent=t({home:'首页',calendar:'票据日历',inbox:'发票工作台',archive:'归档与回收站',export:'报账导出'}[tab]);
  const recent=tab==='home'?[]:data.receipts.filter(r=>r.confirmed).slice(0,3);
  $('#recentNav').innerHTML=recent.length?'<h3>'+t('近期票据')+'</h3>'+recent.map(r=>'<button aria-label="'+esc(t('近期票据')+' · '+(r.merchant||r.filename)+' · '+(r.date||r.filename))+'" data-recent="'+esc(r.id)+'">'+symbols[P.CATEGORIES.indexOf(r.category)]+'<span>'+esc(r.merchant||r.filename)+'</span></button>').join(''):'';
  $$('[data-recent]').forEach(b=>b.onclick=()=>openReceipt(b.dataset.recent));
  if(tab==='home')renderHome();
  else if(tab==='calendar')renderCalendar();
  else if(tab==='inbox')renderInbox();
  else if(tab==='archive')renderArchive();
  else renderExport();
}

function renderHome(){
  const pending=data.receipts.filter(r=>!r.confirmed);
  const recent=data.receipts.filter(r=>r.confirmed).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4);
  const sm=P.summarize(data.receipts.filter(r=>r.confirmed),{...summaryPrefs(),today,viewMonth:month,lang:lang(),currency:settings.currency});
  const label=sm.period==='thisMonth'?t('本月已确认'):t('已确认金额');
  const tiles=pending.slice(0,2).map(r=>'<button class="home-tile" data-open="'+esc(r.id)+'"><span class="thumb">'+symbols[P.CATEGORIES.indexOf(r.category)]+'</span><span><strong>'+esc(r.merchant||r.filename)+'</strong><small>'+esc(catName(r.category))+'</small><small>'+esc(r.date?I18N.shortDate(lang(),r.date):'')+'</small></span><b>'+money(r.amountMinor,r.currency)+'</b> ›</button>').join('');
  $('#main').innerHTML='<section class="stats"><div class="stat green"><div class="stat-label total-caption">'+(sm.period==='thisMonth'&&sm.category==='all'?label:esc(sm.label)+' · '+esc(sm.categoryLabel)+t(' · 已确认开支'))+'</div><div class="stat-number">'+P.formatTotals(sm.totals,settings.currency)+'</div></div>'+summaryPicker(sm)+'</section>'+
    '<section class="home-block"><div class="home-heading"><h2><button id="viewPending">'+t('待确认')+'<span class="pending-total">'+pending.length+'</span></button></h2><button id="allReceipts">'+t('全部票据')+' ›</button></div>'+
    (pending.length?'<div class="home-tiles">'+tiles+'</div>':'<div class="quiet">'+t('暂时没有待核对的票据')+'</div>')+
    '<div class="home-heading confirmed-heading"><h2>'+t('最近已确认')+'</h2><button id="allConfirmed">'+t('查看全部')+' ›</button></div>'+
    recent.map(r=>'<button class="home-line" data-open="'+esc(r.id)+'">'+symbols[P.CATEGORIES.indexOf(r.category)]+'<strong>'+esc(r.merchant||r.filename)+'</strong><small>'+esc(catName(r.category))+'</small><small>'+esc(I18N.shortDate(lang(),r.date))+'</small><b>'+money(r.amountMinor,r.currency)+'</b> ›</button>').join('')+
    (!recent.length?'<div class="quiet">'+t('暂无已确认票据')+'</div>':'')+'</section>';
  bindHome();
  $$('[data-open]').forEach(b=>b.onclick=()=>openReceipt(b.dataset.open));
}

function bindHome(){
  const inbox=status=>{filter={status,search:'',category:'all'};tab='inbox';render();};
  $('#viewPending').onclick=()=>inbox('pendingAll');
  $('#allReceipts').onclick=()=>inbox('all');
  $('#allConfirmed').onclick=()=>inbox('confirmed');
  // Load only small image previews. PDFs and large originals retain their category icon.
  for(const tile of $$('.home-tile')){
    const r=data.receipts.find(row=>row.id===tile.dataset.open);
    if(!r?.mime?.startsWith('image/')||r.size>6*1024*1024)continue;
    D.read(r.id).then(async source=>{
      if(!tile.isConnected||!source.bytes?.length)return;
      const url=URL.createObjectURL(new Blob([source.bytes],{type:source.mime}));
      try{
        const img=new Image();img.alt='';img.src=url;await img.decode();
        if(tile.isConnected)tile.querySelector('.thumb').replaceChildren(img);
      }finally{URL.revokeObjectURL(url);}
    }).catch(()=>{ /* an unreadable thumbnail must not block access to the record */ });
  }
}

function card(r){return '<article class="receipt-card" data-open="'+r.id+'"><div class="receipt-icon">'+symbols[P.CATEGORIES.indexOf(r.category)]+'</div><div class="receipt-info"><strong>'+esc(r.merchant||r.filename)+'</strong><small>'+esc(catName(r.category))+' · '+badge(r)+'</small></div><div class="receipt-amount">'+money(r.amountMinor,r.currency)+'</div></article>';}
function renderCalendar(){
 const [year,m]=month.split('-').map(Number),start=new Date(year,m-1,1),offset=(start.getDay()+6)%7,days=new Date(year,m,0).getDate();let cells='<div class="day empty"></div>'.repeat(offset);
 for(let i=1;i<=days;i++){const date=month+'-'+String(i).padStart(2,'0'),type=data.days[date]||'',n=data.receipts.filter(r=>r.date===date).length;cells+='<button class="day '+type+' '+(date===selectedDay?'selected':'')+' '+(date===today?'today':'')+'" data-day="'+date+'"><span class="num">'+i+'</span><span class="type">'+(types[type]?t(types[type])+(type==='business'&&countryOf(date)!=='GB'?' '+countryOf(date):''):'')+'</span><span class="count">'+(n?t('{n} 张发票',{n}):'')+'</span></button>';}
 const dayRows=data.receipts.filter(r=>r.date===selectedDay),dayTotal=sumText(dayRows.filter(r=>r.confirmed));
 $('#main').innerHTML='<div class="two-col"><section class="panel"><div class="panel-head"><h2>'+I18N.monthTitle(lang(),year,m)+'</h2><div class="month-controls"><button id="prevMonth" aria-label="'+t('上个月')+'">‹</button><button id="todayMonth" aria-label="'+t('今天')+'">'+t('今天')+'</button><button id="nextMonth" aria-label="'+t('下个月')+'">›</button></div></div><div class="calendar"><div class="weekdays">'+I18N.weekdays(lang(),true).map(v=>'<span>'+v+'</span>').join('')+'</div><div class="calendar-grid">'+cells+'</div><div class="legend"><span><i class="dot business"></i>'+t('出差')+'</span><span><i class="dot office"></i>'+t('办公')+'</span><span><i class="dot holiday"></i>'+t('休假')+'</span></div></div></section><section class="panel"><div class="panel-head"><div><h2>'+I18N.dayTitle(lang(),Number(selectedDay.slice(5,7)),Number(selectedDay.slice(8)))+' <span class="badge">'+(data.days[selectedDay]==='business'?t('出差 · {country}',{country:esc(countryName(countryOf(selectedDay)))}):t(types[data.days[selectedDay]]||'未标记'))+'</span></h2><p class="muted">'+t('{n} 张发票',{n:dayRows.length})+t(' · 已确认 {amount}',{amount:dayTotal})+'</p></div><button class="text-button" id="markDay">'+t('批量标记')+'</button></div>'+dayControls()+window.calendarBudgets(selectedDay,data.receipts,{budgetForDate,limitsOn,P,I18N,t,lang,esc,countryName})+(!budgetForDate(selectedDay)?'<p class="day-status-help">'+t('选择当天状态，或批量标记出差日期并选择国家。餐补按出差国家的每日标准 × 天数累计。')+'</p>':'')+'<div class="day-receipts">'+(dayRows.length?dayRows.map(card).join(''):'<div class="empty-state"><div class="empty-symbol">▦</div>'+t('这一天还没有发票<br>添加票据后，按费用日期显示在日历中。')+'</div>')+'</div></section></div>';
 $('#prevMonth').onclick=()=>changeMonth(-1);$('#nextMonth').onclick=()=>changeMonth(1);$('#todayMonth').onclick=()=>{month=today.slice(0,7);selectedDay=today;render();};
 $('#markDay').onclick=openMark;$('#markRange').onclick=openMark;$$('[data-daytype]').forEach(b=>b.onclick=()=>markSelectedDay(b.dataset.daytype));
 $$('[data-day]').forEach(b=>b.onclick=()=>{selectedDay=b.dataset.day;render();});$$('[data-open]').forEach(b=>b.onclick=()=>openReceipt(b.dataset.open));
}
function changeMonth(n){const [y,m]=month.split('-').map(Number),d=new Date(y,m-1+n,1);month=localDate(d).slice(0,7);selectedDay=month===today.slice(0,7)?today:month+'-01';render();}
function filteredRows(){const q=filter.search.toLowerCase();return data.receipts.filter(r=>(filter.category==='all'||r.category===filter.category)&&(filter.status==='all'||filter.status==='pendingAll'&&!r.confirmed||r.status===filter.status)&&(!q||(r.filename+' '+r.merchant+' '+r.location+' '+r.note).toLowerCase().includes(q)));}
function renderInbox(){
 $('#main').innerHTML='<div class="workbench"><section class="panel table-panel"><div class="toolbar"><input id="search" type="search" placeholder="'+t('搜索商家、文件名、备注')+'" value="'+esc(filter.search)+'"><select id="filterCategory"><option value="all">'+t('全部种类')+'</option>'+P.CATEGORIES.map(c=>'<option value="'+esc(c)+'"'+(filter.category===c?' selected':'')+'>'+esc(catName(c))+'</option>').join('')+'</select><select id="filterStatus">'+[['all','全部状态'],['pendingAll','全部待核对'],['pending','未识别'],['review','待核对'],['confirmed','已确认'],['failed','识别失败']].map(([v,l])=>'<option value="'+v+'"'+(filter.status===v?' selected':'')+'>'+t(l)+'</option>').join('')+'</select></div><div class="batchbar"><label><input type="checkbox" id="selectAll">'+t('全选')+'</label><span id="selectionCount"></span><span class="spacer"></span><button class="light" id="scanSelected">'+t('识别选中')+'</button><button class="text-button danger" id="deleteSelected">'+t('删除')+'</button></div><div class="receipt-list" id="receiptList"></div></section><section class="panel" id="editorPanel"></section></div>';
 $('#search').oninput=e=>{filter.search=e.target.value;renderList();};$('#filterCategory').onchange=e=>{filter.category=e.target.value;renderList();};$('#filterStatus').onchange=e=>{filter.status=e.target.value;renderList();};$('#selectAll').onchange=e=>{for(const r of filteredRows()){if(e.target.checked)selected.add(r.id);else selected.delete(r.id);}renderList();};
 $('#scanSelected').onclick=()=>scanSelected().catch(failure);$('#deleteSelected').onclick=()=>deleteSelected().catch(failure);renderList();renderEditor();
}
function receiptRow(r) {
  return '<div class="list-row '+(r.id===focusId?'focus':'')+'" data-row="'+r.id+'"><input type="checkbox" data-check="'+r.id+'" '+(selected.has(r.id)?'checked':'')+' aria-label="'+esc(t('选择 {name}',{name:r.filename}))+'"><div class="meta"><strong>'+esc(r.merchant||r.filename)+'</strong><small>'+esc(r.date?I18N.fmtDate(lang(),r.date):t('日期待填写'))+' · '+esc(catName(r.category))+'</small></div><div class="row-end"><b>'+money(r.amountMinor,r.currency)+'</b>'+badge(r)+'</div></div>';
}
function renderList() {
  if (tab !== 'inbox') return;
  const rows = filteredRows(), list = $('#receiptList');
  list.innerHTML = rows.length ? rows.map(receiptRow).join('') : '<div class="empty-state"><div class="empty-symbol">▤</div>'+t('这里还没有符合条件的发票<br>点击右上角“批量添加发票”开始。')+'</div>';
  list.onclick = event => {
    if (event.target.closest('[data-check]')) return;
    const row = event.target.closest('[data-row]');
    if (row) openReceipt(row.dataset.row);
  };
  list.onchange = ({target}) => {
    if (!target.matches('[data-check]')) return;
    if (target.checked) selected.add(target.dataset.check);
    else selected.delete(target.dataset.check);
    updateSelection();
  };
  updateSelection();
}
// Status or merchant changes can move a row into/out of the active filter.
// The unfiltered batch keeps stable order, so replace just the finished row.
function refreshScannedRow(id) {
  if (filter.status !== 'all' || filter.category !== 'all' || filter.search) return renderList();
  const receipt = data.receipts.find(r => r.id === id);
  const row = $('#receiptList').querySelector('[data-row="' + CSS.escape(id) + '"]');
  if (!row || !receipt) return renderList();
  row.outerHTML = receiptRow(receipt);
  updateSelection();
}
function updateSelection() {
  if (!$('#selectionCount')) return;
  const visible = filteredRows();
  const count = visible.reduce((n,r) => n + Number(selected.has(r.id)), 0);
  $('#selectAll').checked = count > 0 && count === visible.length;
  $('#selectAll').indeterminate = count > 0 && count < visible.length;
  const valid = data.receipts.filter(r => selected.has(r.id));
  $('#selectionCount').textContent = t('{n} 张',{n:valid.length});
  $('#scanSelected').disabled = scanning || !valid.some(r => !r.confirmed);
  $('#deleteSelected').disabled = scanning || !valid.length;
}
async function openReceipt(id){if(id===focusId&&tab==='inbox')return;if(!await canLeave())return;focusId=id;tab='inbox';dirty=false;render();}
function clearPreview(){previewToken++;if(previewURL){URL.revokeObjectURL(previewURL);previewURL='';}if(previewPDF){previewPDF.destroy().catch(()=>{});previewPDF=null;}}
function transportChoices(category){
  const name=esc(P.TRANSPORT_MERCHANT);
  return '<div id="transportChoices" class="meal-merchants '+(P.isTransport(category)?'':'hidden')+'" role="group" aria-label="'+t('交通常用商家')+'"><p>'+t('交通常用商家')+'</p><div><button type="button" data-transportmerchant="'+name+'">'+name+'</button></div></div>';
}
function amountHint(kind){
  if(kind==='matched')return t('合计与付款一致');
  if(kind==='total')return t('合计栏');
  if(kind==='payment')return t('付款栏');
  return t('其他金额');
}
function merchantChoices(parsed){
  if(!parsed.merchants.length)return '';
  const buttons=parsed.merchants.map(m=>P.merchantLabel(m,lang())).map(name=>
    '<button type="button" data-merchantcandidate="'+esc(name)+'" aria-label="'+esc(t('识别候选：{name}',{name}))+'">'+esc(name)+'</button>').join('');
  return '<div class="date-candidates merchant-candidates" role="group" aria-label="'+t('识别到的商家候选')+'"><p>'+t('识别到的商家 · 点击填写，仍需核对')+'</p><div>'+buttons+'</div></div>';
}
// Subsistence merchant buttons follow the trip country of the receipt; the list can be switched by hand
// for this receipt. That only changes the buttons, never the currency or the calendar.
function euroCountry(code){try{if(code)localStorage.setItem('bz-euro-country',code);const saved=localStorage.getItem('bz-euro-country');return P.TRIP_COUNTRIES.some(c=>c.code===saved)?saved:'';}catch(_){return code||'';}}
let mealPick=null,merchantCountry='';
function mealCountry(date,currency){
  const auto=P.merchantCountry(date,currency,data.days,data.tripCountries);
  return mealPick&&mealPick.id===focusId&&mealPick.auto===auto?mealPick.code:auto||euroCountry();
}
const merchantCountryOptions=selected=>(selected?'':'<option value="">'+t('请选择国家')+'</option>')+P.TRIP_COUNTRIES.map(c=>'<option value="'+c.code+'"'+(c.code===selected?' selected':'')+'>'+esc(countryName(c.code))+'</option>').join('');
function mealMerchantChoices(category,date,currency){
  const code=mealCountry(date,currency),names=code?P.merchantsFor(data.merchants,code).map(m=>esc(P.merchantLabel(m,lang()))):[];
  return '<div id="mealMerchantChoices" data-country="'+code+'" class="meal-merchants '+(category===P.CATEGORIES[2]?'':'hidden')+'" role="group" aria-label="'+t('餐补常用商家')+'"><p>'+t('餐补常用商家 · 点击填写，也可直接输入其他商家')+'</p>'+
    '<select id="mealCountry" aria-label="'+t('商家所在国家')+'">'+merchantCountryOptions(code)+'</select>'+
    (names.length?'<div>'+names.map(m=>'<button type="button" data-mealmerchant="'+m+'">'+m+'</button>').join('')+'</div>':'<p class="merchant-none">'+t(code?'这个国家没有常用商家，可在设置里添加':'选择国家后显示当地常用商家')+'</p>')+'</div>';
}
function refreshMealMerchants(r){
  $('#mealMerchantChoices').outerHTML=mealMerchantChoices($('#editCategory').value,$('#editDate').value,$('#editCurrency').value);
  bindFieldChoices(r);
}
// Leave the buttons alone while typing; rebuild them only when the country really changes.
function syncMealMerchants(r){if($('#mealMerchantChoices').dataset.country!==mealCountry($('#editDate').value,$('#editCurrency').value))refreshMealMerchants(r);}
// Settings: the same list, with a way to add and remove merchants for any country.
function renderMerchantSettings(){
  const code=merchantCountry||(merchantCountry=P.merchantCountry(today,settings.currency,data.days,data.tripCountries)||euroCountry()||'GB');
  $('#merchantCountry').innerHTML=merchantCountryOptions(code);
  $('#merchantList').innerHTML=P.merchantsFor(data.merchants,code).map(m=>{const name=P.merchantLabel(m,lang());return '<span>'+esc(name)+'<button type="button" data-removemerchant="'+esc(m)+'" aria-label="'+esc(t('删除商家 {name}',{name}))+'">×</button></span>';}).join('');
  $('#restoreMerchants').classList.toggle('hidden',!P.hasHiddenMerchants(data.merchants,code));
  $$('[data-removemerchant]').forEach(b=>b.onclick=()=>changeMerchants((saved,c)=>P.removeMerchant(saved,c,b.dataset.removemerchant)));
}
// Unsaved edits in the open receipt stay as they are: only its merchant buttons are redrawn.
async function changeMerchants(change){
  try{setData(await D.merchants(change(data.merchants,merchantCountry)));}catch(e){failure(e);return false;}
  renderMerchantSettings();if($('#mealMerchantChoices')&&current())refreshMealMerchants(current());return true;
}
async function addMerchant(){if(await changeMerchants((saved,code)=>P.addMerchant(saved,code,$('#merchantName').value)))$('#merchantName').value='';$('#merchantName').focus();}
function dateChoices(parsed){const candidates=parsed.dateCandidates.filter(c=>c.eligible).slice(0,8);return candidates.length?'<div class="date-candidates" role="group" aria-label="'+t('候选费用日期')+'"><p>'+t('识别到的日期 · 点击填写，仍需核对')+'</p><div>'+candidates.map(c=>'<button type="button" data-datecandidate="'+c.date+'" title="'+esc(c.source)+'"><span>'+esc(I18N.fmtDate(lang(),c.date))+'</span><small>'+esc(t(c.kind))+(c.corrected?t(' · 已修正'):'')+'</small></button>').join('')+'</div></div>':'';}
function amountChoices(parsed,currency){const amounts=parsed.amounts;return amounts.length?'<div class="date-candidates amount-candidates" role="group" aria-label="'+t('候选实付金额')+'"><p>'+t('识别到的金额 · 点击填写，仍需核对')+'</p><div>'+amounts.map(value=>'<button type="button" data-amountcandidate="'+esc(value)+'"><span>'+P.CURRENCY_SYMBOLS[currency]+esc(value)+'</span><small>'+amountHint(parsed.amountKinds[value])+'</small></button>').join('')+'</div></div>':'';}
// A date on a marked trip day switches the form to that country's currency (the user can change it back).
// No exchange rates yet: renminbi is only for trips to China. Elsewhere the form goes back to the trip's currency.
function yuanGuard(r){const date=$('#editDate').value,currency=$('#editCurrency').value==='CNY'?P.yuanReplacement(date,data.days,data.tripCountries):'';if(!currency)return false;$('#editCurrency').value=currency;currencyChanged(r);dirty=true;toast(t('汇率功能还未上线，人民币目前只能用于中国出差。这天在{country}出差，已改为按{currency}记录，金额不会换算，请核对。',{country:countryName(countryOf(date)),currency:currencyName(currency)}));return true;}
function followTrip(r){if(yuanGuard(r))return;const currency=P.tripCurrencyOn($('#editDate').value,data.days,data.tripCountries);if(!currency||currency===$('#editCurrency').value)return;$('#editCurrency').value=currency;currencyChanged(r);toast(t('这天在{country}出差，已改为按{currency}记录',{country:countryName(countryOf($('#editDate').value)),currency:currencyName(currency)}));}
const amountLabel=currency=>t('金额 · {currency}',{currency:currencyName(currency)}),isCurrencyWarning=w=>String(w).startsWith('票据上的金额标着');
// The "other currency on this receipt" warning follows the currency chosen in the form, not the one at scan time.
function warningsHtml(r,parsed){const list=(r.warnings||[]).filter(w=>!isCurrencyWarning(w)&&(w!==P.YUAN_TRIP_NOTICE||parsed.currency!=='CNY')).concat(r.ocrText?parsed.warnings.filter(isCurrencyWarning):[]);return list.length?'<div class="warning">'+list.map(w=>esc(tr(w))).join('<br>')+'</div>':'';}
function bindAmountChoices(){$$('[data-amountcandidate]').forEach(button=>button.onclick=()=>{$('#editAmount').value=button.dataset.amountcandidate;$('#editConfirmed').checked=false;dirty=true;updateEditorBudget();});}
function bindFieldChoices(r){
 // Switching the merchant country is not an edit of the receipt, so it must not reach the form's own handlers.
 $('#mealCountry').oninput=e=>e.stopPropagation();
 $('#mealCountry').onchange=e=>{
   e.stopPropagation();const code=e.target.value,auto=P.merchantCountry($('#editDate').value,$('#editCurrency').value,data.days,data.tripCountries);
   mealPick={id:focusId,auto,code};if(!auto)euroCountry(code);refreshMealMerchants(r);
 };
 $$('[data-mealmerchant],[data-transportmerchant],[data-merchantcandidate]').forEach(button=>button.onclick=()=>{
   const {mealmerchant,transportmerchant,merchantcandidate}=button.dataset;
   $('#editMerchant').value=mealmerchant||transportmerchant||merchantcandidate;$('#editConfirmed').checked=false;dirty=true;updateEditorBudget();});
 $$('[data-datecandidate]').forEach(button=>button.onclick=()=>{$('#editDate').value=button.dataset.datecandidate;$('#editConfirmed').checked=false;dirty=true;followTrip(r);syncMealMerchants(r);updateEditorBudget();});
}
// Shop names and short dates are also read by the rules of the chosen currency.
function refreshFieldChoices(r,parsed){
 $('#editForm .merchant-candidates')?.remove();$('#editMerchant').closest('label').insertAdjacentHTML('afterend',merchantChoices(parsed));
 $('#editDate').parentElement.querySelector('.date-candidates')?.remove();$('#editDate').insertAdjacentHTML('afterend',dateChoices(parsed));
 if(!$('#editMerchant').value&&parsed.merchant)$('#editMerchant').value=P.merchantLabel(parsed.merchant,lang());
 bindFieldChoices(r);
}
function currencyChanged(r){const currency=$('#editCurrency').value,parsed=P.parse(r.ocrText||'',{currency});$('#editAmountLabel').textContent=amountLabel(currency);$('.amount-candidates')?.remove();$('#editAmount').insertAdjacentHTML('afterend',amountChoices(parsed,currency));bindAmountChoices();refreshFieldChoices(r,parsed);$('#editorWarnings').innerHTML=warningsHtml(r,parsed);$('#editConfirmed').checked=false;if(parsed.amount&&!$('#editAmount').value)$('#editAmount').value=parsed.amount;}
function renderEditor(){
 clearPreview();const r=current();if(!r){$('#editorPanel').innerHTML='<div class="empty-state" style=""><div class="empty-symbol">▧</div>'+t('选择左侧发票开始核对<br>原件预览、识别文字和可编辑信息会显示在这里。')+'</div>';return;}
 const currency=P.currencyOf(r),parsed=P.parse(r.ocrText||'',{currency});
 $('#editorPanel').innerHTML='<div class="editor"><div class="editor-head"><h2>'+esc(r.filename)+'</h2>'+badge(r)+'</div><div class="preview" id="preview"><span class="muted small">'+t('正在加载原件…')+'</span></div><div class="preview-tools"><span>'+t('原始附件 · {size} KB',{size:(r.size/1024).toFixed(0)})+'</span><div><button id="previewPrev">‹</button><span id="previewLabel">1 / 1</span><button id="previewNext">›</button></div></div><form id="editForm"><div class="form-grid"><label>'+t('费用日期')+'<input id="editDate" type="date" value="'+esc(r.date)+'">'+dateChoices(parsed)+'</label><label><span id="editAmountLabel">'+amountLabel(currency)+'</span><input id="editAmount" type="text" inputmode="decimal" placeholder="'+t('例如 24.80')+'" value="'+(r.amountMinor===null?'':P.money(r.amountMinor))+'"></label></div><div class="form-grid"><label>'+t('费用种类')+'<select id="editCategory">'+P.CATEGORIES.map(c=>'<option value="'+esc(c)+'"'+(c===r.category?' selected':'')+'>'+esc(catName(c))+'</option>').join('')+'</select></label><label>'+t('货币')+'<select id="editCurrency">'+P.CURRENCIES.map(c=>'<option value="'+c+'"'+(c===currency?' selected':'')+'>'+currencyName(c)+'</option>').join('')+'</select></label></div><div class="form-grid"><label>'+t('商家 / 消费地点')+'<input id="editMerchant" maxlength="150" value="'+esc(r.merchant)+'" placeholder="'+t('例如 Tesco')+'"></label><label>'+t('所在地')+'<input id="editLocation" maxlength="200" value="'+esc(r.location)+'" placeholder="'+t('例如 London')+'"></label></div><label>'+t('备注')+'<textarea id="editNote" maxlength="2000" placeholder="'+t('用途、同行人或其他说明')+'">'+esc(r.note)+'</textarea></label><div id="editorBudget"></div><div id="editorWarnings">'+warningsHtml(r,parsed)+'</div><label class="check-label"><input type="checkbox" id="editConfirmed" '+(r.confirmed?'checked':'')+'>'+t('我已对照原件核对日期、金额、商家与种类。确认后可用于导出报账。')+'</label><div class="editor-actions"><button type="button" class="light" id="saveDraft">'+t('保存待核对')+'</button><button type="submit" class="primary" id="saveReceipt">'+t('保存并查看下一张')+'</button></div><details class="ocr-text"><summary>'+t('查看识别出的原始文字')+'</summary><pre>'+esc(r.ocrText||t('尚未识别。可勾选左侧发票，点击“识别选中”；也可以直接手动填写。'))+'</pre></details></form></div>';
 const merchantField=$('#editMerchant').closest('label');
 $('#editForm').prepend(merchantField);
 merchantField.insertAdjacentHTML('afterend',merchantChoices(parsed)+mealMerchantChoices(r.category,r.date,currency)+transportChoices(r.category));
 $('#editForm').oninput=()=>{dirty=true;updateEditorBudget();};$('#editForm').onchange=e=>{dirty=true;if(e.target.id==='editDate')followTrip(r);if(e.target.id==='editCategory'){
   $('#mealMerchantChoices').classList.toggle('hidden',e.target.value!==P.CATEGORIES[2]);
   $('#transportChoices').classList.toggle('hidden',!P.isTransport(e.target.value));
 }if(e.target.id==='editCurrency'&&!yuanGuard(r))currencyChanged(r);syncMealMerchants(r);updateEditorBudget();};$('#editForm').onsubmit=e=>{e.preventDefault();saveCurrent(false,true).catch(failure);};$('#saveDraft').onclick=()=>saveCurrent(true,false).catch(failure);
 $('#editAmount').insertAdjacentHTML('afterend',amountChoices(parsed,currency));
 const openViewer=()=>D.preview(r.id).catch(failure);$('#preview').setAttribute('role','button');$('#preview').setAttribute('aria-label',t('在独立窗口查看原件，可缩放和旋转'));$('#preview').tabIndex=0;$('#preview').onclick=openViewer;$('#preview').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openViewer();}};
 $('.preview-tools>span').insertAdjacentHTML('beforeend',' <button type="button" class="text-button" id="openReceiptViewer">'+t('查看大图')+'</button>');$('#openReceiptViewer').onclick=openViewer;
 bindAmountChoices();
 bindFieldChoices(r);
 updateEditorBudget();
 loadPreview(r).catch(e=>{if($('#preview'))$('#preview').textContent=t('无法预览：{message}',{message:e.message});});
}
function fields(draft){return {date:$('#editDate').value,amount:$('#editAmount').value,category:$('#editCategory').value,currency:$('#editCurrency').value,merchant:$('#editMerchant').value,location:$('#editLocation').value,note:$('#editNote').value,confirmed:!draft&&$('#editConfirmed').checked};}
async function saveCurrent(draft,next){
 if(pendingSave||!current())return;
 if(!draft&&!$('#editConfirmed').checked){
  toast(t('请勾选核对确认；或点击“保存待核对”保留修改。'));
  return;
 }
 if(yuanGuard(current())){updateEditorBudget();return;}
 const form=$('#editForm'), values=fields(draft);
 form.inert=true;
 form.setAttribute('aria-busy','true');
 try{
  pendingSave=persistReceipt(focusId,values,next);
  await pendingSave;
 }finally{
  pendingSave=null;
  form.inert=false;
  form.removeAttribute('aria-busy');
 }
}
async function persistReceipt(id,values,next){
 const result=await D.save(id,values);
 setData(result);
 dirty=false;
 const saved=data.receipts.find(r=>r.id===id);
 const on=limitsOn()&&saved?.confirmed&&P.currencyOf(saved)==='GBP';
 const meal=saved?.confirmed&&saved.category===P.CATEGORIES[2]?budgetForDate(saved.date):null;
 const trip=meal&&meal.currency===P.currencyOf(saved)?meal:null;
 const city=on&&saved.category===P.CATEGORIES[0]?cityForDate(saved.date):null;
 toast(t(values.confirmed?'发票已确认保存':'修改已保存，仍需核对')+
  (trip?t('；')+budgetReminder(trip):city?t('；')+cityReminder(city):''));
 if(next){
  const remaining=filteredRows().find(r=>!r.confirmed&&r.id!==id);
  if(remaining)focusId=remaining.id;
 }
 renderList();
 renderEditor();
}
async function loadPDF(bytes){return pdfjs.getDocument({data:bytes,cMapUrl:new URL('../vendor/cmaps/',location.href).href,cMapPacked:true,standardFontDataUrl:new URL('../vendor/standard_fonts/',location.href).href,wasmUrl:new URL('../vendor/wasm/',location.href).href,isEvalSupported:false}).promise;}
async function drawPDF(pdf,n,max){const page=await pdf.getPage(n),base=page.getViewport({scale:1}),scale=Math.min(max/base.width,max/base.height,3),viewport=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;return canvas;}
async function loadPreview(r){const token=previewToken,result=await D.read(r.id);if(token!==previewToken)return;previewPage=1;if(result.mime==='application/pdf'){const doc=await loadPDF(result.bytes);if(token!==previewToken){await doc.destroy();return;}previewPDF=doc;const draw=async()=>{const page=previewPage,canvas=await drawPDF(doc,page,1400);if(token!==previewToken||page!==previewPage)return;$('#preview').replaceChildren(canvas);$('#previewLabel').textContent=page+' / '+doc.numPages;$('#previewPrev').disabled=page===1;$('#previewNext').disabled=page===doc.numPages;};if(doc.numPages>1&&doc.numPages<=MAX_SPLIT_PAGES&&!r.confirmed&&!r.archivedAt)addSplitButton(r.id);$('#previewPrev').onclick=()=>{if(previewPage>1){previewPage--;draw().catch(failure);}};$('#previewNext').onclick=()=>{if(previewPage<doc.numPages){previewPage++;draw().catch(failure);}};await draw();}
 else{previewURL=URL.createObjectURL(new Blob([result.bytes],{type:result.mime}));const img=new Image();img.alt=t('发票原件');img.src=previewURL;$('#preview').replaceChildren(img);$('#previewPrev').disabled=true;$('#previewNext').disabled=true;}}
// ---------- multi-page PDF: every page can be a different receipt ----------
function addSplitButton(id){
  if($('#splitReceipt'))return;
  $('.preview-tools>span').insertAdjacentHTML('beforeend',' <button type="button" class="text-button" id="splitReceipt">'+t('拆分 PDF')+'</button>');
  $('#splitReceipt').onclick=async()=>{
    if(scanning){toast(t('请等待识别完成或先停止后续识别'));return;}
    if(await canLeave())await offerSplits([id]);
  };
}
// Save only the ticked page numbers, scoped to this copy of the PDF.
const splitKey=id=>'bz-split-joins:'+id;
function forgetSplit(id){try{localStorage.removeItem(splitKey(id));}catch(_){}}
function askSplit(r,pdf,fresh){
  const dialog=$('#splitDialog'),pages=$('#splitPages'),count=pdf.numPages;
  $('#splitTitle').textContent=t('这份 PDF 共 {n} 页',{n:count});
  $('#splitDiscard').classList.toggle('hidden',!fresh);
  $('#splitSkipHint').classList.toggle('hidden',!fresh);
  $('#closeSplit').setAttribute('aria-label',fresh?t('不导入这份 PDF'):t('关闭'));
  $('#splitName').textContent=r.filename+' · '+catName(r.category);
  $('#splitReset').classList.toggle('hidden',!(r.date||r.merchant||r.amountMinor!==null));
  pages.innerHTML=Array.from({length:count},(_,i)=>i+1).map(n=>'<div class="split-page" data-page="'+n+'"><button type="button" class="split-thumb" aria-label="'+t('放大第 {n} 页',{n})+'"></button><strong>'+t('第 {n} 页',{n})+'</strong>'+(n>1?'<label><input type="checkbox" data-join="'+n+'">'+t('接上一页')+'</label>':'')+'</div>').join('');
  const sizes=()=>{const out=[1];for(let n=2;n<=count;n++)if(pages.querySelector('[data-join="'+n+'"]').checked)out[out.length-1]++;else out.push(1);return out;};
  const refresh=()=>{
    const n=sizes().length;
    $('#splitApply').textContent=t('拆成 {n} 张并逐张识别',{n});$('#splitApply').disabled=n<2;
    for(const box of pages.querySelectorAll('[data-join]'))box.closest('.split-page').classList.toggle('joined',box.checked);
  };
  const boxes=[...pages.querySelectorAll('[data-join]')];
  try{
    const joined=new Set(JSON.parse(localStorage.getItem(splitKey(r.id))));
    for(const box of boxes)box.checked=joined.has(Number(box.dataset.join));
  }catch(_){ /* A missing or invalid selection defaults to one receipt per page. */ }
  pages.onchange=()=>{
    const joined=boxes.filter(box=>box.checked).map(box=>Number(box.dataset.join));
    try{localStorage.setItem(splitKey(r.id),JSON.stringify(joined));}catch(_){}
    refresh();
  };
  pages.onclick=e=>e.target.closest('.split-thumb')?.parentElement.classList.toggle('zoomed');
  refresh();dialog.showModal();pages.scrollTop=0;$('#splitApply').focus();
  (async()=>{for(let n=1;n<=count&&dialog.open;n++){const canvas=await drawPDF(pdf,n,900);pages.querySelector('[data-page="'+n+'"] .split-thumb')?.replaceChildren(canvas);}})().catch(()=>{ /* the pages can still be split without a thumbnail */ });
  return new Promise(resolve=>{
    const done=value=>{dialog.oncancel=null;dialog.close();pages.replaceChildren();resolve(value);};
    $('#splitApply').onclick=()=>done(sizes());
    $('#splitWhole').onclick=()=>done('whole');
    const cancel=()=>done(fresh?'skip':null);
    $('#splitDiscard').onclick=$('#closeSplit').onclick=cancel;
    dialog.oncancel=e=>{e.preventDefault();cancel();};
  });
}
// Asks about each multi-page PDF in turn, then reads everything in the batch once any of them was split.
async function offerSplits(ids,{fresh=false}={}){
  if(splitting)return;
  splitting=true;
  const batch=new Set(ids);let split=0,duplicates=0,discarded=0;
  try{
    for(const id of ids){
      const r=data.receipts.find(x=>x.id===id);
      if(r?.mime!=='application/pdf'||r.confirmed)continue;
      let pdf,sizes=null;
      try{pdf=await loadPDF((await D.read(id)).bytes);}catch{continue;} // stays as imported; the preview shows the reason
      try{if(pdf.numPages>1&&pdf.numPages<=MAX_SPLIT_PAGES)sizes=await askSplit(r,pdf,fresh);}finally{await pdf.destroy();}
      if(!sizes)continue;
      if(sizes==='whole'){forgetSplit(id);continue;}
      if(sizes==='skip'&&fresh){
        // Only IDs returned in this import's added list may be discarded here.
        try{
          setData(await D.remove([id]));
          forgetSplit(id);batch.delete(id);discarded++;
          if(focusId===id)focusId='';
        }catch(e){failure(e);}
        continue;
      }
      $('#activity').classList.remove('hidden');$('#stopScan').classList.add('hidden');$('#scanProgress').removeAttribute('value');
      $('#activityTitle').textContent=t('正在拆分 PDF…');$('#activityText').textContent=r.filename;
      try{
        const result=await D.splitPdf(id,sizes);
        forgetSplit(id);selected.delete(id);batch.delete(id);
        for(const added of result.added){selected.add(added);batch.add(added);}
        if(focusId===id)focusId=result.added[0]||'';
        split+=result.added.length;duplicates+=result.duplicates;
        setData(result.data);
      }catch(e){failure(e);}
      finally{$('#activity').classList.add('hidden');}
    }
  }finally{splitting=false;}
  if(!split&&!duplicates&&!discarded)return;
  dirty=false;
  const rows=data.receipts.filter(r=>batch.has(r.id)&&!r.confirmed);
  if(!rows.some(r=>r.id===focusId))focusId=rows[0]?.id||'';
  tab='inbox';render();
  const skipped=[discarded&&t('已跳过 {n} 份 PDF',{n:discarded}),duplicates&&t('{n} 张与已有发票重复，已跳过',{n:duplicates})].filter(Boolean).join(t('；'));
  if(!split){toast(skipped);return;}
  toast(t('已拆成 {n} 张发票，正在逐张识别',{n:split})+(skipped?t('；')+skipped:''));
  await scanSelected(rows.map(r=>r.id));
}
async function recognizeReceipt(id) {
  const source = await D.read(id);
  const currency = P.currencyOf(data.receipts.find(r => r.id === id));
  return recognizeSource(source, currency, D.ocr, loadPDF, drawPDF);
}
async function scanSelected(wanted=[...selected]){if(scanning)return;if(dirty){toast(t('请先保存右侧修改，再开始批量识别。'));return;}const ids=wanted.filter(id=>data.receipts.some(r=>r.id===id&&!r.confirmed));if(!ids.length){toast(t('请选择尚未确认的发票'));return;}scanning=true;stopRequested=false;$('#activity').classList.remove('hidden');$('#stopScan').classList.remove('hidden');updateSelection();let done=0,failed=0,engineUnavailable=false;
 try{for(const id of ids){if(stopRequested)break;const r=data.receipts.find(x=>x.id===id);if(!r||r.confirmed)continue;$('#scanProgress').max=ids.length;$('#scanProgress').value=done;$('#editorPanel')?.classList.toggle('is-scanning',id===focusId);$('#activityTitle').textContent=t('正在识别 {i} / {n}',{i:done+1,n:ids.length});$('#activityText').textContent=t('{name} · 识别完成后请人工核对',{name:r.filename});
 try{const result=await recognizeReceipt(id);setData(await D.recognized(id,result));}catch(e){failed++;engineUnavailable=String(e.message||e).includes('[OCR_RUNTIME_UNAVAILABLE]');setData(await D.recognized(id,{error:engineUnavailable?'本地识别引擎无法启动，批量识别已暂停。请关闭所有报账窗口并重新打开新版后重试；原件仍保留。':'识别失败，原件已保留，可以手工填写。'+e.message}));}
 done++;$('#scanProgress').value=done;if(tab==='inbox'){refreshScannedRow(id);if(focusId===id&&!dirty){renderEditor();$('#editForm')?.classList.add('filled');}}if(engineUnavailable)break;}
 }finally{scanning=false;$('#editorPanel')?.classList.remove('is-scanning');$('#activity').classList.add('hidden');if(tab==='inbox')updateSelection();else if(tab==='home'||tab==='calendar')render();toast(engineUnavailable?t('识别引擎无法启动，已暂停批量识别。请关闭所有报账窗口并重新打开新版后重试；其余票据仍保留。'):t('已处理 {n} 张',{n:done})+(failed?t('，其中 {n} 张识别失败，可手动填写',{n:failed}):t('，请核对候选信息后保存'))+(stopRequested?t('；后续识别已停止'):''));}}
async function deleteSelected(){if(scanning)return;const ids=[...selected].filter(id=>data.receipts.some(r=>r.id===id));if(!ids.length)return;if(!await ask(t('删除 {n} 张发票？',{n:ids.length}),t('这会删除所选发票的信息和本机原件。建议先备份。'),t('确认删除')))return;setData(await D.remove(ids));ids.forEach(id=>{selected.delete(id);forgetSplit(id);});if(ids.includes(focusId)){focusId='';dirty=false;}render();}
function exportRows(){return data.receipts.filter(r=>r.confirmed&&r.category===exportCategory&&(!exportFrom||r.date>=exportFrom)&&(!exportTo||r.date<=exportTo)).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));}
function resetExportSelection(){exportIds=new Set(exportRows().map(r=>r.id));lastExport=null;}
function renderExport(){
 const rows=exportRows(),picked=rows.filter(r=>exportIds.has(r.id));
 $('#main').innerHTML='<div class="steps"><span class="current"><b>1</b>'+t('选择费用种类')+'</span><i>→</i><span class="'+(exportCategory?'current':'')+'"><b>2</b>'+t('选择日期与发票')+'</span><i>→</i><span><b>3</b>PDF + Excel</span></div><section class="panel export-panel"><h2>'+t('这次报销哪一类费用？')+'</h2><p class="muted small">'+t('先按种类整理，再挑选这次需要报销的日期和发票。')+'</p><div class="category-grid">'+categoryButtons(exportCategory,'exportcat',true)+'</div>'+(exportCategory?'<div class="export-filters"><label>'+t('开始日期')+'<input type="date" id="exportFrom" value="'+exportFrom+'"></label><span class="muted">'+t('至')+'</span><label>'+t('结束日期')+'<input type="date" id="exportTo" value="'+exportTo+'"></label><span class="small muted">'+t('包含开始和结束当天 · 仅显示已确认发票')+'</span></div><div class="export-summary"><div><strong>'+sumText(picked)+'</strong><p>'+t('已勾选 {n} 张 / 共 {total} 张 · {category}',{n:picked.length,total:rows.length,category:esc(catName(exportCategory))})+'</p></div><button id="generateExport" class="primary" '+(!picked.length?'disabled':'')+'>'+t('生成 PDF + Excel ↗')+'</button></div>'+exportBudget(picked)+exportNamesHint(exportCategory,exportFrom,exportTo)+(lastExport?'<div class="success-box"><strong>'+t('已导出 {n} 张发票，共 {pages} 页',{n:lastExport.count,pages:lastExport.pages})+'</strong>'+esc(lastExport.pdfName)+'<br>'+esc(lastExport.xlsxName)+'<br><button class="text-button" id="openExport">'+t('打开导出文件夹 →')+'</button></div>':'')+'<table><thead><tr><th><input type="checkbox" id="exportAll" '+(rows.length&&rows.every(r=>exportIds.has(r.id))?'checked':'')+' aria-label="'+t('全选导出发票')+'"></th><th>'+t('日期')+'</th><th>'+t('商家 / 消费地点')+'</th><th>'+t('所在地')+'</th><th>'+t('原文件名')+'</th><th class="amount">'+t('金额')+'</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><input type="checkbox" data-exportid="'+r.id+'" '+(exportIds.has(r.id)?'checked':'')+' aria-label="'+esc(t('导出 {name}',{name:r.filename}))+'"></td><td>'+esc(I18N.fmtDate(lang(),r.date))+'</td><td>'+esc(r.merchant)+'</td><td>'+esc(r.location||'—')+'</td><td>'+esc(r.filename)+'</td><td class="amount">'+money(r.amountMinor,r.currency)+'</td></tr>').join('')+'</tbody></table>'+(!rows.length?'<div class="empty-state">'+t('当前分类与日期范围内没有已确认发票。<br>先在工作台核对并确认，或调整日期范围。')+'</div>':'')+'<p class="export-hint">'+t('PDF 按日期合并完整原件；Excel 包含日期、种类、商家、金额、货币、备注和对应 PDF 页码，不同货币分别合计。<br>同一批次同时生成两个文件，原件和本地发票记录仍会保留。')+'</p>':'<div class="empty-state">'+t('选择上方一种费用后，再选择日期范围。')+'</div>')+'</section>';
 $$('[data-exportcat]').forEach(b=>b.onclick=()=>{exportCategory=P.CATEGORIES[Number(b.dataset.exportcat)];const dates=data.receipts.filter(r=>r.confirmed&&r.category===exportCategory).map(r=>r.date).sort();exportFrom=dates[0]||today.slice(0,7)+'-01';exportTo=dates.at(-1)||today;resetExportSelection();renderExport();});
 if(!exportCategory)return;$('#exportFrom').onchange=e=>{exportFrom=e.target.value;resetExportSelection();renderExport();};$('#exportTo').onchange=e=>{exportTo=e.target.value;resetExportSelection();renderExport();};$('#exportAll').onchange=e=>{exportIds=e.target.checked?new Set(rows.map(r=>r.id)):new Set();renderExport();};$$('[data-exportid]').forEach(b=>b.onchange=()=>{if(b.checked)exportIds.add(b.dataset.exportid);else exportIds.delete(b.dataset.exportid);renderExport();});$('#generateExport').onclick=()=>generateExport().catch(failure);if($('#openExport'))$('#openExport').onclick=()=>D.openExport().catch(failure);
}
async function generateExport(){if(!P.validDate(exportFrom)||!P.validDate(exportTo)||exportTo<exportFrom){toast(t('请选择有效的开始与结束日期'));return;}const button=$('#generateExport');button.disabled=true;button.textContent=t('正在生成…');try{const result=await D.export({category:exportCategory,from:exportFrom,to:exportTo,ids:[...exportIds]});if(result){lastExport=result;toast(t('已生成 PDF 和 Excel，保存在所选文件夹的新报账子文件夹中'));if(await ask(t('是否归档本次导出的发票？'),t('仅为本次成功导出的 {n} 张发票增加归档标记，原件、日常列表和餐补统计仍保留。',{n:result.count}),t('归档'))){setData(await D.archiveExport());toast(t('本次导出的发票已归档'));}}}finally{if(tab==='export')renderExport();}}
function renderArchive() {
  window.renderReceiptArchive($('#main'),{
    active:data.receipts.filter(r=>r.archivedAt),trash:data.trash||[],card,esc,t,ask,fail:failure,
    detail:r=>'<strong>'+esc(r.merchant||r.filename)+' · '+money(r.amountMinor,r.currency)+'</strong><p>'+esc(r.date?I18N.fmtDate(lang(),r.date):'')+' · '+esc(catName(r.category))+t(' · 到期时间 {time}',{time:esc(I18N.dateTime(lang(),r.deletedAt+30*86400000))})+'</p>',
    apply:async(action,ids)=>{
      setData(await D[action](ids));
      ids.forEach(id=>selected.delete(id));
      if(ids.includes(focusId))focusId='';
      if(tab==='archive')renderArchive();
      toast(t({trash:'已移入回收站，可在 30 天内恢复',recover:'已恢复到归档区',unarchive:'已取消归档，发票仍保留',purgeTrash:'已永久删除'}[action]));
    }
  });
  $$('[data-open]').forEach(b=>b.onclick=()=>openReceipt(b.dataset.open));
}
function openMark(){$('#markFrom').value=selectedDay;$('#markTo').value=selectedDay;$('#markDays').value=1;$('#markType').value=data.days[selectedDay]||'business';$('#markCountry').innerHTML=countryOptions(inheritCountry(selectedDay));markTypeChanged();$('#markDialog').showModal();}
// "Am I travelling, where, and for how many days": the day count and the end date stay in step.
function markTypeChanged(){const trip=$('#markType').value==='business';$('#markCountryField').classList.toggle('hidden',!trip);const c=P.tripCountry($('#markCountry').value);$('#markDaily').textContent=trip?t(c.dailyMinor?'{country}出差每天餐补上限 {daily}，按{currency}计算':'{country}出差按{currency}记录，暂未设置每日餐补标准，只显示累计金额。',{country:countryName(c.code),daily:P.formatMoney(c.dailyMinor,c.currency),currency:currencyName(c.currency)}):'';}
function markRangeChanged(){const f=$('#markFrom').value,to=$('#markTo').value;$('#markDays').value=P.validDate(f)&&P.validDate(to)&&to>=f?Math.round((Date.parse(to)-Date.parse(f))/86400000)+1:'';}
function markDaysChanged(){const n=Number($('#markDays').value),f=$('#markFrom').value;if(P.validDate(f)&&Number.isInteger(n)&&n>=1&&n<=731)$('#markTo').value=new Date(Date.parse(f+'T00:00:00Z')+(n-1)*86400000).toISOString().slice(0,10);}
$('#markType').onchange=markTypeChanged;$('#markCountry').onchange=markTypeChanged;$('#markTo').onchange=markRangeChanged;$('#markDays').oninput=markDaysChanged;$('#markFrom').onchange=()=>{if($('#markDays').value)markDaysChanged();else markRangeChanged();};
function updateImportCategories(){$('#importCategories').innerHTML=categoryButtons(importCategory,'importcat');$$('[data-importcat]').forEach(b=>b.onclick=()=>{if(importing)return;importCategory=P.CATEGORIES[Number(b.dataset.importcat)];updateImportCategories();});$('#chooseFiles').disabled=importing||!importCategory;$('#chooseFiles').textContent=importing?t('正在导入…'):pendingImport.length?t('导入这 {n} 张发票',{n:pendingImport.length}):pastePending?t('导入剪贴板图片'):t('选择文件（可多选）');
 $('#pendingFiles').classList.toggle('hidden',!pendingImport.length);$('#pendingFileCount').textContent=t('待导入 {n} 张',{n:pendingImport.length});
 $('#pendingFileList').innerHTML=pendingImport.map((f,i)=>'<li><span>'+esc(f.name||t('微信图片'))+'</span><button type="button" class="text-button danger" data-removeimport="'+i+'" '+(importing?'disabled':'')+' aria-label="'+esc(t('移除待导入文件 {name}',{name:f.name||t('微信图片')}))+'">'+t('移除')+'</button></li>').join('');
 $$('[data-removeimport]').forEach(b=>b.onclick=()=>{if(importing)return;pendingImport.splice(Number(b.dataset.removeimport),1);updateImportCategories();});$('#clearPendingFiles').disabled=importing;
 $('#pasteImage').disabled=importing||pendingImport.length>0;
}
async function imported(result){if(!result)return [];pendingImport=[];pastePending=false;setData(result.data);for(const id of result.added)selected.add(id);focusId=result.added[0]||focusId;filter={category:'all',status:'all',search:''};tab='inbox';dirty=false;$('#importDialog').close();render();const messages=[t('已导入 {n} 张发票',{n:result.added.length})];if(result.duplicates.length)messages.push(t('{n} 个重复文件已跳过',{n:result.duplicates.length}));if(result.errors.length)messages.push(result.errors.map(e=>e.name+t('：')+tr(e.message)).join('\n'));toast(messages.join(t('；')));return result.added;}
async function chooseFiles(){if(importing)return;if(!importCategory){toast(t('请先选择费用种类'));return;}importing=true;$('#dropZone').classList.add('processing');const batch=[...pendingImport],category=importCategory;let added=[];updateImportCategories();try{added=await imported(batch.length?await D.drop(batch,category,t('微信图片')):pastePending?await D.paste(category):await D.choose(category));}finally{importing=false;$('#dropZone').classList.remove('processing');updateImportCategories();}await offerSplits(added,{fresh:true});}
$('#addBtn').onclick=async()=>{if(scanning){toast(t('请等待识别完成或先停止后续识别'));return;}if(!await canLeave())return;pendingImport=[];pastePending=false;updateImportCategories();$('#importDialog').showModal();};$('#chooseFiles').onclick=()=>chooseFiles().catch(failure);
$('#settingsBtn').onclick=()=>{$('#settingLanguage').value=settings.language;$('#settingCurrency').value=settings.currency;merchantCountry='';$('#merchantName').value='';renderMerchantSettings();$('#settingsDialog').showModal();};
$('#merchantCountry').onchange=e=>{merchantCountry=e.target.value;renderMerchantSettings();};$('#addMerchant').onclick=()=>addMerchant();$('#restoreMerchants').onclick=()=>changeMerchants(P.restoreMerchants);
// Enter would otherwise submit the dialog's form and close Settings.
$('#merchantName').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();addMerchant();}};
$('#closeSettings').onclick=()=>$('#settingsDialog').close();
for(const id of ['#settingLanguage','#settingCurrency'])$(id).onchange=async()=>{const next={language:$('#settingLanguage').value,currency:$('#settingCurrency').value};if(!await canLeave()){$('#settingLanguage').value=settings.language;$('#settingCurrency').value=settings.currency;return;}try{setData(await D.settings(next));render();renderMerchantSettings();}catch(e){failure(e);}};
const drop=$('#dropZone');
async function acceptDrop(files,paste=false){
 if(importing||splitting){toast(t('正在导入当前批次，请完成后再拖入下一批'));return;}
 if(scanning){toast(t('请等待识别完成或先停止后续识别'));return;}
 if(!await canLeave())return;
 if(!files.length&&!paste){toast(t('微信没有传出可读取的图片。请在微信中复制图片，再点“粘贴微信图片”。'));updateImportCategories();if(!$('#importDialog').open)$('#importDialog').showModal();return;}
 if(pendingImport.length+files.length>100){toast(t('每批最多 100 张，已接收的 {n} 张仍保留；请先导入后再添加下一批',{n:pendingImport.length}));return;}
 if(paste&&pendingImport.length){toast(t('已接收的图片仍保留，请先导入或清空列表，再粘贴微信图片'));return;}
 pendingImport.push(...files);pastePending=paste;updateImportCategories();
 if(!$('#importDialog').open)$('#importDialog').showModal();
 toast(files.length?t('本次接收 {n} 张，共 {total} 张待导入；可继续拖入图片',{n:files.length,total:pendingImport.length}):t('请确认费用种类，然后点击导入剪贴板图片'));
}
function queueDrop(files,paste=false){if(importing||splitting){toast(t('正在导入当前批次，请完成后再拖入下一批'));return;}const next=dropQueue.then(()=>acceptDrop(files,paste));dropQueue=next.catch(failure);}
window.addEventListener('dragover',e=>{e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect='copy';drop.classList.add('drag');});
window.addEventListener('dragleave',()=>drop.classList.remove('drag'));
window.addEventListener('drop',e=>{
 e.preventDefault();drop.classList.remove('drag');const files=Array.from(e.dataTransfer?.files||[]);
 if(!files.length){const html=e.dataTransfer?.getData('text/html')||'';const src=new DOMParser().parseFromString(html,'text/html').querySelector('img')?.getAttribute('src')||e.dataTransfer?.getData('text/uri-list')||'';
 const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(src.trim());
 if(match&&match[2].length<=70*1024*1024){try{const raw=atob(match[2]),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));files.push(new File([bytes],t('微信图片')+'.'+({ 'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[match[1]]),{type:match[1]}));}catch(_){toast(t('拖入的图片内容无法读取'));return;}}
 }
 queueDrop(files);
});
$('#pasteImage').onclick=()=>{pastePending=true;pendingImport=[];updateImportCategories();if(importCategory)chooseFiles().catch(failure);else toast(t('请先选择费用种类'));};
window.addEventListener('paste',e=>{if(e.target.closest('input,textarea,[contenteditable=true]'))return;e.preventDefault();const files=Array.from(e.clipboardData?.files||[]).filter(f=>f.type.startsWith('image/'));queueDrop(files,!files.length);});
$('#clearPendingFiles').onclick=()=>{if(importing)return;pendingImport=[];pastePending=false;updateImportCategories();};
$('#importDialog').addEventListener('cancel',e=>{if(importing)e.preventDefault();});$('#importDialog form').addEventListener('submit',e=>{if(importing)e.preventDefault();});
$('#importDialog').addEventListener('close',()=>{pendingImport=[];pastePending=false;});
$$('nav [data-tab]').forEach(button=>button.onclick=async()=>{if(!await canLeave())return;clearPreview();tab=button.dataset.tab;render();window.scrollTo(0,0);});
$('#stopScan').onclick=()=>{stopRequested=true;$('#activityText').textContent=t('当前这张处理完成后停止，其余原件仍保留。');};
$('#closeMark').onclick=()=>$('#markDialog').close();$('#markForm').onsubmit=async e=>{e.preventDefault();try{setData(await D.mark($('#markFrom').value,$('#markTo').value,$('#markType').value,$('#markType').value==='business'?$('#markCountry').value:undefined));$('#markDialog').close();render();toast(t('日历状态已保存'));}catch(e){failure(e);}};
$('#backupBtn').onclick=async()=>{try{if(dirty){toast(t('请先保存当前修改，再备份'));return;}const r=await D.backup();if(r)toast(t('已备份 {n} 张发票、原件与日历状态',{n:r.count}));}catch(e){failure(e);}};
$('#restoreBtn').onclick=async()=>{if(scanning){toast(t('请先等待识别完成'));return;}if(!await canLeave())return;try{const r=await D.restore();if(r){setData(r.data);render();toast(t('已恢复 {n} 张新发票；重复原件已跳过',{n:r.count}));}}catch(e){failure(e);}};
window.addEventListener('beforeunload',e=>{if(pendingSave||dirty||scanning){e.preventDefault();e.returnValue=t('还有未保存的修改或正在识别的发票。');}});
D.list().then(value=>{setData(value);render();document.body.dataset.ready='true';}).catch(failure);

setInterval(async()=>{if(pendingSave||dirty||scanning||$('#confirmDialog').open)return;try{const value=await D.list();if(JSON.stringify(value)!==dataSnapshot){setData(value);render();}}catch(e){failure(e);}},60000);
