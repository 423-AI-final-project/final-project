(async function(){
  const list=document.querySelector('.plans-layout'), counter=document.querySelector('.plan-count');
  let plans=[];
  const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  function render(filter='all'){
    const rows=plans.filter(p=>filter==='all'||(filter==='short'&&p.module==='short-trip')||(filter==='long'&&p.module==='long-trip'));
    counter.textContent=`${plans.length} 个已保存计划`;
    list.innerHTML=rows.length?rows.map(({id,module,value:v,updatedAt})=>{
      const short=module==='short-trip', done=v.progress??Math.min(100,Math.round((v.features?.length||1)/7*100));
      const steps=['天气','穿搭','交通','美食','行程','清单','预算'];
      return `<article class="card plan-card ${short?'short':'long'}" data-url="/plan-editor.html?module=${module}&id=${encodeURIComponent(id)}"><div class="plan-icon">${esc((v.city||v.title||'旅').slice(0,1))}</div><div class="plan-main"><div class="plan-title-row"><h2 class="plan-title">${esc(v.title||'未命名旅程')}</h2><span class="pill ${done>=80?'mint':'amber'}">已完成 ${done}%</span></div><p class="plan-desc">${esc(v.startDate||'')}${v.endDate?' 至 '+esc(v.endDate):''} · ${v.people||1} 人 · ${esc(v.city||'')}</p><div class="plan-tags"><span>${short?'# 短途':'# 长途'}</span><span># ${v.days||1} 天</span><span># 可继续编辑</span></div></div><div class="plan-progress"><div class="progress-top"><span>PLAN COMPLETION</span><b>${done}%</b></div><div class="mini-track"><i style="width:${done}%"></i></div><div class="step-dots">${steps.map(s=>`<span class="${v.features?.includes(s)?'done':''}">${s}</span>`).join('')}</div></div><div class="plan-side"><span class="saved-time">最后编辑<b>${new Date(updatedAt).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}</b></span><button class="continue-btn">继续规划 →</button></div></article>`;
    }).join(''):`<div class="card" style="padding:60px;text-align:center;color:rgba(23,61,57,.6)">还没有保存的旅程规划，去“开启新旅程”规划后点击保存。</div>`;
    list.querySelectorAll('.plan-card').forEach(card=>card.onclick=()=>location.href=card.dataset.url);
  }
  try{plans=(await (await fetch('/api/plans')).json()).items;render();}catch(e){list.innerHTML=`<div class="card" style="padding:40px">未能读取旅程规划：${esc(e.message)}</div>`;}
  document.querySelectorAll('.segmented button').forEach((b,i)=>b.onclick=()=>{document.querySelectorAll('.segmented button').forEach(x=>x.classList.remove('is-active'));b.classList.add('is-active');render(i===1?'short':i===2?'long':'all');});
  document.querySelector('.topbar .btn-primary')?.addEventListener('click',()=>location.href='http://localhost:3101/');
})();
