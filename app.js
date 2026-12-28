// منطق مالي مشترك بين صفحات النظام المالي الشخصي
// أي تعديل في معادلات الديون يتعمل هنا مرة واحدة بس.
(function (global) {
  "use strict";
  const toNum = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

  const DEBT_TYPES = {
    borrow:   { label: "استلفت",        dir: "debtor",       cashImpact: 1 },
    repay:    { label: "سددت",         dir: "debtor",       cashImpact: -1 },
    lend:     { label: "سلّفت",            dir: "creditor",     cashImpact: -1 },
    collect:  { label: "حصّلت", dir: "creditor",     cashImpact: 1 },
    non_cash: { label: "إثبات دين",                    dir: "configurable", cashImpact: 0 },
    agreement:{ label: "تسوية بالتراضي",        dir: "configurable", cashImpact: 0 }
  };

  // تحويل أسماء أنواع الديون القديمة للصيغة الحالية
  const LEGACY_DEBT_TYPE = {
    opening: "non_cash", opening_balance: "non_cash",
    taken: "borrow", creditor: "borrow",
    repay_opening: "repay", debtor: "repay", settle: "repay", writeoff: "repay",
    given: "lend", forgive: "collect"
  };

  function normalizeDebtType(dt) {
    if (LEGACY_DEBT_TYPE[dt]) dt = LEGACY_DEBT_TYPE[dt];
    return DEBT_TYPES[dt] ? dt : "borrow";
  }

  function normalizeDebtTx(tx) {
    if (!tx || tx.type !== "debt") return null;
    const dt = normalizeDebtType(tx.debtType);
    const dir = (dt === "non_cash" || dt === "agreement")
      ? (tx.debtDirection === "creditor" ? "creditor" : "debtor")
      : DEBT_TYPES[dt].dir;
    return { ...tx, debtType: dt, debtDirection: dir, meta: { ...DEBT_TYPES[dt], dir } };
  }

  function debtImpact(tx) {
    const n = normalizeDebtTx(tx);
    if (!n) return { cash: 0, owed: 0, due: 0 };
    const amt = toNum(n.amount);
    if (n.viaTransfer) return n.debtType === "lend" ? { cash: 0, owed: 0, due: amt } : n.debtType === "repay" ? { cash: 0, owed: -amt, due: 0 } : { cash: 0, owed: 0, due: 0 };
    switch (n.debtType) {
      case "non_cash": return n.debtDirection === "creditor" ? { cash: 0, owed: 0, due: amt } : { cash: 0, owed: amt, due: 0 };
      case "agreement": return n.debtDirection === "creditor" ? { cash: 0, owed: 0, due: -amt } : { cash: 0, owed: -amt, due: 0 };
      case "borrow":   return { cash: amt, owed: amt, due: 0 };
      case "repay":    return { cash: -amt, owed: -amt, due: 0 };
      case "lend":     return { cash: -amt, owed: 0, due: amt };
      case "collect":  return { cash: amt, owed: 0, due: -amt };
      default:         return { cash: 0, owed: 0, due: 0 };
    }
  }

  const realAmt = tx => !tx ? 0
    : (tx.type === "transfer" || tx.type === "internal_transfer")
      ? toNum(tx.totalKwd ?? tx.amount)
      : toNum(tx.amount);

  // تحويل معاملة قديمة للصيغة الحالية (يستخدم عند الاستعادة)
  function migrateTx(tx, cats) {
    if (!tx || typeof tx !== "object") return tx;
    const out = { ...tx };
    if (out.type === "debt") {
      const n = normalizeDebtTx(out);
      out.debtType = n.debtType;
      out.debtDirection = n.debtDirection;
    }
    if (out.type === "expense" && !["fixed", "regular", "personal"].includes(out.budgetId)) {
      const cat = (cats || []).find(c => c && c.name === out.category);
      out.budgetId = cat && ["fixed", "regular", "personal"].includes(cat.budgetId)
        ? cat.budgetId
        : (out.isFixed ? "fixed" : (out.isPersonalPurchase ? "personal" : "regular"));
    }
    return out;
  }

  global.FinanceCore = { DEBT_TYPES, LEGACY_DEBT_TYPE, normalizeDebtType, normalizeDebtTx, debtImpact, realAmt, migrateTx, toNum };
})(typeof window !== "undefined" ? window : globalThis);
const DB_NAME="PersonalFinanceDB",DB_VER=1,STORE="transactions";
const K_PEOPLE="pf_people_list",K_CATS="pf_expense_cats_list",K_TARGET="pf_target_percentages",K_STORE_MEM="pf_store_memory";
const K_PRIVACY="pf_privacy_hidden",K_EDIT_TX="pf_edit_tx_id";
const OUTSIDE="outside";
const CYCLE_DAYS_FALLBACK=35;
const SUB_ITEMS=[{key:"fixed",label:"📌 المصروفات الثابتة"},{key:"regular",label:"📊 المصروفات العادية"},{key:"personal",label:"🛍️ المشتريات والنثريات"}];
const SUB_LABEL={fixed:"ثابتة",regular:"عادية",personal:"شخصية ونثريات"};
const BUDGETS=[{key:"living",icon:"🏠",short:"المعيشة",color:"#10b981"},{key:"transfer",icon:"✈️",short:"التحويلات",color:"#f59e0b"},{key:"debt",icon:"🤝",short:"الديون والادخار",color:"#fb7185"},{key:"emergency",icon:"📋",short:"الملخص",color:"#0ea5e9"}];
const BUDGET_MAP=Object.fromEntries(BUDGETS.map(b=>[b.key,b]));

const {DEBT_TYPES,normalizeDebtTx,debtImpact}=window.FinanceCore;

function toggleNonCashSide(){
  const wrap=$("debt-noncash-side-wrap");
  const dt=$("debt-type")?.value;
  if(wrap)wrap.classList.toggle("hidden",dt!=="non_cash"&&dt!=="agreement");
  const lbl=wrap?.querySelector("label");
  if(lbl)lbl.textContent=dt==="agreement"?"الدين اللي اتسوى بالتراضي كان":"موقف الالتزام";
  const note=wrap?.querySelector(".field-note");
  if(note)note.textContent=dt==="agreement"
    ?"تسوية بالتراضي: الدين بيقل أو يتصفر من غير ما يتحرك كاش أو بنك، زي الإبراء أو الاتفاق على خصم."
    :"إثبات دين: يُثبت قيمة الدين فقط دون تغيير الكاش أو البنك ودون دخوله في الدخل.";
}

let db=null,inputTab="expense",editId=null,personCb=null,toastT=null,privacyHidden=false,lastSmsEnStore="";

const $=id=>document.getElementById(id);
const esc=s=>String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const toast=(msg,dur=4000)=>{const t=$("toast");if(!t)return;t.textContent=msg;t.style.display="block";clearTimeout(toastT);toastT=setTimeout(()=>t.style.display="none",dur)};
const toNum=v=>{const n=Number(v);return Number.isFinite(n)?n:0;};
const pad2=n=>String(n).padStart(2,"0");
const money=v=>{const eg=localStorage.getItem("pf_country_mode")==="egypt",rate=toNum(localStorage.getItem("pf_last_rate"));if(privacyHidden)return eg?"•••••• ج.م":"•••••• د.ك";if(eg&&rate>0)return Math.round(toNum(v)/rate*1000).toLocaleString("en-US")+" ج.م ("+toNum(v).toFixed(3)+" د.ك)";return toNum(v).toFixed(3)+" د.ك";};

const getStoreMem=()=>{try{return JSON.parse(localStorage.getItem(K_STORE_MEM)||"{}")}catch(e){return{}}};
const saveStoreMem=m=>{try{localStorage.setItem(K_STORE_MEM,JSON.stringify(m))}catch(e){}};

const isoDate=(y,m,d)=>`${String(Number(y)).padStart(4,"0")}-${pad2(Number(m))}-${pad2(Number(d))}`;
const normIso=iso=>{if(!iso)return"";const p=String(iso).split("-");return p.length===3?isoDate(p[0],p[1],p[2]):""};
const todayISO=()=>{const d=new Date();return isoDate(d.getFullYear(),d.getMonth()+1,d.getDate())};
const firstOfMonthISO=()=>{const d=new Date();return isoDate(d.getFullYear(),d.getMonth()+1,1)};
const fmtDate=iso=>{if(!iso)return"";const[y,m,d]=iso.split("-");return`${d}/${m}/${y}`};
const dateAdd=(iso,days)=>{const[y,m,d]=iso.split("-").map(Number);const dt=new Date(Date.UTC(y,m-1,d));dt.setUTCDate(dt.getUTCDate()+days);return isoDate(dt.getUTCFullYear(),dt.getUTCMonth()+1,dt.getUTCDate())};
const dateDiff=(a,b)=>{const[a1,b1,c1]=a.split("-").map(Number),[a2,b2,c2]=b.split("-").map(Number);return Math.floor((Date.UTC(a2,b2-1,c2)-Date.UTC(a1,b1-1,c1))/864e5)};

const cycleLength=cyc=>{
  if(!cyc||!cyc.start||!cyc.end)return CYCLE_DAYS_FALLBACK;
  const len=dateDiff(cyc.start,cyc.end)+1;
  return Number.isFinite(len)&&len>=1?len:CYCLE_DAYS_FALLBACK;
};

function initTheme(){document.documentElement.setAttribute("data-theme","light");localStorage.removeItem("pf_theme_pref");}
function togglePrivacy(){privacyHidden=!privacyHidden;localStorage.setItem(K_PRIVACY,privacyHidden?"1":"0");const b=$("privacy-toggle-btn");if(b)b.textContent=privacyHidden?"🙈":"👁️";refreshDashboard();}

const getAccounts=()=>[{id:"cash_default",name:"الكاش",icon:"💵"},{id:"bank_default",name:"الحساب البنكي",icon:"🏦"},{id:OUTSIDE,name:"خارج النظام",icon:"🌐",hidden:true}];
const accById=id=>getAccounts().find(a=>a.id===id)||getAccounts()[0];
const visibleAccounts=()=>getAccounts().filter(a=>!a.hidden&&a.id!==OUTSIDE);
const transferableAccounts=()=>getAccounts().filter(a=>a.id!==OUTSIDE);

const realAmt=tx=>!tx?0:(tx.type==="transfer"||tx.type==="internal_transfer")?toNum(tx.totalKwd??tx.amount):toNum(tx.amount);
const isReconciliationTx=tx=>Boolean(tx&&(tx.isReconciliation||/تسوية\s*رصيد/.test(tx.notes||"")));

function getAccountBalance(txs,accId){
  let bal=0;
  (txs||[]).forEach(tx=>{
    if(tx.type==="internal_transfer"){if(tx.account===accId)bal-=realAmt(tx);if(tx.toAccount===accId)bal+=realAmt(tx);return;}
    const txAcc=["cash_default","bank_default"].includes(tx.account)?tx.account:"cash_default";if(txAcc!==accId)return;
    if(tx.type==="income")bal+=realAmt(tx);
    else if(tx.type==="expense"||tx.type==="transfer")bal-=realAmt(tx);
    else if(tx.type==="debt")bal+=debtImpact(tx).cash;
  });
  return bal;
}

function getActualLiquidSavings(txs){const bankBal=getAccountBalance(txs,"bank_default");const cashBal=getAccountBalance(txs,"cash_default");return{bankBal,cashBal,totalLiquid:bankBal+cashBal};}

function getTxBudgetId(tx){
  if(!tx||isReconciliationTx(tx))return null;
  if(tx.type==="expense"){if(["fixed","regular","personal"].includes(tx.budgetId))return tx.budgetId;if(tx.isFixed)return"fixed";if(tx.isPersonalPurchase||tx.category==="أدوات ومشتريات شخصية"||tx.category==="نثريات ومتفرقات")return"personal";return"regular";}
  if(tx.type==="transfer")return"transfer";
  if(tx.type==="debt"&&normalizeDebtTx(tx)?.debtType==="repay"&&!tx.viaTransfer)return"debt";
  return null;
}

const inPeriod=(tx,cyc)=>{const iso=normIso(tx?.date);return Boolean(iso&&cyc&&iso>=cyc.start&&iso<=cyc.end)};
const totalIncome=(txs,cyc)=>(txs||[]).filter(x=>inPeriod(x,cyc)&&x.type==="income"&&!isReconciliationTx(x)).reduce((s,x)=>s+realAmt(x),0);

function baseSalaryIncome(txs,cyc){const incTxs=(txs||[]).filter(x=>inPeriod(x,cyc)&&x.type==="income"&&!isReconciliationTx(x));const bases=incTxs.filter(x=>x.isSalaryBase);return bases.length?bases.reduce((s,x)=>s+realAmt(x),0):totalIncome(txs,cyc);}
function secondaryIncome(txs,cyc){const incTxs=(txs||[]).filter(x=>inPeriod(x,cyc)&&x.type==="income"&&!isReconciliationTx(x));if(!incTxs.some(x=>x.isSalaryBase))return 0;return incTxs.filter(x=>!x.isSalaryBase).reduce((s,x)=>s+realAmt(x),0);}

function getAllCycles(txs){
  const today=todayISO();
  const arr=(txs||[]).map(x=>({...x,date:normIso(x?.date)})).filter(x=>x.date).sort((a,b)=>a.date.localeCompare(b.date));
  if(!arr.length){const start=firstOfMonthISO();return[{id:`c_${start}_${today}`,start,end:today,isCurrent:true,cycleIndex:1}];}
  const salaryDates=arr.filter(x=>x.type==="income"&&x.isSalaryBase).map(x=>x.date);
  const allStarts=[...new Set([salaryDates[0]||arr[0].date,...salaryDates])].sort().filter(d=>d<=today);
  if(!allStarts.length){const start=firstOfMonthISO();return[{id:`c_${start}_${today}`,start,end:today,isCurrent:true,cycleIndex:1}];}
  return allStarts.map((start,i)=>{const nextStart=allStarts[i+1];const end=nextStart?dateAdd(nextStart,-1):today;return{id:`c_${start}_${end}`,start,end,isCurrent:i===allStarts.length-1,cycleIndex:i+1};});
}

const currentCycle=txs=>{const c=getAllCycles(txs);return c.length?c[c.length-1]:null;};

const targetsKey=()=>localStorage.getItem("pf_country_mode")==="egypt"?K_TARGET+"_egypt":K_TARGET;
function getTargets(){try{const s=JSON.parse(localStorage.getItem(targetsKey())||"null");if(s)return s}catch(e){}return{fixed:30,regular:30,personal:10,transfer:20,debt:0,savings:0};}

function spentInCycle(txs,cyc,budgetId){return(txs||[]).filter(tx=>{if(!inPeriod(tx,cyc))return false;const b=getTxBudgetId(tx);return budgetId==="living"?["fixed","regular","personal"].includes(b):b===budgetId;}).reduce((s,tx)=>s+realAmt(tx),0);}
function spentToday(txs,cyc,budgetId,today){return(txs||[]).filter(tx=>{if(!inPeriod(tx,cyc)||normIso(tx.date)!==today)return false;const b=getTxBudgetId(tx);return budgetId==="living"?["fixed","regular","personal"].includes(b):b===budgetId;}).reduce((s,tx)=>s+realAmt(tx),0);}

function calcBudgetItem(txs,cyc,income,budgetId){
  const tg=getTargets();
  const today=todayISO();
  const prevLens=getAllCycles(txs).slice(0,-1).map(c=>cycleLength(c)).filter(n=>n>=20&&n<=45).sort((a,b)=>a-b);
  const expectedLen=prevLens.length?prevLens[Math.floor(prevLens.length/2)]:30;
  const cycleLen=cyc.isCurrent?Math.max(cycleLength(cyc),expectedLen):cycleLength(cyc);
  const elapsed=Math.max(0,Math.min(cycleLen,dateDiff(cyc.start,today)));
  const remainDays=Math.max(0,cycleLen-elapsed);
  const base={elapsed,daysRemaining:remainDays,cycleEndDate:dateAdd(cyc.start,cycleLen-1)};
  const secInc=secondaryIncome(txs,cyc);
  const{bankBal,cashBal,totalLiquid}=getActualLiquidSavings(txs);

  if(budgetId==="living"){
    const pct=(tg.fixed||0)+(tg.regular||0)+(tg.personal||0);
    const max=income*pct/100;
    const spent=spentInCycle(txs,cyc,"living");
    const remaining=max-spent;
    const subItems=SUB_ITEMS.map(s=>{const smax=income*((tg[s.key]||0)/100);const sspent=spentInCycle(txs,cyc,s.key);return{key:s.key,label:SUB_LABEL[s.key],max:smax,spent:sspent,remaining:smax-sspent};});
    const spentT=spentToday(txs,cyc,"living",today);
    const dailyAllowance=remainDays>0?Math.max(0,(remaining+spentT)/remainDays):0;
    return{...base,budgetId,max,spent,remaining,pct,subItems,dailyActual:dailyAllowance,spentToday:spentT,remainingToday:dailyAllowance-spentT};
  }

  if(budgetId==="debt"){
    const debtPct=tg.debt||0,savingsPct=tg.savings||0;
    const debtMax=income*debtPct/100,savingsTarget=income*savingsPct/100;
    const spent=spentInCycle(txs,cyc,"debt");
    const debtRemaining=debtMax-spent;
    const owedAll=txs.filter(t=>t.type==="debt").reduce((s,t)=>s+debtImpact(t).owed,0);
    const dueAll=txs.filter(t=>t.type==="debt").reduce((s,t)=>s+debtImpact(t).due,0);
    const netAfterDebts=totalLiquid+dueAll-owedAll;
    const dailyAllowance=remainDays>0?Math.max(0,(debtRemaining+spentToday(txs,cyc,"debt",today))/remainDays):0;
    return{...base,budgetId,max:debtMax,debtMax,savingsTarget,debtPct,savingsPct,secInc,debtRemaining,actualSavings:netAfterDebts,bankBal,cashBal,spent,remaining:debtRemaining,dailyActual:dailyAllowance};
  }

  if(budgetId==="emergency"){
    const livingSpent=spentInCycle(txs,cyc,"living");
    const transferSpent=spentInCycle(txs,cyc,"transfer");
    const debtSpent=spentInCycle(txs,cyc,"debt");
    const savingsTarget=income*((tg.savings||0)/100);
    const debtCashIn=txs.filter(t=>inPeriod(t,cyc)&&t.type==="debt").reduce((s,t)=>s+Math.max(0,debtImpact(t).cash),0);
    const totalSpentAll=livingSpent+transferSpent+debtSpent;
    const totalAvailableCycle=income+secInc+debtCashIn;
    const netRemainingAll=totalAvailableCycle-totalSpentAll;
    return{...base,budgetId,max:totalAvailableCycle,spent:totalSpentAll,remaining:netRemainingAll,pct:totalAvailableCycle>0?(totalSpentAll/totalAvailableCycle)*100:0,baseSalary:income,secInc,savingsPct:tg.savings||0,savingsTarget,actualSavings:totalLiquid,bankBal,cashBal};
  }

  const pct=tg[budgetId]||0;
  const max=income*pct/100;
  const spent=spentInCycle(txs,cyc,budgetId);
  const remaining=max-spent;
  const dailyAllowance=remainDays>0?Math.max(0,(remaining+spentToday(txs,cyc,budgetId,today))/remainDays):0;
  return{...base,budgetId,max,spent,remaining,pct,dailyActual:dailyAllowance};
}

function calcAllBudgets(txs,cyc){if(!cyc)return{income:0,items:[]};const income=baseSalaryIncome(txs,cyc);return{income,items:BUDGETS.map(b=>calcBudgetItem(txs,cyc,income,b.key))};}

const budgetStatus=(max,spent)=>{const remaining=max-spent;const pct=max>0?(spent/max)*100:0;return{remaining,pct,level:pct>=100||remaining<0?"bad":pct>=80?"warning":"good"};};


const isAhmedName=n=>/احمد/.test(String(n||"").replace(/[أإآ]/g,"ا").replace(/[ً-ٰٟ]/g,""));
function egyptDataset(all){
  const out=(all||[]).filter(x=>x.egypt);
  (all||[]).filter(x=>x.type==="transfer").forEach(t=>{
    (t.beneficiaries||[]).filter(b=>isAhmedName(b.name)).forEach(b=>{
      out.push({id:"egsal_"+t.id,date:t.date,time:t.time||"00:00",type:"income",category:"حوالة أحمد",isSalaryBase:true,amount:toNum(b.shareKwd),egpAmount:toNum(b.egp),egypt:true,account:"cash_default",notes:"راتب الدورة المصرية"});
    });
  });
  return out.sort((a,b)=>a.date.localeCompare(b.date));
}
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

const K_OBLIGATIONS="pf_obligations";
const obligationsKey=()=>localStorage.getItem("pf_country_mode")==="egypt"?"pf_obligations_egypt":K_OBLIGATIONS;
const getObligations=()=>{try{const a=JSON.parse(localStorage.getItem(obligationsKey())||"[]");return Array.isArray(a)?a:[]}catch(e){return[]}};
const saveObligations=a=>{localStorage.setItem(obligationsKey(),JSON.stringify(a));renderObligationsList();};
const OB_KINDS={transfer:{icon:"✈️",label:"الحوالات",subLabel:"المستفيد",cur:"ج.م"},debt:{icon:"🤝",label:"ديون",subLabel:"الشخص",cur:"د.ك"},expense:{icon:"🧾",label:"مصروفات",subLabel:"التصنيف",cur:"د.ك"}};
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
    ["📌 التزامات ثابتة محجوزة",obTotal],["✈️ حوالة",tr],["🤝 سداد ديون",debt],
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

function openBankSms(){openInputForm("expense");const acc=$("acc-bank-sms");if(acc&&!acc.classList.contains("open"))toggleAccordion("acc-bank-sms");setTimeout(()=>$("bank-sms-input")?.focus(),150);}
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
// علامة + وقائمتها
function openFabMenu(){
  const modal=$("fund-detail-modal"),title=$("fund-modal-title"),content=$("fund-modal-content");
  title.textContent="➕ تسجيل جديد";
  const item=(icon,label,fn)=>`<button type="button" class="btn btn-soft" style="text-align:right;padding:10px" onclick="closeFundModal();${fn}">${icon} ${label}</button>`;
  content.innerHTML=[
    item("⚡","إدخال سريع","openQuickEntry()"),
    item("🧾","مصروف","openInputForm('expense')"),
    item("✈️","حوالة","openInputForm('transfer')"),
    item("🌐","ترجمة رسائل البنك","openBankSms()"),
    item("🤝","دين","openInputForm('debt')"),
    item("💲","دخل","openInputForm('income')"),
    item("🔄","تحويل داخلي","openInputForm('internal_transfer')")
  ].join("");
  modal.classList.remove("hidden");
}
