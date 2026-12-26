const CDN_LIBS={XLSX:"https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js",html2canvas:"https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js",jspdf:"https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js"};
async function ensureLib(name){if(window[name])return true;try{await new Promise((res,rej)=>{const sc=document.createElement("script");sc.src=CDN_LIBS[name];sc.crossOrigin="anonymous";sc.onload=res;sc.onerror=rej;document.head.appendChild(sc);});return!!window[name];}catch(e){return false;}}
function getSmartFilename(ext){const baseName=($("report-custom-title")?.value||$("report-title")?.textContent||"تقرير_مالي").trim().replace(/[\\/:*?"<>|]/g,"_").replace(/\s+/g,"_");return`${baseName}_${todayISO()}.${ext}`;}

async function exportReportExcel(){
  if(!await ensureLib("XLSX"))return showToast("مكتبة Excel غير متوفرة — محتاجة نت أول مرة");
  const records=visibleReportRecords;
  if(!records.length)return showToast("لا توجد بيانات للتصدير");
  const clean=v=>(typeof v==="string"&&/^[=+\-@]/.test(v))?"'"+v:v;
  const typeVal=$("report-type").value,beneficiaryVal=$("beneficiary-select")?.value||"all";
  let headers=["التاريخ","البيان","الطرف","المبلغ (د.ك)"];
  const dataRows=[];
  if(typeVal==="expense"){
    headers=["التاريخ","التصنيف","نوع المصروف","الحساب","المبلغ (د.ك)"];
    records.forEach(r=>{const b=getExpenseCat(r);dataRows.push([clean(fmtDate(r.date)),clean(r.category),b==="fixed"?"ثابت":b==="personal"?"شخصية":"عادية",getAccountById(r.account).name,effectiveAmount(r,beneficiaryVal)]);});
  }else if(typeVal==="income"){
    headers=["التاريخ","مصدر الدخل","الحساب","المبلغ (د.ك)"];
    records.forEach(r=>dataRows.push([clean(fmtDate(r.date)),clean(r.category),getAccountById(r.account).name,effectiveAmount(r,beneficiaryVal)]));
  }else if(typeVal==="debt"&&($("report-subtype")?.value==="outstanding_owed"||$("report-subtype")?.value==="outstanding_due")){
    const sub=$("report-subtype").value,owedMode=sub==="outstanding_owed";
    headers=["الشخص",owedMode?"اللي لسه عليك (د.ك)":"اللي لسه ليك (د.ك)"];
    const entries=outstandingEntries(records,sub);
    entries.forEach(e=>dataRows.push([clean(e.name),Number(e.amount.toFixed(3))]));
    dataRows.push(["الإجمالي",Number(entries.reduce((a,e)=>a+e.amount,0).toFixed(3))]);
  }else if(typeVal==="debt"){
    headers=["التاريخ","الطرف","نوع الحركة","اتجاه الدين","الحساب","المبلغ (د.ك)"];
    records.forEach(r=>{const n=normalizeDebtTx(r);if(!n)return;dataRows.push([clean(fmtDate(r.date)),clean(n.person||"—"),clean(debtTypeLabel(n.debtType)),n.debtDirection==="debtor"?"دين عليك":"دين ليك",getAccountById(r.account).name,effectiveAmount(r,beneficiaryVal)]);});
  }else if(typeVal==="internal_transfer"){
    headers=["التاريخ","من حساب","إلى حساب","المبلغ (د.ك)"];
    records.forEach(r=>dataRows.push([clean(fmtDate(r.date)),getAccountById(r.account).name,getAccountById(r.toAccount).name,effectiveAmount(r,beneficiaryVal)]));
  }else if(typeVal==="transfer"){
    headers=["التاريخ","البيان","المستفيد","المبلغ (ج.م)","الحصة (د.ك)","سعر / 1,000 ج.م (د.ك)"];
    records.forEach(r=>{
      const br=getTransferBeneficiaryBreakdown(r,beneficiaryVal);
      if(!br.matched.length){dataRows.push([clean(fmtDate(r.date)),clean(r.notes||"حوالة"),r.person||"—",0,br.matchedKwd,"—"]);}
      else{br.matched.forEach(b=>{const rate1k=b.egp>0?Number(((b.kwd/b.egp)*1000).toFixed(3)):"—";dataRows.push([clean(fmtDate(r.date)),clean(r.notes||"حوالة"),clean(b.name),b.egp,b.kwd,rate1k]);});}
    });
  }else{
    headers=["التاريخ","البيان","الطرف","المبلغ (ج.م)","المبلغ (د.ك)"];
    records.forEach(r=>{
      let party=r.person||"—",egpVal="",kwdVal=effectiveAmount(r,beneficiaryVal);
      if(r.type==="transfer"){
        const br=getTransferBeneficiaryBreakdown(r,beneficiaryVal);
        if(beneficiaryVal!=="all"&&br.matched.length){party=br.matched[0].name;egpVal=br.matched[0].egp;kwdVal=br.matched[0].kwd;}
        else{party=getFilteredBeneficiaries(r,"all").map(b=>b.name).join(" • ")||r.person||"—";egpVal=br.totalEgp;}
      }
      let label=r.category;
      if(!label&&r.type==="debt"){const n=normalizeDebtTx(r);label=n?debtTypeLabel(n.debtType):r.type;}
      else if(!label)label=r.type;
      dataRows.push([clean(fmtDate(r.date)),clean(label),clean(party),egpVal,kwdVal]);
    });
  }
  const rows=[["اسم التقرير:",$("report-title")?.textContent||"تقرير مالي","تاريخ التقرير:",fmtDate(todayISO())],["الفترة:",$("display-date-range")?.textContent||"—"],[],headers,...dataRows];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),"Report");
  wb.Workbook={Views:[{RTL:true}]};
  XLSX.writeFile(wb,getSmartFilename("xlsx"));
  showToast("تم تصدير ملف Excel 📗");
}

function toggleCaptureStyle(enable,container){
  $("pf-print-styles")?.remove();
  if(enable){
    const s=document.createElement("style");
    s.id="pf-print-styles";
    s.textContent=`#capture-area,#capture-area .report-head,#capture-area .report-meta,#capture-area .report-summary,#capture-area .panel,#capture-area td,#capture-area .table-wrap{background:#fff!important;color:#0f172a!important;border-color:#cbd5e1!important}#capture-area .report-head{background:#f1f5f9!important}#capture-area .report-head *{color:#0f172a!important}#capture-area th{background:#f1f5f9!important;color:#0f172a!important}`;
    document.head.appendChild(s);
    const restores=[];
    container.querySelectorAll(".no-print").forEach(n=>{restores.push([n,"display",n.style.display]);n.style.display="none";});
    const app=document.querySelector(".app");
    if(app){restores.push([app,"maxWidth",app.style.maxWidth],[app,"width",app.style.width]);app.style.maxWidth="none";app.style.width="1000px";}
    [["maxWidth","none"],["width","100%"],["minWidth","950px"],["background","#ffffff"]].forEach(([k,v])=>{restores.push([container,k,container.style[k]]);container.style[k]=v;});
    return()=>restores.forEach(([el,prop,val])=>{el.style[prop]=val;});
  }
  return()=>{};
}

async function exportPDF(captureId,orientation="p"){
  if(!await ensureLib("html2canvas")||!await ensureLib("jspdf"))return showToast("مكتبات PDF غير متوفرة — محتاجة نت أول مرة");
  const clean=buildCleanExportArea();
  const container=clean||$(captureId);if(!container)return;
  showToast("جاري تجهيز PDF...");
  const origTheme="light";
  document.documentElement.setAttribute("data-theme","light");
  const restore=toggleCaptureStyle(true,container);
  try{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const canvas=await html2canvas(container,{scale:2,backgroundColor:"#ffffff",useCORS:true,logging:false});
    const isLand=orientation==="l",pageW=isLand?297:210,pageH=isLand?210:297,margin=10,usableW=pageW-20,usableH=pageH-32;
    const pxPerMm=canvas.width/usableW,pageCapacityPx=Math.floor(usableH*pxPerMm);
    const cuts=[0,canvas.height,...[...container.querySelectorAll("tr,.report-head,.report-meta,.report-summary,.panel")].map(el=>Math.round((el.getBoundingClientRect().bottom-container.getBoundingClientRect().top)*(canvas.height/container.getBoundingClientRect().height)))].filter(y=>y>0&&y<canvas.height).sort((a,b)=>a-b);
    const slices=[];let cur=0;
    while(cur<canvas.height){const end=cur+pageCapacityPx>=canvas.height?canvas.height:(cuts.filter(p=>p>cur&&p<=cur+pageCapacityPx).pop()||cur+pageCapacityPx);const c=document.createElement("canvas");c.width=canvas.width;c.height=Math.max(1,end-cur);c.getContext("2d").drawImage(canvas,0,cur,canvas.width,c.height,0,0,c.width,c.height);slices.push(c);cur=end;}
    const pdf=new window.jspdf.jsPDF({orientation,unit:"mm",format:"a4"});
    slices.forEach((sc,i)=>{if(i>0)pdf.addPage();pdf.addImage(sc.toDataURL("image/png",1),"PNG",margin,14,usableW,sc.height/pxPerMm);pdf.setFontSize(8);pdf.setTextColor(120,130,145);pdf.text(`صفحة ${i+1} من ${slices.length}`,pageW/2,pageH-6,{align:"center"});});
    pdf.save(getSmartFilename("pdf"));
    showToast("تم تصدير PDF ✅");
  }catch(err){console.error(err);showToast("فشل تصدير PDF");}
  finally{restore();document.documentElement.setAttribute("data-theme",origTheme);clean?.remove();}
}

async function shareAsImageSafe(captureId){
  if(!await ensureLib("html2canvas"))return showToast("مكتبة الصور غير متوفرة — محتاجة نت أول مرة");
  const clean=buildCleanExportArea();
  const container=clean||$(captureId);if(!container)return;
  showToast("جاري إنشاء الصورة...");
  const origTheme="light";
  document.documentElement.setAttribute("data-theme","light");
  const restore=toggleCaptureStyle(true,container);
  try{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const canvas=await html2canvas(container,{scale:2,backgroundColor:"#ffffff",useCORS:true,logging:false});
    const blob=await new Promise(res=>canvas.toBlob(res,"image/png",1));
    if(!blob)throw new Error("Blob error");
    const file=new File([blob],getSmartFilename("png"),{type:"image/png"});
    if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({title:$("report-title")?.textContent||"تقرير مالي",files:[file]});showToast("تمت المشاركة بنجاح ✅");}
    else{const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=getSmartFilename("png");document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);showToast("تم حفظ الصورة 📥");}
  }catch(err){if(err&&err.name!=="AbortError"){console.error(err);showToast("فشل إنشاء الصورة");}}
  finally{restore();document.documentElement.setAttribute("data-theme",origTheme);clean?.remove();}
}

async function shareReport(){
  const title=$("report-title")?.textContent||"تقرير مالي",range=$("display-date-range")?.textContent||"—",count=visibleReportRecords.length,beneficiaryVal=$("beneficiary-select")?.value||"all";
  const typeVal=$("report-type").value;
  let totalTxt="";
  if(typeVal==="debt"&&($("report-subtype")?.value==="outstanding_owed"||$("report-subtype")?.value==="outstanding_due")){
    const sub=$("report-subtype").value,e=outstandingEntries(visibleReportRecords,sub);
    totalTxt=money(e.reduce((a,x)=>a+x.amount,0))+(sub==="outstanding_owed"?" لسه عليك":" لسه ليك");
  }else if(typeVal==="debt"){
    let owed=0,due=0;
    visibleReportRecords.forEach(x=>{const imp=debtImpact(x);owed+=imp.owed;due+=imp.due;});
    const net=owed-due;
    totalTxt=Math.abs(net)<0.001?"متوازن":(net>0?`${money(net)} دين عليك`:`${money(-net)} دين ليك`);
  }else if(typeVal==="all"&&beneficiaryVal!=="all"){
    const trs=visibleReportRecords.filter(x=>x.type==="transfer"),dbs=visibleReportRecords.filter(x=>x.type==="debt");
    const trKwd=trs.reduce((s,x)=>s+effectiveAmount(x,beneficiaryVal),0);
    const trEgp=trs.reduce((s,x)=>s+getTransferBeneficiaryBreakdown(x,beneficiaryVal).matchedEgp,0);
    let owed=0,due=0;dbs.forEach(x=>{const imp=debtImpact(x);owed+=imp.owed;due+=imp.due;});
    const net=owed-due;
    totalTxt=`✈️ الحوالات (${trs.length}): ${money(trKwd)} (${moneyEGP(trEgp)})\n🤝 صافي الديون الباقي (${dbs.length}): ${Math.abs(net)<0.001?"متوازن":net>0?money(net)+" دين عليك":money(-net)+" دين ليك"}`;
  }else{
    totalTxt=money(visibleReportRecords.filter(x=>x.type!=="internal_transfer").reduce((s,x)=>s+effectiveAmount(x,beneficiaryVal),0));
  }
  const text=`*${title}*\n📅 الفترة: ${range}\n🔢 عدد الحركات: ${count}\n${totalTxt.includes("\n")?totalTxt:"💰 الإجمالي / الصافي: "+totalTxt}\n_${$("tafqit-box")?.textContent||""}_`;
  try{if(navigator.share)await navigator.share({title,text});else{await navigator.clipboard.writeText(text);showToast("تم نسخ الملخص ✅");}}catch(e){console.warn(e);}
}

function numberToArabicWords(num){
  const n=Number(num);
  if(!Number.isFinite(n)||n<0)return"صفر دينار كويتي فقط لا غير";
  const totalFils=Math.round(n*1000);
  const kd=Math.floor(totalFils/1000),fils=totalFils%1000;
  const ones=["","واحد","اثنان","ثلاثة","أربعة","خمسة","ستة","سبعة","ثمانية","تسعة"],tens=["","عشرة","عشرون","ثلاثون","أربعون","خمسون","ستون","سبعون","ثمانون","تسعون"],hundreds=["","مائة","مائتان","ثلاثمائة","أربعمائة","خمسمائة","ستمائة","سبعمائة","ثمانمائة","تسعمائة"];
  const twoDigits=v=>v===0?"":v<10?ones[v]:v===10?"عشرة":v===11?"أحد عشر":v===12?"اثنا عشر":v<20?ones[v%10]+" عشر":v%10===0?tens[Math.floor(v/10)]:ones[v%10]+" و"+tens[Math.floor(v/10)];
  const threeDigits=v=>{if(v===0)return"";const h=Math.floor(v/100),r=v%100,parts=[];if(h>0)parts.push(hundreds[h]);if(r>0)parts.push(twoDigits(r));return parts.join(" و");};
  const intToWords=v=>{if(v===0)return"صفر";const parts=[],th=Math.floor(v/1000),rem=v%1000;if(th>0)parts.push(th===1?"ألف":th===2?"ألفان":th<=10?ones[th]+" آلاف":threeDigits(th)+" ألف");if(rem>0)parts.push(threeDigits(rem));return parts.join(" و");};
  const kdWords=kd===0?"":(kd===1?"دينار كويتي":kd===2?"ديناران كويتيان":kd<=10?intToWords(kd)+" دنانير كويتية":intToWords(kd)+" دينار كويتي");
  const filsWords=fils>0?`${intToWords(fils)} ${fils===1?"فلس":fils===2?"فلسان":fils<=10?"فلوس":"فلس"}`:"";
  return(kdWords||filsWords?[kdWords,filsWords].filter(Boolean).join(" و "):"صفر دينار كويتي")+" فقط لا غير";
}


function buildCleanExportArea(){
  const typeVal=$("report-type").value,sub=$("report-subtype")?.value||"all",ben=$("beneficiary-select")?.value||"all";
  const title=$("report-title")?.textContent||"تقرير مالي";
  const outstanding=typeVal==="debt"&&(sub==="outstanding_owed"||sub==="outstanding_due");
  let rows="",totalLine="";
  if(outstanding){
    const owedMode=sub==="outstanding_owed",entries=outstandingEntries(visibleReportRecords,sub);
    rows=entries.map(e=>`<tr><td>${escapeHTML(e.name)}</td><td style="text-align:left;font-weight:700">${money(e.amount)}</td></tr>`).join("");
    totalLine=`الإجمالي اللي لسه ${owedMode?"عليك":"ليك"}: ${money(entries.reduce((a,e)=>a+e.amount,0))}`;
    rows=`<table style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:right">الشخص</th><th style="text-align:left">الباقي (د.ك)</th></tr></thead><tbody>${rows}</tbody></table>`;
  }else if(typeVal==="all"&&ben!=="all"){
    const trs=sortByDate(visibleReportRecords.filter(x=>x.type==="transfer"),"asc");
    const trRows=trs.map(x=>{const br=getTransferBeneficiaryBreakdown(x,ben);const b=br.matched[0]||{egp:0,kwd:effectiveAmount(x,ben)};
      return `<tr><td>${fmtDate(x.date)}</td><td style="text-align:left">${moneyEGP(b.egp)}</td><td style="text-align:left;font-weight:700">${money(b.kwd)}</td></tr>`;}).join("");
    const trKwd=trs.reduce((s,x)=>s+effectiveAmount(x,ben),0),trEgp=trs.reduce((s,x)=>s+getTransferBeneficiaryBreakdown(x,ben).matchedEgp,0);
    const recs=sortByDate(visibleReportRecords.filter(x=>x.type==="debt"),"asc");
    let bal=0;
    const dbRows=recs.map(x=>{const imp=debtImpact(x);bal+=imp.owed-imp.due;const n=normalizeDebtTx(x);
      return `<tr><td>${fmtDate(x.date)}</td><td>${escapeHTML(n?debtTypeLabel(n.debtType):"")}</td><td style="text-align:left">${money(x.amount)}</td><td style="text-align:left;font-weight:700">${Math.abs(bal)<0.001?"متوازن":bal>0?money(bal)+" عليك":money(-bal)+" ليك"}</td></tr>`;}).join("");
    rows=`<div style="font-weight:900;color:#065f46;margin-bottom:8px">✈️ الحوالات</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:18px"><thead><tr><th style="text-align:right">التاريخ</th><th style="text-align:left">بالجنيه</th><th style="text-align:left">الحصة (د.ك)</th></tr></thead><tbody>${trRows||'<tr><td colspan="3">لا توجد حوالات</td></tr>'}</tbody></table>
      <div style="font-weight:900;color:#065f46;margin-bottom:8px">🤝 الديون</div>
      <table style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:right">التاريخ</th><th style="text-align:right">الحركة</th><th style="text-align:left">المبلغ</th><th style="text-align:left">الرصيد بعدها</th></tr></thead><tbody>${dbRows||'<tr><td colspan="4">لا توجد ديون</td></tr>'}</tbody></table>`;
    totalLine=`إجمالي الحوالات: ${money(trKwd)} (${moneyEGP(trEgp)}) — صافي الديون الباقي: ${Math.abs(bal)<0.001?"متوازن":bal>0?money(bal)+" عليك":money(-bal)+" ليك"}`;
  }else if(typeVal==="debt"&&ben!=="all"){
    const recs=sortByDate(visibleReportRecords.filter(x=>x.type==="debt"),"asc");
    let bal=0;
    rows=recs.map(x=>{const imp=debtImpact(x);bal+=imp.owed-imp.due;const n=normalizeDebtTx(x);
      return `<tr><td>${fmtDate(x.date)}</td><td>${escapeHTML(n?debtTypeLabel(n.debtType):"")}</td><td style="text-align:left">${money(x.amount)}</td><td style="text-align:left;font-weight:700">${Math.abs(bal)<0.001?"متوازن":bal>0?money(bal)+" عليك":money(-bal)+" ليك"}</td></tr>`;}).join("");
    totalLine=Math.abs(bal)<0.001?"الحساب متوازن":bal>0?`الباقي عليك: ${money(bal)}`:`الباقي ليك: ${money(-bal)}`;
    rows=`<table style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:right">التاريخ</th><th style="text-align:right">الحركة</th><th style="text-align:left">المبلغ</th><th style="text-align:left">الرصيد بعدها</th></tr></thead><tbody>${rows}</tbody></table>`;
  }else{
    return null;
  }
  const div=document.createElement("div");
  div.id="clean-export-area";
  div.style.cssText="background:#fff;color:#0f172a;padding:28px;font-family:inherit;direction:rtl;width:950px";
  div.innerHTML=`
    <div style="text-align:center;border-bottom:3px solid #059669;padding-bottom:14px;margin-bottom:16px">
      <div style="font-size:20px;font-weight:900;color:#059669">النظام المالي الشخصي</div>
      <div style="font-size:16px;font-weight:800;margin-top:6px">${escapeHTML(title)}</div>
      <div style="font-size:12px;color:#64748b;margin-top:4px">تاريخ الإصدار: ${fmtDate(todayISO())}</div>
    </div>
    <style>#clean-export-area th{background:#ecfdf5;color:#065f46;padding:10px;border:1px solid #d1fae5;font-size:13px}#clean-export-area td{padding:10px;border:1px solid #e5e7eb;font-size:13px}</style>
    ${rows}
    <div style="margin-top:16px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:14px;font-size:15px;font-weight:900;color:#065f46;text-align:center">${escapeHTML(totalLine)}</div>
    <div style="margin-top:14px;font-size:11px;color:#94a3b8;text-align:center">تم إصدار هذا الكشف إلكترونياً من النظام المالي الشخصي</div>`;
  document.body.appendChild(div);
  return div;
}
