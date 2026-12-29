const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../desktop/parser.cjs');
const OCR=require('../desktop/receipt-ocr.js');
const parse=(s,opts={})=>P.parse(s,{today:'2026-11-20',...opts});

test('UK till timestamps and travel receipts keep the expense date',()=>{
  assert.equal(parse('14:03:5008JUL2026').date,'2026-07-08');
  assert.equal(parse('09JLY26 1417').date,'2026-07-09');
  assert.equal(parse('Exit limit: 01/11/26 10:00\nEntry on 31/10/26 at 20:00').date,'2026-10-31');
  assert.equal(parse('Invoice date 11/10/26\nJourney date\n10/10/26').date,'2026-10-10');
  assert.equal(parse('Valid until 31/10/26').date,'');
  assert.equal(parse('Reference 12345608JUL2026').date,'');
});
test('fused codes, OCR letters and separate total lines preserve currency selection',()=>{
  assert.equal(parse('T0TAL:GBPO.50').amount,'0.50');
  assert.equal(parse('Total\nGBP 7.90').amount,'7.90');
  assert.equal(parse('T0TAL\nEUR 7,90',{currency:'EUR'}).amount,'7.90');
  assert.equal(parse('TOTAL:GBPO.50\nTOTAL EUR1.30',{currency:'EUR'}).amount,'1.30');
  assert.equal(parse('TOTAL:GBPO.50\nTOTAL EUR1.30').amount,'0.50');
  assert.equal(parse('TOTAL VAT GBP2.00\nChange GBP4.00').amount,'');
});
test('amount hints distinguish payments, totals and product prices without resolving a clash',()=>{
  const r=parse('TfL\nFare 1.20\nTotal £3.20\nVisa £3.20');
  assert.equal(r.merchant,'Transport for London');
  assert.equal(r.amountKinds['3.20'],'matched');
  assert.equal(r.amountKinds['1.20'],'other');
  const clash=parse('Total £13.40\nVISA £8.20');
  assert.equal(clash.amount,'');
  assert.deepEqual(clash.amountKinds,{'13.40':'total','8.20':'payment'});
});
// A fake engine: every box carries the text it would give when read the right way up.
const page=(boxes,upright=0)=>{
  const calls={detect:0,turns:new Set()};
  return {calls,detSide:1280,detect:async()=>{calls.detect++;return boxes;},
    recognizeBoxes:async(img,list,turn=0)=>{calls.turns.add(turn);return list.map(b=>({points:b.points,text:turn===upright?b.text:'?',score:turn===upright?0.99:0.4}));}};
};
const blank=(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)});
const box=(x0,y0,x1,y1,text)=>({text,points:[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]});
const upright=[box(60,20,240,36,'TEST SHOP'),box(20,60,120,76,'TOTAL'),box(200,60,280,76,'£18.40'),box(20,100,120,116,'VISA'),box(200,100,280,116,'£18.40'),box(20,140,160,156,'08/10/2026')];
const rows='TEST SHOP\nTOTAL £18.40\nVISA £18.40\n08/10/2026';
test('one detection pass reads an upright receipt in rows',async()=>{
  const engine=page(upright),scan=await OCR.scanReceipt(engine,blank(300,180));
  assert.equal(scan.text,rows);assert.equal(scan.rotation,0);
  assert.equal(engine.calls.detect,1);assert.deepEqual([...engine.calls.turns],[0]);
});
test('sideways and upside-down receipts keep each label beside its amount',async()=>{
  // Where a point of the 300 x 180 receipt lands in a photo that must turn 90 / 180 / 270 degrees clockwise.
  const place={90:([x,y])=>[y,300-x],180:([x,y])=>[300-x,180-y],270:([x,y])=>[180-y,x]};
  for(const deg of [90,180,270]){
    const boxes=upright.map(b=>{const p=b.points.map(place[deg]),xs=p.map(q=>q[0]),ys=p.map(q=>q[1]);return box(Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys),b.text);});
    const img=deg===180?blank(300,180):blank(180,300);
    const scan=await OCR.scanReceipt(page(boxes,deg),img);
    assert.equal(scan.rotation,deg);assert.equal(scan.text,rows,deg+' degrees');
    // A direction chosen by the user is not second-guessed.
    const engine=page(boxes,deg);assert.equal((await OCR.scanReceipt(engine,img,{rotate:deg})).text,rows);
    assert.deepEqual([...engine.calls.turns],[deg]);
  }
});
test('a small receipt in a large photo is looked at again more closely',async()=>{
  const engine=page([box(600,600,700,612,'SHOP'),box(600,640,700,652,'TOTAL 1.00')]);
  await OCR.scanReceipt(engine,blank(1600,1400));
  assert.equal(engine.calls.detect,2);
});
test('a zero discount does not stop the receipt from being read',()=>{
  assert.equal(parse('Subtotal: £9.37\nSavings: -£0.80\nPromotions: -£0.00\nTOTAL: £8.57').amount,'8.57');
});
test('delivery slips with Chinese month names',()=>{
  assert.equal(parse('訂單已於3十一月2026送抵').date,'2026-11-03');
  assert.equal(parse('5一月2026').date,'2026-01-05');
  assert.equal(parse('1十月2026').date,'2026-10-01');
  assert.equal(parse('1十二月2025').date,'2025-12-01');
});
test('gift card balances and Chinese or delivery-slip totals give the amount actually paid',()=>{
  const gift=parse('TOTAL: £8.20\nGiftcard £8.20\nGiftcard\nNew giftcard balance: £10.10');
  assert.equal(gift.amount,'8.20');
  assert.equal(gift.amountKinds['8.20'],'matched');
  assert.equal(parse('总数： £ 11.85\n支付方式： 充值卡\n现金： £0\n找零： £ 0.00\n充值卡余额:£48.95').amount,'11.85');
  assert.equal(parse('小计 £34.40\n特别优惠 (£13.80)\n已付金额 £20.60').amount,'20.60');
  assert.equal(parse('Subtotal £32.00\nSpecial offer (£14.50)\n£17.50\nAmount paid').amount,'17.50');
  // The last item above a bare TOTAL is not the total.
  assert.equal(parse('SOFT DRINK £1.47\nCUCUMBER £0.99\n£2.37\nTOTAL:\nNO. ITEMS SOLD 15 £22.01').amount,'');
});
test('a date fused to the time is read; a date without a year is only a suggestion',()=>{
  assert.equal(parse('订单号：70897368 2026-11-1016:19:02').date,'2026-11-10');
  const slip=parse('Placed at November 4, 1:47 PM\nDue at November 4, 1:56 PM');
  assert.equal(slip.date,'');
  assert.deepEqual(slip.dates,['2026-11-04']);
  assert.match(slip.warnings.join(),/没有年份/);
  // Never a day in the future: the latest past one is offered instead.
  assert.deepEqual(parse('下单时间：December10,12:35 PM').dates,['2025-12-10']);
  assert.deepEqual(parse('01/11/2026\nPlaced at November 4, 1:47 PM').dates,['2026-11-01']);
});
test('service charges, split gift card payments and till dates fused to the time',()=>{
  assert.equal(parse('Total:43.50\nDiscretionary S/C:4.35\nAmount Due:47.90').amount,'47.90');
  assert.equal(parse('Items: 16 Balance to Pay £50.35\nGift Card **** 1305 £38.25\nNew Balance £0.00\nCard Tendered £12.10').amount,'50.35');
  assert.equal(parse('7 BALANCE DUE AMEX CREDIT £3.80 -£10.20\n****5265 contactless £11.54 £11.54').amount,'');
  assert.equal(parse('C #5561 18:06:57070CT2026').date,'2026-10-07');
  assert.equal(parse('C #4407 10:43:36 30SEP:2026').date,'2026-09-30');
  assert.equal(parse('16:51:01 05N0V2026').date,'2026-11-05');
  assert.equal(parse('17:37:4412/11/26').date,'2026-11-12');
  assert.equal(parse('Date:29/09/2617:01').date,'2026-09-29');
  assert.equal(parse('24th Sop 2026 8:31 PM').date,'2026-09-24');
});
