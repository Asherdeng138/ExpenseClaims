(function(root){
  'use strict';
  const CATEGORIES=['市内交通（地铁）','市外交通','出差餐补','办公用品','客户招待'];
  const TRANSPORT_MERCHANT='Transport for London';
  function isTransport(category){return category===CATEGORIES[0]||category===CATEGORIES[1];}
  const MEAL_MERCHANTS=['Tesco','麦当劳',"Sainsbury's",'ASDA','Costco'];
  // Categories stay stored in Chinese; these are display and file-name labels only.
  const CATEGORY_EN=['Local travel (Tube)','Long-distance travel','Travel subsistence','Office supplies','Client entertainment'];
  const CATEGORY_FILE_EN=['Local_Travel','Long_Distance_Travel','Travel_Subsistence','Office_Supplies','Client_Entertainment'];
  const MONTHS_EN=['January','February','March','April','May','June','July','August','September','October','November','December'];
  // Every receipt records its own currency; amounts are never converted.
  const CURRENCIES=['GBP','EUR','CNY'],CURRENCY_SYMBOLS={GBP:'£',EUR:'€',CNY:'¥'};
  const CURRENCY_NAMES={GBP:'英镑 GBP',EUR:'欧元 EUR',CNY:'人民币 CNY'},CURRENCY_OPTIONS={GBP:'英镑 GBP（£）',EUR:'欧元 EUR（€）',CNY:'人民币 CNY（¥）'};
  function normalizeCurrency(c){return CURRENCIES.includes(c)?c:'GBP';}
  function currencyOf(r){return normalizeCurrency(r&&r.currency);}
  function categoryLabel(category,lang){const i=CATEGORIES.indexOf(category);return lang==='en'&&i>=0?CATEGORY_EN[i]:category;}
  const MERCHANT_EN={'麦当劳':"McDonald's",'肯德基':'KFC','瑞幸咖啡':'Luckin Coffee','全家':'FamilyMart','罗森':'Lawson'};
  function merchantLabel(name,lang){return lang==='en'&&Object.prototype.hasOwnProperty.call(MERCHANT_EN,name)?MERCHANT_EN[name]:name;}
  function exportNames(category,from,to,lang){
    if(!CATEGORIES.includes(category)||!validDate(from)||!validDate(to)||to<from)throw Error('请选择费用种类和有效日期范围');
    if(lang==='en'){
      const label=CATEGORY_FILE_EN[CATEGORIES.indexOf(category)],month=date=>MONTHS_EN[Number(date.slice(5,7))-1],year=date=>date.slice(0,4);
      const period=from.slice(0,7)===to.slice(0,7)?month(from)+'_'+year(from):year(from)===year(to)?month(from)+'_to_'+month(to)+'_'+year(from):month(from)+'_'+year(from)+'_to_'+month(to)+'_'+year(to);
      const base=category===CATEGORIES[0]?period+'_'+label:from+'_to_'+to+'_'+label;
      return {base,pdf:base+'_Receipts.pdf',xlsx:base+'_Summary.xlsx'};
    }
    const monthLabel=date=>`${date.slice(0,4)}年${Number(date.slice(5,7))}月`;
    const cityPeriod=monthLabel(from)+(from.slice(0,7)===to.slice(0,7)?'':
      '至'+(from.slice(0,4)===to.slice(0,4)?`${Number(to.slice(5,7))}月`:monthLabel(to)));
    const base=category===CATEGORIES[0]?`${cityPeriod}_市内交通报账`:`${from}至${to}_${category}报账`;
    return {base,pdf:base+'_发票合集.pdf',xlsx:base+'_明细汇总.xlsx'};
  }
  function iso(y,m,d){
    y=Number(y);m=Number(m);d=Number(d);if(y<100)y+=2000;
    if(y<2000||y>2099||m<1||m>12||d<1||d>31)return '';
    const dt=new Date(Date.UTC(y,m-1,d));
    return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`:'';
  }
  function validDate(s){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&iso(...s.split('-'))===s;}
  function minor(s){
    const v=String(s).trim();if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(v))throw Error('金额须为非负数，最多两位小数');
    const [a,b='']=v.split('.');const n=Number(a)*100+Number(b.padEnd(2,'0'));if(n<=0)throw Error('金额须大于 0');return n;
  }
  function money(n){return (Number(n)/100).toFixed(2);}
  function formatMoney(n,currency){return CURRENCY_SYMBOLS[normalizeCurrency(currency)]+money(n).replace(/\B(?=(\d{3})+(?!\d))/g,',');}
  // Each currency keeps its own total: "£10.00 + €5.00". There is never a combined figure.
  function formatTotals(byCurrency,fallback){const parts=CURRENCIES.filter(c=>byCurrency&&byCurrency[c]).map(c=>formatMoney(byCurrency[c],c));return parts.length?parts.join(' + '):formatMoney(0,fallback);}
  function receiptDates(text,opts={}){
    const warnings=[],found=[],moneyLines=[],digits=s=>String(s).replace(/[Oo]/g,'0').replace(/[Il|]/g,'1');
    const months={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,jly:7,aug:8,sep:9,sop:9,sef:9,oct:10,nov:11,n0v:11,dec:12};
    const chineseMonths={一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10,十一:11,十二:12};
    const chineseDigits={'〇':0,'零':0,'○':0,'一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9};
    // 十=10, 十九=19, 二十=20, 三十一=31
    const chineseNumber=s=>{const [tens,ones]=s.includes('十')?s.split('十'):['0',s];return String((tens==='0'?0:tens?chineseDigits[tens]:1)*10+(ones?chineseDigits[ones]:0));};
    const today=opts.today||new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10),thisYear=Number(today.slice(0,4));
    // Chinese tills print a short date year first (26-10-09); elsewhere the day comes first.
    const shortYearFirst=(y,m,d)=>opts.currency==='CNY'&&/^\d{2}$/.test(y)&&/^\d{2}$/.test(d)&&2000+Number(y)>=thisYear-3&&2000+Number(y)<=thisYear+1&&!!iso(y,digits(m),d);
    const number='[0-9OoIl|]{1,2}',year='(?:[0-9OoIl|]{4}|[0-9OoIl|]{2})';
    const monthName='(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Jly|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Sop|Sef|[O0]ct(?:ober)?|N[o0]v(?:ember)?|Dec(?:ember)?)';
    const start='(?<![A-Za-z0-9])',end='(?=$|[^A-Za-z0-9]|T[0-9])';
    const dateLabel='(?:transaction\\s*date|purchase\\s*date|payment\\s*date|receipt\\s*date|invoice\\s*date|date|(?:消费|交易|支付|付款|结[账帐]|开票|下单|打印|开单|乘车|出行)(?:日期|时间)|日期|时间)';
    const expense=/\b(?:entry\s+on|drop[- ]off|journey\s+date|travel\s+date)\b|transaction\s*date|purchase\s*date|payment\s*date|paid\s*on|purchased\s*on|消费日期|交易日期|付款日期|费用日期|(?:消费|交易|支付|付款|结[账帐]|上车)时间|(?:支付|乘车|出行)日期/i;
    const nonExpense=/exit\s*(?:limit|by)|expiry|expires?|expiration|valid\s*(?:until|to|through)|\buntil\b|use\s*by|best\s*before|return\s*by|due\s*date|payment\s*due|date\s*of\s*birth|到期|有效期|截止|保质期|出生日期|生产日期|使用期限|失效|过期|还款日/i;
    const labels=/transaction\s*date|purchase\s*date|payment\s*date|receipt\s*date|invoice\s*date|issue\s*date|issued\s*on|paid\s*on|purchased\s*on|date|消费日期|交易日期|付款日期|费用日期|开票日期|日期|时间/i;
    // Some tills print 14:03:5008JUL2026 with no gap between the time and date.
    const rawLines=String(text).replace(/\b([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?=\d{2}(?:[A-Za-z][A-Za-z0]{2}|0CT):?(?:20)?\d{2}\b|\d{2}\/\d{2}\/\d{2}\b)/gi,'$1:$2:$3 ')
      .replace(/\b(\d{2}\/\d{2}\/\d{2})(?=(?:[01]\d|2[0-3]):[0-5]\d\b)/g,'$1 ').split('\n');
    rawLines.forEach((raw,lineIndex)=>{
      const line=raw.normalize('NFKC').replace(/[‐‑‒–—−]/g,'-').replace(/(20\d{2})~(?=\d{1,2}[-~]\d)/g,'$1-').trim(),matches=[],spans=[];
      function scan(pattern,parts){
        let match;while((match=pattern.exec(line))){
          if(!/[0-9]/.test(match[0])&&!/年/.test(match[0]))continue;
          spans.push({index:match.index,end:match.index+match[0].length});
          const p=parts(match),numericYear=digits(p.y);
          if(numericYear.length===2&&/^\s*:\d/.test(line.slice(match.index+match[0].length)))continue;
          // OCR reads the leading 0 of a month as 8 or 9 ("20/97/2026").
          if(!p.named&&/^[89][1-9]$/.test(digits(p.m))){p.m='0'+digits(p.m)[1];p.monthRepair=true;}
          if(numericYear.length===4&&(Number(numericYear)<2000||Number(numericYear)>2099))continue;
          const value=iso(numericYear,digits(p.m),digits(p.d));
          if(!value)continue;
          matches.push({date:value,index:match.index,end:match.index+match[0].length,year:p.y,
            corrected:/[OoIl|]/.test(p.y+p.d+(p.named?'':p.m))||!!p.monthRepair,
            ambiguous:!p.named&&Number(digits(p.d))<=12&&Number(digits(p.m))<=12&&digits(p.d)!==digits(p.m)&&!p.yearFirst,
            label:p.label||'',shortYear:!!p.shortYear,source:raw.trim().slice(0,180),lineIndex});
        }
      }
      scan(new RegExp(start+'([0-9OoIl|]{4})\\s*(?:年|[-/.])\\s*('+number+')\\s*(?:月|[-/.])\\s*('+number+')(?:日)?'+end,'g'),m=>({y:m[1],m:m[2],d:m[3],yearFirst:true}));
      // 26年10月9日, and a date written out in full: 二〇二六年十月九日.
      scan(new RegExp(start+'([0-9]{2})\\s*年\\s*('+number+')\\s*月\\s*('+number+')\\s*(?:日)?'+end,'g'),m=>({y:m[1],m:m[2],d:m[3],yearFirst:true}));
      scan(/(二[〇零○][〇零○一二三四五六七八九]{2})\s*年\s*([一二三四五六七八九十]{1,2})\s*月\s*([一二三四五六七八九十]{1,3})\s*[日号]/g,m=>({y:[...m[1]].map(c=>chineseDigits[c]).join(''),m:chineseNumber(m[2]),d:chineseNumber(m[3]),yearFirst:true}));
      scan(new RegExp(start+'('+number+')\\s*[-/.]\\s*('+number+')\\s*[-/.,]\\s*[,\'’]?\\s*('+year+')'+end,'g'),m=>shortYearFirst(m[1],m[2],m[3])?{y:m[1],m:m[2],d:m[3],yearFirst:true,shortYear:true}:{y:m[3],m:m[2],d:m[1]});
      scan(new RegExp(start+'('+number+')(?:st|nd|rd|th)?\\s*[- /]?\\s*('+monthName+')[.’\'`]?\\s*[- ,/:]?\\s*('+year+')'+end,'gi'),m=>({y:m[3],m:String(months[m[2].replace(/^0/,'O').slice(0,3).toLowerCase()]),d:m[1],named:true,monthRepair:/^(?:0|so|sef|n0)/i.test(m[2])}));
      scan(new RegExp(start+'('+monthName+')\\.?\\s+('+number+')(?:st|nd|rd|th)?\\s*,?\\s*('+year+')'+end,'gi'),m=>({y:m[3],m:String(months[m[1].replace(/^0/,'O').slice(0,3).toLowerCase()]),d:m[2],named:true,monthRepair:/^0/.test(m[1])}));
      // Delivery apps in Chinese: "23十一月2026".
      scan(new RegExp(start+'('+number+')\\s*(十[一二]?|[一二三四五六七八九])月\\s*('+year+')'+end,'g'),m=>({y:m[3],m:String(chineseMonths[m[2]]),d:m[1],named:true}));
      scan(new RegExp(start+'([0-9]{2})('+monthName+')([0-9]{2})'+end,'gi'),m=>({y:m[3],m:String(months[m[2].replace(/^0/,'O').slice(0,3).toLowerCase()]),d:m[1],named:true,monthRepair:/^(?:0|so|sef|n0)/i.test(m[2])}));
      // Whitespace-only numeric dates need a full year, or an explicit date label.
      scan(new RegExp(start+'('+number+')\\s+('+number+')\\s+([0-9OoIl|]{4})'+end,'g'),m=>({y:m[3],m:m[2],d:m[1]}));
      scan(new RegExp(start+'([0-9OoIl|]{4})\\s+('+number+')\\s+('+number+')'+end,'g'),m=>({y:m[1],m:m[2],d:m[3],yearFirst:true}));
      scan(new RegExp('('+dateLabel+')\\s*[:：]?\\s*('+number+')\\s+('+number+')\\s+('+year+')'+end,'gi'),m=>({label:m[1],y:m[4],m:m[3],d:m[2]}));
      // Compact numbers can also be invoice/card IDs: require an explicit date label.
      scan(new RegExp('('+dateLabel+')\\s*[:：]?\\s*([0-9]{8}(?=[0-9]{6}(?![0-9]))|(?:[0-9]{8}|[0-9]{6})'+end+')','gi'),m=>{
        const token=m[2];return token.length===8&&token.startsWith('20')?{label:m[1],y:token.slice(0,4),m:token.slice(4,6),d:token.slice(6),yearFirst:true}:{label:m[1],d:token.slice(0,2),m:token.slice(2,4),y:token.slice(4)};
      });
      matches.sort((a,b)=>a.index-b.index||b.end-a.end);let previousEnd=0;
      for(const candidate of matches){
        if(candidate.index<previousEnd)continue;
        // A split "Transaction date" label is allowed, but do not borrow a label
        // from a previous line containing another date or unrelated text.
        let context=line.slice(previousEnd,candidate.index)+' '+candidate.label;
        if(candidate.index===0&&lineIndex>0){const prev=rawLines[lineIndex-1].trim();if(/^(?:transaction\s*date|purchase\s*date|payment\s*date|receipt\s*date|invoice\s*date|date|(?:消费|交易|支付|付款|结[账帐]|开票|下单|乘车|出行)(?:日期|时间)|日期|时间|entry\s+on|drop[- ]off|journey\s+date|travel\s+date|exit\s*limit|expiry|expires?|valid\s*until|due\s*date)\s*[:：]?$/i.test(prev))context=prev;}
        candidate.eligible=!nonExpense.test(context);
        // A train ticket prints the departure as "2026年10月09日 08:30开".
        const spent=expense.test(context)||/^\s*日?\s*\d{1,2}:\d{2}\s*开/.test(line.slice(candidate.end));
        candidate.kind=candidate.eligible?(spent?'消费/交易日期':labels.test(context)?'小票日期':'日期候选'):'到期等非消费日期';
        candidate.score=candidate.eligible?(spent?140:labels.test(context)?100:40)+(/\b\d{1,2}:\d{2}\b/.test(line)?20:0):-100;
        found.push(candidate);previousEnd=candidate.end;
      }
      // A dot-separated date must not become a price (09.10.26 -> £9.10).
      let moneyLine=line;for(const span of spans.sort((a,b)=>b.index-a.index))moneyLine=moneyLine.slice(0,span.index)+' '.repeat(span.end-span.index)+moneyLine.slice(span.end);
      if(raw.trim())moneyLines.push(moneyLine);
    });
    const later=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10),oneDigit=(a,b)=>a.length===b.length&&[...a].filter((c,i)=>c!==b[i]).length===1;
    for(const c of [...found]){
      if(!c.eligible)continue;const y=c.date.slice(0,4);
      if(c.date<=later(today,365)&&Number(y)>=thisYear-3)continue;
      c.score-=60;c.kind='年份可疑';
      for(const target of [thisYear,thisYear-1]){const fixed=target+c.date.slice(4);
        if(oneDigit(y,String(target))&&validDate(fixed)&&fixed<=later(today,1))found.push({...c,date:fixed,score:c.score+(target===thisYear?50:40),corrected:true,kind:'日期候选（已修正年份）'});}
    }
    // Delivery slips print "December 4, 1:47 PM" without a year. Offer the latest such day that is
    // not in the future, but never fill it in: the year is inferred, not read.
    if(!found.some(c=>c.eligible)){
      const noYear=new RegExp(start+'(?:('+monthName+')\\.?\\s*([0-9]{1,2})|([0-9]{1,2})\\s*('+monthName+'))(?:st|nd|rd|th)?\\s*,?\\s*(?:at\\s*)?(?=[0-9]{1,2}:[0-9]{2})','i');
      rawLines.forEach((raw,lineIndex)=>{
        const text=raw.normalize('NFKC').trim(),cn=/(?<![0-9年])([0-9]{1,2})\s*月\s*([0-9]{1,2})\s*[日号]/.exec(text),m=noYear.exec(text)||cn;if(!m||nonExpense.test(raw))return;
        const month=m===cn?m[1]:months[(m[1]||m[4]).replace(/^0/,'O').slice(0,3).toLowerCase()],day=m===cn?m[2]:m[2]||m[3];
        const date=[thisYear,thisYear-1].map(y=>iso(y,month,day)).find(d=>d&&d<=later(today,1));
        if(date)found.push({date,index:m.index,lineIndex,year:String(date).slice(0,4),corrected:false,ambiguous:false,eligible:true,kind:'小票未印年份',score:30,source:raw.trim().slice(0,180)});
      });
    }
    const inferred=found.some(c=>c.kind==='小票未印年份');
    const ranked=found.sort((a,b)=>b.score-a.score||Number(a.corrected)-Number(b.corrected)||a.lineIndex-b.lineIndex||a.index-b.index),unique=[];
    for(const item of ranked)if(!unique.some(c=>c.date===item.date))unique.push(item);
    const eligible=unique.filter(c=>c.eligible),best=eligible[0],conflict=best&&eligible.some(c=>c.score===best.score&&c.date!==best.date);
    if(ranked.some(c=>c.corrected))warnings.push('日期中的疑似 OCR 识别错误已修正，请核对原件');
    if(ranked.some(c=>c.year.length===2))warnings.push('小票两位年份按 20xx 理解，请核对年份');
    if(ranked.some(c=>c.shortYear))warnings.push('两位年份的日期按年/月/日理解，请核对');
    if(ranked.some(c=>c.ambiguous))warnings.push('数字日期按英国日/月/年理解，请核对');
    if(!best)warnings.push(unique.length?'只识别到到期等非消费日期，请手动填写费用日期':'未识别出完整日期，请手动填写');
    if(unique.length>1)warnings.push(conflict?'出现多个日期且无法确定费用日期，请点击候选或手动选择':'出现多个日期，请核对消费/交易日期，勿选优惠到期日');
    // Dates with a suspicious or repaired year stay as candidates for the user to pick.
    const autoFill=best&&!conflict&&best.score>0&&!/年份/.test(best.kind);
    if(inferred)warnings.push('小票上的日期没有年份，候选按最近的日期推算，请核对后点击填写');
    else if(best&&!autoFill&&!conflict&&/年份/.test(best.kind))warnings.push('日期年份可能识别有误，请点击候选或手动填写');
    return {date:autoFill?best.date:'',dates:unique.map(c=>c.date),dateCandidates:unique.map(({date,source,kind,eligible,corrected})=>({date,source,kind,eligible,corrected})),warnings,moneyLines};
  }
  // ---- Merchant: brand dictionary, web domain, company suffix, then a clean header line ----
  const BRANDS=[
    ['Tesco',['tesco','tescoexpress','tescoextra']],['麦当劳',['mcdonalds','mcdonald','mcdfoodforthought','麦当劳']],["Sainsbury's",['sainsburys','sainsbury']],
    ['ASDA',['asda','asdastores']],['Costco',['costco','costcowholesale']],['Marks & Spencer',['marksspencer','marksandspencer']],
    ['Waitrose',['waitrose']],['Morrisons',['morrisons']],['Aldi',['aldi']],['Lidl',['lidl']],['Co-op',['coop','cooperative']],
    ['Iceland',['icelandfoods']],['Budgens',['budgens']],['Boots',['bootsuk','bootsthechemist','boots*']],['Superdrug',['superdrug']],['WHSmith',['whsmith']],
    ['Pret A Manger',['pretamanger','pretamange']],['Greggs',['greggs']],['Costa Coffee',['costacoffee','costa*']],['Starbucks',['starbucks']],
    ['Caffè Nero',['caffenero','caffènero','cafenero']],['Esquires Coffee',['esquires']],['Leon',['leonrestaurants','leon*']],['Itsu',['itsu*']],
    ['Wasabi',['wasabi*']],['Burger King',['burgerking']],['KFC',['kfc','kentuckyfried']],['Popeyes',['popeyes']],['Five Guys',['fiveguys']],
    ["Nando's",['nandos']],['Wagamama',['wagamama']],['Pizza Express',['pizzaexpress']],['Prezzo',['prezzo']],['Honest Burgers',['honestburgers']],
    ['Slim Chickens',['slimchickens']],['Subway',['subway*']],['Tim Hortons',['timhortons']],['Taco Bell',['tacobell']],["Domino's",['dominos']],
    ['Pizza Hut',['pizzahut']],['Wetherspoon',['wetherspoon','jdwetherspoon']],['Shell',['shellretail']],['Esso',['esso*']],
    ['B&Q',['bandq','diy.com','bq']],['Screwfix',['screwfix']],['Argos',['argos']],['IKEA',['ikea']],['Primark',['primark']],
    [TRANSPORT_MERCHANT,['transportforlondon','transporttransport','forlondonforlondon','tfl']],['Trainline',['trainline']],['GWR',['greatwesternrailway','gwr']],
    ['South Western Railway',['southwesternrailway']],['Avanti West Coast',['avantiwestcoast']],['LNER',['lner']],
    ['Uber',['uber*']],['Bolt',['boltservices']],['Heathrow',['heathrow']],['NCP',['ncp']],['RingGo',['ringgo']],['PayByPhone',['paybyphone']],
    ['JustPark',['justpark']],['YourParkingSpace',['yourparkingspace']],["Gail's",['gailsbakery']],['Joe & The Juice',['joeandthejuice','joethejuice']],
    ['Premier Inn',['premierinn']],['Travelodge',['travelodge']],['Kineya',['kineya']],['Three Uncles',['threeuncles']],['Pho',['phot2*']],['Seesam Empire',['seesamempire','seesam']],['星巴克',['星巴克']],['肯德基',['肯德基']],['必胜客',['必胜客']],['汉堡王',['汉堡王']],['瑞幸咖啡',['瑞幸']],['海底捞',['海底捞']],
    ['罗森',['罗森']],['盒马',['盒马']],['永辉超市',['永辉超市']],['华润万家',['华润万家']],['沃尔玛',['沃尔玛']],['滴滴出行',['滴滴出行','滴滴快车','滴滴打车']],['高德打车',['高德打车']],
    ['中国铁路',['中国铁路','铁路电子客票']],['中国石化',['中国石化']],['中国石油',['中国石油']],['Kokoro',['kokoro']],['Poppins',['poppins']],['Prezzo Italian',['pfitalian']],['Wenzels',['wenzels']]
  ];
  const squash=s=>String(s).toLowerCase().replace(/(?<=[a-z])0|0(?=[a-z])/g,'o').normalize('NFKC').replace(/&/g,'and').replace(/[’'`]/g,'').replace(/[^a-z0-9\u4e00-\u9fff.]+/g,'');
  function editDistance1(a,b){if(Math.abs(a.length-b.length)>1)return false;let i=0,j=0,edits=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue;}if(++edits>1)return false;if(a.length>b.length)i++;else if(b.length>a.length)j++;else{i++;j++;}}return edits+(a.length-i)+(b.length-j)<=1;}
  // Keys ending in "*" are ordinary words (costa, wasabi, esso...) and only count in the receipt header.
  function brandIn(line,inHeader){
    const lower=String(line).toLowerCase().replace(/(?<=[a-z])0|0(?=[a-z])/g,'o');
    const flat=squash(line),words=lower.replace(/[^a-z]+/g,' ').split(' ').filter(w=>w.length>=5);
    for(const [name,rawKeys] of BRANDS)for(const raw of rawKeys){
      // Ordinary-word brands must also stand alone: a short line without prices.
      if(raw.endsWith('*')&&(!inHeader||/\d[.,]\d{2}/.test(line)||String(line).trim().split(/\s+/).length>4))continue;const key=raw.replace('*','');
      // Short keys must be whole words to avoid matching inside other words.
      if(key.length<=4){if(new RegExp('(^|[^a-z])'+key.replace('.','\\.')+'([^a-z]|$)','i').test(lower.replace(/[’'`]/g,'').replace(/&/g,'and')))return name;continue;}
      if(flat.includes(key))return name;
      if(key.length>=6&&/^[a-z]+$/.test(key)&&words.some(w=>editDistance1(w,key)))return name;
    }
    return '';
  }
  const PLACE=/^(?:[A-Za-z]{0,3}\s)?(?:farnborough|hampshire|camberley|surrey|berkshire|windsor|middlesex|hayes|staines|uxbridge|ealing|london|kingston(?:\s*upon\s*thames)?|queensmead|kingsmead|united\s*kingdom|england|uk|gb)(?:\s+[A-Za-z]{1,3})*\.?$|shopping\s*cent|\bunit\b|\broad\b|\bstreet\b|town\s*centre|\bdine\s*in\b|\bitem\b|\bprice\b|restart|mastercard|contactless|transferable|not\s*for\s*travel/i;
  function cleanHeader(line){
    const s=line.replace(/[^A-Za-z\u4e00-\u9fff&' .-]/g,' ').replace(/\s+/g,' ').trim();
    const letters=(line.match(/[A-Za-z\u4e00-\u9fff]/g)||[]).length,words=s.split(' ').filter(w=>/^[A-Za-z&'.-]{3,}$/.test(w)&&/[aeiouy]/i.test(w));
    if(letters<4||letters/line.replace(/\s/g,'').length<0.75||!words.length||s.split(' ').length>6)return '';
    if(PLACE.test(s))return '';
    if(/receipt|invoice|发票|收据|\btax\b|\bvat\b|\bdate\b|\btotal\b|welcome|thank|order|table|server|cashier|tel\b|phone|store\s*no|www|http|street|road|\blane\b|\bavenue\b|london|customer|copy|merchant|terminal|location|purchase|parking|general|take\s*away|eat\s*in|survey|feedback/i.test(s))return '';
    return s;
  }
  // Chinese receipts: a labelled shop name, the seller on a VAT invoice, a company name, or the heading.
  const CN_NOT_SHOP=/欢迎|光临|谢谢|惠顾|小票|收据|发票|凭[证条]|结[账帐]|账单|订单|单号|流水|桌[号台]|日期|时间|电话|热线|地址|收银|合计|总计|数量|单价|金额|品名|商品|名称|编号|序号|税|号码|代码|会员|积分|扫码|二维码|支付|付款|交易|状态|人数|堂食|外[卖带]|打包|取餐|自提|顾客|客户|购买方|销售方|开票|备注|联系|网址|公众号|存根|持卡人|签名|终端|批次|国家|监制|校验|密码|电子|客票|全国|统一|优惠|折扣|余额|商户号|明细|年.*月/;
  const CN_SHOP=/[\u4e00-\u9fff()·]{2,30}?(?:有限责任公司|有限公司|股份公司|饭店|酒店|宾馆|餐厅|餐馆|酒楼|面馆|火锅|咖啡|超市|便利店|商场|百货|药房|药店|书店|加油站|旗舰店|分店|店)/;
  function chineseMerchants(lines,add){
    const rows=lines.map(l=>l.normalize('NFKC')),clean=s=>s.replace(/\s+\S{1,8}:.*$/,'').replace(/^[\s:·|-]+|[\s:·|-]+$/g,'').slice(0,60);
    const isName=s=>/[\u4e00-\u9fff]{2,}|[A-Za-z]{3,}/.test(s)&&!/^[\d\s]*$/.test(s),names=[];
    rows.forEach((row,i)=>{
      const m=row.match(/(?:商\s*户|商\s*家|门\s*店|店\s*铺|店|收款方|收款单位|收款商户)(?:\s*名\s*称?|\s*全\s*称)?\s*:\s*(.+)$/)||row.match(/^\s*(?:收款方|收款单位|商户全称|商户名称|门店名称)\s+(.+)$/);
      if(m){const name=clean(m[1]);if(isName(name)&&!/^(?:编?号|电话|地址)/.test(name))add(name,105-Math.min(i,20)/10,'商户名称');}
      // OCR often joins the two columns: "购买方名称:甲公司销售方名称:乙公司".
      for(const n of row.matchAll(/(购\s*买\s*方|销\s*售\s*方)?[\s信息]*(?<![户家店物目品])名\s*称\s*:\s*(.+?)(?=购\s*买\s*方|销\s*售\s*方|名\s*称\s*:|统一社会|纳税人|\s\S{1,8}:|$)/g))names.push({name:clean(n[2]).replace(/\s+[购销买售方信息\s]+$/,''),side:(n[1]||'')[0]||''});
    });
    // A VAT invoice names the buyer first and the seller last. A lone name may be the buyer (the
    // user's own company), so it is only offered, unless its line says which one it is.
    const seller=names.filter(n=>n.side==='销').pop()||(names.length>1?names.at(-1):null);
    if(seller&&isName(seller.name))add(seller.name,110,'销售方');
    else if(names.length&&isName(names[0].name)&&names[0].side!=='购')add(names[0].name,28,'名称');
    if(names.length)return;
    const body=rows.findIndex(l=>/(?<![\d.])\d+\.\d{2}(?!\d)|合\s*计|数量|单价/.test(l));
    rows.slice(0,Math.min(body<0?12:body,12)).forEach((row,i)=>{
      const flat=row.replace(/\s+/g,'');if(CN_NOT_SHOP.test(flat))return;
      const shop=flat.match(CN_SHOP),cjk=(flat.match(/[\u4e00-\u9fff]/g)||[]).length;
      if(shop)add(flat.length<=30&&!/\d{3}/.test(flat)?flat:shop[0],62-i,'店名');
      else if(cjk>=2&&cjk/flat.length>=0.6&&flat.length<=20&&!/\d/.test(flat))add(flat,45-i*3,'抬头');
    });
  }
  function merchantCandidates(lines,currency){
    const found=[],add=(name,score,why)=>{if(name&&!found.some(f=>f.name.toLowerCase()===name.toLowerCase()))found.push({name,score,why});};
    const totalAt=lines.findIndex(l=>/\btotal\b|合计|实付/i.test(l)),hits=new Map();
    lines.forEach((line,i)=>{if(/www\.|https?:|visit|thank|clubcard|nectar|saving|优惠/i.test(line))return;const b=brandIn(line,i<10);if(b){const h=hits.get(b)||{first:i,count:0,beforeTotal:totalAt<0||i<totalAt};h.count++;hits.set(b,h);}});
    // A brand seen only below the total (adverts, other shops) ranks under a clean header line.
    for(const [b,h] of hits)add(b,h.beforeTotal||h.count>1?100-Math.min(h.first,40)+Math.min(h.count-1,4)*5:32,'品牌');
    lines.forEach((line,i)=>{const m=line.toLowerCase().match(/(?:www\.|@)?([a-z0-9-]{3,})\.(?:co\.uk|com|uk|org\.uk|net)\b/);
      if(m&&!/^(gov|google|facebook|instagram|tripadvisor|justeat|deliveroo|ubereats|survey|feedback|mail|gmail|outlook|hotmail|tellus|vatreg|receipt|order|survey|foodforthought|myopinion|paypal|apple|microsoft|amazon|visa|mastercard)/.test(m[1]))add(m[1].replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase()),totalAt>=0&&i>totalAt?29:70-Math.min(i,30)/2,'网址');});
    lines.slice(0,25).forEach((line,i)=>{const m=line.match(/([A-Z][A-Za-z&'.\- ]{2,40}?)\s+(?:Ltd|LTD|Limited|LIMITED|PLC|plc)\b/);if(m&&cleanHeader(m[1]))add(m[1].trim()+' Ltd',60-i,'公司名');});
    let header=lines.slice(0,10);const body=header.findIndex(l=>/(?<![\d.])\d+[.,]\d{2}(?!\d)|\btotal\b/i.test(l));if(body>=0)header=header.slice(0,body);
    header.forEach((line,i)=>{const c=cleanHeader(line);if(c)add(c,40-i*3,'抬头');});
    if(currency==='CNY')chineseMerchants(lines,add);
    return found.sort((a,b)=>b.score-a.score);
  }
  function merchantFrom(lines){const c=merchantCandidates(lines);return c.length&&c[0].score>=30?c[0].name:'';}
  // ---- Amount: classify lines, vote across total/payment lines, cross-check arithmetic ----
  const HEADER=/\b(qty|quantity|description|item)\b.*\b(price|total|amount)\b|\bprice\b.*\btotal\b/i;
  const SUBTOTAL=/sub\s*-?\s*t[a-z]{2,4}[l1\]|]|小计/i;
  const NEGATIVE=/sub\s*-?\s*t[a-z]{2,4}[l1\]|]|小计|\bvat\b|\btax(?:able)?\b|\bnet\b|zero\s*rated|税|change(?:\s*due)?|找零|找赎|tendered|tenderad|\bcash\b|saving|discount|promotion|\boffer|coupon|voucher|clubcard|nectar|优惠|折扣|\bpoints\b|\bitems?\b|quantity|\btip\b|gratuity|service\s*charge|deposit|balance\s*(?:b\/?f|brought|remaining)|(?:gift\s*card|\bcard|\bnew|\baccount|\bwallet|\bavailable|\bprevious)\s*balance|余额|\beach\b|@/i;
  const TOTAL=/grand\s*total|\btotal\b|\btot\s*al\b|amount\s*(?:due|paid|payable)|b\s?a\s?l\s?a\s?n\s?c\s?e\s*(?:due|to\s*pay)?\b|to\s*pay\b|a?m[o0]unt\s*[:;]|^\s*amount\b|价税合计|实付|实收|应付|已付(?:金额|款)?|合计|总\s*金\s*额|总\s*计|总\s*额|总\s*[数價价]/i;
  const PAYMENT=/pay[a-z]{2,4}t\b|\b(?:gift\s?card|card|visa|master\s*card|mastercard|amex|american\s*express|maestro|debit|credit|contactless|apple\s*pay|google\s*pay|chip|payment|paid|charged|auth(?:orised|orized)?|sale|received|purchase)\b/i;
  const MONEY=/(?<![\d.])([£€¥￥$¢]\s*)?((?:\d{1,3}(?:,\d{3})+|\d{1,6})\s?\.\s?\d{2}|\d{1,6},\d{2})(?![\d])/g;
  // Euro mode also reads continental amounts: 1.234,56 and 1 234,56. Labels below are the
  // words used for totals, payments and tax on euro receipts; they stay off in pound mode.
  const MONEY_EUR=/(?<![\d.])([£€¥￥$¢]\s*)?(\d{1,3}(?:[. ]\d{3})+,\d{2}|(?:\d{1,3}(?:,\d{3})+|\d{1,6})\s?\.\s?\d{2}|\d{1,6},\d{2})(?![\d])/g;
  const TOTAL_EU=/(?<!\p{L})(?:summe|endsumme|gesamt(?:betrag|summe)?|zu\s*zahlen|zahlbetrag|rechnungsbetrag|betrag|montant(?:\s*(?:total|ttc|d[uû]))?|total\s*ttc|(?:net\s*)?[àa]\s*payer|totale(?:\s*(?:euro|eur|complessivo|documento))?|importo(?:\s*(?:pagato|totale))?|totaal(?:bedrag)?|te\s*betalen|bedrag|importe(?:\s*total)?|a\s*pagar)(?!\p{L})/iu;
  const TOTAL_STRONG_EU=/zu\s*zahlen|gesamtbetrag|endsumme|total\s*ttc|[àa]\s*payer|importo\s*pagato|te\s*betalen|a\s*pagar/i;
  const SUBTOTAL_EU=/zwischensumme|sous-?\s*total|subtotale|subtotaal/i;
  const NEGATIVE_EU=/zwischensumme|sous-?\s*total|subtotale|subtotaal|(?<!\p{L})(?:mwst|ust|mehrwertsteuer|steuer|netto|tva|ht|iva|imponibile|btw|r[üu]ckgeld|monnaie(?:\s*rendue)?|rendu|resto|cambio|wisselgeld|gegeben|esp[eè]ces|bar|contanti|efectivo|contant|rabatt|remise|sconto|korting|descuento|pfand|trinkgeld|pourboire|mancia|fooi|propina)(?!\p{L})/iu;
  const PAYMENT_EU=/(?<!\p{L})(?:karte|kartenzahlung|ec-?karte|girocard|bezahlt|carte(?:\s*bancaire)?|cb|pay[ée]|carta(?:\s*di\s*credito)?|pagato|pagamento|pin|pinnen|betaald|tarjeta|pagado)(?!\p{L})/iu;
  function moneyValues(line,currency){
    const out=[],pattern=currency==='EUR'?MONEY_EUR:MONEY;let m;pattern.lastIndex=0;
    while((m=pattern.exec(line))){
      const before=line.slice(0,m.index),after=line.slice(m.index+m[0].length),sign=(m[1]||'').trim();
      if(/[-−]\s*[£€¥￥$¢]?\s*$/.test(before))continue;
      let v=m[2].replace(/\s/g,'');v=/,\d{2}$/.test(v)?v.replace(/\./g,'').replace(',','.'):v.replace(/,/g,'');
      const unit=sign==='£'||/\bGBP\s*$/i.test(before)||/^\s*(?:£|GBP\b)/i.test(after)?'GBP':sign==='€'||/\bEUR\s*$/i.test(before)||/^\s*(?:€|EUR\b|EUROS?\b)/i.test(after)?'EUR':/\b(?:CNY|RMB)\s*$/i.test(before)||/^\s*(?:元|CNY\b|RMB\b)/i.test(after)?'CNY':/[¥￥]/.test(sign)?'¥':'';
      try{minor(v);out.push({value:v,symbol:!!m[1],unit});}catch(_){}
    }
    return out;
  }
  // OCR letters inside a labelled amount: "l2.5O" -> "12.50".
  function repairDigits(line,warnings){return line.replace(/(?<![\w.])([£€¥￥$]?\s*[0-9OoIl|]{1,9}\s*[.,]\s*[0-9OoIl|]{2})(?![\w.])/g,token=>{
    if(!/\d/.test(token))return token;const fixed=token.replace(/[Oo]/g,'0').replace(/[Il|]/g,'1').replace(/\s*([.,])\s*/g,'$1');
    if(fixed!==token)warnings.push('总额中的疑似 OCR 字符或小数空格已修正，请对照原件核对');return fixed;});}
  function candidatePool(){
    const pool=new Map(),add=(value,base,kind,source,repaired)=>{const k=minor(value);const c=pool.get(k)||{value:money(k),score:-999,kinds:new Set(),hits:0,source,repaired:false};if(kind!=='other')c.strong=(c.strong||0)+1;
      if(base>c.score){c.score=base;c.source=source;c.repaired=!!repaired;}c.kinds.add(kind);c.hits++;pool.set(k,c);};
    return {pool,add};
  }
  // Agreement between lines raises a candidate: total = payment, subtotal - discount, total + service, split payments.
  function crossCheck(pool,{subtotals,savings,services,tenders,totals}){
    const saved=savings.reduce((a,b)=>a+b,0);
    for(const [k,c] of [...pool]){
      // A repaired value is only kept when another line shows the same amount.
      if(c.repaired&&(c.strong||0)<2){pool.delete(k);continue;}
      if(c.kinds.has('total')&&c.kinds.has('payment'))c.score+=45;
      else if((c.strong||0)>1&&c.score>=90)c.score+=15;
      if(saved>0&&(subtotals.some(s=>s-saved===k)||totals.some(t=>t-saved===k))){c.score+=35;c.support=true;}
      else if(c.score>=90&&subtotals.includes(k)){c.score+=20;c.support=true;}
      // Total + service charge = amount due: the sum is what was paid (tills may round it to 5p).
      if(c.score>=90&&services.some(s=>s<k&&totals.some(t=>t!==k&&Math.abs(t+s-k)<=5))){c.score+=50;c.support=true;}
      if(c.kinds.has('total')&&tenders.some((a,i)=>tenders.some((b,j)=>j>i&&a!==k&&b!==k&&a+b===k))){c.score+=60;c.support=true;}
    }
    return [...pool.values()].filter(c=>c.score>0).sort((a,b)=>b.score-a.score||minor(b.value)-minor(a.value));
  }
  function currencyWarning(found,currency){return '票据上的金额标着 '+CURRENCY_SYMBOLS[found]+'，但这张发票按'+CURRENCY_NAMES[currency].split(' ')[0]+'记录；不做汇率换算，请核对';}
  // ---- Renminbi: till slips, VAT e-invoices, train tickets and payment-app screenshots ----
  // The words that name the sum actually paid come first; 应付 / 合计 may still have a discount to come.
  const YUAN_PAID=/实\s*付|实际(?:支付|付款)|(?:支付|付款|交易|消费)\s*金\s*额|已\s*付|价\s*税\s*合\s*计|小\s*写|票\s*价|(?:优惠|折扣?|抵扣)后(?:金额|价|合计|应付)?/;
  const YUAN_TOTAL=/应\s*[付收]|合\s*计|共\s*计|总\s*计|总\s*[额价]|总\s*金\s*额|订单金额|车\s*费|^[^\w\u4e00-\u9fff]*金\s*额/;
  const YUAN_RECEIVED=/实\s*收|收款金额/,YUAN_CHANGE=/找\s*[零赎回]/,YUAN_SAVED=/优\s*惠|折\s*扣|满\s*减|立\s*减|红\s*包|抵\s*扣|代金券|优惠券|减\s*免/;
  const YUAN_IGNORE=/找\s*[零赎回]|优\s*惠|折\s*扣|满\s*减|立\s*减|红\s*包|抵\s*扣|代金券|减\s*免|余\s*额|小\s*计|税|单\s*价|原\s*价|数\s*量|积\s*分|押\s*金|会员价|节\s*省|已\s*省|退\s*款|服务费|配送费|运费|包装费|手续费/;
  const YUAN_PAYMENT=/微\s*信|支付宝|银\s*联|云闪付|刷\s*卡|银行卡|信用卡|储蓄卡|借记卡|会员卡|储值卡|现\s*金|扫\s*码|数字人民币/;
  const YUAN_SCREEN=/支付成功|付款成功|交易成功|当前状态|账单详情|(?:支付|转账)时间/;
  // Several labels printed on one row: "应收 45.00 实收 100.00 找零 55.00".
  const YUAN_SPLIT=/([\d元圆])[\s,;|/]*(?=实\s*[付收]|应\s*[付收]|找\s*[零赎回]|合\s*计|总\s*[计额价]|小\s*计|优\s*惠|折\s*扣|余\s*额|微\s*信|支付宝|银\s*联|现\s*金|刷\s*卡|税\s*额|数\s*量|单\s*价|已\s*付|原\s*价)/g;
  // Two decimals always count. "¥35", "35元" and "35.5元" count only when marked as money.
  function yuanValues(line){
    const out=[],pattern=/(?<![\d.])(£|€|\$|¥|CNY|RMB|人民币)?\s*(\d{1,3}(?:[.,]\d{3})+\.\d{2}|(?:\d{1,3}(?:,\d{3})+|\d{1,7})(?:\s?\.\s?\d{1,2}|,\d{2})?)(?!\.?\d)\s*(元|圆|CNY\b|RMB\b|£|€)?/gi;let m;
    while((m=pattern.exec(line))){
      const before=line.slice(0,m.index),after=line.slice(m.index+m[0].length),marks=(m[1]||'')+(m[3]||'');
      if(/[-−]\s*$/.test(before)||/^\s*(?:%|kg|km|g\b|l\b|公里|千克|公斤|斤|升|分钟|小时)/i.test(after))continue;
      const unit=/£/.test(marks)?'GBP':/€/.test(marks)?'EUR':/¥|CNY|RMB|人民币|元|圆/i.test(marks)?'CNY':'';
      let v=m[2].replace(/\s/g,'');v=/^\d+,\d{2}$/.test(v)?v.replace(',','.'):v.replace(/,|\.(?=.*\.)/g,'');
      if(!/\.\d{2}$/.test(v)&&unit!=='CNY')continue;
      try{minor(v);out.push({value:v,unit,index:m.index,whole:!v.includes('.')});}catch(_){}
    }
    return out;
  }
  // The amount in words on an invoice (壹佰贰拾捌圆叁角) confirms the printed figure.
  function yuanInWords(line){
    const m=line.replace(/\s+/g,'').match(/([零壹贰叁肆伍陆柒捌玖拾佰仟万]+)[圆元](?:零?([壹贰叁肆伍陆柒捌玖])角)?(?:零?([壹贰叁肆伍陆柒捌玖])分)?/);if(!m)return 0;
    const digit=c=>'零壹贰叁肆伍陆柒捌玖'.indexOf(c),units={拾:10,佰:100,仟:1000};let total=0,section=0,n=0;
    for(const c of m[1]){if(c==='万'){total+=(section+n)*10000;section=n=0;}else if(units[c]){section+=(n||1)*units[c];n=0;}else n=digit(c);}
    return (total+section+n)*100+(m[2]?digit(m[2])*10:0)+(m[3]?digit(m[3]):0);
  }
  function yuanCandidates(moneyLines,warnings){
    const {pool,add}=candidatePool(),subtotals=[],savings=[],services=[],tenders=[],totals=[],received=[],changes=[];
    const rows=moneyLines.flatMap(line=>line.normalize('NFKC').replace(/(¥\s*)[Il|\]!](?=\d)/g,'$11').replace(YUAN_SPLIT,'$1\n').split('\n'));
    const every=rows.flatMap(yuanValues),units=new Set(every.map(v=>v.unit)),own=units.has('CNY'),pick=vals=>own?vals.filter(v=>!v.unit||v.unit==='CNY'):vals;
    // On a slip that prints cents, a whole number may have lost its decimal point: offer it, never fill it in.
    const cents=every.some(v=>/\.\d{2}$/.test(v.value)),invoice=rows.some(r=>/价\s*税\s*合\s*计|小\s*写/.test(r)),screen=rows.some(r=>YUAN_SCREEN.test(r));
    const isBare=row=>!!row&&!/[A-Za-z\u4e00-\u9fff]/.test(row.replace(/CNY|RMB|人民币|元|圆/gi,''));
    rows.forEach((raw,i)=>{
      const paid=raw.match(YUAN_PAID),took=!paid&&raw.match(YUAN_RECEIVED),label=paid||took,plain=raw.replace(/(?<!不)含税/g,'');
      const ignored=!label&&(YUAN_IGNORE.test(plain)||NEGATIVE.test(plain)||HEADER.test(raw)),sum=!label&&!ignored&&(YUAN_TOTAL.test(raw)||TOTAL.test(raw));
      const isPayment=!label&&!ignored&&!sum&&(YUAN_PAYMENT.test(raw)||PAYMENT.test(raw)),bill=screen&&!label&&isBare(raw);
      const row=label||sum||isPayment?repairDigits(raw,warnings):bill?raw.replace(/^[^\d¥]*[-−]\s*/,''):raw,own2=yuanValues(row);
      let vals=pick(own2);
      if(YUAN_SAVED.test(raw)&&!paid){const v=yuanValues(raw.replace(/[-−]/g,' ')).at(-1);if(v)savings.push(minor(v.value));}
      if(/服务费|配送费|运费|包装费|手续费/.test(raw))vals.forEach(v=>services.push(minor(v.value)));
      if(YUAN_CHANGE.test(raw))vals.forEach(v=>changes.push(minor(v.value)));
      if(/小\s*计/.test(raw))vals.forEach(v=>subtotals.push(minor(v.value)));
      if(isPayment||/券|礼品卡/.test(raw))vals.forEach(v=>tenders.push(minor(v.value)));
      // An invoice prints "合计 ¥net ¥tax" above the sum including tax.
      if(invoice&&sum&&/合\s*计/.test(raw)){if(vals.length>1)subtotals.push(minor(vals.at(-2).value)+minor(vals.at(-1).value));return;}
      if(!own2.length&&(label||sum||isPayment)){
        const whole=!/[件笔张数号人份]/.test(row)&&(label||/应\s*[付收]/.test(row))&&row.match(/^[^\d]*?([1-9]\d{0,5}(?:\.\d)?)\s*$/),prev=rows[i-1]||'';
        if(whole)vals=[{value:whole[1],index:row.length,whole:!whole[1].includes('.')}];
        // A label alone on its line takes the amount below it, unless labels and amounts are in separate columns.
        else if(!/\d/.test(row)&&isBare(rows[i+1])&&(/\d/.test(prev)||!(YUAN_PAID.test(prev)||YUAN_TOTAL.test(prev)||YUAN_IGNORE.test(prev))))vals=pick(yuanValues(rows[i+1]));
      }
      if(ignored)return;
      const chosen=label?vals.find(v=>v.index>label.index)||vals[0]:vals.at(-1),kind=label||sum||bill?'total':isPayment?'payment':'other';
      const base=paid?140:took?125:bill?120:sum?100:isPayment?90:5;
      vals.forEach(v=>add(v.value,v===chosen?base-(base>5&&v.whole&&cents?45:0):Math.min(base,5),v===chosen?kind:'other',raw.slice(0,120)));
      if(chosen&&took)received.push(minor(chosen.value));
      if(chosen&&sum)totals.push(minor(chosen.value));
    });
    for(const row of rows){const n=yuanInWords(row);if(n>0)add(money(n),130,'total',row.slice(0,120));}
    // Cash handed over less change is the price: 实收 100.00, 找零 55.00.
    for(const c of changes)for(const r of received)if(r>c){const paid=pool.get(r-c),cash=pool.get(r);if(paid){paid.score+=60;paid.support=true;}if(cash)cash.score=Math.min(cash.score,40);}
    const ranked=crossCheck(pool,{subtotals,savings,services,tenders,totals});
    if(!own)for(const c of ['GBP','EUR'])if(units.has(c)){warnings.push(currencyWarning(c,'CNY'));break;}
    return ranked;
  }
  function amountCandidates(lines,moneyLines,warnings,currency='GBP'){
    if(currency==='CNY')return yuanCandidates(moneyLines,warnings);
    const {pool,add}=candidatePool(),subtotals=[],savings=[],services=[],tenders=[],totals=[],euro=currency==='EUR',other=euro?'GBP':'EUR';
    // The chosen currency wins: a receipt quoting both shows only the chosen figures.
    // Separate a currency code fused to a value before checking for mixed currencies.
    const prepared=lines.map((line,i)=>{
      const raw=moneyLines[i]||line;
      return raw.replace(/\b(GBP|EUR)(?=[0-9OoIl|]+[.,]\s?[0-9OoIl|]{2}\b)/gi,'$1 ')
        .replace(/\b(GBP|EUR)\s+[Oo](?=[.,]\s?\d{2}\b)/gi,(_,code)=>{
          warnings.push('总额中的疑似 OCR 字符或小数空格已修正，请对照原件核对');
          return code+' 0';
        });
    });
    const units=new Set();prepared.forEach(line=>moneyValues(line,currency).forEach(v=>{if(v.unit)units.add(v.unit);}));
    const hasOwn=units.has(currency),pick=vals=>hasOwn?vals.filter(v=>v.unit!==other&&v.unit!=='CNY'):vals;
    let totalOrder=0;
    lines.forEach((line,i)=>{
      // OCR often reads "£1" as "£]" or "£|".
      let amountLine=prepared[i].replace(/([£€])\s*[\]|lI!]\s*(?=\d[.,]\s?\d{2})/g,'$11');
      const repairedTotal=/^\s*T[O0]TA[L1|](?=\s|[:：£€])/i.test(line)&&!TOTAL.test(line);
      if(repairedTotal)warnings.push('总额中的疑似 OCR 字符或小数空格已修正，请对照原件核对');
      const totalWord=repairedTotal||TOTAL.test(line)||euro&&TOTAL_EU.test(line),paymentWord=PAYMENT.test(line)||euro&&PAYMENT_EU.test(line);
      if(totalWord||paymentWord)amountLine=repairDigits(amountLine,warnings);
      let vals=pick(moneyValues(amountLine,currency));
      const header=HEADER.test(line)&&!/total\s*(?:to\s*pay|due|paid|amount)/i.test(line);
      const negative=(NEGATIVE.test(line.replace(/\b(?:card|visa|amex|debit|credit)\s+tendered/i,'card paid'))||euro&&NEGATIVE_EU.test(line))&&!/total\s*(?:incl|including)|价税合计/i.test(line)&&!(euro&&totalWord&&/inkl|incl|inclus|ttc|compres/i.test(line))&&!/^\s*(?:total|amount)\s*(?:to\s*pay|due|paid)\b/i.test(line)&&!/\bbalance\s*to\s*pay\s*[£€]\s*\d/i.test(line);
      const coded=euro?/\d[.,]\s?\d{2}\s*(?:EUR\b|€)|(?:\bEUR|€)\s*\d/i.test(line)&&(/a?m[o0]unt|charge|paid|\bfee|tarif/i.test(line)||/^\W*(?:EUR)?\s*\d[\d. ]*[.,]\s?\d{2}\s*(?:EUR|EURO)?\W*$/i.test(line)):/\d[.,]\s?\d{2}\s*GBP\b|\bGBP\s*\d/i.test(line)&&(/a?m[o0]unt|charge|paid|\bfee|tarif/i.test(line)||/^\W*(?:GBP)?\s*\d+[.,]\s?\d{2}\s*(?:GBP)?\W*$/i.test(line));
      const isTotal=!header&&!negative&&totalWord,isPayment=!header&&!negative&&!isTotal&&(paymentWord||coded)&&(!/card\s*(?:number|no\b)|xxxx|\*{4}/i.test(line.replace(/\d[.,]\d{2}.*/,''))||/contactless\s*[£€]\s*\d/i.test(line));
      // Split payments (cash + card, voucher + card) are collected to check against totals.
      if(/\bcash\b|voucher|coupon|gift\s*card|现金|券|\bcard\b|visa|master|amex|american\s*express|debit|contactless/i.test(line)&&!/change|找零|(?<!card\s)tendered|card\s*(?:number|no\b)/i.test(line))moneyValues(amountLine,currency).forEach(v=>tenders.push(minor(v.value)));
      if(/service\s*charge|\bS\/C\b|服务费/i.test(line))vals.forEach(v=>services.push(minor(v.value)));
      if(SUBTOTAL.test(line)||euro&&SUBTOTAL_EU.test(line))vals.forEach(v=>subtotals.push(minor(v.value)));
      if(/saving|discount|promotion|优惠|折扣/i.test(line)||euro&&/rabatt|remise|sconto|korting|descuento/i.test(line)){const m=line.match(/-\s*[£€$]?\s*(\d+[.,]\d{2})/);if(m&&/[1-9]/.test(m[1]))savings.push(minor(m[1].replace(',','.')));}
      // A label alone on its line: take a bare amount from the next line only.
      const next=prepared[i+1];
      if(!vals.length&&(isTotal||isPayment)&&next&&!moneyValues(amountLine,currency).length){
        const bare=next.replace(/\b(?:GBP|EUR(?:O|OS)?)\b/ig,'');
        if(/^[^A-Za-z]*\d+[.,]\s?\d{2}[^A-Za-z]*$/.test(bare))vals=pick(moneyValues(next,currency));
      }
      // On a tilted delivery slip the sum can come out just above "Amount paid". Take it only when the
      // line before it already has its own amount. Not for a plain TOTAL, where it may be the last item.
      if(!vals.length&&isTotal&&i>1&&/^\W*(?:amount\s*paid|已付(?:金额|款)?)\W*$/i.test(line)&&/^\W*[£€]\s*\d+[.,]\s?\d{2}\W*$/.test(prepared[i-1])&&moneyValues(prepared[i-2],currency).length&&!moneyValues(amountLine,currency).length)vals=pick(moneyValues(prepared[i-1],currency));
      // "Total Operator Charges" style lines are partial totals; a bare "Total £x" is the final one.
      const partial=/\btotal\s+(?!to\b|due\b|paid\b|amount\b|incl)[a-z]{3,}\s+(?:[a-z]+\s+)?(?:charges?|items?|fees?|cost)\b/i.test(line);
      const base=isTotal?(partial?92:/grand\s*total|total\s*(?:to\s*pay|due|paid|amount)|amount\s*(?:due|paid)|balance\s*due|实付|已付|价税合计|^\W*total\s*[:：]?\s*[£€$]?\s*\d/i.test(line)||euro&&TOTAL_STRONG_EU.test(line)?110:100):isPayment?90:negative||header?-1:5;
      if(base<0)return;
      vals.forEach((v,j)=>{
        const kind=isTotal?'total':isPayment?'payment':'other',last=j===vals.length-1;
        add(v.value,base-(last?0:35)+(isTotal?Math.min(totalOrder,3)*4:0),kind,line.slice(0,120));
        // OCR often reads "£" as 8, 2, 6 or E: offer the value without that leading digit.
        if((isTotal||isPayment)&&!v.symbol&&!(euro&&v.unit)&&/^[25689]\d+\.\d{2}$/.test(v.value)&&minor(v.value)>=1000&&/[1-9]/.test(v.value.slice(1).split('.')[0]+v.value.slice(-2)))add(v.value.slice(1),base-45,kind,line.slice(0,120),true);
      });
      if(isTotal&&vals.length){totalOrder++;totals.push(minor(vals[vals.length-1].value));}
    });
    const ranked=crossCheck(pool,{subtotals,savings,services,tenders,totals});
    if(ranked.some(c=>c.repaired&&c===ranked[0]))warnings.push('总额前疑似把 '+CURRENCY_SYMBOLS[currency]+' 识别成数字，已给出修正候选，请核对原件');
    if(units.has(other)&&!hasOwn)warnings.push(currencyWarning(other,currency));
    else if(!hasOwn&&(units.has('CNY')||units.has('¥')))warnings.push(currencyWarning('CNY',currency));
    return ranked;
  }
  function parse(text,opts={}){
    // Some OCR engines glue the year to the time ("Jul202613:03", "20/07/202610:17AM").
    text=String(text||'').replace(/\r/g,'').replace(/((?:19|20)\d{2})(?=\d{1,2}:\d{2})/g,'$1 ').replace(/((?:19|20)\d{2}[-/.]\d{2}[-/.]\d{2})(?=\d{2}:\d{2})/g,'$1 ');const currency=normalizeCurrency(opts.currency),dateResult=receiptDates(text,{...opts,currency}),dates=dateResult.dates,warnings=[...dateResult.warnings];
    const lines=text.split('\n').map(s=>s.trim()).filter(Boolean);
    const ranked=amountCandidates(lines,dateResult.moneyLines,warnings,currency),top=ranked[0],second=ranked[1];
    // Fill automatically only when the best value is a labelled total/payment and clearly ahead.
    // A lone total that disagrees with a lone card payment is ambiguous (one of them is misread).
    const uncorroborated=c=>c&&(c.strong||0)<=1&&!c.support;
    const clash=top&&second&&second.score>=90&&uncorroborated(top)&&uncorroborated(second)&&[...top.kinds][0]!==[...second.kinds][0];
    const confident=top&&top.score>=90&&!clash&&(!second||second.score<90||top.score-second.score>=20);
    const amounts=ranked.slice(0,8).map(c=>c.value);
    const amountKinds=Object.fromEntries(ranked.slice(0,8).map(c=>[c.value,
      c.kinds.has('total')?(c.kinds.has('payment')?'matched':'total'):c.kinds.has('payment')?'payment':'other']));
    if(!top)warnings.push('未识别出金额，请手动填写');
    else if(!confident)warnings.push(top.score>=90?'出现多个合计金额，请点击候选或手动填写实际付款总额':'未找到明确的总额字段，请点击候选或手动填写');
    const merchants=merchantCandidates(lines,currency),merchant=merchants.length&&merchants[0].score>=30?merchants[0].name:'';
    warnings.push(merchant?'商家名称为候选结果，请核对；所在地需手动填写':'未能可靠识别商家，请点击候选或手动填写');
    return {currency,date:dateResult.date,amount:confident?top.value:'',merchant,dates,dateCandidates:dateResult.dateCandidates,amounts,amountKinds,merchants:merchants.slice(0,4).map(m=>m.name),warnings:[...new Set(warnings)]};
  }
  function filter(rows,{from='',to='',category='all',search=''}={}){
    const q=search.trim().toLowerCase();return rows.filter(r=>!r.deletedAt&&(!from||r.date>=from)&&(!to||r.date<=to)&&(category==='all'||r.category===category)&&(!q||`${r.merchant} ${r.location||''} ${r.note||''}`.toLowerCase().includes(q))).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  }
  function totals(rows){const out={};rows.forEach(r=>{const c=currencyOf(r);out[c]=(out[c]||0)+Number(r.amountMinor);});return out;}
  // City transport is a pounds-only monthly allowance (user-confirmed).
  // Meals on a trip follow the country of the trip: the UK stays at £50 a day (user-confirmed);
  // the others are the daily meal allowances (餐补/人天) of the Europe region in the Hanshow
  // travel standard (财务报销流程指南, slide 差旅报销申请-5), all quoted in euros.
  const MEAL_DAILY_LIMIT_MINOR=5000;
  // China (user-confirmed 2026-12-29): renminbi, with no daily allowance yet. A rate of 0 means
  // the trip only shows a running total, without "left" or "over".
  const TRIP_COUNTRIES=[['GB','英国','United Kingdom','GBP',5000],['CN','中国','China','CNY',0],['NL','荷兰','Netherlands','EUR',5000],['BE','比利时','Belgium','EUR',5000],['LU','卢森堡','Luxembourg','EUR',5000],['DE','德国','Germany','EUR',5000],['FR','法国','France','EUR',5000],['CH','瑞士','Switzerland','EUR',6000],['PL','波兰','Poland','EUR',4000],['IT','意大利','Italy','EUR',4000],['AT','奥地利','Austria','EUR',5000],['GR','希腊','Greece','EUR',4000],['ES','西班牙','Spain','EUR',4000],['IE','爱尔兰','Ireland','EUR',5000],['PT','葡萄牙','Portugal','EUR',4000],['FI','芬兰','Finland','EUR',6000],['CZ','捷克','Czech Republic','EUR',4000],['SK','斯洛伐克','Slovakia','EUR',4000],['HU','匈牙利','Hungary','EUR',4000],['SE','瑞典','Sweden','EUR',6000],['DK','丹麦','Denmark','EUR',6000],['NO','挪威','Norway','EUR',6000],['IS','冰岛','Iceland','EUR',6000],['RS','塞尔维亚','Serbia','EUR',4000],['RO','罗马尼亚','Romania','EUR',4000],['BG','保加利亚','Bulgaria','EUR',4000],['RU','俄罗斯','Russia','EUR',4000],['ZA','南非','South Africa','EUR',4000],['HR','克罗地亚等其他东欧国家','Croatia and other Eastern European countries','EUR',4000],['IL','以色列等中东国家','Israel and other Middle Eastern countries','EUR',5000]].map(([code,zh,en,currency,dailyMinor])=>({code,zh,en,currency,dailyMinor}));
  // Business days without a country (older data, or a day marked before countries existed) are UK days.
  function tripCountry(code){return TRIP_COUNTRIES.find(c=>c.code===code)||TRIP_COUNTRIES[0];}
  function countryLabel(code,lang){const c=tripCountry(code);return lang==='en'?c.en:c.zh;}
  // ---- Subsistence shortcut buttons by country (list approved by the user; at most five each) ----
  // McDonald's has no restaurants in Iceland, and its Russian ones became Vkusno i tochka.
  const COUNTRY_MERCHANTS={
    GB:MEAL_MERCHANTS,CN:['麦当劳','肯德基','瑞幸咖啡','全家','罗森'],
    NL:['麦当劳','Albert Heijn','Jumbo','Lidl','FEBO'],BE:['麦当劳','Delhaize','Colruyt','Carrefour','Quick'],LU:['麦当劳','Cactus','Delhaize','Lidl','Aldi'],
    DE:['麦当劳','REWE','EDEKA','Lidl','Aldi'],FR:['麦当劳','Carrefour','E.Leclerc','Monoprix','Paul'],CH:['麦当劳','Migros','Coop','Denner','Lidl'],
    PL:['麦当劳','Biedronka','Żabka','Lidl','KFC'],IT:['麦当劳','Esselunga','Coop','Conad','Autogrill'],AT:['麦当劳','SPAR','BILLA','HOFER','Nordsee'],
    GR:['麦当劳','Sklavenitis','AB Vassilopoulos','Lidl',"Goody's"],ES:['麦当劳','Mercadona','Carrefour','Dia','El Corte Inglés'],IE:['麦当劳','Tesco','Dunnes Stores','SuperValu','Centra'],
    PT:['麦当劳','Continente','Pingo Doce','Lidl','A Padaria Portuguesa'],FI:['麦当劳','K-Market','S-market','Lidl','Hesburger'],CZ:['麦当劳','Albert','BILLA','Kaufland','Tesco'],
    SK:['麦当劳','Tesco','BILLA','Kaufland','Lidl'],HU:['麦当劳','Tesco','SPAR','Lidl','PENNY'],SE:['麦当劳','ICA','Coop','Pressbyrån','MAX'],
    DK:['麦当劳','Netto','Føtex','REMA 1000','7-Eleven'],NO:['麦当劳','REMA 1000','KIWI','Coop','Narvesen'],IS:['Bónus','Krónan','Hagkaup','Costco','KFC'],
    RS:['麦当劳','Maxi','IDEA','Lidl','KFC'],RO:['麦当劳','Kaufland','Lidl','Mega Image','Profi'],BG:['麦当劳','Kaufland','Lidl','BILLA','Happy Bar & Grill'],
    RU:['Pyaterochka','Perekrestok','Magnit','Vkusno i tochka',"Rostic's"],
    ZA:['麦当劳','Pick n Pay','Checkers','Woolworths',"Nando's"],
    HR:['麦当劳','Konzum','Lidl','Kaufland','SPAR'],IL:['麦当劳','Shufersal','Rami Levy','Carrefour','Aroma']
  };
  // The user's own changes are kept as differences, {CN:{add:[names],hide:[names]}}, so a later
  // version can improve the built-in lists without undoing what was added or removed.
  const MERCHANT_NAME_MAX=60,MERCHANT_ADD_MAX=20;
  const merchantName=v=>typeof v==='string'?v.normalize('NFC').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,MERCHANT_NAME_MAX).trim():'';
  const merchantKey=name=>merchantLabel(name,'en').normalize('NFKC').toLowerCase().replace(/[\s'’`.-]/g,'')||name;
  const hasMerchant=(list,name)=>list.some(n=>merchantKey(n)===merchantKey(name));
  function cleanMerchants(saved){
    const out={};if(!saved||typeof saved!=='object')return out;
    for(const {code} of TRIP_COUNTRIES){
      const own=Object.prototype.hasOwnProperty.call(saved,code)?saved[code]:null,builtIn=COUNTRY_MERCHANTS[code],add=[],names=v=>Array.isArray(v)?v:[];if(!own||typeof own!=='object')continue;
      const hide=builtIn.filter(n=>names(own.hide).includes(n));
      for(const v of names(own.add)){const name=merchantName(v);if(name&&add.length<MERCHANT_ADD_MAX&&!hasMerchant(add,name)&&!hasMerchant(builtIn,name))add.push(name);}
      if(add.length||hide.length)out[code]={add,hide};
    }
    return out;
  }
  // The buttons for one country: the built-in names still wanted, then the user's own.
  function merchantsFor(saved,code){
    const country=tripCountry(code).code,own=cleanMerchants(saved)[country]||{add:[],hide:[]};
    return COUNTRY_MERCHANTS[country].filter(n=>!own.hide.includes(n)).concat(own.add);
  }
  function changeMerchants(saved,code,change){
    const next=cleanMerchants(saved),country=tripCountry(code).code,own=next[country]||{add:[],hide:[]};
    next[country]=change(own,COUNTRY_MERCHANTS[country]);return cleanMerchants(next);
  }
  function addMerchant(saved,code,value){
    const name=merchantName(value);if(!name)throw Error('请输入商家名称');
    if(hasMerchant(merchantsFor(saved,code),name))throw Error('这个商家已经在列表里');
    return changeMerchants(saved,code,(own,builtIn)=>{
      // Typing the name of a removed built-in merchant brings it back.
      if(hasMerchant(builtIn,name))return {add:own.add,hide:own.hide.filter(n=>merchantKey(n)!==merchantKey(name))};
      if(own.add.length>=MERCHANT_ADD_MAX)throw Error('每个国家最多添加 20 个商家');
      return {add:own.add.concat(name),hide:own.hide};
    });
  }
  function removeMerchant(saved,code,name){return changeMerchants(saved,code,(own,builtIn)=>({add:own.add.filter(n=>n!==name),hide:builtIn.includes(name)?own.hide.concat(name):own.hide}));}
  function restoreMerchants(saved,code){return changeMerchants(saved,code,own=>({add:own.add,hide:[]}));}
  function hasHiddenMerchants(saved,code){return !!cleanMerchants(saved)[tripCountry(code).code]?.hide.length;}
  // Whose merchants to offer: the trip country on that date, otherwise the only country a currency
  // points to. Euros without a trip could be anywhere, so '' leaves the choice to the user.
  function merchantCountry(date,currency,days,countries){
    if(days&&days[date]==='business')return tripCountry(countries&&countries[date]).code;
    return currency==='CNY'?'CN':currency==='EUR'?'':'GB';
  }
  const CITY_MONTHLY_LIMIT_MINOR=15000;
  function monthlyTransportBudgets(rows){
    const months=new Map();
    for(const r of rows||[]){
      const confirmed=r.confirmed===true||(r.confirmed===undefined&&Array.isArray(r.documents));
      if(r.deletedAt||!confirmed||currencyOf(r)!=='GBP'||r.category!==CATEGORIES[0]||!validDate(r.date)||!Number.isSafeInteger(r.amountMinor)||r.amountMinor<=0)continue;
      const month=r.date.slice(0,7),t=months.get(month)||{month,totalMinor:0,receiptIds:[]};
      t.totalMinor+=r.amountMinor;t.receiptIds.push(r.id);months.set(month,t);
    }
    return [...months.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(t=>({...t,limitMinor:CITY_MONTHLY_LIMIT_MINOR,remainingMinor:Math.max(0,CITY_MONTHLY_LIMIT_MINOR-t.totalMinor),overMinor:Math.max(0,t.totalMinor-CITY_MONTHLY_LIMIT_MINOR)}));
  }
  // A trip is a run of adjacent business days in the same country; changing country starts a new trip.
  // Only meal receipts in the trip's currency count; others are listed in otherCurrencyIds, never converted.
  function tripBudgets(rows,days,countries){
    const dates=Object.keys(days||{}).filter(d=>days[d]==='business'&&validDate(d)).sort(),trips=[];
    for(const date of dates){
      const last=trips.at(-1),country=tripCountry(countries&&countries[date]);
      if(last&&last.country===country.code&&Date.parse(date+'T00:00:00Z')-Date.parse(last.to+'T00:00:00Z')===86400000){last.to=date;last.days++;}
      else trips.push({from:date,to:date,days:1,country:country.code,currency:country.currency,dailyMinor:country.dailyMinor,totalMinor:0,receiptIds:[],otherCurrencyIds:[]});
    }
    for(const r of rows||[]){
      const confirmed=r.confirmed===true||(r.confirmed===undefined&&Array.isArray(r.documents));
      if(r.deletedAt||!confirmed||r.category!==CATEGORIES[2]||!validDate(r.date)||!Number.isSafeInteger(r.amountMinor)||r.amountMinor<=0)continue;
      const trip=trips.find(t=>r.date>=t.from&&r.date<=t.to);
      if(trip&&currencyOf(r)===trip.currency){trip.totalMinor+=r.amountMinor;trip.receiptIds.push(r.id);}
      else if(trip)trip.otherCurrencyIds.push(r.id);
    }
    return trips.map(t=>{const limitMinor=t.days*t.dailyMinor;return {...t,noLimit:!limitMinor,limitMinor,remainingMinor:Math.max(0,limitMinor-t.totalMinor),overMinor:limitMinor?Math.max(0,t.totalMinor-limitMinor):0};});
  }
  // The currency a receipt on this date should use when it falls on a marked trip day, or '' if none.
  function tripCurrencyOn(date,days,countries){return days&&days[date]==='business'?tripCountry(countries&&countries[date]).currency:'';}
  // There are no exchange rates yet, so renminbi is only for trips to China (user-confirmed). On any
  // other trip day this gives the currency to use instead; '' means renminbi is fine.
  function yuanReplacement(date,days,countries){const currency=tripCurrencyOn(date,days,countries);return currency==='CNY'?'':currency;}
  const YUAN_TRIP_NOTICE='汇率功能还未上线，人民币目前只能用于中国出差。这张发票已改按出差国家的货币记录，金额不会换算，请核对';
  function receiptDuplicates(draft,rows){
    const hashes=new Set();let repeatedAttachments=0;
    const documents=Array.isArray(draft.documents)?draft.documents:[];
    for(const d of documents){if(!/^[a-f0-9]{64}$/i.test(d.sha256||''))continue;if(hashes.has(d.sha256))repeatedAttachments++;hashes.add(d.sha256);}
    let amountMinor=null;try{amountMinor=draft.amount!==undefined?minor(draft.amount):draft.amountMinor;}catch(_){}
    const normalize=s=>{s=String(s||'').normalize('NFKC').trim();return (merchantFrom([s])||s).toLowerCase().replace(/[\s'’._-]/g,'');};
    const merchant=normalize(draft.merchant);
    const matches=[];
    for(const r of rows||[]){
      if(draft.id&&r.id===draft.id)continue;
      const other=Array.isArray(r.documents)?r.documents:[],sameFile=other.some(d=>hashes.has(d.sha256))||(r.sha256&&hashes.has(r.sha256));
      const sameFields=validDate(draft.date)&&draft.date===r.date&&currencyOf(draft)===currencyOf(r)&&Number.isSafeInteger(amountMinor)&&amountMinor>0&&amountMinor===r.amountMinor&&merchant&&merchant===normalize(r.merchant);
      if(sameFile||sameFields)matches.push({id:r.id,date:r.date,merchant:r.merchant,category:r.category,amountMinor:r.amountMinor,kind:sameFile?'file':'fields'});
    }
    return {matches,repeatedAttachments};
  }
  // Home-screen summary: which period and category the headline total covers.
  const SUMMARY_PERIODS=[['thisMonth','本月'],['lastMonth','上月'],['calendarMonth','日历所选月份'],['thisYear','今年'],['all','全部时间']];
  function summaryRange(period,today,viewMonth,lang){
    const pad=n=>String(n).padStart(2,'0'),end=(y,m)=>`${y}-${pad(m)}-${pad(new Date(Date.UTC(y,m,0)).getUTCDate())}`;
    const t=validDate(today)?today:new Date().toISOString().slice(0,10),y=Number(t.slice(0,4)),m=Number(t.slice(5,7));
    const en=lang==='en',monthEn=(yy,mm)=>MONTHS_EN[mm-1]+' '+yy;
    if(period==='lastMonth'){const ly=m===1?y-1:y,lm=m===1?12:m-1;return {period,from:`${ly}-${pad(lm)}-01`,to:end(ly,lm),label:en?`Last month (${monthEn(ly,lm)})`:`上月（${ly}年${lm}月）`};}
    if(period==='calendarMonth'&&/^\d{4}-\d{2}$/.test(viewMonth||'')){const vy=Number(viewMonth.slice(0,4)),vm=Number(viewMonth.slice(5));return {period,from:viewMonth+'-01',to:end(vy,vm),label:en?`${monthEn(vy,vm)} (from calendar)`:`${vy}年${vm}月（日历所选）`};}
    if(period==='thisYear')return {period,from:`${y}-01-01`,to:`${y}-12-31`,label:en?`This year (${y})`:`今年（${y}年）`};
    if(period==='all')return {period,from:'',to:'',label:en?'All time':'全部时间'};
    return {period:'thisMonth',from:`${y}-${pad(m)}-01`,to:end(y,m),label:en?`This month (${monthEn(y,m)})`:`本月（${y}年${m}月）`};
  }
  function summarize(rows,{period='thisMonth',category='all',today='',viewMonth='',lang='',currency='GBP'}={}){
    const r=summaryRange(period,today,viewMonth,lang),cat=category==='all'||CATEGORIES.includes(category)?category:'all';
    const list=(rows||[]).filter(x=>!x.deletedAt&&validDate(x.date||'')&&(!r.from||x.date>=r.from)&&(!r.to||x.date<=r.to)&&(cat==='all'||x.category===cat)&&Number.isSafeInteger(x.amountMinor)&&x.amountMinor>0);
    const byCurrency=totals(list);
    return {...r,category:cat,categoryLabel:cat==='all'?(lang==='en'?'All categories':'全部类别'):categoryLabel(cat,lang),count:list.length,totals:byCurrency,totalMinor:byCurrency[normalizeCurrency(currency)]||0};
  }
  const api={TRIP_COUNTRIES,tripCountry,countryLabel,tripCurrencyOn,yuanReplacement,YUAN_TRIP_NOTICE,CURRENCIES,CURRENCY_SYMBOLS,CURRENCY_NAMES,CURRENCY_OPTIONS,CATEGORY_EN,MONTHS_EN,normalizeCurrency,currencyOf,categoryLabel,merchantLabel,formatMoney,formatTotals,SUMMARY_PERIODS,summaryRange,summarize,CATEGORIES,MEAL_MERCHANTS,COUNTRY_MERCHANTS,MERCHANT_NAME_MAX,cleanMerchants,merchantsFor,addMerchant,removeMerchant,restoreMerchants,hasHiddenMerchants,merchantCountry,TRANSPORT_MERCHANT,isTransport,MEAL_DAILY_LIMIT_MINOR,CITY_MONTHLY_LIMIT_MINOR,monthlyTransportBudgets,tripBudgets,receiptDuplicates,exportNames,iso,validDate,minor,money,parse,filter,totals};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ReceiptParser=api;
})(typeof window!=='undefined'?window:globalThis);
