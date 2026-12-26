// منطق مالي مشترك بين صفحات النظام المالي الشخصي
// أي تعديل في معادلات الديون يتعمل هنا مرة واحدة بس.
(function (global) {
  "use strict";
  const toNum = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

  const DEBT_TYPES = {
    borrow:   { label: "استلفت من شخص (بقى عليّ دين)",        dir: "debtor",       cashImpact: 1 },
    repay:    { label: "سددت دين عليّ",         dir: "debtor",       cashImpact: -1 },
    lend:     { label: "سلّفت شخص (بقى لي عنده)",            dir: "creditor",     cashImpact: -1 },
    collect:  { label: "حصّلت دين ليّ", dir: "creditor",     cashImpact: 1 },
    non_cash: { label: "التزامات (دين)",                    dir: "configurable", cashImpact: 0 },
    agreement:{ label: "تسوية بالتراضي (من غير دفع)",        dir: "configurable", cashImpact: 0 }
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
