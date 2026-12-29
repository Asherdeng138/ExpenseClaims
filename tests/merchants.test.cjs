// Subsistence merchant buttons by country: built-in lists, the user's own changes, and which country applies.
const {test}=require('node:test'),assert=require('node:assert/strict');
const P=require('../app/src/main/assets/parser.js');

test('every trip country has a short built-in list and the UK one is unchanged',()=>{
 for(const {code} of P.TRIP_COUNTRIES){
  const list=P.COUNTRY_MERCHANTS[code];assert.ok(list&&list.length>=1&&list.length<=5,code);assert.equal(new Set(list).size,list.length,code);
 }
 assert.deepEqual(Object.keys(P.COUNTRY_MERCHANTS).sort(),P.TRIP_COUNTRIES.map(c=>c.code).sort());
 assert.deepEqual(P.merchantsFor({},'GB'),['Tesco','麦当劳',"Sainsbury's",'ASDA','Costco']);
 assert.deepEqual(P.merchantsFor({},'CN'),['麦当劳','肯德基','瑞幸咖啡','全家','罗森']);
 for(const code of ['IS','RU'])assert.ok(!P.merchantsFor({},code).includes('麦当劳'),'No McDonald’s in '+code);
 for(const {code} of P.TRIP_COUNTRIES)if(!['GB','IE','CZ','SK','HU'].includes(code))assert.ok(!P.merchantsFor({},code).includes('Tesco'),code);
});
test('merchants can be added and removed for one country without touching another',()=>{
 let saved=P.addMerchant({},'DE','  dm   Drogerie ');assert.deepEqual(P.merchantsFor(saved,'DE').at(-1),'dm Drogerie');
 saved=P.removeMerchant(saved,'DE','麦当劳');assert.ok(!P.merchantsFor(saved,'DE').includes('麦当劳'));
 assert.deepEqual(P.merchantsFor(saved,'FR'),P.COUNTRY_MERCHANTS.FR);assert.equal(P.hasHiddenMerchants(saved,'DE'),true);assert.equal(P.hasHiddenMerchants(saved,'FR'),false);
 assert.deepEqual(saved,{DE:{add:['dm Drogerie'],hide:['麦当劳']}});
 // Typing a removed built-in name, in either language, brings the original back.
 assert.deepEqual(P.addMerchant(saved,'DE','mcdonalds'),{DE:{add:['dm Drogerie'],hide:[]}});
 assert.deepEqual(P.restoreMerchants(saved,'DE'),{DE:{add:['dm Drogerie'],hide:[]}});
 assert.deepEqual(P.removeMerchant(P.restoreMerchants(saved,'DE'),'DE','dm Drogerie'),{},'Nothing is stored once the list is back to normal');
 assert.throws(()=>P.addMerchant(saved,'DE','   '),/请输入商家名称/);assert.throws(()=>P.addMerchant(saved,'DE','DM drogerie'),/已经在列表里/);assert.throws(()=>P.addMerchant({},'DE','rewe'),/已经在列表里/);
 let full={};for(let i=0;i<20;i++)full=P.addMerchant(full,'IT','Bar '+i);assert.throws(()=>P.addMerchant(full,'IT','Bar 20'),/最多添加 20 个/);
 let none={};for(const m of P.COUNTRY_MERCHANTS.GB)none=P.removeMerchant(none,'GB',m);assert.deepEqual(P.merchantsFor(none,'GB'),[]);
});
test('stored lists are checked before use',()=>{
 for(const bad of [null,undefined,'x',5,[],{DE:null},{DE:{add:'x',hide:7}},{XX:{add:['a']}},{DE:{add:[1,null,'','REWE'],hide:['Nobody']}}])assert.deepEqual(P.cleanMerchants(bad),{});
 assert.deepEqual(P.cleanMerchants({DE:{add:['A\u0000B','a b','x'.repeat(200)]}}),{DE:{add:['A B','x'.repeat(60)],hide:[]}});
 assert.deepEqual(P.cleanMerchants(JSON.parse('{"__proto__":{"add":["x"]},"FR":{"add":["Franprix"]}}')),{FR:{add:['Franprix'],hide:[]}});
});
test('the trip country decides first, then the currency; euros alone name no country',()=>{
 const days={'2026-10-07':'business','2026-10-08':'business','2026-10-09':'office'},countries={'2026-10-07':'DE'};
 assert.equal(P.merchantCountry('2026-10-07','GBP',days,countries),'DE');assert.equal(P.merchantCountry('2026-10-08','EUR',days,countries),'GB','A trip day without a country is a UK day');
 assert.equal(P.merchantCountry('2026-10-09','GBP',days,countries),'GB');assert.equal(P.merchantCountry('','CNY',days,countries),'CN');assert.equal(P.merchantCountry('2026-10-09','EUR',days,countries),'');
});
test('Chinese shop names have an English label; the user’s own names are never translated',()=>{
 assert.deepEqual(P.merchantsFor({},'CN').map(m=>P.merchantLabel(m,'en')),["McDonald's",'KFC','Luckin Coffee','FamilyMart','Lawson']);
 assert.equal(P.merchantLabel('老王面馆','en'),'老王面馆');assert.equal(P.merchantLabel('constructor','en'),'constructor');
});
