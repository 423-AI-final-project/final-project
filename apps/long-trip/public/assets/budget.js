(function(){
  const module=location.port==='3102'?'long-trip':'short-trip', $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)]; let dirty=false,timer;
  $('.budget-editor-card .card-title').textContent=module==='long-trip'?'多日预算设置与分类分配':'预算设置与分类分配';
  if(module==='long-trip'){
    $('.page-title h1').textContent='出发前，先把整趟旅行的预算安排好';
    $('.page-title p').textContent='成都 5 天 4 晚 · 2 人 · 长途旅行预算规划';
    $('.plan-pill strong').textContent='成都 · 5天4晚';
    $$('.budget-input strong')[0].textContent='¥ 4,000.00';$$('.budget-input strong')[1].innerHTML='2 <small>人</small>';$$('.budget-input strong')[2].innerHTML='5 <small>天 · 长途</small>';
    const list=$('.alloc-list'), hotel=document.createElement('div');hotel.className='alloc-row';hotel.innerHTML='<div class="alloc-name"><i>住</i>住宿</div><div class="alloc-bar"><i style="width:60%"></i></div><div class="alloc-amount">¥ 600 <small>元</small></div><div class="alloc-percent">15.0%</div>';list.appendChild(hotel);
    [1000,1200,600,300,300,600].forEach((n,i)=>{const row=list.children[i];row.querySelector('.alloc-amount').innerHTML=`¥ ${n} <small>元</small>`;});
  }
  function collect(){
    const total=Number($('.budget-input strong').textContent.replace(/[^\d.]/g,''))||0;
    const allocations=$$('.alloc-row').map(r=>({name:r.querySelector('.alloc-name').textContent.trim(),amount:Number(r.querySelector('.alloc-amount').textContent.replace(/[^\d.]/g,''))||0}));
    return {module,total,people:parseInt($$('.budget-input strong')[1].textContent)||1,days:parseInt($$('.budget-input strong')[2].textContent)||1,allocations,updatedAt:new Date().toISOString()};
  }
  function recalc(){const d=collect(),sum=d.allocations.reduce((s,x)=>s+x.amount,0);$$('.alloc-row').forEach(r=>{const n=Number(r.querySelector('.alloc-amount').textContent.replace(/[^\d.]/g,''))||0;r.querySelector('.alloc-percent').textContent=(d.total?n/d.total*100:0).toFixed(1)+'%';r.querySelector('.alloc-bar i').style.width=Math.min(100,d.total?n/d.total*100:0)+'%';});$('.budget-total strong').textContent=`¥ ${sum.toLocaleString('zh-CN',{minimumFractionDigits:2})}`;$('.donut-center strong').textContent=`¥${Math.round(d.total)}`;}
  async function save(){try{await fetch(`/api/state/${module}:budget`,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({value:collect()})});dirty=false;$('.smart-card .pill').innerHTML='<i></i>已自动保存';}catch{}}
  $$('.budget-input strong,.alloc-amount').forEach(el=>{el.contentEditable='true';el.spellcheck=false;el.addEventListener('input',()=>{dirty=true;recalc();});});
  $$('.action-buttons button,.modal-actions button').forEach(b=>b.addEventListener('click',()=>{if(b.textContent.includes('智能分配')){const total=Number($('.budget-input strong').textContent.replace(/[^\d.]/g,''))||800;const ratios=module==='long-trip'?[.25,.30,.15,.08,.15,.07]:[.32,.16,.22,.13,.17];$$('.alloc-row').forEach((r,i)=>{const n=Math.round(total*(ratios[i]??0));r.querySelector('.alloc-amount').innerHTML=`¥ ${n} <small>元</small>`;});dirty=true;recalc();}else{$$('.budget-input strong,.alloc-amount').forEach(x=>x.focus());}}));
  recalc();setInterval(()=>{if(dirty)save();},5000);
})();
