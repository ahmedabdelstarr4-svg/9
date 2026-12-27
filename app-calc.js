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
    :"التزامات (دين): يُثبت قيمة الدين فقط دون تغيير الكاش أو البنك ودون دخوله في الدخل.";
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
