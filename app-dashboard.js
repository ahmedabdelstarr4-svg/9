const modeCycle=(data)=>currentCycle(data);
const openDB=()=>db?Promise.resolve(db):new Promise((res,rej)=>{const req=indexedDB.open(DB_NAME,DB_VER);req.onupgradeneeded=e=>{const t=e.target.result;if(!t.objectStoreNames.contains(STORE))t.createObjectStore(STORE,{keyPath:"id"}).createIndex("date","date");};req.onsuccess=e=>{db=e.target.result;res(db)};req.onerror=e=>rej(e.target.error);});

async function allTx(){if(!db)await openDB();return new Promise((res,rej)=>{const r=db.transaction(STORE,"readonly").objectStore(STORE).getAll();r.onsuccess=()=>res(r.result.map(e=>({...e,date:normIso(e?.date)||e.date})).sort((a,b)=>b.date.localeCompare(a.date)||(b.time||"").localeCompare(a.time||"")||String(b.id).localeCompare(String(a.id))));r.onerror=()=>rej(r.error);});}

const putTx=tx=>new Promise((res,rej)=>{const t=db.transaction(STORE,"readwrite");t.objectStore(STORE).put(tx);t.oncomplete=res;t.onerror=()=>rej(t.error);});
const deleteTxById=id=>new Promise((res,rej)=>{const t=db.transaction(STORE,"readwrite");t.objectStore(STORE).delete(id);t.oncomplete=res;t.onerror=()=>rej(t.error);});

const getPeople=()=>{try{const a=JSON.parse(localStorage.getItem(K_PEOPLE)||"[]");return Array.isArray(a)?a:[]}catch(e){return[]}};
const savePeople=arr=>{localStorage.setItem(K_PEOPLE,JSON.stringify([...new Set(arr)]));populatePeopleSelects();renderPeopleList()};

const normCat=c=>typeof c==="string"?{name:c,budgetId:"regular"}:c?.name?{name:c.name,budgetId:c.budgetId||"regular"}:null;
const getCats=()=>{try{const a=JSON.parse(localStorage.getItem(K_CATS)||"[]");return Array.isArray(a)?a.map(normCat).filter(Boolean):[]}catch(e){return[]}};
const saveCats=arr=>{localStorage.setItem(K_CATS,JSON.stringify(arr.map(normCat).filter(Boolean)));populateCategorySelects();renderCatsList();fillSelect($("new-expense-cat-budget"),SUB_ITEMS,"key","label");};
const budgetIdForCat=name=>getCats().find(x=>x.name===name)?.budgetId||"regular";

function fillSelect(el,items,valKey,labelKey,keepCurrent=true){if(!el)return;const cur=keepCurrent?el.value:null;el.innerHTML=items.map(it=>{const val=valKey?it[valKey]:it,lbl=labelKey?it[labelKey]:it;return`<option value="${esc(val)}">${esc(lbl)}</option>`;}).join("");if(cur&&items.some(it=>(valKey?it[valKey]:it)===cur))el.value=cur;}

function populateAccountSelects(){
  fillSelect($("tx-account"),visibleAccounts().map(a=>({id:a.id,label:`${a.icon} ${a.name}`})),"id","label");
  const transferOpts=transferableAccounts().map(a=>({id:a.id,label:`${a.icon} ${a.name}`}));
  fillSelect($("int-from-account"),transferOpts,"id","label");
  fillSelect($("int-to-account"),transferOpts,"id","label");
  populateReconcileSelect();
}

function populatePeopleSelects(){const opts=getPeople().map(p=>({v:p,l:p}));fillSelect($("debt-person-select"),opts,"v","l");document.querySelectorAll(".beneficiary-name-select").forEach(s=>fillSelect(s,opts,"v","l"));renderPeopleHints();}

function populateCategorySelects(){const cats=getCats();fillSelect($("expense-category"),cats.map(c=>({n:c.name})),"n","n");fillSelect($("income-category"),["راتب أساسي","عمل إضافي","أرباح / عوائد","أخرى"]);const hint=$("expense-cat-hint");if(hint){hint.className=cats.length?"field-note":"field-note warn";hint.textContent=cats.length?"":"لا توجد تصنيفات. أضف تصنيفًا من الإعدادات أولاً.";}updateExpenseBudgetHint();renderCatChips();const cb=$("expense-cat-btn");if(cb)cb.textContent=$("expense-category").value||"اختر التصنيف";}
function renderCatChips(){const el=$("expense-cat-chips");if(!el)return;const cats=getCats();el.innerHTML=cats.map(c=>`<button type="button" class="btn btn-soft" style="flex:1 1 30%" onclick="document.getElementById('expense-category').value='${c.name.replace(/'/g,"")}';updateExpenseBudgetHint();renderCatChips()">${c.name}</button>`).join("");}

function populateReconcileSelect(){const sel=$("reconcile-account-select");if(!sel)return;fillSelect(sel,visibleAccounts().map(a=>({id:a.id,label:`${a.icon} ${a.name}`})),"id","label");updateReconcileCurrentBalance();}

function renderPeopleHints(){const has=getPeople().length>0;const dh=$("debt-people-hint"),th=$("transfer-people-hint");if(dh){dh.className=has?"field-note":"field-note warn";dh.textContent=has?"":"لسه مفيش أسماء. اضغط زر ➕ لإضافة أول اسم."}if(th){th.className=has?"field-note":"field-note warn";th.textContent=has?"لو الاسم مش موجود، دوس زر ➕ جنبه لإضافته للقائمة.":"لسه مفيش أسماء. اضغط زر ➕ جنب الصف لإضافة أول مستفيد."}}

async function renderPeopleList(){const el=$("persons-manage-list");if(!el)return;const ppl=getPeople();el.innerHTML=ppl.length?ppl.map(p=>`<div class="person-item"><span>${esc(p)}</span><span><button type="button" class="btn btn-soft" style="padding:2px 8px;font-size:10px;min-height:26px" onclick="renamePerson('${esc(p)}')">تعديل</button> <button type="button" class="btn btn-danger" style="padding:2px 8px;font-size:10px;min-height:26px" data-action="del-person" data-person="${esc(p)}">حذف</button></span></div>`).join(""):`<span class="small">لا توجد أسماء محفوظة بعد.</span>`;
  try{const txs=await allTx();const used=new Set();txs.forEach(t=>{if(t.person)used.add(t.person);(t.beneficiaries||[]).forEach(b=>used.add(b.name));});
  const orphans=[...used].filter(n=>n&&!ppl.includes(n));
  if(orphans.length)el.innerHTML+=`<div class="field-note warn">⚠️ أسماء عندها حركات ومش في القائمة: ${orphans.map(esc).join("، ")} — ضيفها عشان تظهر في الاختيارات.</div>`;}catch(e){}}

async function renderCatsList(){const el=$("expense-cats-manage-list");if(!el)return;const cats=getCats();const subMap={fixed:"📌 ثابتة",regular:"📊 عادية",personal:"🛍️ شخصية ونثريات"};el.innerHTML=cats.length?cats.map(c=>`<div class="person-item" style="flex-direction:column;align-items:stretch;gap:4px"><div class="row-between"><span>${esc(c.name)}</span><span><button type="button" class="btn btn-soft" style="padding:2px 8px;font-size:10px;min-height:26px" onclick="renameCategory('${esc(c.name)}')">تعديل</button> <button type="button" class="btn btn-danger" style="padding:2px 8px;font-size:10px;min-height:26px" data-action="del-cat" data-cat="${esc(c.name)}">حذف</button></span></div><div class="small">البند التابع: <strong>${subMap[c.budgetId]||"📊 عادية"}</strong></div></div>`).join(""):`<span class="small">لا توجد تصنيفات بعد. أضف تصنيفًا من الأعلى.</span>`;
  try{const txs=await allTx();const names=cats.map(c=>c.name);
  const orphans=[...new Set(txs.filter(t=>t.type==="expense"&&t.category&&!names.includes(t.category)).map(t=>t.category))];
  if(orphans.length)el.innerHTML+=`<div class="field-note warn">⚠️ تصنيفات عندها حركات ومش في القائمة: ${orphans.map(esc).join("، ")} — ضيفها عشان تتظبط بنودها.</div>`;}catch(e){}}

function updateExpenseBudgetHint(){const hint=$("expense-budget-hint"),cat=$("expense-category")?.value;if(!hint)return;if(!cat)return void(hint.textContent="");const lbl={fixed:"📌 المصروفات الثابتة",regular:"📊 المصروفات العادية",personal:"🛍️ المشتريات والنثريات"}[budgetIdForCat(cat)]||"مصروفات عادية";hint.innerHTML=`سيتم احتساب هذا المصروف تحت بند المعيشة (<strong style="color:var(--green-val)">${lbl}</strong>)`;}

function renderRecentTx(txs){
  const box=$("dash-recent-transactions");if(!box)return;
  if(!txs.length)return void(box.innerHTML='<span class="small">لا توجد معاملات محفوظة بعد.</span>');
  const today=todayISO();
  box.innerHTML=txs.slice(0,4).map(tx=>{
    const label=tx.type==="expense"||tx.type==="income"?tx.category:tx.type==="transfer"?"حوالة":tx.type==="debt"?`دين${tx.person?" — "+tx.person:""}`:tx.type==="internal_transfer"?`${accById(tx.account).name} ← ${accById(tx.toAccount).name}`:tx.type;
    const accName=tx.type==="internal_transfer"?"":accById(tx.account||"cash_default").name;
    const cashDelta=tx.type==="debt"?debtImpact(tx).cash:0;
    const isNonCashDebt=tx.type==="debt"&&normalizeDebtTx(tx)?.debtType==="non_cash";
    const isIn=tx.type==="income"||(tx.type==="debt"&&cashDelta>0);
    const isOut=tx.type==="expense"||tx.type==="transfer"||(tx.type==="debt"&&cashDelta<0);
    const color=isNonCashDebt?"var(--amber-val)":(isIn?"var(--green-val)":isOut?"var(--red-val)":"var(--ink-muted)");
    const sign=isNonCashDebt?"":(isIn?"+":isOut?"−":"");
    const badge=isReconciliationTx(tx)?' <small style="color:var(--amber-val)">⚖️</small>':(isNonCashDebt?' <small style="color:var(--amber-val)">(من غير كاش)</small>':"");
    return`<div class="tx-item"><div style="min-width:0"><strong>${esc(label)}</strong>${badge}${accName?` <span class="small">(${esc(accName)})</span>`:""}<br><small class="small">${tx.date===today?"اليوم":fmtDate(tx.date)}</small></div><div style="display:flex;align-items:center;gap:6px"><span class="amount" style="color:${color}">${sign}${money(realAmt(tx))}${tx.egypt&&tx.egpAmount?`<br><small style="color:var(--sky-val)">${Number(tx.egpAmount).toLocaleString("en-US")} ج.م</small>`:""}</span><button type="button" class="btn btn-muted" style="padding:2px 6px;font-size:10px;min-height:22px" data-edit-id="${esc(tx.id)}" title="تعديل">✏️</button><button type="button" class="btn btn-danger" style="padding:2px 6px;font-size:10px;min-height:22px" data-del-id="${esc(tx.id)}" title="حذف">🗑️</button></div></div>`;
  }).join("");
}

async function deleteTransaction(id){if(!confirm("هل أنت متأكد من حذف هذه المعاملة؟"))return;try{if(!db)await openDB();const linked=(await allTx()).filter(t=>t.linkedTransferId===id);for(const t of linked)await deleteTxById(t.id);await deleteTxById(id);toast("تم الحذف بنجاح ✅");await refreshAllViews();}catch(e){console.error(e);toast("تعذر حذف المعاملة ❌")}}

function renderSegmentedBar(items){
  const bar=$("dash-seg-bar");if(!bar)return;
  const visible=(items||[]).filter(d=>d.budgetId!=="emergency");
  const total=visible.reduce((s,d)=>s+Math.max(0,toNum(d.spent)),0);
  if(total<=0){bar.innerHTML='<div class="seg-part" style="width:100%;background:rgba(14,124,107,.18)"></div>';return;}
  bar.innerHTML=visible.map(d=>{
    const w=Math.max(2,(Math.max(0,toNum(d.spent))/total)*100);
    return`<div class="seg-part" style="width:${w.toFixed(1)}%;background:${BUDGET_MAP[d.budgetId]?.color||"#10b981"}"></div>`;
  }).join("");
}

function renderBudgetRow(d){
  const b=BUDGET_MAP[d.budgetId],noLimit=d.max<=0,st=budgetStatus(d.max,d.spent);
  const level=d.remaining<0?"bad":st.level;
  const pctTxt=noLimit?(d.spent>0?"—":"0%"):st.pct.toFixed(0)+"%";
  const cls=level==="bad"?"bad":level==="warning"?"warning":"good";
  const rightMeta=d.budgetId==="emergency"
    ?`صرف: <strong>${money(d.spent)}</strong> · صافي: <strong class="${cls}">${money(d.remaining)}</strong>`
    :`صرف: <strong>${money(d.spent)}</strong> · متبقي: <strong class="${cls}">${money(d.remaining)}</strong>`;
  return`<div class="seg-row" onclick="openFundDetailModal('${d.budgetId}')"><div style="display:flex;align-items:center;gap:6px;min-width:0"><i style="width:8px;height:8px;border-radius:50%;background:${b.color};display:inline-block;flex-shrink:0"></i><strong style="white-space:nowrap">${b.icon} ${b.short}</strong><span class="small">${pctTxt}</span></div><div class="small" style="text-align:left">${rightMeta} ›</div></div>`;
}

async function openFundDetailModal(budgetId){
  const modal=$("fund-detail-modal"),title=$("fund-modal-title"),content=$("fund-modal-content");
  if(!modal||!title||!content)return;
  const txs=await allTx(),cyc=currentCycle(txs);if(!cyc)return;
  const{items}=calcAllBudgets(txs,cyc);
  const d=items.find(i=>i.budgetId===budgetId);if(!d)return;
  title.textContent=`${BUDGET_MAP[budgetId].icon} تفاصيل ${BUDGET_MAP[budgetId].short}`;
  let html="";
  if(budgetId==="living"){
    html+=`<div class="row-between"><span>المستهدف:</span><strong>${money(d.max)}</strong></div><div class="row-between"><span>المصروف الفعلي:</span><strong class="bad">${money(d.spent)}</strong></div><div class="row-between"><span>المتبقي:</span><strong class="${d.remaining<0?"bad":"good"}">${money(d.remaining)}</strong></div><hr style="border:0;border-top:1px dashed var(--border-subtle);margin:4px 0"><div style="font-weight:800;color:var(--emerald-neon)">📌 بنود المعيشة الفرعية:</div>`;
    (d.subItems||[]).forEach(s=>{html+=`<div class="row-between small"><span>${s.label}:</span><span>مستهدف ${money(s.max)} | صرف ${money(s.spent)} | متبقي <strong class="${s.remaining<0?"bad":"good"}">${money(s.remaining)}</strong></span></div>`});
    html+=`<div class="row-between" style="margin-top:4px;border-top:1px dashed var(--border-subtle);padding-top:4px"><span>⚡ المتاح للصرف اليوم:</span><strong class="good">${money(d.remainingToday)}</strong></div>`;
  }else if(budgetId==="transfer"){
    html+=`<div class="row-between"><span>المستهدف:</span><strong>${money(d.max)}</strong></div><div class="row-between"><span>المصروف الفعلي:</span><strong class="bad">${money(d.spent)}</strong></div><div class="row-between"><span>المتبقي:</span><strong class="${d.remaining<0?"bad":"good"}">${money(d.remaining)}</strong></div><hr style="border:0;border-top:1px dashed var(--border-subtle);margin:4px 0">`;
    const transfers=txs.filter(t=>inPeriod(t,cyc)&&t.type==="transfer");
    let totalEgpAll=0,totalTransKwd=0;
    const beneficiaryMap={};
    transfers.forEach(t=>{
      totalTransKwd+=realAmt(t);
      const txEgp=(t.beneficiaries||[]).reduce((s,b)=>s+toNum(b.egp),0);
      (t.beneficiaries||[]).forEach(b=>{const egp=toNum(b.egp);totalEgpAll+=egp;if(!beneficiaryMap[b.name])beneficiaryMap[b.name]={egp:0,kwd:0};beneficiaryMap[b.name].egp+=egp;beneficiaryMap[b.name].kwd+=toNum(b.shareKwd||(txEgp>0?egp/txEgp*realAmt(t):0));});
    });
    const avgRate=totalEgpAll>0?(totalTransKwd/totalEgpAll*1000).toFixed(3):"0.000";
    const cycLen=cycleLength(cyc);
    html+=`<div class="row-between"><span>إجمالي التحويلات بالدينار:</span><strong>${money(totalTransKwd)}</strong></div><div class="row-between"><span>متوسط تكلفة الألف جنيه:</span><strong>${avgRate} د.ك / 1000 ج.م</strong></div><div style="font-weight:800;color:var(--emerald-neon);margin-top:6px">👥 المستفيدون:</div>`;
    html+=Object.keys(beneficiaryMap).length?Object.entries(beneficiaryMap).map(([name,vals])=>`<div class="row-between small" style="background:rgba(15,23,42,.03);padding:4px;border-radius:6px;margin-bottom:2px"><span>• ${esc(name)}:</span><span>إجمالي <strong>${vals.egp.toLocaleString()} ج.م</strong> (${money(vals.kwd)})<br><small style="color:var(--emerald-neon)">المتوسط اليومي: <strong>${(vals.egp/cycLen).toFixed(1)} ج.م / يوم</strong></small></span></div>`).join(""):`<span class="small">لا توجد تحويلات مسجلة بهذه الدورة.</span>`;
  }else if(budgetId==="debt"){
    html+=`<div class="stack" style="background:rgba(16,185,129,.08);border:1px solid var(--border-neon);padding:6px;border-radius:8px;gap:2px"><div style="font-weight:900;color:var(--emerald-neon)">💰 الادخار المستهدف مقابل الصافي:</div><div class="row-between small"><span>الادخار المستهدف (${d.savingsPct||0}%):</span><strong>${money(d.savingsTarget||0)}</strong></div><div class="row-between small"><span>الصافي بعد الديون (بنك + كاش + ليك − عليك):</span><strong class="good">${money(d.actualSavings||0)}</strong></div><div class="row-between small"><span>— البنك: <strong>${money(d.bankBal||0)}</strong> | الكاش: <strong>${money(d.cashBal||0)}</strong></span></div></div>`;
    html+=`<div class="stack" style="background:rgba(15,23,42,.03);border:1px solid var(--border-subtle);padding:6px;border-radius:8px;gap:2px"><div style="font-weight:900">🤝 مخصص سداد الديون (${d.debtPct||0}%):</div><div class="row-between small"><span>المستهدف:</span><strong>${money(d.debtMax||0)}</strong></div><div class="row-between small"><span>المصروف على الديون في الدورة:</span><strong class="bad">${money(d.spent)}</strong></div><div class="row-between small"><span>المتبقي:</span><strong class="${(d.debtRemaining||0)<0?"bad":"good"}">${money(d.debtRemaining||0)}</strong></div></div>`;
    const personMap={};
    txs.filter(t=>t.type==="debt").forEach(dt=>{const p=dt.person||"غير محدد";if(!personMap[p])personMap[p]={owed:0,due:0};const imp=debtImpact(dt);personMap[p].owed+=imp.owed;personMap[p].due+=imp.due;});
    html+=`<div style="font-weight:800;color:var(--emerald-neon);margin-top:6px">📑 سجل الأشخاص والجهات:</div>`;
    html+=Object.keys(personMap).length?Object.entries(personMap).map(([name,vals])=>{const net=vals.owed-vals.due,absNet=Math.abs(net),dailyRate=d.daysRemaining>0?Math.max(0,absNet/d.daysRemaining):0;const netTxt=absNet<0.001?"متوازن":(net>0?`${money(net)} عليّ`:`${money(absNet)} ليّ`);return`<div class="stack" style="background:rgba(15,23,42,.03);padding:6px;border-radius:8px;margin-bottom:4px;gap:2px"><div style="font-weight:900">• ${esc(name)}</div><div class="row-between small"><span>عليّ:</span><strong>${money(vals.owed)}</strong></div><div class="row-between small"><span>ليّ:</span><strong class="good">${money(vals.due)}</strong></div><div class="row-between small"><span>الصافي:</span><strong class="${net>0.001?"bad":"good"}">${netTxt}</strong></div><div class="row-between small"><span>المعدل اليومي المتبقي:</span><strong>${money(dailyRate)} / يوم</strong></div></div>`;}).join(""):`<span class="small">لا توجد ديون مسجلة.</span>`;
  }else if(budgetId==="emergency"){
    const totalCycleDays=(d.elapsed||0)+(d.daysRemaining||0);
    html+=`<div class="stack" style="background:rgba(16,185,129,.08);border:1px solid var(--border-neon);padding:6px;border-radius:8px;gap:3px"><div style="font-weight:900;color:var(--emerald-neon)">📊 ملخص الدورة:</div><div class="row-between small"><span>مدة الدورة:</span><strong>${totalCycleDays} يوم (متبقي ${d.daysRemaining||0} يوم)</strong></div><div class="row-between small"><span>الراتب الأساسي:</span><strong>${money(d.baseSalary||0)}</strong></div><div class="row-between small"><span>الدخل الثانوي:</span><strong class="good">+${money(d.secInc||0)}</strong></div><div class="row-between small"><span>إجمالي المصروف الفعلي:</span><strong class="bad">${money(d.spent)}</strong></div><div class="row-between small"><span>صافي المتبقي بالدورة:</span><strong class="${d.remaining<0?"bad":"good"}">${money(d.remaining)}</strong></div><div class="row-between small"><span>الادخار المستهدف (${d.savingsPct||0}%):</span><strong>${money(d.savingsTarget||0)}</strong></div><div class="row-between small"><span>الادخار الفعلي (السيولة):</span><strong class="good">${money(d.actualSavings||0)}</strong></div></div>`;
  }
  content.innerHTML=html;
  modal.classList.remove("hidden");
}
const closeFundModal=()=>$("fund-detail-modal")?.classList.add("hidden");

function renderTodayCard(items){
  const v=$("dash-today-val"),bar=$("dash-today-bar"),note=$("dash-today-note");if(!v||!bar||!note)return;
  v.className="";
  const living=items?.find(i=>i.budgetId==="living"&&i.daysRemaining>0);
  if(!living){v.textContent=money(0);bar.style.width="0%";note.textContent=items?"الدورة انتهت — سجّل الراتب الأساسي.":"سجّل دخلًا لحساب حد اليوم.";return}
  const allowed=Math.max(0,living.dailyActual),spent=living.spentToday,left=living.remainingToday,over=spent>allowed;
  const pct=allowed>0?Math.min(100,(spent/allowed)*100):(spent>0?100:0);
  const level=over?"bad":pct>=80?"warning":"good";
  v.classList.add(level);
  v.textContent=money(left);
  bar.style.width=pct+"%";
  bar.style.background=level==="bad"?"var(--red-val)":level==="warning"?"var(--amber-val)":"var(--emerald-neon)";
  note.textContent=over?`تجاوزت بـ ${money(spent-allowed)}`:`من حد ${money(allowed)}`;
}

function renderAlertStrip(items){
  const el=$("dash-alert-strip");if(!el)return;
  const bad=[],warn=[];
  (items||[]).forEach(it=>{
    if(it.budgetId==="emergency"||(it.max<=0&&it.spent<=0))return;
    const nm=`${BUDGET_MAP[it.budgetId].icon} ${BUDGET_MAP[it.budgetId].short}`;
    const checkMax=it.budgetId==="debt"?(it.debtMax||0):it.max;
    const checkRem=it.budgetId==="debt"?(it.debtRemaining||0):it.remaining;
    const st=budgetStatus(checkMax,it.spent);
    if((checkMax<=0&&it.spent>0)||st.pct>=100||checkRem<0)bad.push(nm);
    else if(st.pct>=80)warn.push(`${nm} ${st.pct.toFixed(0)}%`);
  });
  const lines=[];
  if(bad.length)lines.push(`<div>🚨 تعدّى حده / عجز: ${bad.join("، ")}</div>`);
  if(warn.length)lines.push(`<div>⚠️ قارب على حده: ${warn.join("، ")}</div>`);
  if(!lines.length)return void el.classList.add("hidden");
  el.className="alert-strip "+(bad.length?"bad":"warning");
  el.innerHTML=lines.join("");
}

function renderObligationsStrip(obligationsInfo){
  const el=$("dash-obligations-strip");if(!el)return;
  if(!obligationsInfo||obligationsInfo.unpaidCount<=0)return void el.classList.add("hidden");
  const kwdPart=obligationsInfo.reservedKwd>0?` (${money(obligationsInfo.reservedKwd)})`:"";
  const egpPart=obligationsInfo.reservedEgp>0?` + ${obligationsInfo.reservedEgp.toLocaleString()} ج.م`:"";
  el.className="alert-strip warning";
  el.innerHTML=`<div>📌 التزامات ثابتة متبقية: ${obligationsInfo.unpaidCount}${kwdPart}${egpPart} · اضغط للتفاصيل</div>`;
}

async function renderDashBudget(txs){
  const el=$("dash-budget-summary");if(!el)return;
  const data=txs||await allTx(),cyc=modeCycle(data);
  if(!cyc){el.innerHTML='<span class="small">لا توجد بيانات كافية لعرض التوزيع.</span>';renderSegmentedBar([]);renderTodayCard(null);renderAlertStrip(null);renderObligationsStrip(null);return}
  const{items}=calcAllBudgets(data,cyc);
  renderSegmentedBar(items);
  el.innerHTML=items.map(renderBudgetRow).join("");
  renderTodayCard(items);
  renderObligationsPanel(data,items);
}
