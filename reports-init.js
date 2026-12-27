function attachDelegatedListeners(){
  $("delete-modal")?.addEventListener("click",e=>{if(e.target.id==="delete-modal")closeDeleteModal();});
  $("edit-modal")?.addEventListener("click",e=>{if(e.target.id==="edit-modal")closeEditModal();});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"){if(!$("delete-modal")?.classList.contains("hidden"))closeDeleteModal();else if(!$("edit-modal")?.classList.contains("hidden"))closeEditModal();}});
  document.addEventListener("focusin",e=>{if(e.target.tagName==="INPUT"&&e.target.type==="number")e.target.select();});
}

window.addEventListener("DOMContentLoaded",async()=>{
  initTheme();populateAccountFilterSelect();await onReportTypeChange();attachDelegatedListeners();
  try{await openDB();const txs=await allTransactions();if(txs.length){const oldest=sortByDate(txs,"asc")[0];writeDateParts("date-from",oldest.date||firstOfMonthISO());}else{writeDateParts("date-from",firstOfMonthISO());}writeDateParts("date-to",todayISO());}
  catch(e){writeDateParts("date-from",firstOfMonthISO());writeDateParts("date-to",todayISO());}
  try{
    const savedRaw=localStorage.getItem(REPORT_STATE_KEY);
    if(savedRaw){
      const s=JSON.parse(savedRaw);
      if(s&&s.reportType){
        $("report-type").value=s.reportType;
        await onReportTypeChange();
        if(s.reportSubtype&&!$("report-subtype").disabled)$("report-subtype").value=s.reportSubtype;
        if(s.accountFilter&&$("report-account-filter"))$("report-account-filter").value=s.accountFilter;
        if(s.beneficiary&&$("beneficiary-select"))$("beneficiary-select").value=s.beneficiary;
        if(s.dateFrom){$("date-from-day").value=s.dateFrom.d||"";$("date-from-month").value=s.dateFrom.m||"";$("date-from-year").value=s.dateFrom.y||"";}
        if(s.dateTo){$("date-to-day").value=s.dateTo.d||"";$("date-to-month").value=s.dateTo.m||"";$("date-to-year").value=s.dateTo.y||"";}
        if($("report-custom-title"))$("report-custom-title").value=s.customTitle||"";
        if($("report-notes"))$("report-notes").value=s.notes||"";
        await generateReport(true);
        if(s.searchQuery&&$("report-search"))$("report-search").value=s.searchQuery;
        if(s.sortOrder&&$("report-sort-order"))$("report-sort-order").value=s.sortOrder;
        if(s.searchQuery||s.sortOrder!=="desc")reapplyView();
      }
    }
  }catch(e){console.warn("Restore failed:",e);}
});

async function showPersonMovements(name){
  const typeSel=document.getElementById("report-type");
  if(typeSel)typeSel.value="debt";
  await onReportTypeChange();
  const sub=document.getElementById("report-subtype");
  if(sub)sub.value="all";
  const ben=document.getElementById("beneficiary-select");
  if(ben){if(![...ben.options].some(o=>o.value===name)){const o=document.createElement("option");o.value=name;o.textContent=name;ben.appendChild(o);}ben.value=name;}
  if(typeof generateReport==="function")generateReport();
  else if(typeof filterReportTable==="function")filterReportTable();
}
