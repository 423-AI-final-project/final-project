(async function(){
  const q=new URLSearchParams(location.search), module=q.get('module')||'short-trip', id=q.get('id')||'', base=module==='long-trip'?'http://localhost:3102/':'http://localhost:3101/';
  let plan={title:'新旅程规划',city:'未设置',startDate:'',endDate:'',days:1,people:1,features:[]}, dirty=false, saving=false, countdown=5;
  const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
  async function load(){if(!id)return;const d=await (await fetch(`/api/plans/${module}/${encodeURIComponent(id)}`)).json();if(d.value)plan={...plan,...d.value};}
  function fill(){
    const crumb=$('#crumb'); if(crumb) crumb.textContent=`旅程规划 / ${module==='long-trip'?'长途':'短途'} · ${plan.title}`;
    $('.page-title h1').textContent=`继续完善：${plan.title}`;
    $('.page-title p').textContent=`保存于旅程规划 · 修改后每 5 秒自动保存到 ${module==='long-trip'?'长途':'短途'} SQLite`;
    const vals=[plan.city||'未设置',plan.startDate?`${plan.startDate}${plan.endDate?'—'+plan.endDate:''}`:'待填写',`${plan.days||1} 天${plan.days>1?' '+(plan.days-1)+' 晚':''}`,`${plan.people||1} 人`];
    $$('.summary-item strong').forEach((el,i)=>{el.textContent=vals[i];el.contentEditable='true';el.spellcheck=false;});
    $$('.feature-item').forEach((el,i)=>{const b=el.querySelector('b');if(!b||b.textContent.includes('更多'))return;const done=plan.features?.includes(b.textContent.trim());el.querySelector('em').textContent=done?'已完成':'待完善';el.classList.toggle('editing',i===4);});
    if(plan.itineraryRows?.length){const rows=$$('.edit-row');plan.itineraryRows.slice(0,rows.length).forEach((r,i)=>{rows[i].querySelector('input').value=r});}
    $$('.summary-item strong,.edit-row input').forEach(el=>el.addEventListener('input',()=>{dirty=true;}));
  }
  function collect(){
    const v=$$('.summary-item strong');plan.city=v[0].textContent.trim();plan.startDate=v[1].textContent.trim();plan.people=parseInt(v[3].textContent)||1;plan.itineraryRows=$$('.edit-row input').map(x=>x.value);plan.title=plan.title||plan.city+'旅行';plan.updatedAt=new Date().toISOString();return plan;
  }
  async function save(silent=false){
    if(saving)return; saving=true; collect();
    try{const r=await fetch(`/api/plans/${module}/${encodeURIComponent(id)}`,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({value:plan})});if(!r.ok)throw new Error('保存失败');dirty=false;countdown=5;$('.autosave-card .pill').innerHTML='<i></i>已保存';const facts=$$('.save-fact b');if(facts[0])facts[0].textContent=new Date().toLocaleTimeString('zh-CN');if(!silent)toast('已保存到旅程规划');}
    catch(e){toast(e.message);}finally{saving=false;}
  }
  function toast(text){const t=$('.toast')||Object.assign(document.body.appendChild(document.createElement('div')),{className:'toast'});t.textContent=text;t.classList.add('is-visible');setTimeout(()=>t.classList.remove('is-visible'),2200);}
  await load();fill();
  setInterval(()=>{countdown--;if(countdown<=0){if(dirty)save(true);countdown=5;}$('#countdown')?.remove();const ring=$('.countdown-ring');if(ring){ring.querySelector('strong').textContent=`${countdown} 秒`;const c=ring.querySelector('circle:last-child');if(c)c.style.strokeDashoffset=String(308-(308*countdown/5));}},1000);
  $('.save-btn,.top-save')?.addEventListener('click',()=>save(false));
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  $('.home-button')?.addEventListener('click',async e=>{if(dirty){e.preventDefault();if(confirm('这份旅程有尚未最终保存的修改，是否保存并离开？')){await save(true);location.href='/';}else if(confirm('不保存刚才的修改并离开？')){location.href='/';}}});
  const pages={'天气':'weather.html','穿搭':'outfits.html','交通':'transport.html','美食':'food-wheel.html','行程':'itinerary.html','清单':'checklist.html','预算':'budget.html'};
  $$('.feature-item').forEach(el=>{const name=el.querySelector('b')?.textContent.trim();if(pages[name])el.addEventListener('click',()=>location.href=base+pages[name]);});
})();
