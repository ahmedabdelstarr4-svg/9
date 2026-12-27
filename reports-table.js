function getFilterState(){return{reportType:$("report-type").value,reportSubtype:$("report-subtype").value,beneficiary:$("beneficiary-select")?.value||"all",accountFilter:$("report-account-filter")?.value||"all",dateFrom:{d:$("date-from-day")?.value,m:$("date-from-month")?.value,y:$("date-from-year")?.value},dateTo:{d:$("date-to-day")?.value,m:$("date-to-month")?.value,y:$("date-to-year")?.value},searchQuery:$("report-search")?.value||"",sortOrder:$("report-sort-order")?.value||"desc",customTitle:$("report-custom-title")?.value||"",notes:$("report-notes")?.value||""};}

function matchesUnifiedFilter(x,{typeVal,subtypeVal,beneficiaryVal,accFilter,dateFrom,dateTo}){
  if(!x)return false;
  if(typeVal!=="all"&&x.type!==typeVal)return false;
  if(typeVal==="expense"&&subtypeVal!=="all"){
    const b=getExpenseCat(x);
    if(subtypeVal==="fixed"&&b!=="fixed")return false;
    if(subtypeVal==="regular"&&b!=="regular")return false;
    if(subtypeVal==="personal"&&b!=="personal")return false;
    if(subtypeVal==="variable"&&b==="fixed")return false;
  }
  if(typeVal==="income"&&subtypeVal!=="all"&&x.category!==subtypeVal)return false;
  const outstanding=typeVal==="debt"&&(subtypeVal==="outstanding_owed"||subtypeVal==="outstanding_due");
  if(typeVal==="debt"&&subtypeVal!=="all"&&!outstanding){const n=normalizeDebtTx(x);if(!n||n.debtType!==subtypeVal)return false;}
  if(outstanding)return beneficiaryVal==="all"||txMatchesBeneficiary(x,beneficiaryVal);
  if(accFilter!=="all"&&(x.account||"cash_default")!==accFilter&&x.toAccount!==accFilter)return false;
  if(beneficiaryVal!=="all"&&!txMatchesBeneficiary(x,beneficiaryVal))return false;
  if(dateFrom&&x.date<dateFrom)return false;
  if(dateTo&&x.date>dateTo)return false;
  return true;
}

function applySearchFilter(records,query,beneficiaryVal){
  const q=(query||"").toLowerCase().trim();
  if(!q)return[...records];
  return records.filter(item=>{
    const benefs=getFilteredBeneficiaries(item,beneficiaryVal);
    const debtNorm=item.type==="debt"?normalizeDebtTx(item):null;
    const debtLabels=debtNorm?[debtNorm.debtType,debtNorm.debtDirection,debtTypeLabel(debtNorm.debtType),debtNorm.debtType==="non_cash"?"غير نقدي":""]:[];
    return[item.date,fmtDate(item.date),item.category,item.person,item.notes,item.type,item.account,item.toAccount,item.debtType,...debtLabels,effectiveAmount(item,beneficiaryVal),...benefs.flatMap(b=>[b.name,b.egp])].join(" ").toLowerCase().includes(q);
  });
}

function renderAllPanels(records,originalRecords,fromDate,toDate,beneficiaryVal,accFilter){
  const typeVal=$("report-type").value,subtypeVal=$("report-subtype").value;
  ["expense-insights-panel","income-summary-panel","debt-summary-panel","transfer-beneficiaries-panel","internal-summary-panel","all-summary-dashboard"].forEach(id=>$(id)?.classList.add("hidden"));
  if(typeVal==="expense")renderExpenseInsightsPanel(records,fromDate,toDate,originalRecords?computeExpenseStats(originalRecords):null);
  else if(typeVal==="income")renderIncomeSummaryPanel(records,fromDate,toDate,originalRecords?computeIncomeStats(originalRecords):null);
  else if(typeVal==="debt")renderDebtSummaryPanel(records,fromDate,toDate,beneficiaryVal,subtypeVal,originalRecords?computeDebtStats(originalRecords):null);
  else if(typeVal==="transfer")renderTransferBeneficiariesPanel(records,fromDate,toDate,beneficiaryVal,originalRecords?computeTransferStats(originalRecords,beneficiaryVal):null);
  else if(typeVal==="internal_transfer")renderInternalSummaryPanel(records,originalRecords?computeInternalStats(originalRecords,accFilter):null,accFilter);
  else if(typeVal==="all")renderAllSummaryDashboard(records,accFilter,beneficiaryVal,originalRecords?computeAllStats(originalRecords,beneficiaryVal):null);
}

function reapplyView(){
  const searchQ=($("report-search")?.value||"").trim().toLowerCase();
  const beneficiaryVal=$("beneficiary-select")?.value||"all";
  const accFilter=$("report-account-filter")?.value||"all";
  const dateFrom=readDateParts("date-from"),dateTo=readDateParts("date-to");
  visibleReportRecords=searchQ?applySearchFilter(cachedReportRecords,searchQ,beneficiaryVal):[...cachedReportRecords];
  const origForFaded=visibleReportRecords.length===cachedReportRecords.length?null:cachedReportRecords;
  renderAllPanels(visibleReportRecords,origForFaded,dateFrom,dateTo,beneficiaryVal,accFilter);
  renderReportTableRows(visibleReportRecords);
  $("display-count").textContent=`${visibleReportRecords.length} حركة`;
  updateReportSummaries(visibleReportRecords,origForFaded);
}

async function generateReport(isRestoring=false){
  const dateFrom=readDateParts("date-from"),dateTo=readDateParts("date-to");
  const rawFrom=$("date-from-year")?.value,rawTo=$("date-to-year")?.value;
  if(rawFrom&&!dateFrom)return showToast("تاريخ البداية غير صالح ⚠️");
  if(rawTo&&!dateTo)return showToast("تاريخ النهاية غير صالح ⚠️");
  if(dateFrom&&dateTo&&dateFrom>dateTo)return showToast("تاريخ البداية لا يمكن أن يكون بعد النهاية ⚠️");
  const allTxs=await allTransactions();
  const typeVal=$("report-type").value,subtypeVal=$("report-subtype").value;
  const beneficiaryVal=$("beneficiary-select")?.value||"all",accFilter=$("report-account-filter")?.value||"all";
  if(!isRestoring){if($("report-search"))$("report-search").value="";if($("report-sort-order"))$("report-sort-order").value="desc";}
  localStorage.setItem(REPORT_STATE_KEY,JSON.stringify(getFilterState()));
  $("filter-section").classList.add("hidden");$("report-section").classList.remove("hidden");reportGenerated=true;
  const isOutstanding=typeVal==="debt"&&(subtypeVal==="outstanding_owed"||subtypeVal==="outstanding_due");
  const daysText=isOutstanding?"كل الحركات حتى اليوم":(dateFrom&&dateTo)?`${getPeriodDays(dateFrom,dateTo)} يوم فعلي`:`${getPeriodDays(dateFrom,dateTo)} يوم (افتراضي)`;
  $("display-date-range").innerHTML=`${dateFrom?fmtDate(dateFrom):"البداية"} إلى ${dateTo?fmtDate(dateTo):"النهاية"} <br><small style="color:var(--emerald-neon)">⏱️ ${daysText}</small>`;
  const accLabel=accFilter==="all"?"كل الحسابات":getAccountById(accFilter).name;
  const subLabel=subtypeVal==="all"?"كل الأنواع":($("report-subtype")?.selectedOptions?.[0]?.textContent||subtypeVal);
  const benLabel=beneficiaryVal==="all"?"الكل":beneficiaryVal;
  $("display-target").textContent=`${subLabel} • ${accLabel} • ${benLabel}`;
  const titles={expense:"تقرير المصروفات ومعدل الحرق",income:"تقرير الدخل والإيرادات",internal_transfer:"كشف التحويلات الداخلية",transfer:"كشف الحوالات الخارجية",debt:subtypeVal==="outstanding_owed"?"ديون لسه عليّ":subtypeVal==="outstanding_due"?"ديون لسه ليّ":beneficiaryVal==="all"?"ملخص الديون والالتزامات":`كشف حساب: ${beneficiaryVal}`,all:beneficiaryVal==="all"?"كل المعاملات والقفلة الحسابية":`كشف شامل: ${beneficiaryVal}`};
  const reportName=$("report-custom-title")?.value.trim()||titles[typeVal]||"كشف حساب مالي";
  const issueDate=fmtDate(todayISO());
  $("report-title").textContent=reportName;
  if($("display-report-name"))$("display-report-name").textContent=reportName;
  if($("display-report-date"))$("display-report-date").textContent=issueDate;
  const rnd=new Uint32Array(1);window.crypto.getRandomValues(rnd);
  $("report-number").textContent=`رقم المرجع: FIN-${new Date().getFullYear()}-${(rnd[0]%9000)+1000} | تاريخ الإصدار: ${issueDate}`;
  const filtered=allTxs.filter(x=>matchesUnifiedFilter(x,{typeVal,subtypeVal,beneficiaryVal,accFilter,dateFrom,dateTo}));
  cachedReportRecords=[...filtered];
  const notes=($("report-notes")?.value||"").trim();
  $("report-notes-display").classList.toggle("hidden",!notes);
  if(notes)$("report-notes-text").textContent=notes;
  reapplyView();
  window.scrollTo({top:0,behavior:"smooth"});
}

const rowActionsHTML=id=>`<div class="action-group"><button type="button" class="btn btn-soft action-btn-mini" onclick="openEditModal(this.dataset.id)" data-id="${escapeHTML(id)}" title="تعديل">✏️</button><button type="button" class="btn btn-muted action-btn-mini" onclick="openDeleteModal(this.dataset.id)" data-id="${escapeHTML(id)}" title="حذف">🗑️</button></div>`;

let rowLimit=100;function showMoreRows(){rowLimit+=100;renderReportTableRows(visibleReportRecords);}
function renderReportTableRows(records){
  const body=$("report-table-body"),head=$("report-table-head"),typeVal=$("report-type").value;
  const beneficiaryVal=$("beneficiary-select")?.value||"all",accFilter=$("report-account-filter")?.value||"all";
  const heads={
    expense:'<tr><th>التاريخ</th><th>التصنيف</th><th>نوع المصروف</th><th>الحساب</th><th class="amount">المبلغ</th><th class="amount">الرصيد بعدها</th><th class="no-print">إجراءات</th></tr>',
    internal_transfer:'<tr><th>التاريخ</th><th>من حساب</th><th>إلى حساب</th><th class="amount">المبلغ</th><th class="amount">الرصيد بعدها</th><th class="no-print">إجراءات</th></tr>',
    income:'<tr><th>التاريخ</th><th>مصدر الدخل / التصنيف</th><th>الحساب</th><th class="amount">المبلغ</th><th class="amount">الرصيد بعدها</th><th class="no-print">إجراءات</th></tr>',
    transfer:'<tr><th>التاريخ</th><th>البيان</th><th>المستفيد</th><th class="amount">بالجنيه</th><th class="amount">حصته بالد.ك</th><th class="amount">سعر / 1,000 ج.م</th><th class="amount">الرصيد بعدها</th><th class="no-print">إجراءات</th></tr>',
    debt:'<tr><th>التاريخ</th><th>الطرف</th><th>نوع الحركة</th><th>اتجاه الدين</th><th>الحساب</th><th class="amount">المبلغ (د.ك)</th><th class="amount">الرصيد بعدها</th><th class="no-print">إجراءات</th></tr>',
    all:'<tr><th>التاريخ</th><th>البيان</th><th>الطرف</th><th class="amount">المبلغ</th><th class="amount">الرصيد بعدها</th><th class="no-print">إجراءات</th></tr>'
  };
  const subtypeVal=$("report-subtype")?.value||"all";
  if(typeVal==="debt"&&(subtypeVal==="outstanding_owed"||subtypeVal==="outstanding_due")){
    const owedMode=subtypeVal==="outstanding_owed";
    const q=($("report-search")?.value||"").trim().toLowerCase();
    const entries=outstandingEntries(records,subtypeVal).filter(p=>!q||p.name.toLowerCase().includes(q));
    head.innerHTML=`<tr><th>الشخص</th><th class="amount">اللي لسه ${owedMode?"عليك":"ليك"} (د.ك)</th><th class="no-print">إجراء</th></tr>`;
    body.innerHTML=entries.length?entries.map(p=>`<tr><td><strong style="cursor:pointer;text-decoration:underline" title="شوف حركاته" onclick="showPersonMovements('${escapeHTML(p.name)}')">${escapeHTML(p.name)}</strong></td><td class="amount" style="font-weight:900;color:${owedMode?"var(--red-val)":"var(--green-val)"}">${money(p.amount)}</td><td class="no-print"><div class="action-group"><button type="button" class="btn btn-soft action-btn-mini" data-person="${escapeHTML(p.name)}" data-amount="${p.amount}" data-kind="${owedMode?"repay":"collect"}" onclick="openDebtAction(this)">${owedMode?"سددت":"حصّلت"}</button><button type="button" class="btn btn-muted action-btn-mini" data-person="${escapeHTML(p.name)}" data-amount="${p.amount}" data-kind="agreement" data-dir="${owedMode?"debtor":"creditor"}" onclick="openDebtAction(this)">🤝 تسوية</button></div></td></tr>`).join("")
      :`<tr><td colspan="3" style="text-align:center;padding:15px">مفيش ديون لسه ${owedMode?"عليك":"ليك"} 🎉</td></tr>`;
    return;
  }
  head.innerHTML=heads[typeVal]||heads.all;
  if(!records.length)return void(body.innerHTML='<tr><td colspan="7" style="text-align:center;padding:15px">لا توجد حركات مطابقة.</td></tr>');
  const sorted=sortByDate(records,$("report-sort-order")?.value||"desc");
  let html="";
  const isComprehensive=typeVal==="all"&&beneficiaryVal!=="all";
  const groupOf=x=>x.type==="transfer"?"transfer":x.type==="debt"?"debt":"other";
  let lastGroup=null;
  const orderedAll=isComprehensive?[...sorted.filter(x=>groupOf(x)==="transfer"),...sorted.filter(x=>groupOf(x)==="debt"),...sorted.filter(x=>groupOf(x)==="other")]:sorted;
  const ordered=orderedAll.slice(0,rowLimit);
  const signedAmt=x=>{const a=effectiveAmount(x,beneficiaryVal);if(x.type==="expense"||x.type==="transfer")return -a;if(x.type==="debt"){const i=debtImpact(x);return i.owed-i.due}return a};
  const cumMap=new Map();let cum=0;[...orderedAll].sort((a,b)=>String(a.date).localeCompare(String(b.date))).forEach(x=>{cum+=signedAmt(x);cumMap.set(x.id,cum)});
  ordered.forEach(x=>{
    if(isComprehensive&&groupOf(x)!==lastGroup){
      lastGroup=groupOf(x);
      const gTitle=lastGroup==="transfer"?"✈️ الحوالات":lastGroup==="debt"?"🤝 الديون":"حركات أخرى";
      html+=`<tr style="background:rgba(16,185,129,.12)"><td colspan="5" style="font-weight:900;color:var(--emerald-neon)">${gTitle}</td></tr>`;
    }
    const amt=effectiveAmount(x,beneficiaryVal),acc=getAccountById(x.account||"cash_default").name,act=rowActionsHTML(x.id);
    const reconBadge=isReconciliationTx(x)?' <small style="color:var(--amber-val);font-weight:700">(تسوية)</small>':"";
    if(typeVal==="expense"){
      const bCat=getExpenseCat(x);
      const bLabel=bCat==="fixed"?'<span style="color:var(--amber-val);font-weight:bold">📌 ثابتة</span>':bCat==="personal"?'<span style="color:var(--sky-val);font-weight:bold">🛍️ شخصية</span>':'<span style="color:var(--ink-muted)">📊 عادية</span>';
      html+=`<tr><td>${fmtDate(x.date)}</td><td><strong>${escapeHTML(x.category)}</strong><br><small>${escapeHTML(x.notes||"")}</small></td><td>${bLabel}</td><td><small>${escapeHTML(acc)}</small></td><td class="amount">${money(amt)}</td><td class="amount" style="font-weight:700">${money(cumMap.get(x.id)||0)}</td><td class="no-print">${act}</td></tr>`;
    }else if(typeVal==="internal_transfer"){
      const dirBadge=accFilter==="all"?"":(x.account===accFilter?' <small class="bad">(صادر)</small>':' <small class="good">(وارد)</small>');
      html+=`<tr><td>${fmtDate(x.date)}</td><td><strong>${escapeHTML(acc)}</strong>${x.account===accFilter?dirBadge:""}</td><td><strong>${escapeHTML(getAccountById(x.toAccount).name)}</strong>${x.toAccount===accFilter?dirBadge:""}</td><td class="amount">${money(amt)}</td><td class="amount" style="font-weight:700">${money(cumMap.get(x.id)||0)}</td><td class="no-print">${act}</td></tr>`;
    }else if(typeVal==="income"){
      const badge=x.category==="دخل السلف والاسترداد الديون"?'<span style="color:var(--amber-val)">🔄 استرداد</span>':(isReconciliationTx(x)?'<span style="color:var(--amber-val)">⚖️ تسوية</span>':"<span>📥 إيراد</span>");
      html+=`<tr><td>${fmtDate(x.date)}</td><td><strong>${escapeHTML(x.category)}</strong>${reconBadge}<br><small>${escapeHTML(x.notes||"")}</small></td><td>${badge} (${escapeHTML(acc)})</td><td class="amount good">${money(amt)}</td><td class="amount" style="font-weight:700">${money(cumMap.get(x.id)||0)}</td><td class="no-print">${act}</td></tr>`;
    }else if(typeVal==="debt"){
      const n=normalizeDebtTx(x);if(!n)return;
      const typeLabel=debtTypeLabel(n.debtType)+(n.debtType==="non_cash"?' <small style="color:var(--amber-val)">(من غير كاش)</small>':"");
      const dirLabel=n.debtDirection==="debtor"?'<span style="color:var(--red-val);font-weight:700">دين عليّ</span>':'<span style="color:var(--green-val);font-weight:700">دين ليّ</span>';
      html+=`<tr><td>${fmtDate(x.date)}</td><td><strong>${escapeHTML(n.person||"غير محدد")}</strong><br><small>${escapeHTML(x.notes||"")}</small></td><td>${typeLabel}</td><td>${dirLabel}</td><td><small>${escapeHTML(acc)}</small></td><td class="amount">${money(amt)}</td><td class="amount" style="font-weight:700">${money(cumMap.get(x.id)||0)}</td><td class="no-print">${act}</td></tr>`;
    }else if(typeVal==="transfer"){
      const br=getTransferBeneficiaryBreakdown(x,beneficiaryVal);
      if(!br.matched.length){
        html+=`<tr><td>${fmtDate(x.date)}</td><td>${escapeHTML(x.notes||"حوالة")}</td><td>${x.person?escapeHTML(x.person):"—"}</td><td class="amount">—</td><td class="amount good">${moneyKwd(amt)}</td><td class="amount">—</td><td class="amount" style="font-weight:700">${money(cumMap.get(x.id)||0)}</td><td class="no-print">${act}</td></tr>`;
      }else{
        br.matched.forEach((b,idx)=>{
          const first=idx===0,rateTxt=b.egp>0?money((b.kwd/b.egp)*1000):"—";
          const multiBadge=(beneficiaryVal==="all"&&br.matched.length>1)?`<br><small style="color:var(--amber-val);font-weight:700">🔗 ${br.matched.length} مستفيدين</small>`:"";
          html+=`<tr><td>${first?`${fmtDate(x.date)}${multiBadge}`:""}</td><td>${first?escapeHTML(x.notes||"حوالة"):""}</td><td><strong>${escapeHTML(b.name)}</strong></td><td class="amount">${moneyEGP(b.egp)}</td><td class="amount good">${moneyKwd(b.kwd)}</td><td class="amount" style="color:var(--sky-val)">${rateTxt}</td><td class="amount" style="font-weight:700">${first?money(cumMap.get(x.id)||0):""}</td><td class="no-print">${first?act:""}</td></tr>`;
        });
      }
    }else{
      const labels={expense:"مصروف",income:"دخل",debt:"دين",transfer:"حوالة خارجية",internal_transfer:"تحويل داخلي"};
      let party=x.person||"—",amountCell=money(amt);
      if(x.type==="transfer"){
        const br=getTransferBeneficiaryBreakdown(x,beneficiaryVal);
        if(beneficiaryVal!=="all"&&br.matched.length){
          const b=br.matched[0];
          party=`${b.name} (حوالة)`;
          amountCell=`<strong>${money(b.kwd)}</strong><br><small style="color:var(--sky-val)">${moneyEGP(b.egp)}</small>`;
        }else{
          party=getFilteredBeneficiaries(x,"all").map(b=>b.name).join(" • ")||x.person||"—";
        }
      }
      let label=labels[x.type]||x.type;
      if(x.type==="debt"){const n=normalizeDebtTx(x);if(n)label=debtTypeLabel(n.debtType)+(n.debtType==="non_cash"?" (غير نقدي)":"");}
      html+=`<tr><td>${fmtDate(x.date)}</td><td><strong>${escapeHTML(x.category||label)}</strong>${reconBadge}<br><small>${escapeHTML(x.notes||"")}</small></td><td>${escapeHTML(party)}</td><td class="amount">${amountCell}</td><td class="amount" style="font-weight:700">${money(cumMap.get(x.id)||0)}</td><td class="no-print">${act}</td></tr>`;
    }
  });
  if(typeVal==="transfer"){
    const stats=computeTransferStats(records,beneficiaryVal);
    html+=`<tr style="background:rgba(16,185,129,.08);font-weight:900;border-top:2px solid var(--emerald-neon)"><td>الإجمالي الكلي</td><td colspan="2"></td><td class="amount">${moneyEGP(stats.totalEgp)}</td><td class="amount" style="color:var(--emerald-neon)">${moneyKwd(stats.totalKwd)}</td><td class="amount" style="color:var(--sky-val)">${ratePer1000EGP(stats.totalKwd,stats.totalEgp)}</td><td class="no-print"></td></tr>`;
  }else if(typeVal==="debt"){
    const netSum=records.reduce((s,x)=>{const imp=debtImpact(x);return s+imp.owed-imp.due;},0);
    const netText=Math.abs(netSum)<0.001?"متوازن":(netSum>0?`${money(netSum)} دين عليك`:`${money(-netSum)} دين ليك`);
    const netColor=Math.abs(netSum)<0.001?"var(--ink-muted)":(netSum>0?"var(--red-val)":"var(--green-val)");
    html+=`<tr style="background:rgba(251,113,133,.08);font-weight:900;border-top:2px solid var(--red-val)"><td>صافي الحساب النهائي</td><td colspan="4"></td><td class="amount" style="color:${netColor}">${netText}</td><td class="no-print"></td></tr>`;
  }else if(isComprehensive){
    const trs=records.filter(r=>r.type==="transfer"),dbs=records.filter(r=>r.type==="debt");
    const trKwd=trs.reduce((s,x)=>s+effectiveAmount(x,beneficiaryVal),0);
    const trEgp=trs.reduce((s,x)=>s+getTransferBeneficiaryBreakdown(x,beneficiaryVal).matchedEgp,0);
    let owed=0,due=0;dbs.forEach(x=>{const imp=debtImpact(x);owed+=imp.owed;due+=imp.due;});
    const net=owed-due;
    const netText=Math.abs(net)<0.001?"متوازن":(net>0?`${money(net)} دين عليك`:`${money(-net)} دين ليك`);
    html+=`<tr style="background:rgba(56,189,248,.08);font-weight:900"><td>إجمالي الحوالات</td><td colspan="2"></td><td class="amount" style="color:var(--sky-val)">${money(trKwd)}<br><small>${moneyEGP(trEgp)}</small></td><td class="no-print"></td></tr>`;
    html+=`<tr style="background:rgba(251,113,133,.08);font-weight:900;border-top:2px solid var(--red-val)"><td>صافي الديون الباقي</td><td colspan="2"></td><td class="amount">${netText}</td><td class="no-print"></td></tr>`;
  }else{
    const validRecords=records.filter(r=>r.type!=="internal_transfer");
    const internalSum=records.filter(r=>r.type==="internal_transfer").reduce((s,x)=>s+effectiveAmount(x,beneficiaryVal),0);
    const sum=validRecords.reduce((s,x)=>s+effectiveAmount(x,beneficiaryVal),0);
    html+=`<tr style="background:rgba(16,185,129,.08);font-weight:900;border-top:2px solid var(--emerald-neon)"><td>الإجمالي الكلي</td><td colspan="${typeVal==="expense"||typeVal==="all"?3:2}"></td><td class="amount" style="color:var(--emerald-neon)">${money(sum)}</td><td class="no-print"></td></tr>`;
    if(internalSum>0)html+=`<tr style="background:rgba(56,189,248,.05)"><td colspan="100%" class="small" style="color:var(--sky-val);text-align:center">🔄 تحويلات داخلية (محايدة — لا تدخل الإجمالي): ${money(internalSum)}</td></tr>`;
  }
  if(orderedAll.length>ordered.length)html+=`<tr><td colspan="7" style="text-align:center;padding:10px"><button type="button" class="btn btn-soft" onclick="showMoreRows()">عرض المزيد (${ordered.length} من ${orderedAll.length})</button><br><small>الإجماليات محسوبة على كل الحركات</small></td></tr>`;
  body.innerHTML=html;
}

function updateReportSummaries(txs,originalTxs=null){
  const sumEl=$("report-summary"),typeVal=$("report-type").value,beneficiaryVal=$("beneficiary-select")?.value||"all";
  let totals=0,lbl="",cls="";
  if(typeVal==="debt"){
    let owed=0,due=0;
    txs.forEach(x=>{const imp=debtImpact(x);owed+=imp.owed;due+=imp.due;});
    const net=owed-due;totals=Math.abs(net);
    const sub=$("report-subtype")?.value||"all";
    if(sub==="outstanding_owed"||sub==="outstanding_due"){const e=outstandingEntries(txs,sub);totals=e.reduce((s,p)=>s+p.amount,0);lbl=sub==="outstanding_owed"?"إجمالي اللي لسه عليك:":"إجمالي اللي لسه ليك:";cls=sub==="outstanding_owed"?"bad":"good";}
    else lbl=net>0.001?"صافي الحساب النهائي (دين عليك):":(net<-0.001?"صافي الحساب النهائي (دين ليك):":"صافي الحساب النهائي (متوازن):");
    cls=net>0.001?"bad":(net<-0.001?"good":"");
  }else if(typeVal==="all"&&beneficiaryVal!=="all"){
    const trs=txs.filter(x=>x.type==="transfer"),dbs=txs.filter(x=>x.type==="debt");
    const trKwd=trs.reduce((s,x)=>s+effectiveAmount(x,beneficiaryVal),0);
    const trEgp=trs.reduce((s,x)=>s+getTransferBeneficiaryBreakdown(x,beneficiaryVal).matchedEgp,0);
    let owed=0,due=0;dbs.forEach(x=>{const imp=debtImpact(x);owed+=imp.owed;due+=imp.due;});
    const net=owed-due;totals=Math.abs(net);
    const netText=Math.abs(net)<0.001?"متوازن":(net>0?`${money(net)} دين عليك`:`${money(-net)} دين ليك`);
    sumEl.innerHTML=`<div class="row-between"><span>✈️ إجمالي الحوالات (${trs.length}):</span><strong style="color:var(--sky-val)">${money(trKwd)} <small>(${moneyEGP(trEgp)})</small></strong></div><div class="row-between"><span>🤝 صافي الديون الباقي (${dbs.length}):</span><strong class="${net>0.001?"bad":net<-0.001?"good":""}" style="font-size:13px">${netText}</strong></div>`;
    $("tafqit-box").textContent="تفقيط صافي الديون: "+numberToArabicWords(totals);
    return;
  }else{
    totals=txs.filter(x=>x.type!=="internal_transfer").reduce((s,x)=>s+effectiveAmount(x,beneficiaryVal),0);
    cls=typeVal==="expense"?"bad":(typeVal==="income"?"good":"");
    lbl=typeVal==="expense"?"إجمالي المصروفات:":(typeVal==="income"?"إجمالي الدخل:":(typeVal==="all"?"إجمالي قيم الجدول (بدون داخلي):":"الإجمالي العام:"));
  }
  const origTotal=(()=>{
    if(!originalTxs)return totals;
    if(typeVal==="debt"){let o=0,d=0;originalTxs.forEach(x=>{const imp=debtImpact(x);o+=imp.owed;d+=imp.due;});return Math.abs(o-d);}
    return originalTxs.filter(x=>x.type!=="internal_transfer").reduce((s,x)=>s+effectiveAmount(x,beneficiaryVal),0);
  })();
  const faded=Math.abs(totals-origTotal)>0.001?` <small style="color:var(--ink-muted);font-weight:400">(من أصل ${money(origTotal)})</small>`:"";
  const trEgpNote=(typeVal==="transfer"||(typeVal==="all"&&beneficiaryVal!=="all"))
    ?`<div class="row-between small"><span>الإجمالي بالجنيه المصري:</span><strong style="color:var(--sky-val)">${moneyEGP(txs.filter(x=>x.type==="transfer").reduce((s,x)=>{const br=getTransferBeneficiaryBreakdown(x,beneficiaryVal);return s+(beneficiaryVal!=="all"?br.matchedEgp:br.totalEgp);},0))}</strong></div>`
    :"";
  sumEl.innerHTML=`<div class="row-between"><span>${lbl}</span><strong class="${cls}" style="font-size:13px">${money(totals)}${faded}</strong></div>${trEgpNote}`;
  $("tafqit-box").textContent="التفقيط المالي: "+numberToArabicWords(totals);
}

let searchTimer=null;function filterReportTable(){rowLimit=100;clearTimeout(searchTimer);searchTimer=setTimeout(reapplyView,200);}
function backToFilters(){localStorage.removeItem(REPORT_STATE_KEY);$("report-section").classList.add("hidden");$("filter-section").classList.remove("hidden");reportGenerated=false;}
async function showReportView(){$("filter-section").classList.toggle("hidden",reportGenerated);$("report-section").classList.toggle("hidden",!reportGenerated);await updateReportTargetOptions().catch(()=>{});}

