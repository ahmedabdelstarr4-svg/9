function openModal(id,focusId=null){lastFocusedElement=document.activeElement;$(id)?.classList.remove("hidden");if(focusId)setTimeout(()=>$(focusId)?.focus(),50);}
function closeModal(id){$(id)?.classList.add("hidden");if(lastFocusedElement){lastFocusedElement.focus();lastFocusedElement=null;}}

function openDeleteModal(id){
  pendingDeleteId=id;
  const rec=cachedReportRecords.find(x=>x&&String(x.id)===String(id));
  const benVal=$("beneficiary-select")?.value||"all";
  const txt=$("delete-modal-text");
  if(txt&&rec&&rec.type){
    const typeLabels={expense:"مصروف",income:"دخل",debt:"دين",transfer:"حوالة خارجية",internal_transfer:"تحويل داخلي"};
    const extra=(rec.type==="transfer"&&rec.beneficiaries?.length>1)?`<br><small style="color:var(--amber-val)">⚠️ ستُحذف الحوالة بأكملها (${rec.beneficiaries.length} مستفيدين).</small>`:"";
    txt.innerHTML=`هل أنت متأكد من حذف هذه الحركة؟<br><strong>${escapeHTML(rec.category||rec.person||typeLabels[rec.type])}</strong> — ${fmtDate(rec.date||"")} — <strong>${money(effectiveAmount(rec,benVal))}</strong>${extra}`;
  }
  openModal("delete-modal");
}
function closeDeleteModal(){pendingDeleteId=null;closeModal("delete-modal");}

async function confirmDeleteTransaction(){
  if(pendingDeleteId===null)return closeDeleteModal();
  const id=pendingDeleteId;
  try{
    const linked=(await allTransactions()).filter(t=>t.linkedTransferId===id);
    for(const t of linked)await mutateTransaction("delete",t.id);
    const deletedCopy=await mutateTransaction("delete",id);
    closeDeleteModal();
    showToast("تم حذف الحركة 🗑️","تراجع ↩",async()=>{
      if(deletedCopy){
        await mutateTransaction("put",deletedCopy);
        for(const t of linked)await mutateTransaction("put",t);
        showToast("تم التراجع ✅");
        await updateReportTargetOptions();
        await generateReport(true);
      }
    });
    await updateReportTargetOptions();
    await generateReport(true);
  }catch(err){console.error(err);closeDeleteModal();showToast("تعذر حذف الحركة");}
}

function openEditModal(id){const rec=cachedReportRecords.find(x=>x&&String(x.id)===String(id));if(!rec||!rec.type)return showToast("لا يمكن تعديل هذا العنصر");editingTransactionId=id;renderEditFields(rec);openModal("edit-modal");}
function closeEditModal(){editingTransactionId=null;closeModal("edit-modal");}

function openFullEditorInMain(id){localStorage.setItem(EDIT_TX_KEY,id);window.location.href=`index.html?edit=${encodeURIComponent(id)}`;}

function renderEditFields(rec){
  const[y,m,d]=(rec.date||"").split("-");
  const accOpts=getAccounts().filter(a=>a.id!=="outside").map(a=>`<option value="${a.id}" ${(rec.account||"cash_default")===a.id?"selected":""}>${a.icon} ${a.name}</option>`).join("");
  const toAccOpts=getAccounts().filter(a=>a.id!=="outside").map(a=>`<option value="${a.id}" ${(rec.toAccount||"cash_default")===a.id?"selected":""}>${a.icon} ${a.name}</option>`).join("");
  let html=`<div class="row-between" style="background:rgba(16,185,129,.06);padding:6px 8px;border-radius:8px"><span class="small">تحرير متقدم بكل الحقول:</span><button type="button" class="btn btn-soft action-btn-mini" data-open-main-id="${escapeHTML(rec.id)}">فتح في الرئيسية ↗️</button></div>`;
  html+=`<div><label>التاريخ</label><div class="date-parts"><input type="number" id="edit-day" value="${d||""}" min="1" max="31" placeholder="يوم"><input type="number" id="edit-month" value="${m||""}" min="1" max="12" placeholder="شهر"><input type="number" id="edit-year" value="${y||""}" min="2000" max="2100" placeholder="سنة"></div></div>`;
  if(rec.type==="expense"||rec.type==="income"){
    html+=rec.egypt?`<div><label>المبلغ (ج.م)</label><input type="number" step="0.01" id="edit-amount" value="${safeNum(rec.egpAmount)}"></div><div><label>التصنيف</label>`:`<div><label>المبلغ (د.ك)</label><input type="number" step="0.001" id="edit-amount" value="${safeNum(rec.amount)}"></div><div><label>التصنيف</label>`;html+=`<input type="text" id="edit-category" value="${escapeHTML(rec.category||"")}"></div><div><label>الحساب</label><select id="edit-account">${accOpts}</select></div>`;
    if(rec.type==="expense")html+=`<div><label>نوع المصروف</label><select id="edit-budget"><option value="regular" ${!isFixedExpense(rec)&&!isPersonalExpense(rec)?"selected":""}>📊 عادية</option><option value="fixed" ${isFixedExpense(rec)?"selected":""}>📌 ثابتة</option><option value="personal" ${isPersonalExpense(rec)?"selected":""}>🛍️ شخصية ونثريات</option></select></div>`;
    else html+=`<label style="display:flex;align-items:center;gap:6px;color:var(--ink);font-weight:600"><input type="checkbox" id="edit-salary" ${rec.isSalaryBase?"checked":""} style="width:auto"> راتب أساسي</label>`;
  }else if(rec.type==="debt"){
    const n=normalizeDebtTx(rec)||{debtType:"borrow",debtDirection:"debtor"};
    const typeOpts=Object.keys(DEBT_TYPES).map(k=>`<option value="${k}" ${n.debtType===k?"selected":""}>${DEBT_TYPES[k].label}</option>`).join("");
    html+=`<div><label>المبلغ (د.ك)</label><input type="number" step="0.001" id="edit-amount" value="${safeNum(rec.amount)}"></div>`
      +`<div><label>الطرف / الشخص</label><input type="text" id="edit-person" value="${escapeHTML(rec.person||"")}"></div>`
      +`<div><label>نوع الحركة</label><select id="edit-debt-type" onchange="document.getElementById('edit-debt-dir-wrap').style.display=(this.value==='non_cash'||this.value==='agreement')?'':'none'">${typeOpts}</select></div>`
      +`<div id="edit-debt-dir-wrap" style="display:${(n.debtType==="non_cash"||n.debtType==="agreement")?"":"none"}"><label>موقف الالتزام / التسوية</label><select id="edit-debt-dir"><option value="debtor" ${n.debtDirection==="debtor"?"selected":""}>دين عليّ</option><option value="creditor" ${n.debtDirection==="creditor"?"selected":""}>دين ليّ</option></select></div>`
      +`<div><label>الحساب</label><select id="edit-account">${accOpts}</select></div>`;
  }else if(rec.type==="transfer"){
    html+=`<div><label>إجمالي بالدينار الكويتي (د.ك)</label><input type="number" step="0.001" id="edit-total-kwd" value="${safeNum(rec.totalKwd??rec.amount)}"></div><div style="font-weight:900;color:var(--emerald-neon);font-size:11.5px">👥 المستفيدون</div><div id="edit-benefs-container" style="display:flex;flex-direction:column;gap:4px">${(rec.beneficiaries||[]).map(b=>`<div class="benef-edit-row" style="display:grid;grid-template-columns:2fr 1fr auto;gap:4px"><input type="text" class="edit-benef-name" placeholder="الاسم" value="${escapeHTML(b.name||"")}"><input type="number" class="edit-benef-egp" placeholder="ج.م" step="0.01" value="${safeNum(b.egp)}"><select class="edit-benef-role"><option value="" ${!b.debtRole?"selected":""}>مستفيد عادي</option><option value="debtor" ${b.debtRole==="debtor"?"selected":""}>مدين</option><option value="creditor" ${b.debtRole==="creditor"?"selected":""}>دائن</option><option value="sender" ${b.debtRole==="sender"?"selected":""}>إثبات دين</option></select><button type="button" class="btn btn-danger action-btn-mini" onclick="this.parentElement.remove()">✖</button></div>`).join("")}</div><button type="button" class="btn btn-soft" onclick="addBenefRowEdit()">➕ إضافة مستفيد</button>`;
  }else if(rec.type==="internal_transfer"){
    html+=`<div><label>المبلغ (د.ك)</label><input type="number" step="0.001" id="edit-amount" value="${safeNum(rec.amount)}"></div><div><label>من حساب</label><select id="edit-account">${accOpts}</select></div><div><label>إلى حساب</label><select id="edit-to-account">${toAccOpts}</select></div>`;
  }
  html+=`<div><label>ملاحظات</label><textarea id="edit-notes" rows="2">${escapeHTML(rec.notes||"")}</textarea></div>`;
  const container=$("edit-fields-container");
  container.innerHTML=html;
  container.querySelector("[data-open-main-id]")?.addEventListener("click",e=>{
    const txId=e.currentTarget.getAttribute("data-open-main-id");
    if(txId)openFullEditorInMain(txId);
  });
}

function addBenefRowEdit(){const row=document.createElement("div");row.className="benef-edit-row";row.style.cssText="display:grid;grid-template-columns:2fr 1fr auto;gap:4px";row.innerHTML=`<input type="text" class="edit-benef-name" placeholder="الاسم"><input type="number" class="edit-benef-egp" placeholder="ج.م" step="0.01"><select class="edit-benef-role"><option value="">مستفيد عادي</option><option value="debtor">مدين</option><option value="creditor">دائن</option><option value="sender">إثبات دين</option></select><button type="button" class="btn btn-danger action-btn-mini" onclick="this.parentElement.remove()">✖</button>`;$("edit-benefs-container")?.appendChild(row);}

async function confirmEditTransaction(){
  if(!editingTransactionId)return closeEditModal();
  const rec=cachedReportRecords.find(x=>x&&String(x.id)===String(editingTransactionId));
  if(!rec)return showToast("تعذر إيجاد الحركة");
  const day=Number($("edit-day")?.value),month=Number($("edit-month")?.value),year=Number($("edit-year")?.value);
  const chk=new Date(Date.UTC(year,month-1,day));
  if(!(year>=2000&&year<=2100&&month>=1&&month<=12&&day>=1&&day<=31)||chk.getUTCFullYear()!==year||chk.getUTCMonth()!==month-1||chk.getUTCDate()!==day)return showToast("تاريخ غير صالح");
  const updates={date:formatStrictISO(year,month,day),notes:$("edit-notes")?.value.trim()||""};
  if(updates.date>todayISO()&&!confirm("التاريخ ده في المستقبل. متأكد؟"))return;
  if(rec.type==="transfer"){
    const tk=Number($("edit-total-kwd")?.value);
    if(!Number.isFinite(tk)||tk<=0)return showToast("المبلغ لازم يكون أكبر من صفر ⚠️");
    updates.totalKwd=updates.amount=Number(tk.toFixed(3));
    const benefs=[];
    for(const row of document.querySelectorAll("#edit-benefs-container .benef-edit-row")){
      const name=row.querySelector(".edit-benef-name")?.value.trim()||"";
      const egp=Number(row.querySelector(".edit-benef-egp")?.value)||0;
      if(!Number.isFinite(egp)||egp<=0)return showToast("مبلغ الجنيه لازم يكون أكبر من صفر ⚠️");
      if(!name)return showToast("اكتب اسم المستفيد ⚠️");
      const old=(rec.beneficiaries||[]).find(b=>b.name===name);
      benefs.push({name,egp,debtRole:row.querySelector(".edit-benef-role")?.value||old?.debtRole||""});
    }
    if(!benefs.length)return showToast("أضف مستفيدًا واحدًا على الأقل");
    const totalEgp=benefs.filter(b=>b.debtRole!=="sender").reduce((s,b)=>s+b.egp,0);
    updates.exchangeRate=totalEgp>0?updates.totalKwd/totalEgp*1000:0;
    updates.beneficiaries=benefs.map(b=>({...b,shareKwd:totalEgp>0?b.egp/totalEgp*updates.totalKwd:0}));
  }else if(rec.type==="debt"){
    const amt=Number($("edit-amount")?.value);
    if(!Number.isFinite(amt)||amt<=0)return showToast("المبلغ لازم يكون أكبر من صفر ⚠️");
    updates.amount=Number(amt.toFixed(3));
    updates.person=($("edit-person")?.value||"").trim();
    const newType=$("edit-debt-type")?.value;
    if(!newType||!DEBT_TYPES[newType])return showToast("نوع الحركة غير صالح");
    updates.debtType=newType;
    updates.debtDirection=(newType==="non_cash"||newType==="agreement")?($("edit-debt-dir")?.value||"debtor"):DEBT_TYPES[newType].dir;
    if($("edit-account"))updates.account=$("edit-account").value;
  }else{
    const amt=Number($("edit-amount")?.value);
    if(!Number.isFinite(amt)||amt<=0)return showToast("المبلغ لازم يكون أكبر من صفر ⚠️");
    if(rec.egypt){updates.egpAmount=Number(amt.toFixed(2));updates.amount=Number((amt*(rec.egyptRate||0)/1000).toFixed(3));}
    else updates.amount=Number(amt.toFixed(3));
    if($("edit-category"))updates.category=$("edit-category").value.trim();
    if($("edit-account"))updates.account=$("edit-account").value;
    if($("edit-to-account"))updates.toAccount=$("edit-to-account").value;
    if($("edit-budget"))updates.budgetId=$("edit-budget").value;
    if($("edit-salary"))updates.isSalaryBase=$("edit-salary").checked;
  }
  try{await mutateTransaction("update",{id:editingTransactionId,updates});
    if(rec.type==="transfer"){
      const linked=(await allTransactions()).filter(t=>t.linkedTransferId===rec.id);
      for(const t of linked)await mutateTransaction("delete",t.id);
      for(const b of updates.beneficiaries.filter(b=>b.debtRole)){
        const isDebtor=b.debtRole==="debtor",isSender=b.debtRole==="sender";
        await mutateTransaction("put",{id:"tx_"+Date.now()+"_"+Math.random().toString(36).slice(2,7),date:updates.date,time:rec.time||"00:00",type:"debt",
          person:b.name,amount:b.shareKwd,debtType:isSender?"non_cash":isDebtor?"lend":"repay",debtDirection:isDebtor?"creditor":"debtor",account:"outside",
          viaTransfer:true,linkedTransferId:rec.id,notes:(isSender?"إثبات دين عبر حوالة — ":isDebtor?"دين عليه عبر حوالة — ":"سداد دين عبر حوالة — ")+b.egp.toLocaleString()+" ج.م"});
      }
    }
    closeEditModal();showToast("تم حفظ التعديلات ✅");await generateReport(true);}catch(err){console.error(err);showToast("تعذر حفظ التعديلات");}
}


let debtActionState=null;
function openDebtAction(btn){
  const person=btn.dataset.person,amount=Number(btn.dataset.amount)||0,kind=btn.dataset.kind,dir=btn.dataset.dir||"";
  debtActionState={person,kind,dir};
  const titles={repay:"💸 سداد دين عليك",collect:"📥 تحصيل دين ليك",agreement:"🤝 تسوية بالتراضي"};
  $("debt-action-title").textContent=(titles[kind]||"حركة دين")+" — "+person;
  $("debt-action-person").value=person;
  $("debt-action-amount").value=amount.toFixed(3);
  $("debt-action-notes").value="";
  $("debt-action-account-wrap").style.display=kind==="agreement"?"none":"";
  openModal("debt-action-modal","debt-action-amount");
}
async function confirmDebtAction(){
  if(!debtActionState)return;
  const amount=Number($("debt-action-amount").value);
  if(!Number.isFinite(amount)||amount<=0)return showToast("اكتب مبلغ صحيح أكبر من صفر ⚠️");
  const{person,kind,dir}=debtActionState;
  if(kind==="agreement"){
    const bal=(await allTransactions()).filter(t=>t.type==="debt"&&t.person===person)
      .reduce((s,t)=>{const i=debtImpact(t);return s+i.owed-i.due},0);
    const available=dir==="creditor"?-bal:bal;
    if(amount>available+0.0005&&!confirm(`اللي ${dir==="creditor"?"ليك عنده":"عليك له"} ${money(Math.max(available,0))} بس، والتسوية بـ${money(amount)} هتقلب الرصيد الناحية التانية. متأكد؟`))return;
  }
  const now=new Date();
  const tx={id:"tx_"+Date.now()+"_"+Math.random().toString(36).slice(2,6),date:todayISO(),
    time:String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0"),
    type:"debt",person,amount,debtType:kind,
    debtDirection:kind==="agreement"?dir:(kind==="collect"?"creditor":"debtor"),
    account:kind==="agreement"?"outside":$("debt-action-account").value,
    budgetId:"debt",notes:$("debt-action-notes").value.trim()};
  try{
    await mutateTransaction("put",tx);
    closeModal("debt-action-modal");debtActionState=null;
    showToast(kind==="agreement"?"تمت التسوية بالتراضي 🤝":"تم الحفظ ✅");
    await generateReport(true);
  }catch(err){console.error(err);showToast("تعذر الحفظ");}
}
