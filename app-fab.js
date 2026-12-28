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
