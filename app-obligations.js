
const K_OBLIGATIONS="pf_obligations";
const obligationsKey=()=>localStorage.getItem("pf_country_mode")==="egypt"?"pf_obligations_egypt":K_OBLIGATIONS;
const getObligations=()=>{try{const a=JSON.parse(localStorage.getItem(obligationsKey())||"[]");return Array.isArray(a)?a:[]}catch(e){return[]}};
const saveObligations=a=>{localStorage.setItem(obligationsKey(),JSON.stringify(a));renderObligationsList();};
const OB_KINDS={transfer:{icon:"✈️",label:"حوالات مصر",subLabel:"المستفيد",cur:"ج.م"},debt:{icon:"🤝",label:"ديون",subLabel:"الشخص",cur:"د.ك"},expense:{icon:"🧾",label:"مصروفات",subLabel:"التصنيف",cur:"د.ك"}};
function updateObligationForm(){
  const kind=$("ob-kind")?.value||"transfer",meta=OB_KINDS[kind];
  if($("ob-sub-label"))$("ob-sub-label").textContent=meta.subLabel;
  if($("ob-amount-label"))$("ob-amount-label").textContent=`المبلغ الثابت (${meta.cur})`;
  if($("ob-sub"))$("ob-sub").placeholder="اسم "+meta.subLabel;
  const dl=$("ob-sub-list");if(!dl)return;
  const opts=kind==="expense"?getCats().map(c=>c.name):getPeople();
  dl.innerHTML=opts.map(o=>`<option value="${esc(o)}">`).join("");
}
function addObligation(){
  const name=$("ob-name")?.value.trim(),amount=toNum($("ob-amount")?.value),
        kind=$("ob-kind")?.value||"transfer",sub=$("ob-sub")?.value.trim();
  if(!name)return void toast("اكتب اسم الالتزام ⚠️");
  if(!sub)return void toast("اكتب "+OB_KINDS[kind].subLabel+" ⚠️");
  if(amount<=0)return void toast("اكتب مبلغ أكبر من صفر ⚠️");
  const obs=getObligations();
  if(obs.some(o=>o.kind===kind&&o.sub===sub&&Math.abs(o.amount-amount)<0.001))return void toast("الالتزام ده موجود أصلاً ⚠️");
  obs.push({id:"ob_"+Date.now(),name,amount,kind,sub,dueAfterSalaryDays:3});
  saveObligations(obs);$("ob-name").value="";$("ob-amount").value="";$("ob-sub").value="";toast("اتضاف الالتزام 📌");
  allTx().then(t=>renderObligationsPanel(t));
}
function deleteObligation(id){saveObligations(getObligations().filter(o=>o.id!==id));allTx().then(t=>renderObligationsPanel(t));}
function renderObligationsList(){
  const el=$("obligations-list");if(!el)return;const obs=getObligations();
  el.innerHTML=obs.length?obs.map(o=>{const m=OB_KINDS[o.kind]||OB_KINDS.expense;return `<div class="person-item"><span>${m.icon} ${esc(o.name)} — <strong>${o.amount} ${m.cur}</strong> <small>(${m.label} / ${esc(o.sub||o.name)}، بعد الراتب بـ3 أيام)</small></span><button type="button" class="btn btn-danger" style="padding:2px 8px;font-size:10px;min-height:26px" onclick="deleteObligation('${o.id}')">حذف</button></div>`}).join(""):`<span class="small">لا التزامات ثابتة بعد.</span>`;
  updateObligationForm();
}
function obligationMatch(txs,ob,cyc){
  const inC=txs.filter(t=>inPeriod(t,cyc));
  if(inC.some(t=>t.obligationId===ob.id))return true;
  if(ob.kind==="transfer")return inC.some(t=>t.type==="transfer"&&(t.beneficiaries||[]).some(b=>b.name===ob.sub&&Math.abs((Number(b.egp)||0)-ob.amount)<=1));
  if(ob.kind==="debt")return inC.some(t=>t.type==="debt"&&t.person===ob.sub&&normalizeDebtTx(t)?.debtType==="repay"&&Math.abs(realAmt(t)-ob.amount)<0.001);
  return inC.some(t=>t.type==="expense"&&t.category===ob.sub&&Math.abs(realAmt(t)-ob.amount)<0.001);
}
let obligationsState=null;
function renderObligationsPanel(txs,items){
  const obs=getObligations(),cyc=modeCycle(txs);
  obligationsState={obs,cyc,txs};
  const wealthEl=$("dash-total-wealth"),noteEl=$("wealth-obligations-note"),savEl=$("dash-savings-inline");
  const{totalLiquid}=getActualLiquidSavings(txs);
  if(savEl)savEl.textContent=`الادخار: ${money(totalLiquid)}`;
  renderAlertStrip(items);
  if(!obs.length||!cyc){
    if(wealthEl)wealthEl.textContent=money(totalLiquid);
    if(noteEl)noteEl.classList.add("hidden");
    renderObligationsStrip(null);
    return;
  }
  let paidCount=0,unpaidCount=0,reservedEgp=0,reservedKwd=0;
  const lastTr=[...txs].filter(t=>t.type==="transfer").sort((a,b)=>a.date<b.date?-1:1).pop();
  const lastEgp=lastTr?(lastTr.beneficiaries||[]).reduce((a,b)=>a+(Number(b.egp)||0),0):0;
  const ratePer1000=lastTr&&lastEgp>0?realAmt(lastTr)/lastEgp*1000:0;
  obs.forEach(ob=>{
    if(obligationMatch(txs,ob,cyc))paidCount++;
    else{
      unpaidCount++;
      if(ob.kind==="transfer"){
        reservedEgp+=ob.amount;
        if(ratePer1000>0)reservedKwd+=ob.amount/1000*ratePer1000;
      }else{
        reservedKwd+=ob.amount;
      }
    }
  });
  const availableAfterReserve=totalLiquid-reservedKwd;
  if(wealthEl)wealthEl.textContent=money(availableAfterReserve);
  if(noteEl){
    const parts=[];
    if(reservedKwd>0)parts.push(`محجوز: ${money(reservedKwd)}`);
    if(reservedEgp>0)parts.push(`حوالات محجوزة: ${reservedEgp.toLocaleString()} ج.م${ratePer1000>0?"":" (بدون سعر صرف)"}`);
    if(parts.length){
      noteEl.textContent=`المتاح بعد الحجز · ${parts.join(" · ")}`;
      noteEl.classList.remove("hidden");
    }else{
      noteEl.classList.add("hidden");
    }
  }
  renderObligationsStrip({paidCount,unpaidCount,reservedKwd,reservedEgp});
}
function openObligationsModal(){
  const modal=$("fund-detail-modal"),title=$("fund-modal-title"),content=$("fund-modal-content");
  if(!modal||!obligationsState?.cyc)return;
  const{obs,cyc,txs}=obligationsState,dueDate=dateAdd(cyc.start,3),today=todayISO();
  title.textContent="📌 تفاصيل الالتزامات الثابتة";
  let kwdSum=0,egpSum=0;
  const rows=obs.map(ob=>{
    const m=OB_KINDS[ob.kind]||OB_KINDS.expense,paid=obligationMatch(txs,ob,cyc);
    if(!paid){if(ob.kind==="transfer")egpSum+=ob.amount;else kwdSum+=ob.amount;}
    const state=paid?'<span style="color:var(--green-val);font-weight:800">✅ مسجل</span>'
      :today>dueDate?'<span style="color:var(--red-val);font-weight:800">🚨 فات معاده</span>'
      :today===dueDate?'<span style="color:var(--amber-val);font-weight:800">⏰ يستحق النهاردة</span>'
      :`<span style="color:var(--ink-muted)">يستحق ${fmtDate(dueDate)}</span>`;
    return `<div class="row-between"><span>${m.icon} ${esc(ob.name)} <small>(${m.label} / ${esc(ob.sub||"")})</small><br><strong>${ob.amount} ${m.cur}</strong> ${state}</span></div>`;
  }).join("");
  const summaryParts=[];
  if(kwdSum>0)summaryParts.push(money(kwdSum));
  if(egpSum>0)summaryParts.push(`${egpSum.toLocaleString()} ج.م`);
  content.innerHTML=rows+`<div class="row-between" style="border-top:1px dashed var(--border-subtle);padding-top:4px"><span>محجوز من فلوسك:</span><strong style="color:var(--amber-val)">${summaryParts.join(" + ")||money(0)}</strong></div>`;
  modal.classList.remove("hidden");
}
const K_QUICK="pf_quick_templates";
const getQuick=()=>{try{const a=JSON.parse(localStorage.getItem(K_QUICK)||"[]");return Array.isArray(a)?a:[]}catch(e){return[]}};
function updateQuickForm(){
  const kind=$("q-kind")?.value||"expense";
  if($("q-sub-label"))$("q-sub-label").textContent=kind==="transfer"?"المستفيد":"التصنيف";
  if($("q-amount-label"))$("q-amount-label").textContent=kind==="transfer"?"المبلغ (ج.م)":"المبلغ (د.ك)";
  const dl=$("q-sub-list");if(dl)dl.innerHTML=(kind==="transfer"?getPeople():getCats().map(c=>c.name)).map(o=>`<option value="${esc(o)}">`).join("");
}
function renderQuickList(){
  const el=$("quick-list");if(!el)return;const qs=getQuick();
  el.innerHTML=qs.length?qs.map(q=>`<div class="person-item"><span>${q.kind==="transfer"?"✈️":"🧾"} ${esc(q.name)} — <strong>${q.amount} ${q.kind==="transfer"?"ج.م":"د.ك"}</strong> <small>(${esc(q.sub)})</small></span><button type="button" class="btn btn-danger" style="padding:2px 8px;font-size:10px;min-height:26px" onclick="deleteQuick('${q.id}')">حذف</button></div>`).join(""):`<span class="small">لا قوالب بعد.</span>`;
  updateQuickForm();
}
function addQuickTemplate(){
  const name=$("q-name")?.value.trim(),sub=$("q-sub")?.value.trim(),
        amount=toNum($("q-amount")?.value),kind=$("q-kind")?.value||"expense";
  if(!name||!sub||amount<=0)return void toast("كمّل اسم القالب وتصنيفه ومبلغه ⚠️");
  const qs=getQuick();qs.push({id:"q_"+Date.now(),name,sub,amount,kind});
  localStorage.setItem(K_QUICK,JSON.stringify(qs));
  $("q-name").value="";$("q-sub").value="";$("q-amount").value="";
  renderQuickList();toast("اتضاف القالب ⚡");
}
function deleteQuick(id){localStorage.setItem(K_QUICK,JSON.stringify(getQuick().filter(q=>q.id!==id)));renderQuickList();}
function openQuickEntry(){
  const qs=getQuick();
  if(!qs.length){toast("عرّف قوالبك الأول من الإعدادات ⚡");switchMainView("backup");return;}
  const modal=$("fund-detail-modal"),title=$("fund-modal-title"),content=$("fund-modal-content");
  title.textContent="⚡ الإدخال السريع";
  content.innerHTML=qs.map(q=>`<button type="button" class="btn btn-soft" style="text-align:right;padding:8px" onclick="runQuick('${q.id}')">${q.kind==="transfer"?"✈️":"🧾"} ${esc(q.name)} — <strong>${q.amount} ${q.kind==="transfer"?"ج.م":"د.ك"}</strong> <small>(${esc(q.sub)})</small></button>`).join("");
  modal.classList.remove("hidden");
}
async function runQuick(id){
  const q=getQuick().find(x=>x.id===id);if(!q)return;
  closeFundModal();
  if(q.kind==="transfer"){
    openInputForm("transfer");
    setTimeout(()=>{const sel=document.querySelector(".beneficiary-name-select"),amt=document.querySelector(".beneficiary-amount");
      if(sel){if(![...sel.options].some(o=>o.value===q.sub))sel.add(new Option(q.sub,q.sub));sel.value=q.sub;}
      if(amt)amt.value=q.amount;toast("كمّل إجمالي الحوالة وسعر الصرف ✈️");},50);
    return;
  }
  if(!db)await openDB();
  const now=new Date();
  await putTx({id:`tx_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,type:"expense",
    date:todayISO(),time:`${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
    amount:toNum(q.amount),category:q.sub,budgetId:budgetIdForCat(q.sub),
    account:"cash_default",notes:q.name});
  toast(`اتسجل ${q.name} ⚡`);await refreshAllViews();
}
async function showSalaryPlan(salary){
  const modal=$("fund-detail-modal"),title=$("fund-modal-title"),content=$("fund-modal-content");
  if(!modal)return;
  const tg=getTargets(),txs=await allTx(),cyc=currentCycle(txs);
  const obs=getObligations();
  const obTotal=cyc?obs.filter(o=>!obligationMatch(txs,o,cyc)).reduce((s,o)=>s+(o.kind==="transfer"?0:o.amount),0):0;
  const tr=salary*(tg.transfer||0)/100,debt=salary*(tg.debt||0)/100,
        living=salary*((tg.fixed||0)+(tg.regular||0)+(tg.personal||0))/100,
        sav=salary*(tg.savings||0)/100;
  const free=salary-obTotal-tr-debt-living-sav;
  title.textContent="💲 خطة يوم الراتب";
  content.innerHTML=[
    ["📌 التزامات ثابتة محجوزة",obTotal],["✈️ حوالة مصر",tr],["🤝 سداد ديون",debt],
    ["🏠 معيشة ومصروف",living],["🎯 ادخار مستهدف",sav]
  ].map(([n,v])=>`<div class="row-between"><span>${n}</span><strong>${money(v)}</strong></div>`).join("")
  +`<div class="row-between" style="border-top:1px dashed var(--border-subtle);padding-top:4px"><span>اللي فاضل حر بعد كل ده:</span><strong style="color:${free<0?"var(--red-val)":"var(--green-val)"}">${money(free)}</strong></div>`;
  modal.classList.remove("hidden");
}
const K_USUAL="pf_usual_transfer";
function usualRowHTML(b){
  const opts=getPeople().map(n=>`<option value="${esc(n)}"${n===b.name?" selected":""}>${esc(n)}</option>`).join("");
  return `<div class="usual-row" style="display:flex;gap:4px"><select class="usual-name" style="flex:1">${opts}</select><input class="usual-egp" type="number" min="1" step="1" placeholder="ج.م" value="${b.egp||""}" style="width:90px"><button type="button" class="btn btn-danger" style="padding:2px 8px;font-size:10px" onclick="this.parentElement.remove()">✕</button></div>`;
}
function renderUsualSettings(){
  const el=$("usual-list");if(!el)return;
  let list=[];try{list=JSON.parse(localStorage.getItem(K_USUAL)||"[]")}catch(e){}
  el.innerHTML=(list.length?list:[{name:"",egp:""},{name:"",egp:""}]).map(usualRowHTML).join("");
}
function addUsualRow(){const el=$("usual-list");if(el)el.insertAdjacentHTML("beforeend",usualRowHTML({name:"",egp:""}));}
function saveUsualFromSettings(){
  const list=[...document.querySelectorAll(".usual-row")].map(r=>({
    name:r.querySelector(".usual-name")?.value||"",
    egp:toNum(r.querySelector(".usual-egp")?.value),debtRole:""
  })).filter(b=>b.name&&b.egp>0);
  if(!list.length)return void toast("اكتب مستفيد ومبلغه الأول ⚠️");
  localStorage.setItem(K_USUAL,JSON.stringify(list));
  toast(`اتحفظ الطبيعي: ${list.length} مستفيد ⚡`);
}
function applyUsualTransfer(){
  let list=[];try{list=JSON.parse(localStorage.getItem(K_USUAL)||"[]")}catch(e){}
  if(!list.length)return void toast("لسه ما حددتش الطبيعي — حدده من الإعدادات، قسم الإدخال السريع");
  const box=$("beneficiaries-list");if(box)box.innerHTML="";
  list.forEach(b=>{
    addBeneficiary();
    const rows=document.querySelectorAll(".beneficiary"),last=rows[rows.length-1];
    const sel=last.querySelector(".beneficiary-name-select");
    if(![...sel.options].some(o=>o.value===b.name))sel.add(new Option(b.name,b.name));
    sel.value=b.name;
    last.querySelector(".beneficiary-amount").value=b.egp;
    const dc=last.querySelector(".beneficiary-debt-role");if(dc)dc.value=b.debtRole||"";
  });
  calculateExchange();
  toast("اتملى الطبيعي ⚡ كمّل إجمالي الدينار");
}
function openFabMenu(){
  const modal=$("fund-detail-modal"),title=$("fund-modal-title"),content=$("fund-modal-content");
  title.textContent="➕ تسجيل جديد";
  const item=(icon,label,fn)=>`<button type="button" class="btn btn-soft" style="text-align:right;padding:10px" onclick="closeFundModal();${fn}">${icon} ${label}</button>`;
  content.innerHTML=[
    item("⚡","إدخال سريع","openQuickEntry()"),
    item("🧾","مصروف","openInputForm('expense')"),
    item("✈️","حوالة مصر","openInputForm('transfer')"),
    item("🌐","ترجمة رسائل البنك","openBankSms()"),
    item("🤝","دين","openInputForm('debt')"),
    item("💲","دخل","openInputForm('income')"),
    item("🔄","تحويل بين حساباتي","openInputForm('internal_transfer')")
  ].join("");
  modal.classList.remove("hidden");
}

function openBankSms(){openInputForm("expense");const acc=$("acc-bank-sms");if(acc&&!acc.classList.contains("open"))toggleAccordion("acc-bank-sms");setTimeout(()=>$("bank-sms-input")?.focus(),150);}
