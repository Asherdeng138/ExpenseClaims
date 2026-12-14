'use strict';
// Android-specific navigation and grouping. The underlying batch actions and
// both irreversible-action confirmations still live in archive-ui.js.
(function(){
  const labels={
    '归档':'Archive','回收站':'Recycle Bin','批量管理':'Manage','完成':'Done',
    '费用月份':'Expense month','全部月份':'All months','费用类别':'Category','清除筛选':'Clear filters',
    '选择整月':'Select month','恢复':'Restore','已恢复所选票据':'Selected receipts restored',
    '移入回收站后可在 30 天内恢复。':'Receipts can be restored within 30 days.',
    '30 天内可恢复到原位置，到期自动清理。':'Receipts can be restored to their original location for 30 days. They are then deleted automatically.',
    '按费用月份分组':'Grouped by expense month',
    '没有符合筛选条件的票据':'No matching receipts',
    '全选本页':'Select page','上一页':'Previous page','下一页':'Next page',
    '本页':'This page','查看归档':'View archive','已选范围':'Selection',
    '返回首页':'Back to home','永久删除这张发票？':'Permanently delete this receipt?',
    '费用日期不详':'Unknown expense date'
  };
  if(typeof module!=='undefined'){module.exports=labels;return;}
  Object.assign(I18N.EN,labels);

  const pageSize=1000;
  const fresh=()=>({month:'',category:'all',page:0});
  let filters=fresh();
  let pane='archive';
  function reset(scope='archive',category='all'){
    pane=scope;
    filters={...fresh(),category};
  }
  function key(r){return /^\d{4}-\d{2}-\d{2}$/.test(r.date)?r.date.slice(0,7):'?';}
  function render(root,{active,trash,all,search,card,detail,t,esc,lang,categories,categoryName,apply,fail}){
    const saved=pane==='saved', bin=pane==='trash';
    const rows=saved?all:bin?trash:active;
    const title=month=>month==='?'?t('费用日期不详'):I18N.monthTitle(lang,+month.slice(0,4),+month.slice(5));
    const matches=rows.filter(r=>(!filters.month||key(r)===filters.month)&&
      (filters.category==='all'||r.category===filters.category))
      .sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(a.id).localeCompare(String(b.id)));
    const pages=Math.max(1,Math.ceil(matches.length/pageSize));
    filters.page=Math.min(filters.page,pages-1);
    const shown=matches.slice(filters.page*pageSize,(filters.page+1)*pageSize);
    const months=new Set(rows.map(key));
    if(filters.month)months.add(filters.month);
    function option(value,label,current){
      return '<option value="'+esc(value)+'"'+(current===value?' selected':'')+'>'+esc(label)+'</option>';
    }
    const tab=(name,label,count)=>'<button data-pane="'+name+'" aria-pressed="'+(pane===name)+'">'+t(label)+' <span>'+count+'</span></button>';
    const head=document.createElement('div');
    head.className='filing-head';
    head.innerHTML=(saved?
      '<div class="filing-title"><h1>'+t('批量管理')+'</h1><button id="finishManage">'+t('完成')+'</button></div>':
      '<div class="filing-switch">'+tab('archive','已归档',active.length)+tab('trash','回收站',trash.length)+'</div>')+
      '<div class="filing-filters"><select id="archiveMonth" aria-label="'+t('费用月份')+'">'+
      option('',t('全部月份'),filters.month)+[...months].sort().reverse().map(m=>option(m,title(m),filters.month)).join('')+
      '</select><select id="archiveCategory" aria-label="'+t('费用类别')+'">'+option('all',t('全部类别'),filters.category)+
      categories.map(c=>option(c,categoryName(c),filters.category)).join('')+'</select></div>'+
      '<div class="filing-summary"><span>'+t('按费用月份分组')+' · '+t('{n} 张发票',{n:matches.length})+'</span>'+
      (filters.month||filters.category!=='all'?'<button id="resetFiling">'+t('清除筛选')+'</button>':'')+'</div>';
    if(saved&&search){
      const note=document.createElement('div');
      note.className='filing-query';note.textContent='“'+search+'”';
      head.querySelector('.filing-title').after(note);
    }
    const refresh=()=>render(root,{active,trash,all,search,card,detail,t,esc,lang,categories,categoryName,apply,fail});
    head.onchange=e=>{
      if(e.target.id==='archiveMonth')filters.month=e.target.value;
      if(e.target.id==='archiveCategory')filters.category=e.target.value;
      filters.page=0;
      refresh();
    };
    head.onclick=e=>{
      const button=e.target.closest('button');
      if(!button)return;
      if(button.dataset.pane&&button.dataset.pane!==pane){reset(button.dataset.pane);refresh();}
      if(button.id==='resetFiling'){filters=fresh();refresh();}
    };
    // Only pass the visible subset. A change of month, category or page
    // discards every checkbox, so hidden items never participate in an action.
    const host=document.createElement('div');
    function label(phrase,args){
      if(phrase==='恢复到归档区')return t('恢复');
      if(phrase==='全选'&&pages>1)return t('全选本页');
      if(phrase==='暂无归档发票，导出成功后可选择归档'&&saved)return t('还没有符合条件的发票');
      return t(phrase,args);
    }
    let panel,single=false;
    window.renderReceiptArchive(host,{
      active:bin?[]:shown,trash:bin?shown:[],card,detail,t:label,esc,fail,
      ask:(heading,message)=>{
        const chosen=[...panel.querySelectorAll('[data-pick]:checked')];
        const context=[saved&&search?'“'+search+'”':'',filters.month?title(filters.month):'',filters.category!=='all'?categoryName(filters.category):''].filter(Boolean);
        if(!single&&chosen.length&&!filters.month){
          const values=[...new Set(chosen.map(el=>el.closest('.month-block').dataset.month))];
          context.unshift(values.slice(0,3).map(title).join(' / ')+(values.length>3?' …':''));
        }
        return confirm(heading+'\n\n'+message+(context.length?'\n\n'+t('已选范围')+' · '+context.join(' · '):''));
      },
      apply:(action,ids)=>apply(saved&&action==='trash'?'trashSaved':action,ids)
    });
    panel=host.querySelector('[data-group="'+(bin?'trash':'archive')+'"]');
    if(saved)panel.dataset.group='saved';
    panel.classList.add('filing');
    panel.addEventListener('click',e=>{single=!!e.target.closest('[data-lifecycle]');},true);
    panel.querySelector('h2').remove();
    if(rows.length&&!shown.length)panel.querySelector('.archive-empty').textContent=t('没有符合筛选条件的票据');
    const help=panel.querySelector('.archive-help');
    if(saved)help.textContent=t('移入回收站后可在 30 天内恢复。');
    if(bin)help.textContent=t('30 天内可恢复到原位置，到期自动清理。');
    if(shown.length){
      const groups=new Map();
      const entries=[...panel.querySelectorAll('.archive-entry')];
      entries.forEach((entry,i)=>{
        const month=key(shown[i]);
        if(!groups.has(month)){
          const block=document.createElement('section');
          block.className='month-block';block.dataset.month=month;
          const split=pages>1&&((i===0&&filters.page>0&&key(matches[filters.page*pageSize-1])===month)||
            (filters.page+1<pages&&key(matches[(filters.page+1)*pageSize])===month));
          block.innerHTML='<label class="month-pick"><input type="checkbox" data-pick-month="'+esc(month)+'" aria-label="'+esc((split?t('全选本页'):t('选择整月'))+' '+title(month))+'"><strong>'+esc(title(month))+'</strong><small></small></label>';
          panel.append(block);
          groups.set(month,{check:block.querySelector('input'),block,boxes:[],split});
        }
        const group=groups.get(month);
        if(saved)entry.querySelector('.archive-links').remove();
        group.boxes.push(entry.querySelector('[data-pick]'));
        group.block.append(entry);
      });
      for(const group of groups.values()){
        group.block.querySelector('small').textContent=(group.split?t('本页')+' · ':'')+t('{n} 张发票',{n:group.boxes.length});
      }
      const updateAll=panel.onchange;
      panel.onchange=event=>{
        const month=event.target.dataset.pickMonth;
        if(month)groups.get(month).boxes.forEach(b=>b.checked=event.target.checked);
        updateAll(event);
        for(const {check,boxes} of groups.values()){
          const n=boxes.filter(b=>b.checked).length;
          check.checked=n===boxes.length;
          check.indeterminate=n>0&&n<boxes.length;
        }
      };
    }
    root.replaceChildren(head,panel);
    if(pages>1){
      const pager=document.createElement('div');pager.className='filing-pages';
      pager.innerHTML='<button data-step="-1" '+(!filters.page?'disabled':'')+'>'+t('上一页')+'</button><span>'+(filters.page+1)+' / '+pages+'</span><button data-step="1" '+(filters.page===pages-1?'disabled':'')+'>'+t('下一页')+'</button>';
      pager.onclick=e=>{if(!e.target.dataset.step)return;filters.page+=Number(e.target.dataset.step);refresh();window.scrollTo(0,0);};
      head.append(pager);
    }
  }
  window.MobileArchive={render,reset};
})();
