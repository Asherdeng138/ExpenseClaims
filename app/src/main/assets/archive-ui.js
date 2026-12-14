'use strict';
// Selection lives only in this render and never shares the workbench/export selection.
window.renderReceiptArchive = function(root, {active, trash, card, esc, t, detail, ask, apply, fail}) {
  const phrase = {trash:'移入回收站',recover:'恢复到归档区',unarchive:'取消归档',purgeTrash:'永久删除'};
  function section(rows, bin) {
    const html = rows.map(r=>{
      const id = esc(r.id);
      const item = bin ? detail(r) : card(r);
      const actions = bin ? ['recover'] : ['unarchive','trash'];
      const buttons = actions.map(action=>'<button class="archive-link '+(action==='trash'?'destructive':'')+'" data-lifecycle="'+action+'" data-'+action+'="'+id+'">'+t(action==='trash'?'删除至回收站':phrase[action])+'</button>').join('');
      return '<div class="archive-entry"><label class="pick"><input type="checkbox" data-pick="'+id+'" aria-label="'+esc(t('选择{name}',{name:r.merchant||r.filename||r.date}))+'"></label><div class="archive-body">'+item+'<div class="archive-links">'+buttons+'</div></div></div>';
    }).join('');
    const controls = (bin?['recover','purgeTrash']:['trash']).map(action=>
      '<button disabled data-batch="'+action+'" class="archive-link '+(action==='recover'?'':'destructive')+'">'+t(phrase[action])+'</button>').join('');
    const panel = document.createElement('section');
    panel.className = 'archive-panel';
    panel.dataset.group = bin?'trash':'archive';
    panel.innerHTML = '<h2>'+t(bin?'回收站 · {n} 张':'已归档 · {n} 张',{n:rows.length})+'</h2><p class="archive-help">'+
      t(bin?'删除后 30 天内可恢复。到期自动清理，永久删除后无法恢复。':'归档票据仍可导出。移入回收站后可在 30 天内恢复。')+'</p>'+
      (rows.length?'<div class="archive-batch"><label><input type="checkbox" data-all>'+t('全选')+'</label><span role="status"></span>'+controls+'</div>'+html:
      '<p class="archive-empty">'+t(bin?'回收站为空':'暂无归档发票，导出成功后可选择归档')+'</p>');
    const boxes = [...panel.querySelectorAll('[data-pick]')];
    const selected = ()=>boxes.filter(box=>box.checked).map(box=>box.dataset.pick);
    const all = panel.querySelector('[data-all]');
    panel.onchange = event=>{
      if (event.target===all) boxes.forEach(box=>box.checked=all.checked);
      const n = selected().length;
      all.indeterminate=n>0&&n<boxes.length;
      all.checked=n===boxes.length;
      panel.querySelector('[role=status]').textContent=n?t('已选 {n} 张',{n}):'';
      for(const b of panel.querySelectorAll('[data-batch]')) b.disabled=!n;
    };
    panel.onclick = async event=>{
      const button=event.target.closest('[data-batch],[data-lifecycle]');
      if (!button) return;
      event.stopPropagation();
      const action=button.dataset.batch||button.dataset.lifecycle;
      const ids=button.dataset.batch?selected():[button.dataset[action]];
      const n=ids.length;
      if(!n||!panel.isConnected)return;
      try {
        if(n>1000)throw Error(t('每次最多选择 1000 张票据'));
        if(action==='trash'&&!await ask(t('移入回收站？'),t('将 {n} 张票据移入回收站，30 天内可以恢复。',{n}),t('移入回收站')))return;
        if(action==='purgeTrash'){
          if(!await ask(t('永久删除'),t('将永久删除选中的 {n} 张票据，提前结束恢复期。',{n}),t('继续')))return;
          if(!panel.isConnected||!await ask(t('最后确认'),t('永久删除这 {n} 张票据及其未被其他票据使用的本机原件？此操作无法撤销。已导出的文件不受影响。',{n}),t('永久删除')))return;
        }
        if(panel.isConnected)await apply(action,ids);
      } catch(error){fail(error);}
    };
    return panel;
  }
  root.replaceChildren(section(active,false),section(trash,true));
};
