// @ts-nocheck
const DB_NAME="PersonalFinanceDB",DB_VERSION=1,STORE_NAME="transactions";
const THEME_KEY="pf_theme_pref",REPORT_STATE_KEY="pf_report_saved_state",EDIT_TX_KEY="pf_edit_tx_id";
let db=null,toastTimer=null,cachedReportRecords=[],visibleReportRecords=[],reportGenerated=false;
let pendingDeleteId=null,editingTransactionId=null,lastFocusedElement=null;

const $=id=>document.getElementById(id);
const escapeHTML=s=>String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");

const safeNum=v=>{const n=Number(v);return Number.isFinite(n)?n:0;};
const moneyKwd=v=>safeNum(v).toLocaleString("en-US",{minimumFractionDigits:3,maximumFractionDigits:3})+" د.ك";
const money=(v,c)=>{const eg=localStorage.getItem("pf_country_mode")==="egypt",rate=safeNum(localStorage.getItem("pf_last_rate"));if(eg&&rate>0&&!c)return Math.round(safeNum(v)/rate*1000).toLocaleString("en-US")+" ج.م ("+moneyKwd(v)+")";return safeNum(v).toLocaleString("en-US",{minimumFractionDigits:3,maximumFractionDigits:3})+" "+(c||"د.ك")};
const moneyEGP=v=>safeNum(v).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" ج.م";
const ratePer1000EGP=(kwd,egp)=>{const e=safeNum(egp),k=safeNum(kwd);return e>0?moneyKwd((k/e)*1000)+" / 1,000 ج.م":"—";};
const formatStrictISO=(y,m,d)=>`${String(y).padStart(4,"0")}-${String(m).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
const todayISO=()=>{const d=new Date();return formatStrictISO(d.getFullYear(),d.getMonth()+1,d.getDate());};
const firstOfMonthISO=()=>{const d=new Date();return formatStrictISO(d.getFullYear(),d.getMonth()+1,1);};
const fmtDate=iso=>{if(!iso)return"";const p=iso.split("-");return p.length<3?iso:`${String(p[2]).padStart(2,"0")}/${String(p[1]).padStart(2,"0")}/${p[0]}`;};

const isReconciliationTx=tx=>Boolean(tx&&(tx.isReconciliation||/تسوية\s*رصيد/.test(tx.notes||"")));

const {DEBT_TYPES,normalizeDebtTx,debtImpact}=window.FinanceCore;

const isFixedExpense=tx=>Boolean(tx&&(tx.budgetId==="fixed"||tx.isFixed));
const isPersonalExpense=tx=>Boolean(tx&&(tx.budgetId==="personal"||tx.isPersonalPurchase||tx.category==="أدوات ومشتريات شخصية"||tx.category==="نثريات ومتفرقات"));
const getExpenseCat=tx=>{if(!tx||tx.type!=="expense")return null;if(tx.budgetId==="fixed"||tx.isFixed)return"fixed";if(tx.budgetId==="personal"||isPersonalExpense(tx))return"personal";return"regular";};
const isSalaryEntry=tx=>Boolean(tx&&tx.type==="income"&&(tx.isSalaryBase||tx.category==="راتب أساسي"));
const sortByDate=(arr,order="desc")=>[...arr].sort((a,b)=>{const ad=a?.date||"",bd=b?.date||"";const cmp=ad.localeCompare(bd)||(a?.time||"").localeCompare(b?.time||"")||String(a?.id||"").localeCompare(String(b?.id||""));return order==="asc"?cmp:-cmp;});

function getFilteredBeneficiaries(tx,beneficiaryFilter="all"){
  const allB=Array.isArray(tx?.beneficiaries)?tx.beneficiaries:[];
  if(!beneficiaryFilter||beneficiaryFilter==="all")return allB;
  return allB.filter(b=>(b?.name||"").trim()===beneficiaryFilter);
}

function txMatchesBeneficiary(tx,beneficiaryFilter="all"){
  if(!beneficiaryFilter||beneficiaryFilter==="all")return true;
  if((tx?.person||"").trim()===beneficiaryFilter)return true;
  return Array.isArray(tx?.beneficiaries)&&tx.beneficiaries.some(b=>(b?.name||"").trim()===beneficiaryFilter);
}

function getTransferBeneficiaryBreakdown(tx,beneficiaryFilter="all"){
  const totalKwd=safeNum(tx?.totalKwd??tx?.amount);
  const allB=Array.isArray(tx?.beneficiaries)?tx.beneficiaries:[];
  const matched=getFilteredBeneficiaries(tx,beneficiaryFilter);
  if(!allB.length){
    return{totalKwd,totalEgp:0,matched:[],matchedEgp:0,matchedKwd:tx?.person===beneficiaryFilter||!beneficiaryFilter||beneficiaryFilter==="all"?totalKwd:0};
  }
  const totalEgp=allB.reduce((s,b)=>s+safeNum(b?.egp),0);
  const targetList=matched.length?matched:allB;
  let runningSum=0;
  const enriched=targetList.map((b,idx)=>{
    const bEgp=safeNum(b?.egp);
    const isLast=idx===targetList.length-1;
    const share=beneficiaryFilter&&beneficiaryFilter!=="all"
      ?Number((totalEgp>0?totalKwd*(bEgp/totalEgp):totalKwd/allB.length).toFixed(3))
      :(isLast?Number((totalKwd-runningSum).toFixed(3)):Number((totalEgp>0?totalKwd*(bEgp/totalEgp):totalKwd/allB.length).toFixed(3)));
    runningSum+=share;
    return{name:(b?.name||"غير محدد").trim()||"غير محدد",egp:bEgp,kwd:share};
  });
  const matchedEgp=matched.reduce((s,b)=>s+safeNum(b?.egp),0);
  const matchedKwd=beneficiaryFilter&&beneficiaryFilter!=="all"
    ?(matched.length?enriched.reduce((s,x)=>s+x.kwd,0):(tx?.person===beneficiaryFilter?totalKwd:0))
    :totalKwd;
  return{totalKwd,totalEgp,matched:enriched,matchedEgp,matchedKwd};
}

function effectiveAmount(tx,beneficiaryFilter="all"){
  if(!tx)return 0;
  if(tx.type==="transfer"){
    if(!beneficiaryFilter||beneficiaryFilter==="all")return safeNum(tx.totalKwd??tx.amount);
    return getTransferBeneficiaryBreakdown(tx,beneficiaryFilter).matchedKwd;
  }
  if(tx.type==="internal_transfer")return safeNum(tx.totalKwd??tx.amount);
  return safeNum(tx.amount);
}

function getAccounts(){return[{id:"cash_default",name:"الكاش",icon:"💵"},{id:"bank_default",name:"الحساب البنكي",icon:"🏦"},{id:"outside",name:"خارج النظام",icon:"🌐"}];}
function getAccountById(id){if(!id)return{id:"unknown",name:"حساب غير معروف",icon:"❓"};if(id==="outside")return{id:"outside",name:"خارج النظام",icon:"🌐"};return getAccounts().find(a=>a.id===id)||{id:"cash_default",name:"الكاش",icon:"💵"};}
function getIncomeCategories(){return["راتب أساسي","عمل إضافي","أرباح / عوائد","أخرى"];}
function debtTypeLabel(type){const n=normalizeDebtTx({type:"debt",debtType:type});return n?n.meta.label:(type||"");}

function initTheme(){applyTheme("light");localStorage.removeItem(THEME_KEY);}
function applyTheme(){document.documentElement.setAttribute("data-theme","light");}

function showToast(msg,actionText=null,actionCallback=null){
  const t=$("toast");if(!t)return;
  if(actionText&&actionCallback){
    t.innerHTML=`${escapeHTML(msg)} <button type="button" id="toast-action-btn" class="btn btn-soft action-btn-mini" style="margin-right:8px;padding:1px 6px">${escapeHTML(actionText)}</button>`;
    const btn=$("toast-action-btn");
    if(btn)btn.onclick=()=>{actionCallback();t.style.display="none";};
  }else{t.textContent=msg;}
  t.style.display="block";clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.style.display="none";},6000);
}

function readDateParts(prefix){const d=Number($(prefix+"-day")?.value),m=Number($(prefix+"-month")?.value),y=Number($(prefix+"-year")?.value);if(!(y>=2000&&y<=2100&&m>=1&&m<=12&&d>=1&&d<=31))return"";const chk=new Date(Date.UTC(y,m-1,d));return(chk.getUTCFullYear()!==y||chk.getUTCMonth()!==m-1||chk.getUTCDate()!==d)?"":formatStrictISO(y,m,d);}
function writeDateParts(prefix,iso){if(!iso)return;const[y,m,d]=iso.split("-");if(!y||!m||!d)return;if($(prefix+"-day"))$(prefix+"-day").value=Number(d);if($(prefix+"-month"))$(prefix+"-month").value=Number(m);if($(prefix+"-year"))$(prefix+"-year").value=Number(y);}

function populateAccountFilterSelect(){const sel=$("report-account-filter");if(!sel)return;const prev=sel.value;sel.innerHTML='<option value="all">كل الحسابات (شامل)</option>'+getAccounts().filter(a=>a.id!=="outside").map(a=>`<option value="${escapeHTML(a.id)}">${escapeHTML(a.icon||"")} ${escapeHTML(a.name)}</option>`).join("");if([...sel.options].some(o=>o.value===prev))sel.value=prev;}

async function setCurrentCycleRange(){
  try{
    const txs=sortByDate(await allTransactions(),"desc");
    const latestSalary=txs.find(x=>isSalaryEntry(x)&&x.date);
    const toStr=todayISO();
    writeDateParts("date-to",toStr);
    if(latestSalary&&latestSalary.date>toStr){showToast("آخر راتب مسجل بتاريخ مستقبلي؛ راجع البيانات ⚠️");return;}
    if(latestSalary){writeDateParts("date-from",latestSalary.date);showToast(`تم ضبط الدورة من آخر راتب (${fmtDate(latestSalary.date)}) 🔄`);}
    else{writeDateParts("date-from",firstOfMonthISO());showToast("لا يوجد راتب أساسي؛ ضبط البداية على أول الشهر ⚠️");}
  }catch(e){showToast("تعذر تحديد تاريخ الدورة");}
}

async function setOldestTransactionRange(){try{const txs=sortByDate(await allTransactions(),"asc");const oldest=txs.find(x=>x&&x.date);if(!oldest)return showToast("لا توجد معاملات");writeDateParts("date-from",oldest.date);writeDateParts("date-to",todayISO());showToast(`تم ضبط البداية (${fmtDate(oldest.date)}) ⏮️`);}catch(e){showToast("تعذر تحديد أقدم معاملة");}}

function openDB(){if(db)return Promise.resolve(db);return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,DB_VERSION);req.onupgradeneeded=e=>{if(!e.target.result.objectStoreNames.contains(STORE_NAME)){e.target.result.createObjectStore(STORE_NAME,{keyPath:"id"}).createIndex("date","date",{unique:false});}};req.onsuccess=e=>{db=e.target.result;resolve(db);};req.onerror=e=>reject(e.target.error);});}

async function allTransactions(){if(!db)await openDB();return new Promise((resolve,reject)=>{const req=db.transaction(STORE_NAME,"readonly").objectStore(STORE_NAME).getAll();req.onsuccess=()=>{const list=req.result.map(x=>{if(x&&typeof x.date==="string"){const p=x.date.split("-");if(p.length===3&&p[0]&&p[1]&&p[2])x.date=formatStrictISO(p[0],p[1],p[2]);}return x;});const eg=localStorage.getItem("pf_country_mode")==="egypt";resolve(sortByDate(list.filter(x=>eg?(x.egypt||x.type==="transfer"):!x.egypt),"desc"));};req.onerror=()=>reject(req.error);});}

function mutateTransaction(mode,payload){
  return openDB().then(()=>new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE_NAME,"readwrite");
    const store=tx.objectStore(STORE_NAME);
    let capturedDeleted=null;
    if(mode==="delete"){
      store.get(payload).onsuccess=e=>{capturedDeleted=e.target.result||null;};
      store.delete(payload);
    }else if(mode==="put"){store.put(payload);}
    else if(mode==="update"){store.get(payload.id).onsuccess=e=>{if(!e.target.result)return reject(new Error("Not found"));store.put({...e.target.result,...payload.updates});};}
    tx.oncomplete=()=>resolve(capturedDeleted);
    tx.onerror=()=>reject(tx.error);
  }));
}

