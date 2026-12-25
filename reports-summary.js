async function onReportTypeChange(){
  const typeVal=$("report-type").value,subSel=$("report-subtype");
  subSel.disabled=false;
  if(typeVal==="expense"){
    subSel.innerHTML='<option value="all">كل المصروفات (شامل)</option><option value="fixed">📌 المصروفات الثابتة فقط</option><option value="regular">📊 المصروفات العادية فقط</option><option value="personal">🛍️ المشتريات والنثريات فقط</option><option value="variable">💸 المتغيرة (عادية + شخصية)</option>';
  }else if(typeVal==="income"){
    subSel.innerHTML='<option value="all">كل المصادر (شامل)</option>'+getIncomeCategories().map(c=>`<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join("");
  }else if(typeVal==="debt"){
    subSel.innerHTML='<option value="outstanding_owed">📌 ديون لسه عليّ (الباقي بس)</option><option value="outstanding_due">📌 ديون لسه ليّ (الباقي بس)</option><option value="all">الكل (شامل)</option>'+Object.keys(DEBT_TYPES).map(k=>`<option value="${k}">${DEBT_TYPES[k].label}</option>`).join("");
  }else if(typeVal==="internal_transfer"){subSel.innerHTML='<option value="all">كل التحويلات بين حساباتي</option>';subSel.disabled=true;}
  else if(typeVal==="transfer"){subSel.innerHTML='<option value="all">كل الحوالات</option>';subSel.disabled=true;}
  else{subSel.innerHTML='<option value="all">كل الأنواع الفرعية</option>';subSel.disabled=true;}
  subSel.value=typeVal==="debt"?"outstanding_owed":"all";
  await updateReportTargetOptions();
}

async function updateReportTargetOptions(){
  try{
    const txs=await allTransactions(),targets=new Set(),typeVal=$("report-type")?.value||"all";
    txs.forEach(x=>{
      if(typeVal==="all"||typeVal===x.type){
        if(x.person)targets.add(String(x.person).trim());
        if(Array.isArray(x.beneficiaries))x.beneficiaries.forEach(b=>{if(b?.name)targets.add(String(b.name).trim());});
      }
    });
    const sel=$("beneficiary-select");if(!sel)return;
    const prev=sel.value,sorted=[...targets].filter(Boolean).sort((a,b)=>a.localeCompare(b,"ar"));
    sel.innerHTML='<option value="all">الكل (بدون تقييد بطرف)</option>'+sorted.map(n=>`<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join("");
    if(sorted.includes(prev))sel.value=prev;
  }catch(e){console.warn(e);}
}

function getPeriodDays(fromDate,toDate){
  const startStr=fromDate||firstOfMonthISO(),endStr=toDate||todayISO();
  const[sy,sm,sd]=startStr.split("-").map(Number),[ey,em,ed]=endStr.split("-").map(Number);
  if(![sy,sm,sd,ey,em,ed].every(Number.isFinite))return 1;
  const diff=Math.round((Date.UTC(ey,em-1,ed)-Date.UTC(sy,sm-1,sd))/86400000)+1;
  if(!Number.isFinite(diff)||diff<1)return 1;
  return diff;
}

function getPeriodMonths(fromDate,toDate){
  const startStr=fromDate||firstOfMonthISO(),endStr=toDate||todayISO();
  const[sy,sm]=startStr.split("-").map(Number),[ey,em]=endStr.split("-").map(Number);
  if(![sy,sm,ey,em].every(Number.isFinite))return 1;
  return Math.max(1,(ey-sy)*12+(em-sm)+1);
}

function makeFadedHelper(){
  return (current,original)=>{
    if(original===null||original===undefined)return"";
    if(Math.abs(current-original)<0.001)return"";
    return ` <small style="color:var(--ink-muted);font-weight:400">(من أصل ${money(original)})</small>`;
  };
}

function computeExpenseStats(records){
  let fixedTotal=0,regularTotal=0,personalTotal=0;
  records.forEach(x=>{
    if(x.type!=="expense")return;
    const amt=safeNum(x.amount);
    const b=getExpenseCat(x);
    if(b==="fixed")fixedTotal+=amt;
    else if(b==="personal")personalTotal+=amt;
    else regularTotal+=amt;
  });
  return{fixedTotal,regularTotal,personalTotal,variableTotal:regularTotal+personalTotal,grandTotal:fixedTotal+regularTotal+personalTotal};
}

function renderExpenseInsightsPanel(filteredTxs,fromDate,toDate,originalStats){
  const panel=$("expense-insights-panel");
  const stats=computeExpenseStats(filteredTxs);
  const orig=originalStats||{};
  const faded=makeFadedHelper();
  const dates=filteredTxs.map(x=>x.date).filter(Boolean).sort();
  const effFrom=fromDate||dates[0]||firstOfMonthISO();
  const effTo=toDate||dates[dates.length-1]||todayISO();
  const days=getPeriodDays(effFrom,effTo);
  const userSetBoth=Boolean(fromDate&&toDate);
  const rangeNote=userSetBoth?`${days} يوم`:`${days} يوم (من واقع الحركات)`;
  panel.innerHTML=`
    <div style="font-weight:900;color:var(--sky-val);font-size:11.5px">📊 ملخص المصروفات والمعدل اليومي</div>
    <div class="row-between" style="border-bottom:1px dashed var(--border-subtle);padding-bottom:4px;margin-bottom:4px">
      <span>📤 <strong>إجمالي المصروفات</strong>:</span>
      <strong style="font-size:14px;color:var(--red-val)">${money(stats.grandTotal)}${faded(stats.grandTotal,orig.grandTotal)}</strong>
    </div>
    <div class="row-between"><span>📌 إجمالي الثابتة:</span><strong style="color:var(--amber-val)">${money(stats.fixedTotal)}${faded(stats.fixedTotal,orig.fixedTotal)}</strong></div>
    <div class="row-between"><span>📊 إجمالي العادية:</span><strong class="bad">${money(stats.regularTotal)}${faded(stats.regularTotal,orig.regularTotal)}</strong></div>
    <div class="row-between"><span>🛍️ إجمالي الشخصية والنثريات:</span><strong class="bad">${money(stats.personalTotal)}${faded(stats.personalTotal,orig.personalTotal)}</strong></div>
    <div style="border-top:1px dashed var(--border-subtle);padding-top:4px;margin-top:4px;font-weight:900;color:var(--sky-val);font-size:11px">🔥 المعدل اليومي للمصروفات (${rangeNote}):</div>
    <div class="row-between small" style="padding-right:8px"><span>📌 الثابتة:</span><strong style="color:var(--amber-val)">${money(stats.fixedTotal/days)} / يوم</strong></div>
    <div class="row-between small" style="padding-right:8px"><span>📊 العادية:</span><strong>${money(stats.regularTotal/days)} / يوم</strong></div>
    <div class="row-between small" style="padding-right:8px"><span>🛍️ الشخصية:</span><strong>${money(stats.personalTotal/days)} / يوم</strong></div>
    <div class="row-between small" style="padding-right:8px"><span>💸 المتغيرة (عادية + شخصية):</span><strong style="color:var(--sky-val)">${money(stats.variableTotal/days)} / يوم</strong></div>
    <div class="row-between" style="padding-right:8px;border-top:1px dashed var(--border-subtle);padding-top:4px"><span>📈 <strong>الإجمالي</strong>:</span><strong style="color:var(--sky-val)">${money(stats.grandTotal/days)} / يوم</strong></div>
  `;
  panel.classList.remove("hidden");
}

function computeIncomeStats(records){
  let total=0,recoveryTotal=0,reconciliationCount=0;
  const byCategory={};
  records.forEach(x=>{
    if(x.type!=="income")return;
    if(isReconciliationTx(x)){reconciliationCount++;return;}
    const amt=safeNum(x.amount);
    total+=amt;
    const cat=x.category||"أخرى";
    byCategory[cat]=(byCategory[cat]||0)+amt;
    if(cat==="دخل السلف والاسترداد الديون")recoveryTotal+=amt;
  });
  return{total,recoveryTotal,reconciliationCount,byCategory};
}

function renderIncomeSummaryPanel(records,fromDate,toDate,originalStats){
  const panel=$("income-summary-panel");
  const stats=computeIncomeStats(records);
  const orig=originalStats||{};
  const faded=makeFadedHelper();
  const dates=records.map(x=>x.date).filter(Boolean).sort();
  const effFrom=fromDate||dates[0]||firstOfMonthISO();
  const effTo=toDate||dates[dates.length-1]||todayISO();
  const days=getPeriodDays(effFrom,effTo);
  const months=getPeriodMonths(effFrom,effTo);
  const userSetBoth=Boolean(fromDate&&toDate);
  const rangeNote=userSetBoth?`${days} يوم / ${months} شهر`:`${days} يوم / ${months} شهر (من واقع الحركات)`;
  const catEntries=Object.entries(stats.byCategory).sort((a,b)=>b[1]-a[1]);
  const catRows=catEntries.map(([cat,amt])=>{
    const pct=stats.total>0?((amt/stats.total)*100).toFixed(1):"0.0";
    return `<div class="row-between small" style="padding-right:8px"><span>• ${escapeHTML(cat)}:</span><strong>${money(amt)} (${pct}%)</strong></div>`;
  }).join("");
  panel.innerHTML=`
    <div style="font-weight:900;color:var(--green-val);font-size:11.5px">📊 ملخص الدخل ومعدلاته</div>
    <div class="row-between" style="border-bottom:1px dashed var(--border-subtle);padding-bottom:4px;margin-bottom:4px">
      <span>📥 <strong>إجمالي الدخل الفعلي</strong>:</span>
      <strong style="font-size:14px;color:var(--green-val)">${money(stats.total)}${faded(stats.total,orig.total)}</strong>
    </div>
    <div style="font-weight:900;color:var(--ink-muted);font-size:11px">💼 التفصيل حسب المصدر:</div>
    ${catRows||'<div class="small" style="color:var(--ink-muted);text-align:center;padding:4px">لا يوجد دخل فعلي</div>'}
    ${stats.recoveryTotal>0?`<div class="row-between small" style="padding-right:8px;border-top:1px dashed var(--border-subtle);padding-top:4px;margin-top:4px"><span>🔄 منها تحصيل ديون:</span><strong style="color:var(--amber-val)">${money(stats.recoveryTotal)}</strong></div>`:""}
    ${stats.reconciliationCount>0?`<div class="small" style="color:var(--amber-val)">ℹ️ تم استبعاد ${stats.reconciliationCount} حركة تسوية رصيد من إجمالي الدخل الفعلي.</div>`:""}
    <div style="border-top:1px dashed var(--border-subtle);padding-top:4px;margin-top:4px;font-weight:900;color:var(--sky-val);font-size:11px">💵 معدلات الدخل (${rangeNote}):</div>
    <div class="row-between" style="padding-right:8px"><span>📅 المعدل اليومي:</span><strong style="color:var(--green-val)">${money(stats.total/days)} / يوم</strong></div>
    <div class="row-between" style="padding-right:8px"><span>📆 المعدل الشهري التقريبي:</span><strong style="color:var(--green-val)">${money(stats.total/months)} / شهر</strong></div>
  `;
  panel.classList.remove("hidden");
}

function computeDebtStats(records){
  const byPerson={};
  let totalOwed=0,totalDue=0,totalCash=0,nonCashTotal=0;
  records.forEach(x=>{
    if(x.type!=="debt")return;
    const n=normalizeDebtTx(x);
    if(!n)return;
    const name=x.person||"غير محدد";
    if(!byPerson[name])byPerson[name]={owed:0,due:0,cash:0,nonCash:0};
    const imp=debtImpact(x);
    byPerson[name].owed+=imp.owed;
    byPerson[name].due+=imp.due;
    byPerson[name].cash+=imp.cash;
    if(n.debtType==="non_cash"){byPerson[name].nonCash+=safeNum(n.amount);nonCashTotal+=safeNum(n.amount);}
    totalOwed+=imp.owed;
    totalDue+=imp.due;
    totalCash+=imp.cash;
  });
  return{byPerson,totalOwed,totalDue,net:totalOwed-totalDue,totalCash,nonCashTotal};
}

function outstandingEntries(records,mode){
  const stats=computeDebtStats(records.filter(x=>x.type==="debt"));
  return Object.entries(stats.byPerson).map(([name,p])=>({name,net:p.owed-p.due}))
    .filter(p=>mode==="outstanding_owed"?p.net>0.001:p.net<-0.001)
    .map(p=>({name:p.name,amount:Math.abs(p.net)}))
    .sort((a,b)=>b.amount-a.amount);
}
function renderDebtSummaryPanel(records,fromDate,toDate,beneficiaryVal,subtypeVal,originalStats){
  const panel=$("debt-summary-panel");
  const debtTxs=records.filter(x=>x.type==="debt");
  if(!debtTxs.length)return panel.classList.add("hidden");
  const stats=computeDebtStats(debtTxs);
  if(subtypeVal==="outstanding_owed"||subtypeVal==="outstanding_due"){
    const owedMode=subtypeVal==="outstanding_owed";
    const entries=outstandingEntries(records,subtypeVal);
    const total=entries.reduce((s,p)=>s+p.amount,0);
    panel.innerHTML=`
      <div style="font-weight:900;color:${owedMode?"var(--red-val)":"var(--green-val)"};font-size:12px">📌 ${owedMode?"ديون لسه عليك":"ديون لسه ليك"} — الباقي بس، واللي خلص مش ظاهر</div>
      <div class="row-between" style="margin-top:6px"><span>الإجمالي اللي لسه ${owedMode?"عليك":"ليك"}:</span><strong style="font-size:15px;color:${owedMode?"var(--red-val)":"var(--green-val)"}">${money(total)}</strong></div>
      <div class="small" style="color:var(--ink-muted)">${entries.length} ${entries.length===1?"شخص":"أشخاص"} لسه ${owedMode?"ليهم عندك":"ليك عندهم"}</div>`;
    panel.classList.remove("hidden");
    return;
  }
  const orig=originalStats||{};
  const faded=makeFadedHelper();
  const net=stats.net;
  const netLabel=Math.abs(net)<0.001?"متوازن (0.000 د.ك)":(net>0?`${money(net)} (دين عليك)`:`${money(-net)} (دين ليك)`);
  const netColor=Math.abs(net)<0.001?"var(--ink-muted)":(net>0?"var(--red-val)":"var(--green-val)");

  if(beneficiaryVal!=="all"){
    panel.innerHTML=`
      <div style="font-weight:900;color:var(--emerald-neon);font-size:12px">📌 صافي الحساب النهائي — ${escapeHTML(beneficiaryVal)}</div>
      <div class="row-between" style="border-bottom:1px dashed var(--border-subtle);padding-bottom:6px">
        <span>⚖️ <strong>صافي الحساب النهائي</strong>:</span>
        <strong style="font-size:14px;color:${netColor}">${netLabel}${faded(net,orig.net)}</strong>
      </div>
      <div class="row-between small"><span>📥 إجمالي الدين اللي عليك:</span><strong style="color:var(--red-val)">${money(stats.totalOwed)}</strong></div>
      <div class="row-between small"><span>📤 إجمالي الدين اللي ليك:</span><strong style="color:var(--green-val)">${money(stats.totalDue)}</strong></div>
      ${stats.nonCashTotal>0?`<div class="row-between small"><span>📌 منها التزامات (دين) من غير كاش:</span><strong style="color:var(--amber-val)">${money(stats.nonCashTotal)}</strong></div>`:""}
    `;
    panel.classList.remove("hidden");
    return;
  }

  const subtypeWarn=(subtypeVal&&subtypeVal!=="all")?`<div class="small" style="color:var(--amber-val);font-weight:700">⚠️ ده مجموع نوع واحد بس، مش موقفك النهائي. اختار «ديون لسه عليّ» للباقي الحقيقي.</div>`:"";
  const personEntries=Object.entries(stats.byPerson).map(([name,p])=>({name,owed:p.owed,due:p.due,net:p.owed-p.due})).sort((a,b)=>Math.abs(b.net)-Math.abs(a.net));
  const personRows=personEntries.map(p=>{
    const pNetLabel=Math.abs(p.net)<0.001?"متوازن":(p.net>0?`${money(p.net)} (دين عليك)`:`${money(-p.net)} (دين ليك)`);
    const pNetColor=Math.abs(p.net)<0.001?"var(--ink-muted)":(p.net>0?"var(--red-val)":"var(--green-val)");
    return `<tr><td><strong>${escapeHTML(p.name)}</strong></td><td class="amount">${money(p.owed)}</td><td class="amount">${money(p.due)}</td><td class="amount" style="color:${pNetColor};font-weight:900">${pNetLabel}</td></tr>`;
  }).join("");

  panel.innerHTML=`
    <div style="font-weight:900;color:var(--red-val);font-size:11.5px">📊 ملخص الديون والالتزامات (د.ك)</div>${subtypeWarn}
    <div class="table-wrap" style="margin-top:4px"><table style="min-width:100%"><thead><tr><th>الطرف / الشخص</th><th class="amount">دين عليك</th><th class="amount">دين ليك</th><th class="amount">الصافي</th></tr></thead><tbody>${personRows||'<tr><td colspan="4" style="text-align:center;color:var(--ink-muted);padding:8px">لا توجد ديون</td></tr>'}</tbody></table></div>
    <div style="border-top:2px solid var(--red-val);padding-top:6px;margin-top:6px;display:flex;flex-direction:column;gap:4px">
      <div class="row-between"><span>📥 إجمالي الدين اللي عليك:</span><strong style="color:var(--red-val)">${money(stats.totalOwed)}${faded(stats.totalOwed,orig.totalOwed)}</strong></div>
      <div class="row-between"><span>📤 إجمالي الدين اللي ليك:</span><strong style="color:var(--green-val)">${money(stats.totalDue)}${faded(stats.totalDue,orig.totalDue)}</strong></div>
      ${stats.nonCashTotal>0?`<div class="row-between small"><span>📌 منها التزامات (دين) من غير كاش:</span><strong style="color:var(--amber-val)">${money(stats.nonCashTotal)}</strong></div>`:""}
      <div class="row-between" style="border-top:1px dashed var(--border-subtle);padding-top:4px"><span>⚖️ <strong>صافي الحساب النهائي العام</strong>:</span><strong style="font-size:14px;color:${netColor}">${netLabel}${faded(net,orig.net)}</strong></div>
    </div>
  `;
  panel.classList.remove("hidden");
}

function computeTransferStats(records,beneficiaryVal){
  let totalKwd=0,totalEgp=0,count=0;
  const beneficiaries=new Set();
  records.forEach(x=>{
    if(x.type!=="transfer")return;
    count++;
    const br=getTransferBeneficiaryBreakdown(x,beneficiaryVal);
    if(beneficiaryVal&&beneficiaryVal!=="all"){
      totalKwd+=br.matchedKwd;
      totalEgp+=br.matchedEgp;
      beneficiaries.add(beneficiaryVal);
    }else{
      totalKwd+=br.totalKwd;
      totalEgp+=br.totalEgp;
      (x.beneficiaries||[]).forEach(b=>{if(b?.name)beneficiaries.add(String(b.name).trim());});
    }
  });
  return{totalKwd,totalEgp,count,beneficiaryCount:beneficiaries.size};
}

function renderTransferBeneficiariesPanel(txs,fromDate,toDate,targetBeneficiary="all",originalStats){
  const panel=$("transfer-beneficiaries-panel");
  const body=$("transfer-beneficiaries-body");
  const mainEl=$("transfer-main-summary");
  const orig=originalStats||{};
  const faded=makeFadedHelper();
  const transferTxs=txs.filter(x=>x.type==="transfer");
  if(!transferTxs.length)return panel.classList.add("hidden");
  const stats=computeTransferStats(transferTxs,targetBeneficiary);
  const days=getPeriodDays(fromDate,toDate);
  const scopeNote=(targetBeneficiary&&targetBeneficiary!=="all")?` — حصة ${escapeHTML(targetBeneficiary)} فقط`:"";
  mainEl.innerHTML=`
    <div style="font-weight:900;color:var(--emerald-neon);font-size:11.5px">📊 ملخص الحوالات${scopeNote}</div>
    <div class="row-between" style="border-bottom:1px dashed var(--border-subtle);padding-bottom:4px;margin-bottom:4px">
      <span>💸 <strong>إجمالي الحوالات (د.ك)</strong>:</span>
      <strong style="font-size:14px;color:var(--emerald-neon)">${money(stats.totalKwd)}${faded(stats.totalKwd,orig.totalKwd)}</strong>
    </div>
    <div class="row-between"><span>💰 الإجمالي بالجنيه:</span><strong>${moneyEGP(stats.totalEgp)}${faded(stats.totalEgp,orig.totalEgp)}</strong></div>
    <div class="row-between"><span>🔢 عدد الحوالات:</span><strong>${stats.count}</strong></div>
    <div class="row-between"><span>👥 عدد المستفيدين:</span><strong>${stats.beneficiaryCount}</strong></div>
    <div class="row-between"><span>💱 متوسط سعر الصرف:</span><strong style="color:var(--sky-val)">${ratePer1000EGP(stats.totalKwd,stats.totalEgp)}</strong></div>
  `;
  const map={};
  transferTxs.forEach(x=>{
    const br=getTransferBeneficiaryBreakdown(x,targetBeneficiary);
    const seen=new Set();
    br.matched.forEach(b=>{
      const name=b.name;
      if(!map[name])map[name]={count:0,egp:0,kwd:0};
      if(!seen.has(name)){map[name].count++;seen.add(name);}
      map[name].egp+=b.egp;
      map[name].kwd+=b.kwd;
    });
  });
  const keys=Object.keys(map);
  if(keys.length){
    body.innerHTML=keys.map(name=>`<tr><td><strong>${escapeHTML(name)}</strong></td><td class="amount">${map[name].count}</td><td class="amount">${moneyEGP(map[name].egp)}</td><td class="amount"><strong>${money(map[name].kwd)}</strong></td><td class="amount" style="color:var(--sky-val)">${moneyEGP(map[name].egp/days)} / يوم</td></tr>`).join("");
  }else{
    body.innerHTML='<tr><td colspan="5" style="text-align:center;color:var(--ink-muted);padding:8px">لا يوجد مستفيدون مسجلون</td></tr>';
  }
  panel.classList.remove("hidden");
}

function computeInternalStats(records,accFilter="all"){
  let total=0,count=0,outgoing=0,incoming=0;
  const routes={};
  records.forEach(x=>{
    if(x.type!=="internal_transfer")return;
    const amt=safeNum(x.totalKwd??x.amount);
    total+=amt;count++;
    if(accFilter&&accFilter!=="all"){
      if(x.account===accFilter)outgoing+=amt;
      if(x.toAccount===accFilter)incoming+=amt;
    }
    const route=`${getAccountById(x.account).name} ← ${getAccountById(x.toAccount).name}`;
    routes[route]=(routes[route]||0)+1;
  });
  let topRoute=null,topCount=0;
  for(const[r,c]of Object.entries(routes)){if(c>topCount){topCount=c;topRoute=r;}}
  return{total,count,outgoing,incoming,topRoute,topCount,routes};
}

function renderInternalSummaryPanel(records,originalStats,accFilter="all"){
  const panel=$("internal-summary-panel");
  const stats=computeInternalStats(records,accFilter);
  const orig=originalStats||{};
  const faded=makeFadedHelper();
  const accDetail=(accFilter&&accFilter!=="all")
    ?`<div class="row-between small"><span>📤 صادر من ${escapeHTML(getAccountById(accFilter).name)}:</span><strong class="bad">${money(stats.outgoing)}</strong></div><div class="row-between small"><span>📥 وارد إلى ${escapeHTML(getAccountById(accFilter).name)}:</span><strong class="good">${money(stats.incoming)}</strong></div>`
    :"";
  panel.innerHTML=`
    <div style="font-weight:900;color:var(--sky-val);font-size:11.5px">📊 ملخص التحويلات الداخلية</div>
    <div class="row-between" style="border-bottom:1px dashed var(--border-subtle);padding-bottom:4px;margin-bottom:4px"><span>🔄 <strong>إجمالي التحويلات</strong>:</span><strong style="font-size:14px;color:var(--sky-val)">${money(stats.total)}${faded(stats.total,orig.total)}</strong></div>
    <div class="row-between"><span>🔢 عدد التحويلات:</span><strong>${stats.count}</strong></div>
    ${accDetail}
    ${stats.topRoute?`<div class="row-between"><span>🏆 أكثر مسار:</span><strong style="color:var(--emerald-neon)">${escapeHTML(stats.topRoute)} (${stats.topCount})</strong></div>`:""}
  `;
  panel.classList.remove("hidden");
}

function computeAllStats(records,beneficiaryVal){
  let inc=0,fix=0,reg=0,pers=0,trKwd=0,trEgp=0,intTr=0;
  let debtOwed=0,debtDue=0,debtCashIn=0,debtCashOut=0,debtNonCash=0;
  records.forEach(x=>{
    const amt=effectiveAmount(x,beneficiaryVal);
    if(x.type==="income"){if(!isReconciliationTx(x))inc+=amt;}
    else if(x.type==="expense"){const b=getExpenseCat(x);if(b==="fixed")fix+=amt;else if(b==="personal")pers+=amt;else reg+=amt;}
    else if(x.type==="transfer"){
      trKwd+=amt;
      const br=getTransferBeneficiaryBreakdown(x,beneficiaryVal);
      trEgp+=(beneficiaryVal&&beneficiaryVal!=="all")?br.matchedEgp:br.totalEgp;
    }
    else if(x.type==="internal_transfer")intTr+=amt;
    else if(x.type==="debt"){
      const n=normalizeDebtTx(x);
      const imp=debtImpact(x);
      debtOwed+=imp.owed;debtDue+=imp.due;
      if(n?.debtType==="non_cash")debtNonCash+=amt;
      if(imp.cash>0)debtCashIn+=imp.cash;
      else if(imp.cash<0)debtCashOut+=-imp.cash;
    }
  });
  const variable=reg+pers,inflows=inc+debtCashIn,outflows=fix+variable+trKwd+debtCashOut,net=inflows-outflows;
  return{inc,fix,reg,pers,variable,trKwd,trEgp,intTr,debtOwed,debtDue,debtNet:debtOwed-debtDue,debtNonCash,debtCashIn,debtCashOut,inflows,outflows,net};
}

function renderAllSummaryDashboard(filteredTxs,accFilter="all",beneficiaryFilter="all",originalStats){
  const panel=$("all-summary-dashboard");
  const orig=originalStats||{};
  const faded=makeFadedHelper();
  const stats=computeAllStats(filteredTxs,beneficiaryFilter);
  const bal=computeFilteredAccountBalances(filteredTxs,accFilter,beneficiaryFilter);
  const typeTotals={income:0,expense:0,debt:0,transfer:0,internal_transfer:0};
  filteredTxs.forEach(x=>{if(x.type in typeTotals)typeTotals[x.type]+=effectiveAmount(x,beneficiaryFilter);});
  const expStats={fixed:0,regular:0,personal:0};
  filteredTxs.forEach(x=>{if(x.type!=="expense")return;const b=getExpenseCat(x);if(b==="fixed")expStats.fixed+=effectiveAmount(x,beneficiaryFilter);else if(b==="personal")expStats.personal+=effectiveAmount(x,beneficiaryFilter);else expStats.regular+=effectiveAmount(x,beneficiaryFilter);});
  const debtNet=stats.debtNet;
  const debtNetLabel=Math.abs(debtNet)<0.001?"متوازن":(debtNet>0?`${money(debtNet)} دين عليك`:`${money(-debtNet)} دين ليك`);
  const debtNetColor=Math.abs(debtNet)<0.001?"var(--ink-muted)":(debtNet>0?"var(--red-val)":"var(--green-val)");
  const filterNote=(beneficiaryFilter&&beneficiaryFilter!=="all")?` (وفق الطرف: ${escapeHTML(beneficiaryFilter)} — حصته فقط في الحوالات)`:"";
  panel.innerHTML=`
    <div style="font-weight:900;color:var(--emerald-neon);font-size:12px">🏦 كل المعاملات${filterNote}</div>
    <div class="row-between" style="border-bottom:1px dashed var(--border-subtle);padding-bottom:4px;margin-bottom:4px"><span>⚖️ <strong>صافي الحركة النقدية</strong>:</span><strong style="font-size:14px;color:${stats.net>=0?'var(--green-val)':'var(--red-val)'}">${stats.net>=0?'+':''}${money(stats.net)}${faded(stats.net,orig.net)}</strong></div>
    <div class="row-between"><span>📥 إجمالي السيولة الداخلة:</span><strong class="good">${money(stats.inflows)}</strong></div>
    <div class="row-between small" style="padding-right:10px"><span>• دخل فعلي: ${money(stats.inc)}</span><span>• استلام/تحصيل ديون: ${money(stats.debtCashIn)}</span></div>
    <div class="row-between"><span>📤 إجمالي السيولة الخارجة:</span><strong class="bad">${money(stats.outflows)}</strong></div>
    <div class="row-between small" style="padding-right:10px"><span>• ثابتة: ${money(stats.fix)} | عادية: ${money(stats.reg)} | شخصية: ${money(stats.pers)}</span></div>
    <div class="row-between small" style="padding-right:10px"><span>• حوالات: ${money(stats.trKwd)} (${moneyEGP(stats.trEgp)})</span><span>• سداد/منح ديون: ${money(stats.debtCashOut)}</span></div>
    <div class="row-between small" style="color:var(--ink-muted)"><span>🔄 تحويلات داخلية (محايدة):</span><strong>${money(stats.intTr)}</strong></div>
    <div style="border-top:1px dashed var(--border-subtle);padding-top:4px;margin-top:4px;font-weight:900;color:var(--red-val);font-size:11px">💳 وضع المديونيات:</div>
    <div class="row-between small" style="padding-right:8px"><span>📥 إجمالي الدين اللي عليك:</span><strong style="color:var(--red-val)">${money(stats.debtOwed)}</strong></div>
    <div class="row-between small" style="padding-right:8px"><span>📤 إجمالي الدين اللي ليك:</span><strong style="color:var(--green-val)">${money(stats.debtDue)}</strong></div>
    ${stats.debtNonCash>0?`<div class="row-between small" style="padding-right:8px"><span>📌 التزامات (دين) من غير كاش:</span><strong style="color:var(--amber-val)">${money(stats.debtNonCash)}</strong></div>`:""}
    <div class="row-between small" style="padding-right:8px"><span>⚖️ صافي المديونية:</span><strong style="color:${debtNetColor}">${debtNetLabel}</strong></div>
    <div style="border-top:1px dashed var(--border-subtle);padding-top:4px;margin-top:4px;font-weight:900;color:var(--sky-val);font-size:11px">📂 الإجمالي حسب نوع الحركة:</div>
    <div class="row-between small" style="padding-right:8px"><span>📥 دخل:</span><strong>${money(typeTotals.income)}</strong></div>
    <div class="row-between small" style="padding-right:8px"><span>📤 مصروف:</span><strong class="bad">${money(typeTotals.expense)}</strong></div>
    <div class="row-between small" style="padding-right:8px"><span>💳 دين (إجمالي الحركات):</span><strong>${money(typeTotals.debt)}</strong></div>
    <div class="row-between small" style="padding-right:8px"><span>💸 حوالة خارجية:</span><strong>${money(typeTotals.transfer)} (${moneyEGP(stats.trEgp)})</strong></div>
    <div class="row-between small" style="padding-right:8px"><span>🔄 تحويل داخلي:</span><strong>${money(typeTotals.internal_transfer)}</strong></div>
    <div style="background:rgba(16,185,129,.08);border:1px solid var(--border-neon);border-radius:10px;padding:8px;margin-top:6px;display:flex;flex-direction:column;gap:4px">
      <div style="font-weight:900;color:var(--emerald-neon);font-size:11.5px">💰 صافي الأرصدة وفق الفلتر${filterNote}:</div>
      <div class="row-between"><span>💵 الكاش:</span><strong>${money(bal.cash)}</strong></div>
      <div class="row-between"><span>🏦 البنك:</span><strong>${money(bal.bank)}</strong></div>
      <div class="row-between" style="border-top:1px dashed var(--border-neon);padding-top:4px"><span>💎 الإجمالي:</span><strong class="good">${money(bal.total)}</strong></div>
    </div>
  `;
  panel.classList.remove("hidden");
}

function computeFilteredAccountBalances(filteredTxs,accFilter="all",beneficiaryFilter="all"){
  let cash=0,bank=0;
  filteredTxs.forEach(x=>{
    if(beneficiaryFilter&&beneficiaryFilter!=="all"&&!txMatchesBeneficiary(x,beneficiaryFilter))return;
    const acc=x.account||"cash_default",toAcc=x.toAccount||"cash_default";
    if(acc==="outside"&&x.type!=="internal_transfer")return;
    if(x.type==="income"){const amt=safeNum(x.amount);if(acc==="bank_default")bank+=amt;else if(acc==="cash_default")cash+=amt;}
    else if(x.type==="expense"||x.type==="transfer"){const amt=effectiveAmount(x,beneficiaryFilter);if(acc==="bank_default")bank-=amt;else if(acc==="cash_default")cash-=amt;}
    else if(x.type==="debt"){const imp=debtImpact(x);if(acc==="bank_default")bank+=imp.cash;else if(acc==="cash_default")cash+=imp.cash;}
    else if(x.type==="internal_transfer"){
      const amt=safeNum(x.totalKwd??x.amount);
      if(accFilter==="all"||accFilter===acc){if(acc==="bank_default")bank-=amt;else if(acc==="cash_default")cash-=amt;}
      if(accFilter==="all"||accFilter===toAcc){if(toAcc==="bank_default")bank+=amt;else if(toAcc==="cash_default")cash+=amt;}
    }
  });
  return{cash,bank,total:cash+bank};
}

