// Renminbi receipts and Chinese dates. All receipts here are made up.
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../app/src/main/assets/parser.js'),I=require('../app/src/main/assets/i18n.js');
const cny=(text,opts={})=>P.parse(text,{currency:'CNY',today:'2026-12-29',...opts});
const read=(text,opts)=>{const r=cny(text,opts);return [r.date,r.amount,r.merchant];};

test('renminbi is a third currency with its own symbol, names and totals',()=>{
 assert.deepEqual(P.CURRENCIES,['GBP','EUR','CNY']);assert.equal(P.normalizeCurrency('CNY'),'CNY');assert.equal(P.normalizeCurrency('USD'),'GBP');
 assert.equal(P.formatMoney(123456,'CNY'),'¥1,234.56');
 const rows=[{amountMinor:1000},{amountMinor:700,currency:'EUR'},{amountMinor:3500,currency:'CNY'}];
 assert.equal(P.formatTotals(P.totals(rows)),'£10.00 + €7.00 + ¥35.00');
 for(const c of P.CURRENCIES)for(const name of [P.CURRENCY_NAMES[c],P.CURRENCY_OPTIONS[c]])assert.notEqual(I.t('en',name),name);
});
test('Chinese date formats',()=>{
 const date=t=>cny(t).date;
 for(const t of ['2026年10月9日','2026 年 10 月 09 日 12:30','2026年10月09日12:30:45','26年10月9日','二〇二六年十月九日','二零二六年十月九日','开票日期：2026年10月09日','2026-10-09 12:30:45','2026/10/09','2026.10.09','交易时间：20261009123045','日期 20261009','2026~10-09 12:30:45','9十月2026'])assert.equal(date(t),'2026-10-09',t);
 assert.equal(date('二〇二六年十二月三十一日'),'2026-12-31');assert.equal(date('二〇二六年二月二十日'),'2026-02-20');
 assert.equal(date('2026年2月30日'),'','An impossible date is not repaired');
 assert.equal(P.parse('消费日期：2026年10月9日',{today:'2026-12-29'}).date,'2026-10-09','Chinese dates are read in every currency');
 // Purchase dates win over expiry dates and, on a train ticket, travel wins over the invoice date.
 assert.equal(date('交易时间 2026年10月9日\n有效期至 2026年11月9日'),'2026-10-09');
 assert.equal(date('生产日期：2026年1月1日\n保质期至：2027年1月1日'),'');
 assert.equal(date('开票日期：2026年10月12日\n2026年10月09日 08:30开'),'2026-10-09');
});
test('a short date is year first in renminbi only, and a date without a year is only offered',()=>{
 let r=cny('小店\n26-10-09 18:20');assert.equal(r.date,'2026-10-09');assert.ok(r.warnings.includes('两位年份的日期按年/月/日理解，请核对'));
 assert.equal(P.parse('Shop\n09/10/26',{today:'2026-12-29'}).date,'2026-10-09');assert.equal(cny('Shop\n09/10/26').date,'2026-10-09','09 cannot be a recent year, so the day comes first');
 r=cny('小店\n10月9日 12:30');assert.equal(r.date,'');assert.deepEqual(r.dates,['2026-10-09']);
});
test('till slips: the sum actually paid, not the price before a discount or the cash handed over',()=>{
 assert.deepEqual(read('星巴克咖啡（国贸店）\n收银小票\n拿铁 1 35.00\n蛋糕 1 28.00\n合计：63.00\n优惠：5.00\n实付：58.00\n微信支付：58.00\n交易时间：2026-10-09 12:30:45'),['2026-10-09','58.00','星巴克']);
 assert.deepEqual(read('老王面馆\n数量 单价 金额\n牛肉面 1 45.00 45.00\n应收 45.00 实收 100.00 找零 55.00\n2026年10月9日'),['2026-10-09','45.00','老王面馆']);
 assert.equal(cny('小李饭店\n消费合计 100.00\n满减 -20.00\n应付 80.00\n支付宝支付 80.00').amount,'80.00');
 assert.equal(cny('小李饭店\n合计 50.00\n支付宝 45.00').amount,'','A total and a payment that disagree are left to the user');
});
test('whole yuan, one decimal and 元 are read; bare numbers are not',()=>{
 assert.equal(cny('小店\n合计 ¥128').amount,'128.00');assert.equal(cny('小店\n实付 35.5元').amount,'35.50');assert.equal(cny('小店\n实付：35').amount,'35.00');
 assert.equal(cny('小店\n实付金额\n¥ 128 . 00').amount,'128.00');assert.equal(cny('小店\n消费金额 RMB 1,280.50').amount,'1280.50');assert.equal(cny('小店\n合计：￥l28.00').amount,'128.00');assert.equal(cny('小店\n金额：RMB 1.280.50').amount,'1280.50','A thousands comma misread as a point');
 assert.equal(cny('小店\n合计 3件\n单号 20261009\n收款员：001').amount,'');
 // A whole number beside amounts with cents may have lost its decimal point.
 const r=cny('小店\n茶 12.80\n合计 ¥12800');assert.equal(r.amount,'');assert.ok(r.amounts.includes('12800.00'));
 assert.equal(cny('店名\n合计\n优惠\n实付\n50.00\n5.00\n45.00').amount,'','Separate label and amount columns are not guessed');
});
test('VAT invoice: seller, sum including tax and the amount in words',()=>{
 const invoice=(words,figure)=>'电子发票（普通发票）\n发票号码：26112000000012345678\n开票日期：2026年10月09日\n购买方信息 名称：甲方科技有限公司 销售方信息 名称：测试饭店有限公司\n项目名称 数量 单价 金额 税率 税额\n*餐饮服务*餐费 1 120.75 120.75 6% 7.25\n合 计 ￥120.75 ￥7.25\n价税合计（大写） '+words+' （小写）'+figure;
 let r=cny(invoice('壹佰贰拾捌圆整','￥128.00'));assert.deepEqual([r.date,r.amount,r.merchant],['2026-10-09','128.00','测试饭店有限公司']);
 assert.ok(!r.merchants.includes('甲方科技有限公司'),'The buyer is never offered as the shop');
 assert.equal(cny(invoice('壹仟零伍圆叁角贰分','￥1005.32')).amount,'1005.32');
 assert.equal(cny('小店\n价税合计（大写） 壹佰贰拾捌圆整 （小写）¥728.00').amount,'','Words and figures that disagree are left to the user');
 for(const row of ['购买方名称：甲方科技有限公司销售方名称：测试餐厅有限公司','购 名称：甲方科技有限公司 销 名称：测试餐厅有限公司','名称：甲方科技有限公司\n小计\n名称：测试餐厅有限公司','销售方名称：测试餐厅有限公司'])assert.equal(cny('电子发票\n'+row+'\n合计 ¥10.00').merchant,'测试餐厅有限公司',row);
 assert.equal(cny('电子发票\n购买方名称：甲方科技有限公司\n合计 ¥10.00').merchant,'');
 r=cny('发票\n名称：甲方科技有限公司\n合计 ¥10.00');assert.equal(r.merchant,'');assert.deepEqual(r.merchants,['甲方科技有限公司'],'A lone company may be the buyer');
});
test('train tickets, taxis and payment-app screenshots',()=>{
 assert.deepEqual(read('电子发票（铁路电子客票）\n开票日期:2026年10月12日\n2026年10月09日 08:30开 05车12A号 二等座\n票价:￥553.50'),['2026-10-09','553.50','中国铁路']);
 assert.equal(cny('出租汽车专用发票\n日期 2026-10-09\n单价 2.30元\n里程 12.5km\n金额 ￥46.00元').amount,'46.00');
 assert.deepEqual(read('12:30\n账单详情\n瑞幸咖啡\n-35.00\n当前状态 支付成功\n支付时间 2026年10月9日 08:15:22'),['2026-10-09','35.00','瑞幸咖啡']);
 assert.equal(cny('商户名称:测试超市 商户号:123456\n消费金额 ¥20.00').merchant,'测试超市');
});
test('the chosen currency decides, and another printed currency is flagged in translatable words',()=>{
 const symbols={GBP:'£12.50',EUR:'€12.50',CNY:'¥12.50'};
 for(const chosen of P.CURRENCIES)for(const printed of P.CURRENCIES){
  const r=P.parse('Shop\nTotal '+symbols[printed],{currency:chosen}),flags=r.warnings.filter(w=>w.startsWith('票据上的金额标着'));
  assert.equal(r.amount,'12.50',chosen+' '+printed);assert.equal(flags.length,chosen===printed?0:1);
  for(const w of flags)assert.notEqual(I.translate('en',w),w);
 }
 assert.equal(cny('Shop\nTotal £10.00\nTotal ¥92.00').amount,'92.00');assert.equal(P.parse('Shop\nTotal CNY 92.00\nTotal GBP 10.00').amount,'10.00');
 // OCR can misread £ as ¥: with a £ elsewhere on the receipt the amount still counts and nothing is flagged.
 const r=P.parse('Tesco\nMilk £2.00\nTOTAL ¥12.50');assert.equal(r.amount,'12.50');assert.ok(!r.warnings.some(w=>w.startsWith('票据上的金额标着')));
});
test('renminbi is for trips to China only, and other trips never count it',()=>{
 const days={'2026-10-09':'business','2026-10-10':'business','2026-10-11':'office'},countries={'2026-10-10':'CN'},replace=d=>P.yuanReplacement(d,days,countries);
 assert.equal(replace('2026-10-09'),'GBP','No country recorded means the UK');assert.equal(P.yuanReplacement('2026-10-09',days,{'2026-10-09':'DE'}),'EUR');
 assert.deepEqual(['2026-10-10','2026-10-11','2026-10-12',''].map(replace),['','','',''],'China, office days and unmarked days are fine');
 assert.equal(P.tripCurrencyOn('2026-10-10',days,countries),'CNY');assert.notEqual(I.translate('en',P.YUAN_TRIP_NOTICE),P.YUAN_TRIP_NOTICE);
 const row=(id,date,currency='CNY',category=P.CATEGORIES[2])=>({id,date,amountMinor:3500,currency,category,confirmed:true});
 const [uk,china]=P.tripBudgets([row('a','2026-10-09'),row('b','2026-10-10'),row('c','2026-10-10','GBP')],days,countries);
 assert.equal(uk.totalMinor,0);assert.deepEqual(uk.otherCurrencyIds,['a']);assert.equal(uk.noLimit,false);
 assert.deepEqual([china.country,china.currency,china.noLimit,china.totalMinor,china.limitMinor,china.remainingMinor,china.overMinor,china.otherCurrencyIds],['CN','CNY',true,3500,0,0,0,['c']],'No allowance is set, so nothing is left or over');
 assert.deepEqual(P.monthlyTransportBudgets([row('d','2026-10-09','CNY',P.CATEGORIES[0])]),[]);
});
