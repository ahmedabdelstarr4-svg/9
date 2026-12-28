async function refreshDashboard(txs){
  const all=txs||await allTx();
  const egMode=localStorage.getItem("pf_country_mode")==="egypt";
  const t=egMode?egyptDataset(all):all.filter(x=>!x.egypt);
  const cyc=currentCycle(t);
  const inC=cyc?t.filter(x=>inPeriod(x,cyc)):[];
  const sum=f=>inC.filter(f).reduce((a,x)=>a+realAmt(x),0);
  const set=(id,v)=>{if($(id))$(id).textContent=money(v)};
  const liquid=getActualLiquidSavings(t).totalLiquid;
  set("sum-expenses",sum(x=>x.type==="expense"));
  set("sum-transfers",egMode?sum(x=>x.type==="income"&&x.category==="حوالة أحمد"):sum(x=>x.type==="transfer"));
  set("sum-repaid",sum(x=>x.type==="debt"&&normalizeDebtTx(x)?.debtType==="repay"&&!x.viaTransfer));
  if($("dash-savings-inline"))$("dash-savings-inline").textContent=`الادخار: ${money(liquid)}`;
  if($("dash-spent-income"))$("dash-spent-income").textContent=`اتصرف ${money(sum(x=>x.type==="expense")+sum(x=>x.type==="transfer"))} / الدخل ${money(sum(x=>x.type==="income"))}`;
  renderRecentTx(t);
  await renderDashBudget(t);
}
async function refreshAllViews(txs){const t=txs||await allTx();if($("backup-count"))$("backup-count").textContent=t.length;if($("last-saved"))$("last-saved").textContent=new Date().toLocaleTimeString("en-US");await refreshDashboard(t);renderTargetValuesPreview();updateReconcileCurrentBalance();}

function readDate(prefix){const d=$(prefix+"-day")?.value,m=$(prefix+"-month")?.value,y=$(prefix+"-year")?.value;if(!d||!m||!y)return"";const dn=Number(d),mn=Number(m),yn=Number(y);if(!(yn>=2000&&yn<=2100&&mn>=1&&mn<=12&&dn>=1&&dn<=31))return"";const dt=new Date(Date.UTC(yn,mn-1,dn));return dt.getUTCFullYear()===yn&&dt.getUTCMonth()===mn-1&&dt.getUTCDate()===dn?isoDate(yn,mn,dn):"";}
function writeDate(prefix,iso){if(!iso)return;const[y,m,d]=iso.split("-");if($(prefix+"-day"))$(prefix+"-day").value=Number(d);if($(prefix+"-month"))$(prefix+"-month").value=Number(m);if($(prefix+"-year"))$(prefix+"-year").value=Number(y);}

function initDates(){writeDate("tx",todayISO());const t=$("tx-time");if(t&&!t.value){const d=new Date;t.value=`${pad2(d.getHours())}:${pad2(d.getMinutes())}`}}

async function translateStoreOnline(name){
  const clean=(name||"").trim();
  if(!clean||!/[A-Za-z]{2,}/.test(clean))return clean;
  const mem=getStoreMem();
  const key=clean.toLowerCase();
  if(mem[key])return mem[key];
  try{
    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),3500);
    const url=`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ar&dt=t&q=${encodeURIComponent(clean)}`;
    const res=await fetch(url,{signal:ctrl.signal});
    clearTimeout(timer);
    if(!res.ok)return clean;
    const data=await res.json();
    const ar=(data?.[0]||[]).map(x=>x?.[0]||"").join("").trim();
    if(ar&&ar.toLowerCase()!==key){
      mem[key]=ar;
      saveStoreMem(mem);
      return ar;
    }
  }catch(e){}
  return clean;
}

async function applyBankSms(){
  const raw=($("bank-sms-input")?.value||"").trim();
  if(!raw)return void toast("الصق رسالة البنك أولاً.");
  const balMatch=raw.match(/رصيد(?:ك)?\s*[:\-]?\s*(\d+(?:\.\d+)?)/);
  const clean=raw.replace(/رصيد(?:ك)?\s*[:\-]?\s*\d+(?:\.\d+)?\s*(?:د\.?ك|دك)?/g,"").replace(/حساب(?:ك)?\s*[:\-]?\s*x*\d+/gi,"");
  const amtMatch=clean.match(/(?:خصم|إيداع)\s*(\d+(?:\.\d+)?)|(\d+\.\d+)/);
  const amt=amtMatch?Number(amtMatch[1]||amtMatch[2]):0;
  if(!(amt>0))return void toast("لم أتمكن من قراءة المبلغ من الرسالة.");

  const lines=clean.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  let rawDesc="";
  const dashIdx=clean.indexOf(" - ");
  if(dashIdx>0)rawDesc=clean.slice(0,dashIdx).trim();
  else{
    const enLine=lines.find(l=>/[A-Za-z]{2,}/.test(l));
    rawDesc=enLine||lines.find(l=>!/^(خصم|إيداع|حساب|رصيد)/.test(l))||"";
  }
  lastSmsEnStore=/[A-Za-z]{2,}/.test(rawDesc)?rawDesc.trim():"";

  const amtIds={expense:"expense-amount",income:"income-amount",transfer:"total-kwd",debt:"debt-amount",internal_transfer:"int-amount"};
  const amtEl=$(amtIds[inputTab]);
  if(amtEl){amtEl.value=amt.toFixed(3);if(inputTab==="transfer")calculateExchange();}

  if($("tx-account")&&[...$("tx-account").options].some(o=>o.value==="bank_default"))$("tx-account").value="bank_default";

  toast("جاري ترجمة البيان...");
  const desc=await translateStoreOnline(rawDesc);

  const noteParts=[];
  if(desc)noteParts.push(desc);
  if(balMatch)noteParts.push(`رصيد: ${Number(balMatch[1]).toFixed(3)} د.ك`);
  if(noteParts.length&&$("tx-notes"))$("tx-notes").value=noteParts.join(" | ");

  toast("تمت الترجمة والتعبئة — اختر نوع المعاملة ثم احفظ ✅");
}

function switchInputTab(type,opts={}){
  if(!opts.force&&editId&&type!==inputTab){if(!confirm("سيتم إلغاء تعديل المعاملة الحالية والانتقال لتبويب آخر. متابعة؟"))return false;editId=null;localStorage.removeItem(K_EDIT_TX);$("edit-banner").classList.add("hidden");$("save-transaction").textContent="حفظ 💾";}
  inputTab=type;
  ["expense","income","transfer","debt","internal_transfer"].forEach(t=>{$("subtab-"+t).classList.toggle("active",t===type);$("section-"+t).classList.toggle("hidden",t!==type);});
  if(type==="debt")toggleNonCashSide();
  return true;
}

function openInputForm(type){if(editId&&!confirm("سيتم إلغاء تعديل المعاملة الحالية والانتقال لتسجيل جديد. متابعة؟"))return;if(editId)resetInputForm();$("view-input").classList.remove("hidden");switchInputTab(type,{force:true});}

function resetInputForm(){
  editId=null;lastSmsEnStore="";
  localStorage.removeItem(K_EDIT_TX);
  if(window.location.search.includes("edit="))history.replaceState(null,"",window.location.pathname);
  $("edit-banner").classList.add("hidden");
  $("save-transaction").textContent="حفظ 💾";
  ["expense-amount","income-amount","total-kwd","debt-amount","int-amount","tx-notes","tx-time","bank-sms-input"].forEach(id=>{if($(id))$(id).value=""});
  if($("debt-type"))$("debt-type").value="borrow";
  if($("debt-noncash-side"))$("debt-noncash-side").value="debtor";
  toggleNonCashSide();
  $("is-salary-base").checked=false;
  $("beneficiaries-list").innerHTML="";
  $("view-input").classList.add("hidden");
  addBeneficiary();initDates();updateExpenseBudgetHint();
}
const cancelEdit=()=>resetInputForm();

function addBeneficiary(){
  const el=$("beneficiaries-list");if(!el)return;
  const ppl=getPeople(),div=document.createElement("div");
  div.className="beneficiary";
  div.style.cssText="display:flex;gap:4px;align-items:center;margin-top:4px;flex-wrap:wrap";
  div.innerHTML=`<select class="beneficiary-name-select">${ppl.map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join("")}</select><input type="number" min="1" step="1" inputmode="numeric" placeholder="المبلغ (ج.م)" class="beneficiary-amount"><button type="button" class="btn btn-soft btn-plus" onclick="openPersonModal(this)" title="إضافة اسم جديد">+</button><button type="button" class="btn btn-danger btn-del-beneficiary">✕</button><label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--amber-val);font-weight:700;width:100%">🤝 <select class="beneficiary-debt-role" style="width:auto;flex:1"><option value="">مستفيد عادي</option><option value="debtor">مدين</option><option value="creditor">دائن</option><option value="sender">إثبات دين</option></select></label>`;
  el.appendChild(div);
  calculateExchange();
}

function calculateExchange(){
  const total=toNum($("total-kwd")?.value);
  let sumEGP=0;
  document.querySelectorAll(".beneficiary").forEach(el=>{const n=el.querySelector(".beneficiary-name-select")?.value,v=toNum(el.querySelector(".beneficiary-amount")?.value);if(n&&v>0)sumEGP+=v;});
  const rateEl=$("exchange-rate-display");
  if(rateEl)rateEl.textContent=sumEGP>0&&total>0?`${(total/sumEGP*1000).toFixed(3)} د.ك / 1000 ج.م`:"0.000 د.ك / 1000 ج.م";
}


const K_EGYPT_CATS="pf_egypt_cats";
const getEgyptCats=()=>{try{const a=JSON.parse(localStorage.getItem(K_EGYPT_CATS)||"null");if(Array.isArray(a)&&a.length)return a}catch(e){}return["أكل وشرب","مواصلات","زيارات وعزومات","هدايا","صيانة بيت","علاج","مصاريف عيال","أخرى"]};
async function lastTransferRate(){const txs=await allTx();const ahmed=txs.find(x=>x.type==="transfer"&&(x.beneficiaries||[]).some(b=>isAhmedName(b.name))&&toNum(x.exchangeRate)>0);const t=ahmed||txs.find(x=>x.type==="transfer"&&toNum(x.exchangeRate)>0);const r=t?toNum(t.exchangeRate):0;if(r)localStorage.setItem("pf_last_rate",r);return r}
const K_COUNTRY="pf_country_mode";
const countryMode=()=>localStorage.getItem(K_COUNTRY)==="egypt"?"egypt":"kuwait";
function applyCountryMode(){const eg=countryMode()==="egypt";const pill=$("hdr-pill");if(pill)pill.textContent=eg?"مصر · ج.م":"الكويت · د.ك";const chk=$("expense-egypt");if(chk&&chk.checked!==eg){chk.checked=eg;toggleEgyptExpense();}}
async function toggleCountryMode(){await lastTransferRate();localStorage.setItem(K_COUNTRY,countryMode()==="egypt"?"kuwait":"egypt");applyCountryMode();refreshAllViews();toast(countryMode()==="egypt"?"🇪🇬 البرنامج بقى في وضع مصر":"🇰🇼 البرنامج رجع وضع الكويت");}
async function toggleEgyptExpense(){const on=$("expense-egypt")?.checked;$("expense-amount-label").textContent=on?"المبلغ (ج.م)":"المبلغ (د.ك)";if(on){fillSelect($("expense-category"),getEgyptCats().map(n=>({n})),"n","n",false);const r=await lastTransferRate();$("expense-egypt-hint").textContent=r?`هيتحسب بسعر آخر حوالة: ${r.toFixed(3)} د.ك لكل 1000 ج.م`:"⚠️ مفيش حوالة مسجلة قبل كده، سجل حوالة الأول عشان يبقى فيه سعر";}else{populateCategorySelects();$("expense-egypt-hint").textContent="";}}
async function saveTransaction(){
  const btn=$("save-transaction");if(!btn||btn.disabled)return;
  try{
    btn.disabled=true;
    const date=readDate("tx");if(!date)return void toast("أدخل تاريخ المعاملة بشكل صحيح.");
    const time=$("tx-time").value||"00:00",notes=$("tx-notes").value.trim();
    const id=editId||`tx_${Date.now()}_${Math.random().toString(36).slice(2,7)}`;
    const acc=$("tx-account")?.value||"cash_default";
    const tx={id,date,time,notes,type:inputTab};

    if(inputTab==="expense"){
      const amt=toNum($("expense-amount").value),cat=$("expense-category").value;
      if(amt<=0)return void toast("أدخل مبلغًا صحيحًا.");
      if(!cat)return void toast("اختر تصنيف المصروف.");
      if($("expense-egypt")?.checked){const rate=await lastTransferRate();if(!rate)return void toast("سجل حوالة الأول عشان يبقى فيه سعر تحويل ⚠️");Object.assign(tx,{amount:amt*rate/1000,egpAmount:amt,egyptRate:rate,egypt:true,category:cat,budgetId:"regular",account:acc});}
      else Object.assign(tx,{amount:amt,category:cat,budgetId:budgetIdForCat(cat),account:acc});
    }else if(inputTab==="income"){
      const amt=toNum($("income-amount").value);
      if(amt<=0)return void toast("أدخل مبلغًا صحيحًا.");
      Object.assign(tx,{amount:amt,category:$("income-category").value,isSalaryBase:$("is-salary-base").checked,account:acc});
    }else if(inputTab==="transfer"){
      const amt=toNum($("total-kwd").value);
      if(amt<=0)return void toast("أدخل إجمالي المبلغ المدفوع.");
      const bs=[];
      document.querySelectorAll(".beneficiary").forEach(el=>{const nm=el.querySelector(".beneficiary-name-select").value,v=toNum(el.querySelector(".beneficiary-amount").value);if(v>0&&nm)bs.push({name:nm,egp:v,debtRole:el.querySelector(".beneficiary-debt-role")?.value||""});});
      if(!bs.length)return void toast("أضف مستفيدًا ومبلغًا واحدًا على الأقل.");
      const namesInTransfer=new Set();
      for(const b of bs){if(namesInTransfer.has(b.name))return void toast(`"${b.name}" مكرر — استخدم صفًا واحدًا لكل مستفيد ⚠️`);namesInTransfer.add(b.name);}
      const totalEGP=bs.filter(b=>b.debtRole!=="sender").reduce((s,b)=>s+b.egp,0);
      Object.assign(tx,{totalKwd:amt,amount:amt,budgetId:"transfer",account:acc,exchangeRate:amt/totalEGP*1000,beneficiaries:bs.map(b=>({...b,shareKwd:b.egp/totalEGP*amt}))});
    }else if(inputTab==="debt"){
      const amt=toNum($("debt-amount").value),person=$("debt-person-select").value,debtType=$("debt-type").value;
      if(!person)return void toast("حدد الشخص أو الجهة.");
      if(amt<=0)return void toast("أدخل مبلغًا صحيحًا.");
      const isNonCash=debtType==="non_cash"||debtType==="agreement";
      const dir=isNonCash?($("debt-noncash-side")?.value||"debtor"):(DEBT_TYPES[debtType]?.dir||"debtor");
      const cashImp=isNonCash?0:(DEBT_TYPES[debtType]?.cashImpact??0);
      Object.assign(tx,{amount:amt,person,debtType,debtDirection:dir,account:acc,...(cashImp<0?{budgetId:"debt"}:{})});
    }else if(inputTab==="internal_transfer"){
      const from=$("int-from-account").value,to=$("int-to-account").value,amt=toNum($("int-amount").value);
      if(!from||!to)return void toast("اختر الحسابين.");
      if(from===to)return void toast("لا يمكن التحويل لنفس الحساب.");
      if(amt<=0)return void toast("أدخل مبلغًا صحيحًا.");
      Object.assign(tx,{amount:amt,account:from,toAccount:to});
    }

    if(lastSmsEnStore&&notes){
      const storePart=notes.split("|")[0].trim();
      if(storePart&&storePart.toLowerCase()!==lastSmsEnStore.toLowerCase()){
        const mem=getStoreMem();mem[lastSmsEnStore.toLowerCase()]=storePart;saveStoreMem(mem);
      }
    }

    if(tx.date>todayISO()&&!confirm("التاريخ ده في المستقبل ("+tx.date+"). متأكد إنك عاوز تسجله؟"))return;
    if(!db)await openDB();
    if(tx.type==="debt"&&(tx.debtType==="repay"||tx.debtType==="collect"||tx.debtType==="agreement")){
      const bal=(await allTx()).filter(t=>t.type==="debt"&&t.person===tx.person&&t.id!==tx.id)
        .reduce((s,t)=>{const i=debtImpact(t);return s+i.owed-i.due},0);
      const available=tx.debtType==="repay"||(tx.debtType==="agreement"&&tx.debtDirection!=="creditor")?bal:-bal;
      if(tx.amount>available+0.0005){
        const label=available===bal?"عليك له":"ليك عنده";
        const msg=available>0.0005
          ?`اللي ${label} ${money(available)} بس، وانت بتسجل ${money(tx.amount)}. الزيادة هتقلب الرصيد الناحية التانية. متأكد؟`
          :`"${tx.person}" مالوش دين مسجل ${label}، وتسجيل ${money(tx.amount)} هيقلب الرصيد الناحية التانية. متأكد؟`;
        if(!confirm(msg))return;
      }
    }
    if(!editId){
      const dup=(await allTx()).find(t=>t.date===tx.date&&t.type===tx.type&&Math.abs(realAmt(t)-realAmt(tx))<0.001&&
        (tx.type==="debt"?t.person===tx.person:tx.type==="transfer"?true:(t.category||"")===(tx.category||"")));
      if(dup&&!confirm("فيه حركة شبه دي مسجلة في نفس اليوم بنفس المبلغ. دي حركة جديدة فعلاً ولا تكرار؟\nاضغط موافق للحفظ، وإلغاء للرجوع."))return;
    }
    await putTx(tx);
    if(tx.type==="transfer"){
      const oldLinked=(await allTx()).filter(t=>t.linkedTransferId===tx.id);
      for(const t of oldLinked)await deleteTxById(t.id);
      for(const b of (tx.beneficiaries||[]).filter(b=>b.debtRole)){
        const isDebtor=b.debtRole==="debtor",isSender=b.debtRole==="sender";
        await putTx({id:`tx_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,date:tx.date,time:tx.time,type:"debt",
          person:b.name,amount:b.shareKwd,debtType:isSender?"non_cash":isDebtor?"lend":"repay",debtDirection:isDebtor?"creditor":"debtor",account:"outside",
          viaTransfer:true,linkedTransferId:tx.id,notes:(isSender?"إثبات دين عبر حوالة — ":isDebtor?"دين عليه عبر حوالة — ":"سداد دين عبر حوالة — ")+b.egp.toLocaleString()+" ج.م"});
      }
    }
    toast("تم حفظ المعاملة بنجاح ✅");
    if(!editId&&tx.type==="income"&&tx.isSalaryBase)showSalaryPlan(realAmt(tx));
    resetInputForm();
    await refreshAllViews();
    switchMainView("dashboard");
  }catch(e){console.error(e);toast("فشل حفظ المعاملة")}
  finally{btn.disabled=false}
}

function loadTargetPercentages(){const t=getTargets();["fixed","regular","personal","transfer","debt","savings"].forEach(k=>{if($("target-"+k+"-pct"))$("target-"+k+"-pct").value=t[k]||0});}

function saveTargetPercentages(){const t={};const _sum=["fixed","regular","personal","transfer","debt","savings"].reduce((s,k)=>s+toNum($("target-"+k+"-pct")?.value),0);if(_sum>100)return void toast("مجموع النسب "+_sum+"% تجاوز 100% — عدّلها الأول ⚠️");["fixed","regular","personal","transfer","debt","savings"].forEach(k=>t[k]=toNum($("target-"+k+"-pct")?.value));localStorage.setItem(targetsKey(),JSON.stringify(t));toast("تم حفظ النسب المستهدفة ✅");renderTargetValuesPreview();renderDashBudget();}

async function renderTargetValuesPreview(){
  try{
    const txs=await allTx(),cyc=currentCycle(txs),income=cyc?baseSalaryIncome(txs,cyc):0;
    const{totalLiquid}=getActualLiquidSavings(txs);
    const s={};["fixed","regular","personal","transfer","debt","savings"].forEach(k=>s[k]=toNum($("target-"+k+"-pct")?.value));
    Object.entries(s).forEach(([k,v])=>{const el=document.querySelector(`[data-target-hint="${k}"]`);if(!el)return;if(v<=0||income<=0){el.textContent="";el.className="small target-value-hint";return}el.textContent=`≈ ${money(income*v/100)} من الراتب الأساسي (${money(income)})`;el.className="small target-value-hint good";});
    renderCyclesList(txs,s);
    const sum=$("target-values-summary");if(!sum)return;
    if(!cyc||income<=0)return void(sum.innerHTML='<span class="small">لا توجد دورة مسجّلة.</span>');
    const totalPct=Object.values(s).reduce((a,b)=>a+b,0),allocated=income*totalPct/100,remPct=Math.max(0,100-totalPct);
    const warn=totalPct>100?`<div class="small bad">⚠️ مجموع النسب (${totalPct}%) تجاوز 100%!</div>`:totalPct===100?'<div class="small warning">⚠️ مجموع النسب 100%.</div>':`<div class="small good">📌 المتبقي غير الموزع: ${remPct}% (${money(income-allocated)})</div>`;
    sum.innerHTML=`<div class="small" style="color:var(--emerald-neon);font-weight:700;border-bottom:1px dashed var(--border-neon);padding-bottom:4px">📊 القيم محسوبة على الراتب الأساسي</div><div class="row-between"><span>📅 الراتب الأساسي المرجعي:</span><strong>${money(income)}</strong></div><div class="row-between"><span>💰 السيولة الفعلية:</span><strong class="good">${money(totalLiquid)}</strong></div><div class="row-between" style="border-top:1px dashed var(--border-neon);padding-top:4px"><span>🧮 مجموع النسب:</span><strong>${totalPct}%</strong></div><div class="row-between"><span>💵 مجموع المبالغ المستهدفة:</span><strong>${money(allocated)}</strong></div>${warn}`;
  }catch(e){console.warn(e)}
}

function renderCyclesList(txs,s){
  const box=$("target-cycles-list");if(!box)return;
  const cycles=getAllCycles(txs).slice().reverse();
  const rows=[["fixed","📌 الثابتة"],["regular","📊 العادية"],["personal","🛍️ الشخصية"],["transfer","✈️ التحويلات"],["debt","🤝 الديون"],["savings","🎯 الادخار المستهدف"]];
  const totalPct=Object.values(s).reduce((a,b)=>a+b,0);
  box.innerHTML='<div class="small" style="color:var(--emerald-neon);font-weight:800">📅 النسب المستهدفة (على الراتب الأساسي)</div>'+cycles.map((c,i)=>{
    const income=baseSalaryIncome(txs,c),allocated=income*totalPct/100;
    const days=cycleLength(c);
    const rowsHtml=rows.map(([k,lbl])=>s[k]>0?`<div class="row-between"><span>${lbl} (${s[k]}%)</span><strong>${money(income*s[k]/100)}</strong></div>`:"").join("");
    return`<details class="tc-card" ${i===0?"open":""}><summary><span>${c.isCurrent?"🟢 الدورة الحالية":`دورة ${i+1}`}</span><span class="small">${fmtDate(c.start)} ← ${c.isCurrent?"حتى اليوم":fmtDate(c.end)} · ${days} يوم</span><span class="small">الراتب الأساسي: <strong>${money(income)}</strong></span></summary><div class="tc-body">${rowsHtml||'<span class="small">لا توجد نسب مخصصة.</span>'}<div class="row-between" style="border-top:1px dashed var(--border-subtle);padding-top:3px"><span>💰 مجموع المخصص (${totalPct}%)</span><strong>${money(allocated)}</strong></div></div></details>`;
  }).join("");
}

function addPersonFromSettings(){const el=$("new-person-name"),name=el?.value.trim();if(!name)return;const arr=getPeople();if(arr.includes(name))return void toast("الاسم موجود بالفعل");arr.push(name);savePeople(arr);el.value="";toast("تمت الإضافة بنجاح");}
async function deletePerson(name){const used=(await allTx()).some(t=>t.person===name||(t.beneficiaries||[]).some(b=>b.name===name));if(used&&!confirm(`"${name}" عنده معاملات محفوظة. سيتم حذفه من القائمة فقط. متابعة؟`))return;savePeople(getPeople().filter(x=>x!==name));toast("تم الحذف من القائمة");}
function renderEgyptCatsList(){const el=$("egypt-cats-manage-list");if(!el)return;const cats=getEgyptCats();el.innerHTML=cats.length?cats.map(c=>`<div class="person-item"><span>${esc(c)}</span><button type="button" class="btn btn-danger" style="padding:2px 8px;font-size:10px;min-height:26px" onclick="renameEgyptCategory('${esc(c)}')">تعديل</button> <button type="button" class="btn btn-danger" style="padding:2px 8px;font-size:10px;min-height:26px" onclick="deleteEgyptCategory('${esc(c)}')">حذف</button></div>`).join(""):`<span class="small">لا توجد تصنيفات مصر بعد.</span>`;}
function addEgyptCategoryFromSettings(){const input=$("new-egypt-cat-name"),name=input?.value.trim();if(!name)return void toast("اكتب اسم التصنيف");const list=getEgyptCats();if(list.includes(name))return void toast("التصنيف موجود بالفعل");list.push(name);localStorage.setItem(K_EGYPT_CATS,JSON.stringify(list));input.value="";renderEgyptCatsList();toast("تمت إضافة تصنيف مصر ✅");}
function deleteEgyptCategory(name){localStorage.setItem(K_EGYPT_CATS,JSON.stringify(getEgyptCats().filter(c=>c!==name)));renderEgyptCatsList();toast("تم حذف التصنيف");}
function addExpenseCategoryFromSettings(){const input=$("new-expense-cat-name"),name=input?.value.trim(),budgetId=$("new-expense-cat-budget")?.value||"regular";if(!name)return void toast("اكتب اسم التصنيف");const list=getCats();if(list.some(c=>c.name===name))return void toast("التصنيف موجود بالفعل");list.push({name,budgetId});saveCats(list);input.value="";toast("تمت إضافة التصنيف ✅");}
async function deleteCategory(name){const used=(await allTx()).some(t=>t.type==="expense"&&t.category===name);if(used&&!confirm(`"${name}" مستخدم في معاملات. سيتم حذفه من القائمة فقط. متابعة؟`))return;saveCats(getCats().filter(c=>c.name!==name));toast("تم حذف التصنيف");}

function openPersonModal(btn){personCb=btn?.closest?.(".person-picker, .beneficiary")?.querySelector("select")||null;$("person-modal-input").value="";$("person-modal").classList.remove("hidden");setTimeout(()=>$("person-modal-input").focus(),50);}
function closePersonModal(){$("person-modal").classList.add("hidden");personCb=null}
function confirmAddPerson(){const name=$("person-modal-input").value.trim();if(!name)return void toast("أدخل اسمًا صحيحًا");const arr=getPeople();if(arr.includes(name))toast("الاسم موجود بالفعل — تم اختياره");else{arr.push(name);savePeople(arr);toast("تمت إضافة الاسم بنجاح")}populatePeopleSelects();if(personCb&&[...personCb.options].some(o=>o.value===name))personCb.value=name;closePersonModal();}

async function updateReconcileCurrentBalance(){const sel=$("reconcile-account-select"),sys=$("reconcile-system-val"),act=$("reconcile-actual-val");if(!sel||!sys)return;const bal=getAccountBalance(await allTx(),sel.value);sys.textContent=money(bal);if(act&&!act.value)act.value=bal.toFixed(3);}

async function executeReconciliation(){
  const sel=$("reconcile-account-select"),act=$("reconcile-actual-val");
  if(!sel||!act)return;
  const actual=Number(act.value);
  if(!Number.isFinite(actual))return void toast("أدخل قيمة صحيحة للرصيد الفعلي.");
  const diff=actual-getAccountBalance(await allTx(),sel.value);
  if(Math.abs(diff)<0.0005)return void toast("الرصيد مطابق تماماً، لا حاجة للتسوية.");
  const now=new Date,tx={id:`tx_recon_${Date.now()}`,date:todayISO(),time:`${pad2(now.getHours())}:${pad2(now.getMinutes())}`,account:sel.value,isReconciliation:true};
  if(diff>0)Object.assign(tx,{type:"income",category:"أخرى",amount:diff,notes:"تسوية رصيد (زيادة / فائض)"});
  else Object.assign(tx,{type:"expense",category:"نثريات ومتفرقات",amount:Math.abs(diff),budgetId:"regular",notes:"تسوية رصيد (عجز / نقص)"});
  if(!db)await openDB();
  await putTx(tx);
  toast(`تمت التسوية بنجاح! الفرق: ${money(diff)} ✅`);
  await refreshAllViews();updateReconcileCurrentBalance();
}

const backupPayload=txs=>({version:19,savedAt:new Date().toISOString(),transactions:txs,people:getPeople(),expenseCategories:getCats(),accounts:getAccounts(),targetPercentages:getTargets(),obligations:(()=>{try{return JSON.parse(localStorage.getItem("pf_obligations")||"[]")}catch(e){return[]}})(),obligationsEgypt:(()=>{try{return JSON.parse(localStorage.getItem("pf_obligations_egypt")||"[]")}catch(e){return[]}})(),quickTemplates:getQuick(),usualTransfer:(()=>{try{return JSON.parse(localStorage.getItem(K_USUAL)||"[]")}catch(e){return[]}})(),storeMemory:getStoreMem(),egyptCats:getEgyptCats()});

async function downloadBackup(){
  try{
    const json=JSON.stringify(backupPayload(await allTx()),null,2);
    const fname=`نسخة_احتياطية_${todayISO()}.json`;
    const file=new File([json],fname,{type:"application/json"});
    if(navigator.canShare?.({files:[file]})){await navigator.share({title:"النسخة الاحتياطية",files:[file]});}
    else{const url=URL.createObjectURL(new Blob([json],{type:"application/json;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=fname;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    $("backup-status").textContent="آخر تنزيل: "+new Date().toLocaleTimeString("en-US");
    toast("تم حفظ النسخة الاحتياطية ✅");
  }catch(e){if(e?.name!=="AbortError")toast("تعذر التنزيل أو المشاركة ❌")}
}

function validateBackupData(data){
  if(!data||typeof data!=="object")return "الملف مش نسخة احتياطية صالحة";
  if(!Array.isArray(data.transactions))return "الملف ما فيهوش معاملات";
  const types=["expense","income","transfer","debt","internal_transfer"];
  const ids=new Set();
  for(const x of data.transactions){
    if(!x||typeof x!=="object"||x.id==null||x.id==="")return "فيه معاملة من غير معرف";
    if(ids.has(String(x.id)))return "فيه معرفات معاملات مكررة";
    ids.add(String(x.id));
    if(!types.includes(x.type))return "فيه نوع معاملة غير معروف: "+x.type;
    if(!normIso(x.date))return "فيه تاريخ معاملة غير صالح";
    const amt=Number(x.totalKwd??x.amount);
    if(!Number.isFinite(amt)||amt<0)return "فيه مبلغ معاملة غير صالح";
  }
  return "";
}

function restoreBackup(){
  const el=$("restore-file");
  if(!el?.files.length)return void toast("اختر ملف النسخة أولاً");
  const fr=new FileReader;
  fr.onload=async ev=>{
    try{
      const data=JSON.parse(ev.target.result);
      const err=validateBackupData(data);
      if(err)return void toast("❌ "+err+" — ما اتمسحش أي بيانات");
      if(!confirm("⚠️ سيتم استبدال كل البيانات الحالية ("+data.transactions.length+" معاملة في النسخة). هيتم تنزيل نسخة من بياناتك الحالية الأول. متابعة؟"))return;
      await downloadBackup();
      const cats=Array.isArray(data.expenseCategories)?data.expenseCategories:getCats();
      const txs=data.transactions.map(x=>window.FinanceCore.migrateTx({...x,date:normIso(x?.date)||x.date},cats));
      if(!db)await openDB();
      const tx=db.transaction(STORE,"readwrite"),store=tx.objectStore(STORE);
      store.clear();
      txs.forEach(x=>store.put(x));
      tx.oncomplete=async()=>{
        if(Array.isArray(data.people))savePeople(data.people);
        if(Array.isArray(data.expenseCategories))saveCats(data.expenseCategories);
        if(data.targetPercentages){localStorage.setItem(K_TARGET,JSON.stringify(data.targetPercentages));loadTargetPercentages()}
        if(Array.isArray(data.obligations))localStorage.setItem("pf_obligations",JSON.stringify(data.obligations));
        if(Array.isArray(data.obligationsEgypt))localStorage.setItem("pf_obligations_egypt",JSON.stringify(data.obligationsEgypt));
        renderObligationsList();
        if(Array.isArray(data.quickTemplates)){localStorage.setItem(K_QUICK,JSON.stringify(data.quickTemplates));renderQuickList();}
        if(Array.isArray(data.usualTransfer)){localStorage.setItem(K_USUAL,JSON.stringify(data.usualTransfer));renderUsualSettings();}
        if(data.storeMemory&&typeof data.storeMemory==="object")saveStoreMem(data.storeMemory);
        if(Array.isArray(data.egyptCats))localStorage.setItem(K_EGYPT_CATS,JSON.stringify(data.egyptCats));
        toast("تمت الاستعادة ✅");await refreshAllViews();
      };
      tx.onerror=tx.onabort=()=>toast("فشلت الاستعادة — بياناتك الحالية زي ما هي، ما اتمسحش حاجة");
    }catch(e){toast("ملف غير صالح — ما اتمسحش أي بيانات")}
  };
  fr.readAsText(el.files[0]);
}

async function clearAllTransactions(){
  if(!confirm("تحذير: سيتم حذف كل المعاملات نهائيًا. متابعة؟"))return;
  if(!db)await openDB();
  const t=db.transaction(STORE,"readwrite");t.objectStore(STORE).clear();
  t.oncomplete=async()=>{editId=null;localStorage.removeItem(K_EDIT_TX);toast("تم تفريغ البيانات");await refreshAllViews()};
  t.onerror=()=>toast("فشل التفريغ");
}

function switchMainView(view){
  ["dashboard","backup"].forEach(v=>$("view-"+v).classList.toggle("hidden",v!==view));
  $("nav-dashboard")?.classList.toggle("active",view==="dashboard");
  $("nav-backup")?.classList.toggle("active",view==="backup");
  if(view==="dashboard")refreshDashboard();
  else{renderCatsList();renderEgyptCatsList();renderPeopleList();renderObligationsList();renderQuickList();renderUsualSettings();loadTargetPercentages();renderTargetValuesPreview();fillSelect($("new-expense-cat-budget"),SUB_ITEMS,"key","label");populateReconcileSelect();}
  window.scrollTo({top:0,behavior:"smooth"});
}
const toggleAccordion=id=>$(id)?.classList.toggle("open");

async function loadTransactionForEdit(id){
  const t=(await allTx()).find(x=>x.id===id);if(!t)return;
  openInputForm(t.type);
  editId=t.id;
  localStorage.setItem(K_EDIT_TX,t.id);
  writeDate("tx",t.date);
  $("tx-time").value=t.time||"00:00";
  $("tx-notes").value=t.notes||"";
  if(t.account&&[...$("tx-account").options].some(o=>o.value===t.account))$("tx-account").value=t.account;
  if(t.type==="expense"){$("expense-amount").value=t.amount;if([...$("expense-category").options].some(o=>o.value===t.category))$("expense-category").value=t.category;updateExpenseBudgetHint();}
  else if(t.type==="income"){$("income-amount").value=t.amount;if([...$("income-category").options].some(o=>o.value===t.category))$("income-category").value=t.category;$("is-salary-base").checked=!!t.isSalaryBase;}
  else if(t.type==="transfer"){
    $("total-kwd").value=t.totalKwd??t.amount??"";
    const el=$("beneficiaries-list");el.innerHTML="";
    (t.beneficiaries||[]).forEach(b=>{addBeneficiary();const last=el.querySelectorAll(".beneficiary")[el.querySelectorAll(".beneficiary").length-1];const sel=last.querySelector(".beneficiary-name-select");if(![...sel.options].some(o=>o.value===b.name))sel.add(new Option(b.name,b.name));sel.value=b.name;last.querySelector(".beneficiary-amount").value=b.egp;const dc=last.querySelector(".beneficiary-debt-role");if(dc)dc.value=b.debtRole||(b.isDebt?"debtor":"");});
    calculateExchange();
  }
  else if(t.type==="debt"){
    $("debt-amount").value=t.amount;
    if([...$("debt-person-select").options].some(o=>o.value===t.person))$("debt-person-select").value=t.person;
    const norm=normalizeDebtTx(t);
    const dtVal=norm?.debtType||"borrow";
    if([...$("debt-type").options].some(o=>o.value===dtVal))$("debt-type").value=dtVal;
    toggleNonCashSide();
    if((dtVal==="non_cash"||dtVal==="agreement")&&$("debt-noncash-side")){
      $("debt-noncash-side").value=norm?.debtDirection==="creditor"?"creditor":"debtor";
    }
  }
  else if(t.type==="internal_transfer"){$("int-amount").value=t.amount;if([...$("int-from-account").options].some(o=>o.value===t.account))$("int-from-account").value=t.account;if([...$("int-to-account").options].some(o=>o.value===t.toAccount))$("int-to-account").value=t.toAccount;}
  $("edit-banner").classList.remove("hidden");
  $("save-transaction").textContent="تحديث المعاملة ✏️";
}

document.addEventListener("click",e=>{
  const act=e.target.closest("[data-action]");
  if(act?.dataset.action==="del-person")return void deletePerson(act.dataset.person);
  if(act?.dataset.action==="del-cat")return void deleteCategory(act.dataset.cat);
  const editBtn=e.target.closest("[data-edit-id]");if(editBtn)return void loadTransactionForEdit(editBtn.dataset.editId);
  const delBtn=e.target.closest("[data-del-id]");if(delBtn)return void deleteTransaction(delBtn.dataset.delId);
});

$("beneficiaries-list")?.addEventListener("input",e=>{if(e.target.classList.contains("beneficiary-amount"))calculateExchange()});
$("beneficiaries-list")?.addEventListener("click",e=>{if(e.target.classList.contains("btn-del-beneficiary")){e.target.parentElement.remove();calculateExchange()}});
$("view-input").addEventListener("click",e=>{if(e.target===$("view-input"))cancelEdit()});
$("person-modal")?.addEventListener("click",e=>{if(e.target===$("person-modal"))closePersonModal()});
$("fund-detail-modal")?.addEventListener("click",e=>{if(e.target===$("fund-detail-modal"))closeFundModal()});
document.addEventListener("focusin",e=>{if(e.target.tagName==="INPUT"&&e.target.type==="number")e.target.select()});
document.addEventListener("keydown",e=>{if(e.key==="Escape"){if(!$("person-modal").classList.contains("hidden"))closePersonModal();if(!$("view-input").classList.contains("hidden"))cancelEdit();if(!$("fund-detail-modal").classList.contains("hidden"))closeFundModal();}});
["person-modal-input","new-person-name","new-expense-cat-name"].forEach(id=>{$(id)?.addEventListener("keydown",e=>{if(e.key!=="Enter")return;e.preventDefault();id==="person-modal-input"?confirmAddPerson():id==="new-person-name"?addPersonFromSettings():addExpenseCategoryFromSettings();});});
document.addEventListener("change",e=>{if(e.target?.id==="expense-category")updateExpenseBudgetHint()});
window.addEventListener("beforeunload",e=>{if(editId){e.preventDefault();e.returnValue="لديك تعديلات غير محفوظة."}});

window.addEventListener("DOMContentLoaded",async()=>{
  try{
    initTheme();
    privacyHidden=localStorage.getItem(K_PRIVACY)==="1";
    if($("privacy-toggle-btn"))$("privacy-toggle-btn").textContent=privacyHidden?"🙈":"👁️";
    initDates();loadTargetPercentages();
    fillSelect($("new-expense-cat-budget"),SUB_ITEMS,"key","label");
    populateCategorySelects();applyCountryMode();populatePeopleSelects();populateAccountSelects();
    renderPeopleList();renderCatsList();addBeneficiary();
    await openDB();await lastTransferRate();await refreshAllViews();
    const params=new URLSearchParams(window.location.search);
    if(params.get("view")==="backup")switchMainView("backup");
    const editQ=params.get("edit")||localStorage.getItem(K_EDIT_TX);
    if(editQ)await loadTransactionForEdit(editQ);
  }catch(e){console.warn("Init:",e)}
});

async function migrateTxField(match,apply){
  const txs=await allTx();let n=0;
  if(!db)await openDB();
  const tx=db.transaction(STORE,"readwrite"),store=tx.objectStore(STORE);
  txs.forEach(x=>{if(match(x)){apply(x);store.put(x);n++;}});
  return new Promise(res=>{tx.oncomplete=()=>res(n);tx.onerror=tx.onabort=()=>res(-1);});
}
async function renameCategory(oldName){
  const name=prompt("الاسم الجديد للتصنيف:",oldName)?.trim();if(!name||name===oldName)return;
  const list=getCats();if(list.some(c=>c.name===name))return void toast("التصنيف موجود بالفعل");
  saveCats(list.map(c=>c.name===oldName?{...c,name}:c));
  const n=await migrateTxField(x=>x.category===oldName&&!x.egypt,x=>x.category=name);
  toast("اتعدل التصنيف واتحدث "+n+" حركة ✅");refreshAllViews();
}
async function renameEgyptCategory(oldName){
  const name=prompt("الاسم الجديد لتصنيف مصر:",oldName)?.trim();if(!name||name===oldName)return;
  const list=getEgyptCats();if(list.includes(name))return void toast("التصنيف موجود بالفعل");
  localStorage.setItem(K_EGYPT_CATS,JSON.stringify(list.map(c=>c===oldName?name:c)));renderEgyptCatsList();
  const n=await migrateTxField(x=>x.category===oldName&&x.egypt,x=>x.category=name);
  toast("اتعدل التصنيف واتحدث "+n+" حركة ✅");refreshAllViews();
}
async function renamePerson(oldName){
  const name=prompt("الاسم الجديد:",oldName)?.trim();if(!name||name===oldName)return;
  savePeople(getPeople().map(p=>p===oldName?name:p));
  const n=await migrateTxField(
    x=>x.person===oldName||(x.beneficiaries||[]).some(b=>b.name===oldName),
    x=>{if(x.person===oldName)x.person=name;(x.beneficiaries||[]).forEach(b=>{if(b.name===oldName)b.name=name;});});
  toast("اتعدل الاسم واتحدث "+n+" حركة ✅");refreshAllViews();
}


// واجهة إدخال على نمط Money Manager: لوحة أرقام وشبكة تصنيفات من تحت
let mmExpr="";
(function(){const d=document.createElement("div");d.id="mm-sheet";
d.style.cssText="display:none;position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#fff;box-shadow:0 -4px 24px rgba(0,0,0,.25)";
d.innerHTML='<div style="background:#111;color:#fff;padding:12px 16px;display:flex;justify-content:space-between;align-items:center"><strong id="mm-sheet-title">المبلغ</strong><button type="button" onclick="closeMmSheet()" style="background:none;border:none;color:#fff;font-size:20px">✕</button></div><div id="mm-sheet-body"></div>';
document.body.appendChild(d);})();
function closeMmSheet(){document.getElementById("mm-sheet").style.display="none"}
function openAmountSheet(){
  const sheet=document.getElementById("mm-sheet"),body=document.getElementById("mm-sheet-body");
  document.getElementById("mm-sheet-title").textContent="المبلغ";
  const keys=["1","2","3","⌫","4","5","6","-","7","8","9","🧮","","0",".","تم"];
  body.innerHTML='<div style="display:grid;grid-template-columns:repeat(4,1fr)">'+keys.map(k=>{
    const done=k==="تم";
    return `<button type="button" data-k="${k}" style="padding:20px 0;font-size:22px;border:1px solid #eee;background:${done?"#f04438":"#fff"};color:${done?"#fff":"#111"};font-weight:${done?"900":"400"}">${k}</button>`;
  }).join("")+'</div>';
  body.querySelectorAll("button").forEach(b=>b.onclick=()=>{
    const k=b.dataset.k,inp=document.getElementById("expense-amount");
    if(k==="تم"){try{const v=Function("return ("+(mmExpr||"0")+")")();if(isFinite(v))inp.value=Number(v.toFixed(3))}catch(e){}closeMmSheet();return}
    if(k==="⌫")mmExpr=mmExpr.slice(0,-1);
    else if(k==="🧮"){try{const v=Function("return ("+(mmExpr||"0")+")")();if(isFinite(v)){inp.value=Number(v.toFixed(3));mmExpr=String(v)}}catch(e){}return}
    else if(k)mmExpr+=k;
    if(/^[0-9.]+$/.test(mmExpr))inp.value=mmExpr;
  });
  sheet.style.display="block";
}
function openCatSheet(){
  const sheet=document.getElementById("mm-sheet"),body=document.getElementById("mm-sheet-body");
  document.getElementById("mm-sheet-title").textContent="التصنيف";
  const cats=getCats();
  body.innerHTML='<div style="display:grid;grid-template-columns:repeat(3,1fr)">'+cats.map(c=>
    `<button type="button" data-cat="${c.name.replace(/"/g,"")}" style="padding:22px 4px;font-size:15px;border:1px solid #eee;background:#fff;color:#111">${c.name}</button>`).join("")+'</div>';
  body.querySelectorAll("button").forEach(b=>b.onclick=()=>{
    document.getElementById("expense-category").value=b.dataset.cat;
    document.getElementById("expense-cat-btn").textContent=b.dataset.cat;
    if(typeof updateExpenseBudgetHint==="function")updateExpenseBudgetHint();
    closeMmSheet();
  });
  sheet.style.display="block";
}
document.getElementById("expense-amount")?.addEventListener("click",e=>{e.preventDefault();mmExpr=e.target.value||"";openAmountSheet()});
