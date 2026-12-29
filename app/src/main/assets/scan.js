'use strict';
/*
 * Smart scan for the Android WebView: automatic crop + PP-OCRv6 recognition on top of
 * the original ML Kit result. Everything runs on the phone; the original photo is never
 * changed (only crop corners are stored with the attachment).
 * Uses globals from app.js: S, P, $, esc, t, call, toast, refreshScanFields, fieldData, persistFields, draftCurrency.
 */
const SmartScan=(()=>{
  let running = 0, worker = null, queue = Promise.resolve();
  let useWorker = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
  const FIELDS = ['date','amount','merchant'];
  const engine = ScanCore.engine;

  async function inWorker(job) {
    if (!worker) worker = new Worker('scan-worker.js');
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('scan-timeout')), 180000);
        worker.onerror = event => { event.preventDefault(); reject(Error('worker-unavailable')); };
        worker.onmessageerror = () => reject(Error('worker-unavailable'));
        worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : resolve(data.result);
        worker.postMessage(job);
      });
    } finally {
      clearTimeout(timer);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
    }
  }

  // One model session per WebView. Avoid parallel inference when a crop is
  // requested during the initial pass. Skip superseded work before decoding.
  function processPhoto(job, current) {
    const task = queue.then(async () => {
      if (!current()) return;
      if (useWorker) {
        try { return await inWorker(job); }
        catch (error) {
          worker?.terminate();
          worker = null;
          if (error.message === 'scan-timeout') throw error;
          // Some WebViews cannot load local assets or WASM inside a worker.
          useWorker = false;
        }
      }
      if (current()) return ScanCore.processImage(await loadImage(job.url), job);
    });
    queue = task.catch(() => {});
    return task;
  }
  async function loadImage(url) {
    const im = new Image();
    await new Promise((resolve, reject) => {
      im.onload = resolve;
      im.onerror = () => reject(Error('图片无法读取'));
      im.src = url;
    });
    const canvas = document.createElement('canvas');
    const width = canvas.width = im.naturalWidth, height = canvas.height = im.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(im, 0, 0);
    return { width, height, data: ctx.getImageData(0, 0, width, height).data };
  }
  const rawUrl=d=>'/preview/'+encodeURIComponent(d.name)+'?raw=1&page='+(d.firstPage||0)+'&v='+Date.now();
  const isImage=d=>d&&String(d.mime||'').startsWith('image/');
  // A single page split from a PDF is read like a photo. Its page is exported whole, so no crop is stored.
  const canScan=d=>isImage(d)||!!d&&d.firstPage!==undefined&&d.pages===1;
  // Combine the new engine (primary) with the ML Kit result: fill a field only when they
  // agree or the other engine has nothing that contradicts it; otherwise leave it for the user.
  function merge(nw,old){
    const same=(k,a,b)=>k==='merchant'?String(a).toLowerCase().replace(/[^a-z0-9一-鿿]/g,'')===String(b).toLowerCase().replace(/[^a-z0-9一-鿿]/g,''):a===b;
    const list=(p,k)=>k==='date'?(p.dates||[]):k==='amount'?(p.amounts||[]):(p.merchants||[p.merchant].filter(Boolean));
    const out={};
    for(const k of FIELDS){const a=nw[k],b=old&&old[k];
      if(a&&b&&!same(k,a,b)&&!list(nw,k).slice(0,3).some(c=>same(k,c,b))){out[k]='';(out.conflicts=out.conflicts||[]).push(k);}
      else if(a)out[k]=a;
      else if(b&&list(nw,k).slice(0,3).some(c=>same(k,c,b)))out[k]=b;
      else out[k]='';}
    const uniq=a=>[...new Set(a.filter(Boolean))];
    out.amountKinds={...old?.amountKinds,...nw.amountKinds};
    out.amounts=uniq([...(nw.amounts||[]),...((old&&old.amounts)||[])]).slice(0,8);
    out.dates=uniq([...(nw.dates||[]),...((old&&old.dates)||[])]);
    const seen=new Set();out.dateCandidates=[...(nw.dateCandidates||[]),...((old&&old.dateCandidates)||[])].filter(c=>!seen.has(c.date)&&seen.add(c.date));
    out.merchants=uniq([...(nw.merchants||[]),...((old&&old.merchant)?[old.merchant]:[])]).slice(0,5);
    const label={date:'日期',amount:'金额',merchant:'商家'};
    out.warnings=uniq([...(out.conflicts||[]).map(k=>'两种识别结果的'+label[k]+'不一致，已留空，请点击候选或对照原件填写'),...(nw.warnings||[])]);
    return out;
  }
  function draftKey(){return S.draft?(S.draft.id||S.draft.pendingId||'')+'|'+(S.draft.documents[0]?.name||''):'';}
  function setStatus(text){const el=$('smartScanStatus');if(el){el.textContent=text||'';el.classList.toggle('hidden',!text);}}
  async function run(index=0,quad=null,rotate=null){
    const d=S.draft?.documents?.[index];if(!canScan(d))return;
    const key=draftKey(),token=++running;
    const current=()=>token===running&&key===draftKey()&&S.draft?.documents[index]?.name===d.name;
    S.smartScanning=true;setStatus(t('正在自动裁剪并精细识别（约 10–30 秒），可以先核对其他内容…'));
    try{
      const r = await processPhoto({
        url: rawUrl(d), quad: quad || (d.crop?.auto ? null : d.crop?.quad),
        rotate: rotate ?? (d.crop?.rotate || 0), auto: !quad
      }, current);
      if (!current() || !r) return;
      const cropOut = isImage(d) ? r.crop : null;
      if (isImage(d)) {
        S.draft.documents[index].crop = cropOut || undefined;
        call('setCrop', index, JSON.stringify(cropOut));
      }
      if (S.modal === 'editor') Object.assign(S.draft, fieldData());
      // Without an edit history (restored draft) every filled field counts as the user's.
      const edited=S.userEdited||Object.fromEntries(FIELDS.map(k=>[k,!!S.draft[k]])),currency=draftCurrency(S.draft);
      let fresh=P.parse(r.text,{currency}),old=S.mlkitParsed||null,merged=merge(fresh,old);
      // A date found only by this closer scan can fall on a trip day: read everything again in that currency.
      const trip=S.draft.id||edited.date||merged.date===S.draft.date?'':P.tripCurrencyOn(merged.date,S.days,S.countries);
      if(trip&&trip!==currency){
        S.draft.currency=trip;fresh=P.parse(r.text,{currency:trip});old=S.mlkitParsed=old&&S.draft.ocr?P.parse(S.draft.ocr,{currency:trip}):null;merged=merge(fresh,old);
        if(currency==='CNY')S.extraWarnings=[...(S.extraWarnings||[]),P.YUAN_TRIP_NOTICE];
      }
      for(const k of FIELDS)if(!edited[k])S.draft[k]=(k==='merchant'?P.merchantLabel(merged[k],lang()):merged[k])||'';
      S.draft.ocr=r.text;S.parsed={...fresh,...merged};
      S.warnings=[...new Set([...(r.quality?.warnings||[]),...merged.warnings,...(S.extraWarnings||[])])];
      if(cropOut)S.warnings.unshift(cropOut.auto?'已自动裁剪发票区域；如裁剪不准，请点击“调整裁剪”。原图已保留。':'已按调整后的裁剪重新识别。原图已保留。');
      if (S.modal === 'editor') refreshScanFields(edited);
      const {date, amount, merchant, ocr} = S.draft, currencyNow = draftCurrency(S.draft);
      const fields = S.modal === 'editor' ? fieldData() : {date, amount, merchant, currency: currencyNow};
      call('updateDraft', JSON.stringify({...fields, ocr}));
    }catch(e){
      if(!current())return;
      if(String(e.message)!=='ocr-unavailable')toast(t('精细识别未完成，已保留原识别结果：{message}',{message:tr(e.message||e)}));
    }finally{if(token===running){S.smartScanning=false;setStatus('');}}
  }
  // ---------- crop editor ----------
  function edit(index){
    const d=S.draft?.documents?.[index];if(!isImage(d))return;
    const box=document.createElement('div');box.id='cropEditor';box.className='crop-editor';
    box.innerHTML='<div class="crop-head"><strong>'+t('调整裁剪')+'</strong><span>'+t('拖动四个角对准发票边缘，确保底部金额在框内')+'</span></div><div class="crop-stage" id="cropStage"><canvas id="cropCanvas"></canvas>'+[0,1,2,3].map(i=>'<button class="crop-handle" data-h="'+i+'" aria-label="'+t('裁剪角{n}',{n:i+1})+'"></button>').join('')+'</div><div class="crop-actions"><button class="secondary" id="cropAuto">'+t('自动识别边缘')+'</button><button class="secondary" id="cropRotate">'+t('旋转 90°')+'</button><button class="secondary" id="cropReset">'+t('恢复原图')+'</button></div><div class="crop-actions"><button class="secondary" id="cropCancel">'+t('取消')+'</button><button class="primary" id="cropApply">'+t('确定并重新识别')+'</button></div>';
    document.body.appendChild(box);
    const canvas=$('cropCanvas'),stage=$('cropStage'),ctx=canvas.getContext('2d'),im=new Image();
    let quad=d.crop?.quad?d.crop.quad.map(p=>p.slice()):[[0.04,0.04],[0.96,0.04],[0.96,0.96],[0.04,0.96]],rotate=d.crop?.rotate||0,scale=1,ox=0,oy=0;
    function layout(){const W=stage.clientWidth,H=stage.clientHeight;scale=Math.min(W/im.naturalWidth,H/im.naturalHeight);canvas.width=Math.round(im.naturalWidth*scale);canvas.height=Math.round(im.naturalHeight*scale);ox=(W-canvas.width)/2;oy=(H-canvas.height)/2;canvas.style.left=ox+'px';canvas.style.top=oy+'px';draw();}
    function draw(){ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(im,0,0,canvas.width,canvas.height);
      ctx.fillStyle='rgba(0,0,0,.45)';ctx.beginPath();ctx.rect(0,0,canvas.width,canvas.height);const pts=quad.map(([x,y])=>[x*canvas.width,y*canvas.height]);ctx.moveTo(pts[0][0],pts[0][1]);for(let i=3;i>=1;i--)ctx.lineTo(pts[i][0],pts[i][1]);ctx.closePath();ctx.fill('evenodd');
      ctx.strokeStyle='#2fbf8f';ctx.lineWidth=3;ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.closePath();ctx.stroke();
      box.querySelectorAll('.crop-handle').forEach((h,i)=>{h.style.left=(ox+pts[i][0])+'px';h.style.top=(oy+pts[i][1])+'px';});
      $('cropRotate').textContent=t('旋转 90°')+(rotate?' ('+t('当前 {deg}°',{deg:rotate})+')':'');}
    let drag=-1;
    box.querySelectorAll('.crop-handle').forEach(h=>h.addEventListener('pointerdown',e=>{drag=+h.dataset.h;h.setPointerCapture(e.pointerId);e.preventDefault();}));
    box.addEventListener('pointermove',e=>{if(drag<0)return;const r=canvas.getBoundingClientRect();quad[drag]=[Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))];draw();});
    box.addEventListener('pointerup',()=>{drag=-1;});box.addEventListener('pointercancel',()=>{drag=-1;});
    const close=()=>{window.removeEventListener('resize',layout);box.remove();};
    $('cropCancel').onclick=close;
    $('cropReset').onclick=()=>{quad=[[0,0],[1,0],[1,1],[0,1]];rotate=0;draw();};
    $('cropRotate').onclick=()=>{rotate=(rotate+90)%360;draw();};
    $('cropAuto').onclick=async()=>{const b=$('cropAuto');b.disabled=true;b.textContent=t('正在识别边缘…');
      try{const detected=await processPhoto({url:rawUrl(d),edges:true},()=>box.isConnected);
        if(!box.isConnected)return;
        if(detected)quad=detected;else toast(t('没有找到文字区域，请手动拖动四个角'));draw();}
      catch(e){toast(t('自动识别边缘失败，请手动调整'));}finally{b.disabled=false;b.textContent=t('自动识别边缘');}};
    $('cropApply').onclick=()=>{
      const area=ReceiptOCR.polyArea(quad);if(area<0.02){toast(t('裁剪区域太小，请拖动四个角包住整张发票'));return;}
      const full=quad.every(([x,y],i)=>Math.abs(x-[0,1,1,0][i])<0.005&&Math.abs(y-[0,0,1,1][i])<0.005);
      close();run(index,full&&!rotate?[[0,0],[1,0],[1,1],[0,1]]:quad,rotate);
    };
    im.onload=layout;im.src=rawUrl(d);window.addEventListener('resize',layout);
  }
  // Remember which fields the user changed by hand so recognition never overwrites them.
  document.addEventListener('input',e=>{const map={editDate:'date',editAmount:'amount',editMerchant:'merchant'};const k=map[e.target.id];if(k){S.userEdited=S.userEdited||{};S.userEdited[k]=true;}},true);
  document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
    if(b.dataset.amountcandidate||b.dataset.datecandidate||b.dataset.merchantcandidate||b.dataset.mealmerchant||b.dataset.transportmerchant){S.userEdited=S.userEdited||{};S.userEdited[b.dataset.amountcandidate?'amount':b.dataset.datecandidate?'date':'merchant']=true;}
    if(b.dataset.merchantcandidate){const i=$('editMerchant');if(i){i.value=b.dataset.merchantcandidate;const c=$('editConfirmed');if(c)c.checked=false;persistFields();}}
    if(b.dataset.crop!==undefined){e.stopPropagation();edit(+b.dataset.crop);}
  },true);
  function cancel(){ running++; S.smartScanning=false; setStatus(''); }
  function reset(){cancel();S.userEdited={};S.mlkitParsed=null;S.extraWarnings=[];}
  return {run,edit,merge,cancel,reset,engine,isImage,canScan};
})();
