'use strict';
// Calendar only. Entry and export keep their full confirmation and allowance warnings.
window.calendarBudgets=function(date,rows,{budgetForDate,limitsOn,P,I18N,t,lang,esc,countryName}){
  const trip=budgetForDate(date,rows);
  const city=limitsOn()?P.monthlyTransportBudgets(rows).find(c=>c.month===date.slice(0,7)):null;
  if(!trip&&!city)return '';
  function line(b,transport){
    const m=n=>P.formatMoney(n,transport?'GBP':b.currency);
    const status=b.noLimit?'':b.overMinor?t('超出 {amount}',{amount:m(b.overMinor)}):b.remainingMinor?t('剩余 {amount}',{amount:m(b.remainingMinor)}):t('已用满');
    const title=transport?t('市内交通'):t('出差餐补');
    const period=transport?I18N.monthTitle(lang(),Number(date.slice(0,4)),Number(date.slice(5,7))):I18N.shortDate(lang(),b.from)+' – '+I18N.shortDate(lang(),b.to);
    const subtitle=transport?t('自然月额度 {amount}',{amount:m(b.limitMinor)}):t('{country} · 出差 {n} 天',{country:esc(countryName(b.country)),n:b.days})+' · '+(b.noLimit?t('暂未设置每日餐补标准'):t('{country}每天 {daily}',{country:esc(countryName(b.country)),daily:m(b.dailyMinor)}));
    const other=!transport&&b.otherCurrencyIds.length?t('另有 {n} 张其他货币的餐补发票在这段出差内，未计入额度，请核对',{n:b.otherCurrencyIds.length}):'';
    const usage=m(b.totalMinor)+(b.noLimit?'':' / '+m(b.limitMinor));
    return '<div class="trip-budget '+(transport?'city-budget ':'')+(b.overMinor?'over':b.remainingMinor?'under':'full')+'" role="status"'+(transport?'':' data-country="'+esc(b.country)+'"')+'>'+
      '<div class="allowance-head"><strong>'+title+'</strong><span>'+esc(period)+'</span><b class="budget-reminder">'+status+'</b></div>'+
      (b.noLimit?'':'<progress aria-label="'+esc(title)+'" aria-valuetext="'+esc(usage)+'" value="'+Math.min(b.limitMinor,b.totalMinor)+'" max="'+b.limitMinor+'"></progress>')+
      '<div class="allowance-detail"><span>'+subtitle+'</span><span>'+usage+'</span></div>'+
      (other?'<p>'+other+'</p>':'')+'</div>';
  }
  return '<div class="calendar-budgets">'+(trip?line(trip,false):'')+(city?line(city,true):'')+'</div>';
};
