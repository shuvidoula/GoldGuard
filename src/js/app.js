(function () {
  "use strict";

  var APP_VERSION = "0.1.3";
  var $ = function (selector, root) { return (root || document).querySelector(selector); };
  var $$ = function (selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); };
  var finance = window.GGFinance;
  var recur = window.GGRecurrence;
  var db = window.GGDB;
  var i18n = window.GGI18n;
  var backup = window.GGBackup;

  var CURRENCIES = ["USD", "EUR", "GBP", "UAH", "PLN", "CZK", "RON", "MDL", "GEL", "AMD", "AZN", "KZT", "UZS", "RUB", "BYN"];
  var LOCALES = [
    { code: "uk-UA", label: "Українська" },
    { code: "en-US", label: "English (US)" },
    { code: "en-GB", label: "English (UK)" },
    { code: "ru-RU", label: "Русский" },
    { code: "pl-PL", label: "Polski" },
    { code: "de-DE", label: "Deutsch" },
    { code: "es-ES", label: "Español" }
  ];
  var ACCOUNT_SUBTYPES = ["card", "bank", "wallet", "cashWallet", "other"];
  var PAYMENT_TYPES = ["subscription", "rent", "utilities", "insurance", "loan", "tax", "internet", "mobile", "education", "other"];
  var FREQUENCIES = ["weekly", "biweekly", "monthly", "quarterly", "semiannual", "yearly"];
  var NAV_ITEMS = [
    ["overview", "nav.overview", "O"],
    ["transactions", "nav.transactions", "T"],
    ["payments", "nav.payments", "P"],
    ["goals", "nav.goals", "G"],
    ["more", "nav.more", "M"]
  ];
  var MORE_SECTIONS = [
    ["accounts", "section.accounts"],
    ["categories", "section.categories"],
    ["reports", "section.reports"],
    ["family", "section.familyMembers"],
    ["backup", "section.backup"],
    ["language", "section.language"],
    ["currencies", "section.currencies"],
    ["theme", "section.theme"],
    ["privacy", "section.privacy"],
    ["about", "section.about"],
    ["license", "section.license"]
  ];

  var state = {
    page: "overview",
    moreSection: "accounts",
    locale: "uk",
    regionalLocale: "uk-UA",
    theme: "system",
    hideAmounts: false,
    onboardingDone: false,
    activeWorkspaceId: "",
    data: emptyData(),
    modal: null,
    filters: {
      query: "",
      period: "month",
      categoryId: "all",
      accountId: "all",
      memberId: "all",
      sort: "newest"
    },
    undo: null,
    storageEstimate: null,
    updateReady: false,
    waitingWorker: null,
    licenseText: "",
    busyPayments: {},
    onboarding: null
  };

  function emptyData() {
    return {
      workspaces: [],
      familyMembers: [],
      accounts: [],
      categories: [],
      transactions: [],
      attachments: [],
      savingsGoals: [],
      savingsMovements: [],
      recurringPayments: [],
      paymentHistory: [],
      exchangeRates: []
    };
  }

  function h(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char];
    });
  }

  function t(key, vars) {
    return i18n.t(key, vars);
  }

  function todayIso() {
    return recur.dateOnly(new Date());
  }

  function nowLocalValue() {
    var date = new Date();
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  }

  function dateToLocalValue(iso) {
    if (!iso) return nowLocalValue();
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return nowLocalValue();
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  }

  function localValueToIso(value) {
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return new Date().toISOString();
    return date.toISOString();
  }

  function formatDate(iso, options) {
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(state.regionalLocale, options || { dateStyle: "medium" }).format(date);
  }

  function formatMoney(money) {
    return finance.formatMoney(money, state.regionalLocale, state.hideAmounts);
  }

  function formatSummary(summary, baseCurrency) {
    if (!summary || (!summary.byCurrency.length && !summary.converted)) {
      return formatMoney({ minor: 0, currency: baseCurrency });
    }
    if (summary.converted) return formatMoney(summary.converted);
    return summary.byCurrency.map(formatMoney).join(" · ");
  }

  function storageGet(key, fallback) {
    try {
      var value = localStorage.getItem(key);
      return value == null ? fallback : value;
    } catch (e) {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      toast(t("message.storageBlocked"));
    }
  }

  function currentWorkspace() {
    return state.data.workspaces.find(function (workspace) { return workspace.id === state.activeWorkspaceId; }) || state.data.workspaces[0] || null;
  }

  function workspaceName(workspace) {
    if (!workspace) return "";
    return workspace.name || t(workspace.nameKey || ("workspace." + workspace.kind));
  }

  function workspaceRows(storeName) {
    var workspace = currentWorkspace();
    if (!workspace) return [];
    return (state.data[storeName] || []).filter(function (item) { return item.workspaceId === workspace.id; });
  }

  function categoryLabel(category) {
    if (!category) return "";
    if (category.systemKey) return t("category." + category.kind + "." + category.systemKey.split(".")[1]);
    return category.name;
  }

  function accountById(id) {
    return state.data.accounts.find(function (account) { return account.id === id; }) || null;
  }

  function categoryById(id) {
    return state.data.categories.find(function (category) { return category.id === id; }) || null;
  }

  function memberById(id) {
    return state.data.familyMembers.find(function (member) { return member.id === id; }) || null;
  }

  function goalById(id) {
    return state.data.savingsGoals.find(function (goal) { return goal.id === id; }) || null;
  }

  function firstCategory(kind) {
    return workspaceRows("categories").find(function (category) { return category.kind === kind && !category.archived; }) || null;
  }

  function toast(text) {
    var el = $("#toast");
    if (!el) return;
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () {
      el.classList.remove("show");
      el.textContent = "";
    }, 2400);
  }

  function applyTheme() {
    var root = document.documentElement;
    if (state.theme === "dark") root.setAttribute("data-theme", "dark");
    else if (state.theme === "light") root.setAttribute("data-theme", "light");
    else root.removeAttribute("data-theme");
  }

  function loadSettings() {
    state.locale = storageGet("gg_locale", "uk");
    state.theme = storageGet("gg_theme", "system");
    state.activeWorkspaceId = storageGet("gg_active_workspace", "");
    state.onboardingDone = storageGet("gg_onboarding_done", "false") === "true";
    state.hideAmounts = storageGet("gg_hide_amounts", "false") === "true";
    state.moreSection = storageGet("gg_more_section", "accounts");
  }

  function saveActiveWorkspace(id) {
    state.activeWorkspaceId = id;
    storageSet("gg_active_workspace", id);
  }

  function reloadData() {
    return db.allData().then(function (payload) {
      state.data = emptyData();
      Object.keys(state.data).forEach(function (storeName) {
        state.data[storeName] = payload[storeName] || [];
      });
      if (!state.activeWorkspaceId || !state.data.workspaces.some(function (item) { return item.id === state.activeWorkspaceId; })) {
        var personal = state.data.workspaces.find(function (item) { return item.kind === "personal"; }) || state.data.workspaces[0];
        if (personal) saveActiveWorkspace(personal.id);
      }
    });
  }

  function currentFinancials() {
    var workspace = currentWorkspace();
    if (!workspace) return null;
    return finance.workspaceFinancials(
      workspace,
      workspaceRows("accounts"),
      workspaceRows("transactions"),
      workspaceRows("savingsGoals"),
      workspaceRows("savingsMovements"),
      workspaceRows("exchangeRates")
    );
  }

  function iconBox(label, extra) {
    return '<span class="icon-badge ' + h(extra || "") + '" aria-hidden="true">' + h(label || "·") + "</span>";
  }

  function options(items, selected) {
    return items.map(function (item) {
      var value = Array.isArray(item) ? item[0] : item;
      var label = Array.isArray(item) ? item[1] : item;
      return '<option value="' + h(value) + '"' + (value === selected ? " selected" : "") + ">" + h(label) + "</option>";
    }).join("");
  }

  function accountOptions(selected, allowAll) {
    var rows = workspaceRows("accounts").filter(function (account) { return !account.archived; });
    var list = allowAll ? [["all", t("transaction.filtersAll")]] : [];
    return options(list.concat(rows.map(function (account) { return [account.id, account.name]; })), selected || (rows[0] && rows[0].id));
  }

  function categoryOptions(kind, selected, allowAll) {
    var rows = workspaceRows("categories").filter(function (category) {
      return (!kind || category.kind === kind) && !category.archived;
    }).sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var list = allowAll ? [["all", t("transaction.filtersAll")]] : [];
    return options(list.concat(rows.map(function (category) { return [category.id, categoryLabel(category)]; })), selected || (rows[0] && rows[0].id));
  }

  function memberOptions(selected, allowAll) {
    var workspace = currentWorkspace();
    var rows = workspace && workspace.kind === "family" ? workspaceRows("familyMembers") : [];
    var list = allowAll ? [["all", t("transaction.filtersAll")]] : [["", ""]];
    return options(list.concat(rows.map(function (member) { return [member.id, member.name]; })), selected || (allowAll ? "all" : ""));
  }

  function currencyOptions(selected) {
    return options(CURRENCIES.map(function (code) { return [code, code]; }), selected || "USD");
  }

  function render() {
    if (!state.onboardingDone) renderOnboarding();
    else renderApp();
    renderModal();
  }

  function renderApp() {
    var workspace = currentWorkspace();
    var app = $("#app");
    app.innerHTML = [
      '<div class="app-layout">',
      renderHeader(workspace),
      renderSideNav(),
      '<main class="app-body" id="pageRoot">', renderPage(), "</main>",
      renderBottomNav(),
      '<button class="fab" type="button" data-action="quickExpense" aria-label="' + h(t("action.quickExpense")) + '">+</button>',
      state.updateReady ? '<div class="update-pill"><span>' + h(t("app.updateReady")) + '</span><button class="button primary" type="button" data-action="applyUpdate">' + h(t("app.applyUpdate")) + "</button></div>" : "",
      "</div>"
    ].join("");
  }

  function renderHeader(workspace) {
    var subtitle = workspace ? workspaceName(workspace) + " · " + workspace.baseCurrency : "";
    return [
      '<header class="app-header">',
      '<div class="brand">',
      '<div class="brand-mark">FC</div>',
      '<div><h1 class="brand-title">' + h(t("app.name")) + '</h1><div class="brand-subtitle">' + h(subtitle) + "</div></div>",
      "</div>",
      '<div class="workspace-switch" role="group" aria-label="' + h(t("workspace.label")) + '">',
      state.data.workspaces.map(function (item) {
        return '<button type="button" class="' + (item.id === state.activeWorkspaceId ? "active" : "") + '" data-action="workspace" data-id="' + h(item.id) + '">' + h(workspaceName(item)) + "</button>";
      }).join(""),
      "</div>",
      '<button class="icon-button" type="button" data-action="toggleHide" aria-label="' + h(state.hideAmounts ? t("action.showAmounts") : t("action.hideAmounts")) + '">' + (state.hideAmounts ? "○" : "●") + "</button>",
      navigator.onLine ? "" : '<span class="offline-pill">' + h(t("app.offline")) + "</span>",
      "</header>"
    ].join("");
  }

  function renderSideNav() {
    return '<nav class="side-nav" aria-label="' + h(t("nav.more")) + '">' + NAV_ITEMS.map(renderNavButton).join("") + "</nav>";
  }

  function renderBottomNav() {
    return '<nav class="bottom-nav" aria-label="' + h(t("nav.more")) + '">' + NAV_ITEMS.map(renderNavButton).join("") + "</nav>";
  }

  function renderNavButton(item) {
    return '<button type="button" class="' + (state.page === item[0] ? "active" : "") + '" data-action="page" data-page="' + h(item[0]) + '"><span class="nav-symbol">' + h(item[2]) + '</span><span>' + h(t(item[1])) + "</span></button>";
  }

  function renderPage() {
    if (state.page === "transactions") return renderTransactionsPage();
    if (state.page === "payments") return renderPaymentsPage();
    if (state.page === "goals") return renderGoalsPage();
    if (state.page === "more") return renderMorePage();
    return renderOverviewPage();
  }

  function renderOverviewPage() {
    var workspace = currentWorkspace();
    if (!workspace) return '<div class="empty-state">' + h(t("message.storageBlocked")) + "</div>";
    var financials = currentFinancials();
    var stats = finance.monthlyIncomeExpense(workspace, workspaceRows("transactions"), new Date().getFullYear(), new Date().getMonth(), workspaceRows("exchangeRates"));
    var missing = financials.totalAssets.missingCurrencies;
    return [
      '<div class="page">',
      '<div class="page-head"><h2>' + h(t("nav.overview")) + '</h2><button class="button primary" type="button" data-action="quickExpense">' + h(t("action.addExpense")) + "</button></div>",
      '<section class="summary-grid">',
      renderSummaryCard("summary.totalAssets", financials.totalAssets, workspace.baseCurrency, true),
      renderSummaryCard("summary.available", financials.available, workspace.baseCurrency),
      renderSummaryCard("summary.savings", financials.savings, workspace.baseCurrency),
      renderSummaryCard("summary.cash", financials.cash, workspace.baseCurrency),
      renderSummaryCard("summary.electronic", financials.electronic, workspace.baseCurrency),
      "</section>",
      missing.length ? '<div class="tool-card manual-rate">' + h(t("summary.missingRates", { currencies: missing.join(", ") })) + "</div>" : "",
      '<section class="section"><h3>' + h(t("section.accounts")) + "</h3>" + renderAccountsList(financials.accountBalances, 4) + "</section>",
      '<section class="section"><h3>' + h(t("section.upcomingPayments")) + "</h3>" + renderPaymentList("upcoming", 3) + "</section>",
      renderPaymentList("overdue", 5, true),
      '<section class="section"><h3>' + h(t("section.goals")) + "</h3>" + renderGoalList(financials.goalBalances, 3) + "</section>",
      '<section class="section"><h3>' + h(t("section.monthSpending")) + "</h3>" + renderMonthStats(stats, workspace.baseCurrency) + "</section>",
      '<section class="section"><h3>' + h(t("section.topCategories")) + "</h3>" + renderTopCategories() + "</section>",
      '<section class="section"><h3>' + h(t("section.recentTransactions")) + "</h3>" + renderTransactionList(filteredTransactions().slice(0, 5), true) + "</section>",
      "</div>"
    ].join("");
  }

  function renderSummaryCard(labelKey, summary, baseCurrency, primary) {
    var manual = summary && summary.convertedByManualRate && summary.converted ? '<span class="manual-rate">' + h(t("summary.manualRate")) + "</span>" : "";
    return '<article class="summary-card ' + (primary ? "primary" : "") + '"><div class="summary-label">' + h(t(labelKey)) + '</div><div class="money ' + (primary ? "large" : "") + '">' + h(formatSummary(summary, baseCurrency)) + '</div>' + manual + "</article>";
  }

  function renderAccountsList(rows, limit) {
    var list = (rows || currentFinancials().accountBalances).slice(0, limit || 999);
    if (!list.length) return '<div class="empty-state">' + h(t("summary.noData")) + '<div class="toolbar"><button class="button primary" type="button" data-action="modal" data-modal="account">' + h(t("action.add")) + "</button></div></div>";
    return '<div class="item-list">' + list.map(function (row) {
      var account = row.account || row;
      var balance = row.balance || finance.accountBalance(account, workspaceRows("transactions"));
      return '<article class="item-card">' + iconBox(account.fundType === "cash" ? "C" : "E", account.fundType) + '<div class="item-main"><div class="item-title">' + h(account.name) + '</div><div class="item-subtitle">' + h(t("type." + account.fundType)) + " · " + h(account.currency) + '</div></div><div class="money">' + h(formatMoney(balance)) + "</div></article>";
    }).join("") + "</div>";
  }

  function renderMonthStats(stats, baseCurrency) {
    return '<div class="mini-grid"><article class="summary-card"><div class="summary-label">' + h(t("reports.monthIncome")) + '</div><div class="money positive">' + h(formatSummary(stats.income, baseCurrency)) + '</div></article><article class="summary-card"><div class="summary-label">' + h(t("reports.monthExpense")) + '</div><div class="money negative">' + h(formatSummary(stats.expense, baseCurrency)) + "</div></article></div>";
  }

  function filteredTransactions() {
    var workspace = currentWorkspace();
    if (!workspace) return [];
    var query = state.filters.query.trim().toLowerCase();
    var now = new Date();
    var rows = workspaceRows("transactions").filter(function (tx) {
      if (tx.voidedAt) return false;
      if (state.filters.accountId !== "all") {
        var accountMatch = tx.accountId === state.filters.accountId || tx.fromAccountId === state.filters.accountId || tx.toAccountId === state.filters.accountId;
        if (!accountMatch) return false;
      }
      if (state.filters.categoryId !== "all" && tx.categoryId !== state.filters.categoryId) return false;
      if (state.filters.memberId !== "all" && tx.memberId !== state.filters.memberId) return false;
      if (state.filters.period === "month") {
        var date = new Date(tx.occurredAt);
        if (date.getFullYear() !== now.getFullYear() || date.getMonth() !== now.getMonth()) return false;
      }
      if (state.filters.period === "year") {
        var yDate = new Date(tx.occurredAt);
        if (yDate.getFullYear() !== now.getFullYear()) return false;
      }
      if (query) {
        var category = categoryById(tx.categoryId);
        var account = accountById(tx.accountId || tx.fromAccountId || tx.toAccountId);
        var hay = [tx.note, tx.type, account && account.name, category && categoryLabel(category), (tx.tags || []).join(" ")].join(" ").toLowerCase();
        if (hay.indexOf(query) < 0) return false;
      }
      return true;
    });
    rows.sort(function (a, b) {
      return state.filters.sort === "oldest" ? new Date(a.occurredAt) - new Date(b.occurredAt) : new Date(b.occurredAt) - new Date(a.occurredAt);
    });
    return rows;
  }

  function renderTransactionsPage() {
    return [
      '<div class="page">',
      '<div class="page-head"><h2>' + h(t("nav.transactions")) + '</h2><div class="toolbar"><button class="button primary" type="button" data-action="quickExpense">' + h(t("action.addExpense")) + '</button><button class="button" type="button" data-action="modal" data-modal="transaction" data-type="income">' + h(t("action.addIncome")) + "</button></div></div>",
      state.undo ? '<div class="tool-card"><div>' + h(t("transaction.deleted")) + '</div><button class="button" type="button" data-action="undoDelete">' + h(t("action.undo")) + "</button></div>" : "",
      renderTransactionFilters(),
      renderTransactionList(filteredTransactions(), false),
      "</div>"
    ].join("");
  }

  function renderTransactionFilters() {
    return '<div class="tool-card filter-grid"><label class="field-label"><span>' + h(t("action.search")) + '</span><input name="queryFilter" value="' + h(state.filters.query) + '" placeholder="' + h(t("action.search")) + '"></label><label class="field-label"><span>' + h(t("transaction.periodMonth")) + '</span><select name="periodFilter">' + options([["all", t("transaction.filtersAll")], ["month", t("transaction.periodMonth")], ["year", t("transaction.periodYear")]], state.filters.period) + '</select></label><label class="field-label"><span>' + h(t("field.category")) + '</span><select name="categoryFilter">' + categoryOptions("", state.filters.categoryId, true) + '</select></label><label class="field-label"><span>' + h(t("field.account")) + '</span><select name="accountFilter">' + accountOptions(state.filters.accountId, true) + '</select></label><label class="field-label"><span>' + h(t("field.member")) + '</span><select name="memberFilter">' + memberOptions(state.filters.memberId, true) + '</select></label><label class="field-label"><span>' + h(t("action.filter")) + '</span><select name="sortFilter">' + options([["newest", t("sort.newest")], ["oldest", t("sort.oldest")]], state.filters.sort) + "</select></label></div>";
  }

  function renderTransactionList(rows, compact) {
    if (!rows.length) return '<div class="empty-state">' + h(t("transaction.empty")) + "</div>";
    return '<div class="item-list">' + rows.map(function (tx) {
      var category = categoryById(tx.categoryId);
      var account = accountById(tx.accountId || tx.fromAccountId || tx.toAccountId);
      var member = memberById(tx.memberId);
      var sign = tx.type === "expense" || tx.type === "savingsContribution" ? "negative" : tx.type === "income" || tx.type === "savingsWithdrawal" ? "positive" : "";
      var subtitle = [formatDate(tx.occurredAt), account && account.name, category && categoryLabel(category), member && member.name].filter(Boolean).join(" · ");
      return '<article class="item-card"><button class="icon-button" type="button" data-action="modal" data-modal="transactionDetail" data-id="' + h(tx.id) + '" aria-label="' + h(t("transaction.details")) + '">' + h(tx.type.slice(0, 1).toUpperCase()) + '</button><div class="item-main"><div class="item-title">' + h(t("transaction." + tx.type)) + '</div><div class="item-subtitle">' + h(subtitle) + '</div></div><div class="item-actions"><div class="money ' + sign + '">' + h(formatMoney(tx.amount)) + '</div>' + (compact ? "" : '<button class="icon-button" type="button" data-action="modal" data-modal="transaction" data-id="' + h(tx.id) + '" aria-label="' + h(t("action.edit")) + '">E</button><button class="icon-button" type="button" data-action="deleteTransaction" data-id="' + h(tx.id) + '" aria-label="' + h(t("action.delete")) + '">X</button>') + "</div></article>";
    }).join("") + "</div>";
  }

  function renderPaymentList(mode, limit, standalone) {
    var workspace = currentWorkspace();
    if (!workspace) return "";
    var today = todayIso();
    var rows = workspaceRows("recurringPayments").filter(function (payment) {
      var status = recur.paymentStatus(payment, today, workspaceRows("paymentHistory"));
      if (mode === "overdue") return status === "overdue";
      if (mode === "upcoming") return status !== "overdue" && payment.status !== "completed" && payment.status !== "archived";
      return true;
    }).sort(function (a, b) { return recur.compareDateOnly(a.nextDate, b.nextDate); });
    if (limit) rows = rows.slice(0, limit);
    if (!rows.length) return standalone ? "" : '<div class="empty-state">' + h(t("payment.empty")) + "</div>";
    var list = '<div class="item-list">' + rows.map(renderPaymentCard).join("") + "</div>";
    if (!standalone) return list;
    return '<section class="section"><h3>' + h(t("section.overduePayments")) + "</h3>" + list + "</section>";
  }

  function renderPaymentCard(payment) {
    var status = recur.paymentStatus(payment, todayIso(), workspaceRows("paymentHistory"));
    return '<article class="item-card">' + iconBox("P") + '<div class="item-main"><div class="item-title">' + h(payment.name) + '</div><div class="item-subtitle">' + h(t("payment." + payment.paymentType)) + " · " + h(formatDate(payment.nextDate)) + '</div></div><div class="item-actions"><span class="status ' + h(status) + '">' + h(t("payment." + status)) + '</span><button class="icon-button" type="button" data-action="markPaid" data-id="' + h(payment.id) + '" aria-label="' + h(t("action.markPaid")) + '">✓</button></div></article>';
  }

  function renderPaymentsPage() {
    var rows = workspaceRows("recurringPayments").filter(function (item) { return item.status !== "archived"; }).sort(function (a, b) { return recur.compareDateOnly(a.nextDate, b.nextDate); });
    return '<div class="page"><div class="page-head"><h2>' + h(t("nav.payments")) + '</h2><button class="button primary" type="button" data-action="modal" data-modal="payment">' + h(t("action.addPayment")) + '</button></div>' + (rows.length ? '<div class="item-list">' + rows.map(function (payment) {
      var status = recur.paymentStatus(payment, todayIso(), workspaceRows("paymentHistory"));
      return '<article class="item-card">' + iconBox("P") + '<div class="item-main"><div class="item-title">' + h(payment.name) + '</div><div class="item-subtitle">' + h(t("payment." + payment.paymentType)) + " · " + h(formatMoney(payment.amount)) + " · " + h(formatDate(payment.nextDate)) + '</div></div><div class="item-actions"><span class="status ' + h(status) + '">' + h(t("payment." + status)) + '</span><button class="icon-button" type="button" data-action="markPaid" data-id="' + h(payment.id) + '" aria-label="' + h(t("action.markPaid")) + '">✓</button><button class="icon-button" type="button" data-action="skipPayment" data-id="' + h(payment.id) + '" aria-label="' + h(t("action.skipOccurrence")) + '">S</button><button class="icon-button" type="button" data-action="togglePayment" data-id="' + h(payment.id) + '" aria-label="' + h(payment.status === "paused" ? t("action.resume") : t("action.pause")) + '">' + (payment.status === "paused" ? "R" : "P") + '</button><button class="icon-button" type="button" data-action="modal" data-modal="payment" data-id="' + h(payment.id) + '" aria-label="' + h(t("action.edit")) + '">E</button></div></article>';
    }).join("") + "</div>" : '<div class="empty-state">' + h(t("payment.empty")) + "</div>") + "</div>";
  }

  function renderGoalList(rows, limit) {
    var list = (rows || currentFinancials().goalBalances).slice(0, limit || 999);
    if (!list.length) return '<div class="empty-state">' + h(t("goal.empty")) + "</div>";
    return '<div class="item-list">' + list.map(renderGoalCard).join("") + "</div>";
  }

  function renderGoalCard(row) {
    var goal = row.goal || row;
    var balance = row.balance || finance.savingsGoalBalance(goal, workspaceRows("savingsMovements"));
    var pct = goal.targetAmount && goal.targetAmount.minor > 0 ? Math.min(100, Math.round(balance.minor / goal.targetAmount.minor * 100)) : 0;
    return '<article class="item-card">' + iconBox("G") + '<div class="item-main"><div class="item-title">' + h(goal.name) + '</div><div class="item-subtitle">' + h(formatMoney(balance)) + " / " + h(formatMoney(goal.targetAmount)) + '</div><div class="progress" aria-label="' + h(t("goal.progress")) + '"><span style="--value:' + h(pct) + '%"></span></div></div><div class="item-actions"><button class="icon-button" type="button" data-action="modal" data-modal="goalMove" data-mode="contribution" data-id="' + h(goal.id) + '" aria-label="' + h(t("goal.contribute")) + '">+</button><button class="icon-button" type="button" data-action="modal" data-modal="goalMove" data-mode="withdrawal" data-id="' + h(goal.id) + '" aria-label="' + h(t("goal.withdraw")) + '">-</button><button class="icon-button" type="button" data-action="modal" data-modal="goal" data-id="' + h(goal.id) + '" aria-label="' + h(t("action.edit")) + '">E</button></div></article>';
  }

  function renderGoalsPage() {
    return '<div class="page"><div class="page-head"><h2>' + h(t("nav.goals")) + '</h2><button class="button primary" type="button" data-action="modal" data-modal="goal">' + h(t("action.addGoal")) + '</button></div>' + renderGoalList(currentFinancials().goalBalances) + "</div>";
  }

  function renderTopCategories() {
    var workspace = currentWorkspace();
    var grouped = finance.groupExpensesBy(workspaceRows("transactions").filter(function (tx) { return tx.workspaceId === workspace.id; }), function (tx) { return tx.categoryId; });
    var rows = Object.keys(grouped).map(function (categoryId) {
      var summary = finance.summarizeCurrencyMap(grouped[categoryId], workspace.baseCurrency, workspaceRows("exchangeRates"));
      return { category: categoryById(categoryId), summary: summary, value: summary.converted ? summary.converted.minor : 0 };
    }).sort(function (a, b) { return b.value - a.value; }).slice(0, 5);
    if (!rows.length) return '<div class="empty-state">' + h(t("transaction.empty")) + "</div>";
    var max = Math.max.apply(null, rows.map(function (row) { return row.value || 1; }));
    return '<div class="bar-list">' + rows.map(function (row) {
      var width = row.value ? Math.max(4, Math.round(row.value / max * 100)) : 4;
      return '<div class="bar-row"><div class="bar-row-head"><span>' + h(categoryLabel(row.category)) + '</span><span>' + h(formatSummary(row.summary, workspace.baseCurrency)) + '</span></div><div class="bar-track"><span style="--value:' + h(width) + '%"></span></div></div>';
    }).join("") + "</div>";
  }

  function renderMorePage() {
    return '<div class="page"><div class="page-head"><h2>' + h(t("nav.more")) + '</h2></div><div class="two-col"><section class="section"><div class="more-grid">' + MORE_SECTIONS.map(function (item) {
      return '<button class="button ' + (state.moreSection === item[0] ? "primary" : "") + '" type="button" data-action="moreSection" data-section="' + h(item[0]) + '">' + h(t(item[1])) + '</button>';
    }).join("") + '</div></section><section class="section">' + renderMoreSection() + "</section></div></div>";
  }

  function renderMoreSection() {
    if (state.moreSection === "accounts") return renderAccountsSection();
    if (state.moreSection === "categories") return renderCategoriesSection();
    if (state.moreSection === "reports") return renderReportsSection();
    if (state.moreSection === "family") return renderFamilySection();
    if (state.moreSection === "backup") return renderBackupSection();
    if (state.moreSection === "language") return renderLanguageSection();
    if (state.moreSection === "currencies") return renderCurrenciesSection();
    if (state.moreSection === "theme") return renderThemeSection();
    if (state.moreSection === "privacy") return renderPrivacySection();
    if (state.moreSection === "license") return renderLicenseSection();
    return renderAboutSection();
  }

  function renderAccountsSection() {
    return '<div class="page-head"><h3>' + h(t("section.accounts")) + '</h3><button class="button primary" type="button" data-action="modal" data-modal="account">' + h(t("action.add")) + '</button></div>' + renderAccountsList(currentFinancials().accountBalances);
  }

  function renderCategoriesSection() {
    var rows = workspaceRows("categories").sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    return '<div class="page-head"><h3>' + h(t("section.categories")) + '</h3><button class="button primary" type="button" data-action="modal" data-modal="category">' + h(t("action.add")) + '</button></div><div class="item-list">' + rows.map(function (category) {
      return '<article class="item-card">' + iconBox(category.icon || "C") + '<div class="item-main"><div class="item-title">' + h(categoryLabel(category)) + '</div><div class="item-subtitle">' + h(t("transaction." + category.kind)) + (category.archived ? " · " + h(t("action.archive")) : "") + '</div></div><div class="item-actions">' + (category.systemKey ? "" : '<button class="icon-button" type="button" data-action="modal" data-modal="category" data-id="' + h(category.id) + '">E</button>') + '<button class="icon-button" type="button" data-action="archiveCategory" data-id="' + h(category.id) + '">A</button></div></article>';
    }).join("") + "</div>";
  }

  function renderReportsSection() {
    var workspace = currentWorkspace();
    var now = new Date();
    var current = finance.monthlyIncomeExpense(workspace, workspaceRows("transactions"), now.getFullYear(), now.getMonth(), workspaceRows("exchangeRates"));
    var prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    var prev = finance.monthlyIncomeExpense(workspace, workspaceRows("transactions"), prevDate.getFullYear(), prevDate.getMonth(), workspaceRows("exchangeRates"));
    return '<h3>' + h(t("section.reports")) + '</h3><div class="reports-grid">' + renderMonthStats(current, workspace.baseCurrency) + '<article class="tool-card"><strong>' + h(t("reports.previousCompare")) + '</strong><span class="muted">' + h(t("reports.monthExpense")) + ": " + h(formatSummary(prev.expense, workspace.baseCurrency)) + '</span></article><article class="tool-card"><strong>' + h(t("reports.byCategory")) + '</strong>' + renderTopCategories() + '</article><article class="tool-card"><strong>' + h(t("reports.byAccount")) + '</strong>' + renderAccountsList(currentFinancials().accountBalances, 6) + "</article></div>";
  }

  function renderFamilySection() {
    var workspace = currentWorkspace();
    if (!workspace || workspace.kind !== "family") return '<div class="tool-card">' + h(t("workspace.familyHint")) + '</div>';
    var rows = workspaceRows("familyMembers");
    return '<div class="page-head"><h3>' + h(t("section.familyMembers")) + '</h3><button class="button primary" type="button" data-action="modal" data-modal="member">' + h(t("action.add")) + '</button></div><div class="item-list">' + rows.map(function (member) {
      return '<article class="item-card">' + iconBox("U") + '<div class="item-main"><div class="item-title">' + h(member.name) + '</div><div class="item-subtitle">' + h(member.color || "") + '</div></div><button class="icon-button" type="button" data-action="modal" data-modal="member" data-id="' + h(member.id) + '">E</button></article>';
    }).join("") + "</div>";
  }

  function renderBackupSection() {
    return '<h3>' + h(t("section.backup")) + '</h3><div class="tool-card"><p class="muted">' + h(t("backup.warning")) + '</p><button class="button primary" type="button" data-action="exportBackup">' + h(t("backup.exportAll")) + '</button><button class="button" type="button" data-action="exportCsv">' + h(t("backup.exportCsv")) + '</button><button class="button" type="button" data-action="pickBackup">' + h(t("backup.importAll")) + '</button><button class="danger-button" type="button" data-action="clearData">' + h(t("action.clearData")) + "</button></div>";
  }

  function renderLanguageSection() {
    return '<h3>' + h(t("section.language")) + '</h3><div class="segmented">' + i18n.knownLocales().map(function (locale) {
      return '<button type="button" class="' + (state.locale === locale ? "active" : "") + '" data-action="language" data-locale="' + h(locale) + '">' + h(locale.toUpperCase()) + "</button>";
    }).join("") + "</div>";
  }

  function renderCurrenciesSection() {
    var workspace = currentWorkspace();
    var rows = workspaceRows("exchangeRates");
    return '<h3>' + h(t("section.currencies")) + '</h3><form id="rateForm" class="tool-card"><label class="field-label"><span>' + h(t("field.currency")) + '</span><select name="currency">' + currencyOptions(CURRENCIES.find(function (code) { return code !== workspace.baseCurrency; })) + '</select></label><label class="field-label"><span>' + h(t("field.rate")) + '</span><input name="rate" inputmode="decimal" placeholder="1.00"></label><button class="button primary" type="button" data-action="submitForm">' + h(t("action.save")) + '</button></form><div class="item-list">' + rows.map(function (rate) {
      return '<article class="item-card">' + iconBox(rate.currency) + '<div class="item-main"><div class="item-title">' + h(rate.currency + " → " + rate.baseCurrency) + '</div><div class="item-subtitle">' + h(String(rate.rate || rate.rateMicros / finance.RATE_SCALE)) + '</div></div><span class="meta">' + h(formatDate(rate.updatedAt)) + "</span></article>";
    }).join("") + "</div>";
  }

  function renderThemeSection() {
    return '<h3>' + h(t("section.theme")) + '</h3><div class="segmented">' + ["system", "light", "dark"].map(function (theme) {
      return '<button type="button" class="' + (state.theme === theme ? "active" : "") + '" data-action="theme" data-theme="' + h(theme) + '">' + h(t("theme." + theme)) + "</button>";
    }).join("") + "</div>";
  }

  function renderPrivacySection() {
    var estimate = state.storageEstimate ? t("privacy.storageEstimate", {
      usage: formatBytes(state.storageEstimate.usage || 0),
      quota: formatBytes(state.storageEstimate.quota || 0)
    }) : "";
    return '<h3>' + h(t("section.privacy")) + '</h3><div class="tool-card"><p>' + h(t("privacy.localOnly")) + '</p><p>' + h(t("privacy.noServer")) + '</p><p>' + h(t("privacy.browserRisk")) + '</p><p class="muted">' + h(estimate) + '</p><button class="button" type="button" data-action="storageEstimate">' + h(t("action.preview")) + '</button><button class="button" type="button" data-action="persistStorage">' + h(t("message.storagePersisted")) + "</button></div>";
  }

  function renderAboutSection() {
    return '<h3>' + h(t("section.about")) + '</h3><div class="tool-card"><p><strong>' + h(t("app.name")) + '</strong></p><p>' + h(t("privacy.localOnly")) + '</p><p>' + h(t("workspace.familyHint")) + '</p><p class="muted">' + h(t("app.version", { version: APP_VERSION })) + '</p></div>';
  }

  function renderLicenseSection() {
    return '<h3>' + h(t("section.license")) + '</h3><div class="tool-card"><button class="button" type="button" data-action="loadLicense">' + h(t("action.preview")) + '</button><pre class="meta">' + h(state.licenseText || "LICENSE") + "</pre></div>";
  }

  function formatBytes(value) {
    if (!value) return "0 B";
    var units = ["B", "KB", "MB", "GB"];
    var index = 0;
    var amount = value;
    while (amount >= 1024 && index < units.length - 1) {
      amount /= 1024;
      index += 1;
    }
    return new Intl.NumberFormat(state.regionalLocale, { maximumFractionDigits: 1 }).format(amount) + " " + units[index];
  }

  function renderOnboarding() {
    if (!state.onboarding) {
      state.onboarding = {
        step: 0,
        locale: state.locale || "uk",
        baseCurrency: "USD",
        regionalLocale: "en-US",
        firstDayOfWeek: 0,
        accounts: [],
        payments: []
      };
    }
    $("#app").innerHTML = '<div class="onboarding"><div class="onboarding-card"><div class="stepper">' + [0, 1, 2, 3, 4].map(function (step) {
      return '<span class="' + (step <= state.onboarding.step ? "active" : "") + '"></span>';
    }).join("") + '</div><h1>' + h(t("onboarding.title")) + '</h1>' + renderOnboardingStep() + "</div></div>";
  }

  function renderOnboardingStep() {
    var step = state.onboarding.step;
    if (step === 0) {
      return '<section class="section"><h3>' + h(t("onboarding.language")) + '</h3><div class="segmented"><button class="' + (state.locale === "uk" ? "active" : "") + '" type="button" data-action="onboardLanguage" data-locale="uk">Українська</button><button class="' + (state.locale === "en" ? "active" : "") + '" type="button" data-action="onboardLanguage" data-locale="en">English</button><button class="' + (state.locale === "ru" ? "active" : "") + '" type="button" data-action="onboardLanguage" data-locale="ru">Русский</button></div><button class="button primary" type="button" data-action="onboardNext">' + h(t("action.continue")) + "</button></section>";
    }
    if (step === 1) {
      return '<form id="onboardRegionForm" class="section"><h3>' + h(t("onboarding.region")) + '</h3><div class="form-grid"><label class="field-label"><span>' + h(t("field.baseCurrency")) + '</span><select name="baseCurrency">' + currencyOptions(state.onboarding.baseCurrency) + '</select></label><label class="field-label"><span>' + h(t("field.locale")) + '</span><select name="regionalLocale">' + options(LOCALES.map(function (item) { return [item.code, item.label]; }), state.onboarding.regionalLocale) + '</select></label><label class="field-label"><span>' + h(t("field.firstDay")) + '</span><select name="firstDayOfWeek">' + options([["0", t("weekday.sunday")], ["1", t("weekday.monday")]], String(state.onboarding.firstDayOfWeek)) + '</select></label></div><div class="toolbar"><button class="button" type="button" data-action="onboardBack">' + h(t("action.back")) + '</button><button class="button primary" type="button" data-action="submitForm">' + h(t("action.continue")) + "</button></div></form>";
    }
    if (step === 2) {
      return '<form id="onboardAccountForm" class="section"><h3>' + h(t("onboarding.accounts")) + '</h3><div class="form-grid"><label class="field-label"><span>' + h(t("field.name")) + '</span><input name="name" maxlength="80" placeholder="' + h(t("placeholder.accountName")) + '"></label><label class="field-label"><span>' + h(t("field.type")) + '</span><select name="fundType"><option value="cash">' + h(t("type.cash")) + '</option><option value="electronic">' + h(t("type.electronic")) + '</option></select></label><label class="field-label"><span>' + h(t("field.currency")) + '</span><select name="currency">' + currencyOptions(state.onboarding.baseCurrency) + '</select></label><label class="field-label"><span>' + h(t("field.amount")) + '</span><input name="amount" inputmode="decimal" placeholder="' + h(t("placeholder.amount")) + '"></label></div><div class="toolbar"><button class="button" type="button" data-action="submitForm">' + h(t("onboarding.addAccount")) + '</button></div></form><div class="item-list">' + state.onboarding.accounts.map(function (account, index) {
        return '<article class="item-card">' + iconBox(account.fundType === "cash" ? "C" : "E") + '<div class="item-main"><div class="item-title">' + h(account.name) + '</div><div class="item-subtitle">' + h(account.currency) + '</div></div><button class="icon-button" type="button" data-action="removeOnboardAccount" data-index="' + h(index) + '">X</button></article>';
      }).join("") + '</div><div class="toolbar"><button class="button" type="button" data-action="onboardBack">' + h(t("action.back")) + '</button><button class="button primary" type="button" data-action="onboardNext">' + h(t("action.continue")) + "</button></div>";
    }
    if (step === 3) {
      return '<form id="onboardPaymentForm" class="section"><h3>' + h(t("onboarding.payments")) + '</h3><div class="form-grid"><label class="field-label"><span>' + h(t("field.name")) + '</span><input name="name" maxlength="80" placeholder="' + h(t("placeholder.paymentName")) + '"></label><label class="field-label"><span>' + h(t("field.amount")) + '</span><input name="amount" inputmode="decimal" placeholder="' + h(t("placeholder.amount")) + '"></label><label class="field-label"><span>' + h(t("field.currency")) + '</span><select name="currency">' + currencyOptions(state.onboarding.baseCurrency) + '</select></label><label class="field-label"><span>' + h(t("field.dueDate")) + '</span><input name="nextDate" type="date" value="' + h(todayIso()) + '"></label></div><div class="toolbar"><button class="button" type="button" data-action="submitForm">' + h(t("onboarding.addPayment")) + '</button><button class="button" type="button" data-action="onboardSkip">' + h(t("action.skip")) + '</button></div></form><div class="item-list">' + state.onboarding.payments.map(function (payment, index) {
        return '<article class="item-card">' + iconBox("P") + '<div class="item-main"><div class="item-title">' + h(payment.name) + '</div><div class="item-subtitle">' + h(payment.currency) + " · " + h(payment.nextDate) + '</div></div><button class="icon-button" type="button" data-action="removeOnboardPayment" data-index="' + h(index) + '">X</button></article>';
      }).join("") + '</div><div class="toolbar"><button class="button" type="button" data-action="onboardBack">' + h(t("action.back")) + '</button><button class="button primary" type="button" data-action="onboardNext">' + h(t("action.continue")) + "</button></div>";
    }
    return '<section class="section"><h3>' + h(t("onboarding.privacy")) + '</h3><div class="tool-card"><p>' + h(t("onboarding.privacyText")) + '</p></div><div class="toolbar"><button class="button" type="button" data-action="onboardBack">' + h(t("action.back")) + '</button><button class="button primary" type="button" data-action="finishOnboarding">' + h(t("onboarding.ready")) + "</button></div></section>";
  }

  function renderModal() {
    var root = $("#modalRoot");
    if (!state.modal) {
      root.innerHTML = "";
      return;
    }
    var body = "";
    var title = "";
    if (state.modal.type === "transaction" || state.modal.type === "quickExpense") {
      title = state.modal.type === "quickExpense" ? t("action.quickExpense") : t("transaction.details");
      body = renderTransactionForm();
    } else if (state.modal.type === "transactionDetail") {
      title = t("transaction.details");
      body = renderTransactionDetail();
    } else if (state.modal.type === "account") {
      title = t("section.accounts");
      body = renderAccountForm();
    } else if (state.modal.type === "payment") {
      title = t("section.upcomingPayments");
      body = renderPaymentForm();
    } else if (state.modal.type === "goal") {
      title = t("section.goals");
      body = renderGoalForm();
    } else if (state.modal.type === "goalMove") {
      title = state.modal.mode === "withdrawal" ? t("goal.withdraw") : t("goal.contribute");
      body = renderGoalMoveForm();
    } else if (state.modal.type === "category") {
      title = t("section.categories");
      body = renderCategoryForm();
    } else if (state.modal.type === "member") {
      title = t("section.familyMembers");
      body = renderMemberForm();
    } else if (state.modal.type === "receipt") {
      title = t("field.receipt");
      body = renderReceiptView();
    } else if (state.modal.type === "backupPreview") {
      title = t("backup.importAll");
      body = renderBackupPreview();
    }
    root.innerHTML = '<div class="modal-backdrop" role="dialog" aria-modal="true"><div class="modal-sheet"><div class="modal-head"><h2>' + h(title) + '</h2><button class="icon-button" type="button" data-action="closeModal" aria-label="' + h(t("action.close")) + '">X</button></div><div class="modal-body">' + body + "</div></div></div>";
  }

  function renderTransactionForm() {
    var tx = state.modal.id ? state.data.transactions.find(function (item) { return item.id === state.modal.id; }) : null;
    var type = state.modal.txType || (tx && tx.type) || (state.modal.type === "quickExpense" ? "expense" : "expense");
    var account = accountById((tx && (tx.accountId || tx.fromAccountId)) || "");
    var currency = account ? account.currency : (currentWorkspace() && currentWorkspace().baseCurrency) || "USD";
    var amount = tx && tx.amount ? String(tx.amount.minor / Math.pow(10, finance.decimalsFor(tx.amount.currency))) : "";
    var isTransfer = type === "transfer";
    return '<form id="transactionForm" class="section"><input type="hidden" name="id" value="' + h(tx && tx.id) + '"><div class="form-grid"><label class="field-label"><span>' + h(t("field.type")) + '</span><select name="type">' + options([["expense", t("transaction.expense")], ["income", t("transaction.income")], ["transfer", t("transaction.transfer")], ["adjustment", t("transaction.adjustment")]], type) + '</select></label><label class="field-label"><span>' + h(t("field.amount")) + '</span><input name="amount" inputmode="decimal" required value="' + h(amount) + '"></label>' + (isTransfer ? '<label class="field-label"><span>' + h(t("field.fromAccount")) + '</span><select name="fromAccountId">' + accountOptions(tx && tx.fromAccountId, false) + '</select></label><label class="field-label"><span>' + h(t("field.toAccount")) + '</span><select name="toAccountId">' + accountOptions(tx && tx.toAccountId, false) + "</select></label>" : '<label class="field-label"><span>' + h(t("field.account")) + '</span><select name="accountId">' + accountOptions(tx && tx.accountId, false) + '</select></label><label class="field-label"><span>' + h(t("field.category")) + '</span><select name="categoryId">' + categoryOptions(type === "income" ? "income" : "expense", tx && tx.categoryId, false) + "</select></label>") + '<label class="field-label"><span>' + h(t("field.dateTime")) + '</span><input name="occurredAt" type="datetime-local" value="' + h(dateToLocalValue(tx && tx.occurredAt)) + '"></label><label class="field-label"><span>' + h(t("field.member")) + '</span><select name="memberId">' + memberOptions(tx && tx.memberId, false) + '</select></label></div><label class="field-label"><span>' + h(t("field.note")) + '</span><textarea name="note" maxlength="500">' + h(tx && tx.note) + '</textarea></label><label class="field-label"><span>' + h(t("field.tags")) + '</span><input name="tags" value="' + h((tx && tx.tags || []).join(" ")) + '"></label><label class="field-label"><span>' + h(t("field.receipt")) + '</span><input name="receipt" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"></label><div class="modal-actions"><button class="button primary" type="button" data-action="submitForm">' + h(t("action.save")) + '</button><button class="button" type="button" data-action="closeModal">' + h(t("action.cancel")) + "</button></div></form>";
  }

  function renderTransactionDetail() {
    var tx = state.data.transactions.find(function (item) { return item.id === state.modal.id; });
    if (!tx) return '<div class="empty-state">' + h(t("transaction.empty")) + "</div>";
    var attachment = state.data.attachments.find(function (item) { return item.id === tx.receiptAttachmentId; });
    return '<div class="tool-card"><strong>' + h(t("transaction." + tx.type)) + '</strong><div class="money">' + h(formatMoney(tx.amount)) + '</div><p class="muted">' + h(formatDate(tx.occurredAt, { dateStyle: "medium", timeStyle: "short" })) + '</p><p>' + h(tx.note || "") + '</p>' + (attachment ? '<button class="button" type="button" data-action="modal" data-modal="receipt" data-id="' + h(attachment.id) + '">' + h(t("field.receipt")) + "</button>" : '<p class="muted">' + h(t("transaction.noReceipt")) + "</p>") + '<div class="toolbar"><button class="button" type="button" data-action="modal" data-modal="transaction" data-id="' + h(tx.id) + '">' + h(t("action.edit")) + '</button><button class="danger-button" type="button" data-action="deleteTransaction" data-id="' + h(tx.id) + '">' + h(t("action.delete")) + "</button></div></div>";
  }

  function renderAccountForm() {
    var account = state.modal.id ? accountById(state.modal.id) : null;
    return '<form id="accountForm" class="section"><input type="hidden" name="id" value="' + h(account && account.id) + '"><div class="form-grid"><label class="field-label"><span>' + h(t("field.name")) + '</span><input name="name" required maxlength="80" value="' + h(account && account.name) + '"></label><label class="field-label"><span>' + h(t("field.type")) + '</span><select name="fundType">' + options([["cash", t("type.cash")], ["electronic", t("type.electronic")]], account && account.fundType || "electronic") + '</select></label><label class="field-label"><span>' + h(t("field.subtype")) + '</span><select name="subtype">' + options(ACCOUNT_SUBTYPES.map(function (item) { return [item, t("accountSubtype." + item)]; }), account && account.subtype || "other") + '</select></label><label class="field-label"><span>' + h(t("field.currency")) + '</span><select name="currency">' + currencyOptions(account && account.currency || currentWorkspace().baseCurrency) + '</select></label><label class="field-label"><span>' + h(t("field.openingBalance")) + '</span><input name="openingBalance" inputmode="decimal" value="' + h(account ? Math.abs(account.openingBalance.minor / Math.pow(10, finance.decimalsFor(account.currency))) : "0") + '"></label><label class="field-label"><span>' + h(t("field.color")) + '</span><input name="color" type="color" value="' + h(account && account.color || "#4f5b35") + '"></label></div><label class="field-label"><span>' + h(t("field.note")) + '</span><textarea name="note">' + h(account && account.note) + '</textarea></label><div class="modal-actions"><button class="button primary" type="button" data-action="submitForm">' + h(t("action.save")) + '</button><button class="button" type="button" data-action="closeModal">' + h(t("action.cancel")) + "</button></div></form>";
  }

  function renderPaymentForm() {
    var payment = state.modal.id ? state.data.recurringPayments.find(function (item) { return item.id === state.modal.id; }) : null;
    var currency = payment && payment.amount ? payment.amount.currency : currentWorkspace().baseCurrency;
    var amount = payment && payment.amount ? String(payment.amount.minor / Math.pow(10, finance.decimalsFor(currency))) : "";
    return '<form id="paymentForm" class="section"><input type="hidden" name="id" value="' + h(payment && payment.id) + '"><div class="form-grid"><label class="field-label"><span>' + h(t("field.name")) + '</span><input name="name" required maxlength="90" value="' + h(payment && payment.name) + '"></label><label class="field-label"><span>' + h(t("field.type")) + '</span><select name="paymentType">' + options(PAYMENT_TYPES.map(function (item) { return [item, t("payment." + item)]; }), payment && payment.paymentType || "subscription") + '</select></label><label class="field-label"><span>' + h(t("field.amount")) + '</span><input name="amount" inputmode="decimal" required value="' + h(amount) + '"></label><label class="field-label"><span>' + h(t("field.currency")) + '</span><select name="currency">' + currencyOptions(currency) + '</select></label><label class="field-label"><span>' + h(t("field.account")) + '</span><select name="accountId">' + accountOptions(payment && payment.accountId, false) + '</select></label><label class="field-label"><span>' + h(t("field.category")) + '</span><select name="categoryId">' + categoryOptions("expense", payment && payment.categoryId, false) + '</select></label><label class="field-label"><span>' + h(t("field.frequency")) + '</span><select name="frequency">' + options(FREQUENCIES.map(function (item) { return [item, t("frequency." + item)]; }), payment && payment.frequency || "monthly") + '</select></label><label class="field-label"><span>' + h(t("field.dueDate")) + '</span><input name="nextDate" type="date" value="' + h(payment && payment.nextDate || todayIso()) + '"></label><label class="field-label"><span>' + h(t("field.remindDays")) + '</span><input name="remindDays" type="number" min="0" max="60" value="' + h(payment && payment.remindDays != null ? payment.remindDays : 3) + '"></label></div><label class="field-label"><span>' + h(t("field.note")) + '</span><textarea name="note">' + h(payment && payment.note) + '</textarea></label><div class="modal-actions"><button class="button primary" type="button" data-action="submitForm">' + h(t("action.save")) + '</button><button class="button" type="button" data-action="closeModal">' + h(t("action.cancel")) + "</button></div></form>";
  }

  function renderGoalForm() {
    var goal = state.modal.id ? goalById(state.modal.id) : null;
    var currency = goal ? goal.currency : currentWorkspace().baseCurrency;
    var amount = goal ? String(goal.targetAmount.minor / Math.pow(10, finance.decimalsFor(currency))) : "";
    return '<form id="goalForm" class="section"><input type="hidden" name="id" value="' + h(goal && goal.id) + '"><div class="form-grid"><label class="field-label"><span>' + h(t("field.name")) + '</span><input name="name" required maxlength="90" value="' + h(goal && goal.name) + '"></label><label class="field-label"><span>' + h(t("field.targetAmount")) + '</span><input name="targetAmount" inputmode="decimal" required value="' + h(amount) + '"></label><label class="field-label"><span>' + h(t("field.currency")) + '</span><select name="currency">' + currencyOptions(currency) + '</select></label><label class="field-label"><span>' + h(t("field.color")) + '</span><input name="color" type="color" value="' + h(goal && goal.color || "#237c75") + '"></label></div><label class="field-label"><span>' + h(t("field.note")) + '</span><textarea name="note">' + h(goal && goal.note) + '</textarea></label><div class="modal-actions"><button class="button primary" type="button" data-action="submitForm">' + h(t("action.save")) + '</button><button class="button" type="button" data-action="closeModal">' + h(t("action.cancel")) + "</button></div></form>";
  }

  function renderGoalMoveForm() {
    var goal = goalById(state.modal.id);
    if (!goal) return "";
    return '<form id="goalMoveForm" class="section"><input type="hidden" name="goalId" value="' + h(goal.id) + '"><input type="hidden" name="mode" value="' + h(state.modal.mode) + '"><label class="field-label"><span>' + h(t("field.amount")) + '</span><input name="amount" required inputmode="decimal"></label><label class="field-label"><span>' + h(t("field.account")) + '</span><select name="accountId">' + accountOptions("", false) + '</select></label><label class="field-label"><span>' + h(t("field.note")) + '</span><textarea name="note"></textarea></label><div class="modal-actions"><button class="button primary" type="button" data-action="submitForm">' + h(t("action.save")) + '</button><button class="button" type="button" data-action="closeModal">' + h(t("action.cancel")) + "</button></div></form>";
  }

  function renderCategoryForm() {
    var category = state.modal.id ? categoryById(state.modal.id) : null;
    return '<form id="categoryForm" class="section"><input type="hidden" name="id" value="' + h(category && category.id) + '"><label class="field-label"><span>' + h(t("field.name")) + '</span><input name="name" required maxlength="60" value="' + h(category && category.name) + '"></label><label class="field-label"><span>' + h(t("field.type")) + '</span><select name="kind">' + options([["expense", t("transaction.expense")], ["income", t("transaction.income")]], category && category.kind || "expense") + '</select></label><label class="field-label"><span>' + h(t("field.icon")) + '</span><input name="icon" maxlength="16" value="' + h(category && category.icon || "dot") + '"></label><div class="modal-actions"><button class="button primary" type="button" data-action="submitForm">' + h(t("action.save")) + '</button><button class="button" type="button" data-action="closeModal">' + h(t("action.cancel")) + "</button></div></form>";
  }

  function renderMemberForm() {
    var member = state.modal.id ? memberById(state.modal.id) : null;
    return '<form id="memberForm" class="section"><input type="hidden" name="id" value="' + h(member && member.id) + '"><label class="field-label"><span>' + h(t("field.name")) + '</span><input name="name" required maxlength="60" value="' + h(member && member.name) + '"></label><label class="field-label"><span>' + h(t("field.color")) + '</span><input name="color" type="color" value="' + h(member && member.color || "#4f5b35") + '"></label><div class="modal-actions"><button class="button primary" type="button" data-action="submitForm">' + h(t("action.save")) + '</button><button class="button" type="button" data-action="closeModal">' + h(t("action.cancel")) + "</button></div></form>";
  }

  function renderReceiptView() {
    var attachment = state.data.attachments.find(function (item) { return item.id === state.modal.id; });
    if (!attachment || !attachment.blob) return '<div class="empty-state">' + h(t("transaction.noReceipt")) + "</div>";
    var url = URL.createObjectURL(attachment.blob);
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    return '<img class="receipt-full" src="' + h(url) + '" alt="' + h(t("field.receipt")) + '">';
  }

  function renderBackupPreview() {
    var data = state.modal && state.modal.restoreData;
    if (!data) return '<div class="empty-state">' + h(t("backup.invalid")) + "</div>";
    return '<div class="tool-card"><p>' + h(t("backup.preview", {
      workspaces: data.workspaces.length,
      transactions: data.transactions.length,
      attachments: data.attachments.length
    })) + '</p><button class="danger-button" type="button" data-action="confirmRestore">' + h(t("action.restore")) + '</button></div>';
  }

  function handleClick(event) {
    var modalSubmit = event.target.closest('#modalRoot button[type="submit"]');
    if (modalSubmit) {
      var modalForm = modalSubmit.closest("form");
      if (modalForm) {
        event.preventDefault();
        submitFormElement(modalForm);
        return;
      }
    }
    var target = event.target.closest("[data-action]");
    if (!target) return;
    var action = target.dataset.action;
    if (action === "page") {
      state.page = target.dataset.page;
      render();
    } else if (action === "workspace") {
      saveActiveWorkspace(target.dataset.id);
      render();
    } else if (action === "toggleHide") {
      state.hideAmounts = !state.hideAmounts;
      storageSet("gg_hide_amounts", String(state.hideAmounts));
      render();
    } else if (action === "quickExpense") {
      if (!workspaceRows("accounts").length) return toast(t("message.noAccount"));
      state.modal = { type: "quickExpense", txType: "expense" };
      render();
    } else if (action === "modal") {
      state.modal = { type: target.dataset.modal, id: target.dataset.id || "", txType: target.dataset.type || "", mode: target.dataset.mode || "" };
      render();
    } else if (action === "closeModal") {
      state.modal = null;
      render();
    } else if (action === "submitForm") {
      event.preventDefault();
      submitFormElement(target.closest("form"));
    } else if (action === "moreSection") {
      state.moreSection = target.dataset.section;
      storageSet("gg_more_section", state.moreSection);
      if (state.moreSection === "privacy") updateStorageEstimate(false);
      render();
    } else if (action === "language") {
      changeLanguage(target.dataset.locale);
    } else if (action === "theme") {
      state.theme = target.dataset.theme;
      storageSet("gg_theme", state.theme);
      applyTheme();
      render();
    } else if (action === "deleteTransaction") {
      deleteTransaction(target.dataset.id);
    } else if (action === "undoDelete") {
      undoDelete();
    } else if (action === "markPaid") {
      markPaymentPaid(target.dataset.id);
    } else if (action === "skipPayment") {
      skipPayment(target.dataset.id);
    } else if (action === "togglePayment") {
      togglePayment(target.dataset.id);
    } else if (action === "archiveCategory") {
      archiveCategory(target.dataset.id);
    } else if (action === "exportBackup") {
      exportBackup();
    } else if (action === "exportCsv") {
      exportCsv();
    } else if (action === "pickBackup") {
      $("#backupFileInput").click();
    } else if (action === "confirmRestore") {
      confirmRestore();
    } else if (action === "clearData") {
      clearData();
    } else if (action === "storageEstimate") {
      updateStorageEstimate(true);
    } else if (action === "persistStorage") {
      db.requestPersistence().then(function () { toast(t("message.storagePersisted")); });
    } else if (action === "loadLicense") {
      loadLicense();
    } else if (action === "applyUpdate") {
      if (state.waitingWorker) state.waitingWorker.postMessage({ type: "SKIP_WAITING" });
      window.location.reload();
    } else if (action.indexOf("onboard") === 0 || action === "finishOnboarding" || action.indexOf("removeOnboard") === 0) {
      handleOnboardingAction(action, target);
    }
  }

  function handleChange(event) {
    var target = event.target;
    if (target.name === "queryFilter") {
      state.filters.query = target.value;
      render();
    } else if (target.name === "periodFilter") {
      state.filters.period = target.value;
      render();
    } else if (target.name === "categoryFilter") {
      state.filters.categoryId = target.value;
      render();
    } else if (target.name === "accountFilter") {
      state.filters.accountId = target.value;
      render();
    } else if (target.name === "memberFilter") {
      state.filters.memberId = target.value;
      render();
    } else if (target.name === "sortFilter") {
      state.filters.sort = target.value;
      render();
    } else if (target.name === "type" && state.modal && (state.modal.type === "transaction" || state.modal.type === "quickExpense")) {
      state.modal.txType = target.value;
      render();
    } else if (target.id === "backupFileInput") {
      importBackupFile(target.files[0]);
      target.value = "";
    }
  }

  function handleSubmit(event) {
    var form = event.target;
    if (!form || !form.getAttribute("id")) return;
    event.preventDefault();
    submitFormElement(form);
  }

  function submitFormElement(form) {
    if (!form) return;
    var formId = form.getAttribute("id");
    var handlers = {
      transactionForm: saveTransaction,
      accountForm: saveAccount,
      paymentForm: savePayment,
      goalForm: saveGoal,
      goalMoveForm: saveGoalMove,
      categoryForm: saveCategory,
      memberForm: saveMember,
      rateForm: saveRate,
      onboardRegionForm: saveOnboardRegion,
      onboardAccountForm: addOnboardAccount,
      onboardPaymentForm: addOnboardPayment
    };
    if (handlers[formId]) handlers[formId](form);
  }

  function formData(form) {
    var data = {};
    new FormData(form).forEach(function (value, key) { data[key] = value; });
    return data;
  }

  function saveTransaction(form) {
    var data = formData(form);
    var workspace = currentWorkspace();
    var type = data.type || "expense";
    var account = accountById(data.accountId || data.fromAccountId);
    var targetAccount = accountById(data.toAccountId);
    if (!account) return toast(t("message.noAccount"));
    if (type === "transfer" && (!targetAccount || targetAccount.currency !== account.currency)) return toast(t("message.currencyMismatch"));
    var currency = account.currency;
    var amount;
    try {
      amount = finance.parseMoney(data.amount, currency, { allowNegative: type === "adjustment" });
      if (type !== "adjustment" && amount.minor <= 0) throw new Error("invalid-money");
    } catch (e) {
      return toast(t("message.invalidAmount"));
    }
    var existing = data.id ? state.data.transactions.find(function (item) { return item.id === data.id; }) : null;
    var tx = Object.assign({}, existing || {}, {
      id: data.id || db.createId("tx"),
      workspaceId: workspace.id,
      type: type,
      amount: amount,
      occurredAt: localValueToIso(data.occurredAt),
      note: String(data.note || "").trim(),
      tags: String(data.tags || "").split(/\s+/).filter(Boolean),
      memberId: data.memberId || "",
      categoryId: type === "transfer" ? "" : data.categoryId,
      accountId: type === "transfer" ? "" : data.accountId,
      fromAccountId: type === "transfer" ? data.fromAccountId : "",
      toAccountId: type === "transfer" ? data.toAccountId : "",
      targetAmount: type === "transfer" && targetAccount ? { minor: amount.minor, currency: targetAccount.currency } : null
    });
    db.put("transactions", tx).then(function (saved) {
      var file = form.elements.receipt && form.elements.receipt.files[0];
      if (!file) return saved;
      return processReceipt(file, saved.id).then(function (attachment) {
        if (saved.receiptAttachmentId) db.remove("attachments", saved.receiptAttachmentId);
        return db.put("attachments", attachment).then(function (stored) {
          saved.receiptAttachmentId = stored.id;
          return db.put("transactions", saved);
        });
      });
    }).then(afterMutation).then(function () {
      state.modal = null;
      toast(t("message.saved"));
      render();
    }).catch(function () {
      toast(t("message.error"));
    });
  }

  function processReceipt(file, transactionId) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return Promise.reject(new Error("unsupported"));
    if (file.size > 8 * 1024 * 1024) return Promise.reject(new Error("too-large"));
    return createImageBitmap(file).then(function (bitmap) {
      var max = 1600;
      var scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      var width = Math.max(1, Math.round(bitmap.width * scale));
      var height = Math.max(1, Math.round(bitmap.height * scale));
      var canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
      var thumbCanvas = document.createElement("canvas");
      var thumbScale = Math.min(1, 240 / Math.max(bitmap.width, bitmap.height));
      thumbCanvas.width = Math.max(1, Math.round(bitmap.width * thumbScale));
      thumbCanvas.height = Math.max(1, Math.round(bitmap.height * thumbScale));
      thumbCanvas.getContext("2d").drawImage(bitmap, 0, 0, thumbCanvas.width, thumbCanvas.height);
      return new Promise(function (resolve) {
        canvas.toBlob(function (blob) {
          thumbCanvas.toBlob(function (thumbBlob) {
            resolve({ blob: blob, thumbBlob: thumbBlob });
          }, "image/webp", 0.72);
        }, "image/webp", 0.82);
      }).then(function (blobs) {
        return {
          id: db.createId("att"),
          workspaceId: currentWorkspace().id,
          ownerId: transactionId,
          transactionId: transactionId,
          ownerType: "transaction",
          mimeType: "image/webp",
          size: blobs.blob.size,
          width: width,
          height: height,
          thumbnail: blobs.thumbBlob,
          blob: blobs.blob,
          createdAt: db.nowIso(),
          updatedAt: db.nowIso()
        };
      });
    });
  }

  function saveAccount(form) {
    var data = formData(form);
    var workspace = currentWorkspace();
    var amount;
    try {
      amount = finance.parseMoney(data.openingBalance || "0", data.currency, { allowNegative: true });
    } catch (e) {
      return toast(t("message.invalidAmount"));
    }
    var existing = data.id ? accountById(data.id) : null;
    db.put("accounts", Object.assign({}, existing || {}, {
      id: data.id || db.createId("account"),
      workspaceId: workspace.id,
      name: String(data.name || "").trim(),
      fundType: data.fundType,
      subtype: data.subtype,
      currency: data.currency,
      openingBalance: amount,
      icon: data.fundType === "cash" ? "cash" : "card",
      color: data.color || "",
      note: data.note || "",
      archived: false
    })).then(afterMutation).then(function () {
      state.modal = null;
      toast(t("message.saved"));
      render();
    });
  }

  function savePayment(form) {
    var data = formData(form);
    var workspace = currentWorkspace();
    var amount;
    try {
      amount = finance.parseMoney(data.amount, data.currency);
    } catch (e) {
      return toast(t("message.invalidAmount"));
    }
    var existing = data.id ? state.data.recurringPayments.find(function (item) { return item.id === data.id; }) : null;
    var anchorDay = Number(String(data.nextDate).slice(8, 10));
    db.put("recurringPayments", Object.assign({}, existing || {}, {
      id: data.id || db.createId("pay"),
      workspaceId: workspace.id,
      name: String(data.name || "").trim(),
      paymentType: data.paymentType,
      categoryId: data.categoryId,
      amount: amount,
      currency: data.currency,
      accountId: data.accountId,
      frequency: data.frequency,
      startDate: existing && existing.startDate || data.nextDate,
      nextDate: data.nextDate,
      anchorDay: anchorDay,
      remindDays: Number(data.remindDays || 3),
      autoRenew: true,
      note: data.note || "",
      status: existing && existing.status || "active"
    })).then(afterMutation).then(function () {
      state.modal = null;
      toast(t("message.saved"));
      render();
    });
  }

  function saveGoal(form) {
    var data = formData(form);
    var workspace = currentWorkspace();
    var amount;
    try {
      amount = finance.parseMoney(data.targetAmount, data.currency);
    } catch (e) {
      return toast(t("message.invalidAmount"));
    }
    var existing = data.id ? goalById(data.id) : null;
    db.put("savingsGoals", Object.assign({}, existing || {}, {
      id: data.id || db.createId("goal"),
      workspaceId: workspace.id,
      name: String(data.name || "").trim(),
      targetAmount: amount,
      currency: data.currency,
      icon: "goal",
      color: data.color || "",
      note: data.note || "",
      status: existing && existing.status || "active",
      priority: existing && existing.priority || 0
    })).then(afterMutation).then(function () {
      state.modal = null;
      toast(t("message.saved"));
      render();
    });
  }

  function saveGoalMove(form) {
    var data = formData(form);
    var workspace = currentWorkspace();
    var goal = goalById(data.goalId);
    var account = accountById(data.accountId);
    if (!goal || !account) return toast(t("message.required"));
    if (goal.currency !== account.currency) return toast(t("message.currencyMismatch"));
    var amount;
    try {
      amount = finance.parseMoney(data.amount, account.currency);
      if (amount.minor <= 0) throw new Error("invalid");
    } catch (e) {
      return toast(t("message.invalidAmount"));
    }
    var type = data.mode === "withdrawal" ? "savingsWithdrawal" : "savingsContribution";
    var tx = {
      id: db.createId("tx"),
      workspaceId: workspace.id,
      type: type,
      amount: amount,
      accountId: account.id,
      goalId: goal.id,
      categoryId: "",
      occurredAt: new Date().toISOString(),
      note: data.note || "",
      tags: []
    };
    var movement = {
      id: db.createId("move"),
      workspaceId: workspace.id,
      goalId: goal.id,
      accountId: account.id,
      transactionId: tx.id,
      type: data.mode === "withdrawal" ? "withdrawal" : "contribution",
      amount: { minor: amount.minor, currency: goal.currency },
      occurredAt: tx.occurredAt,
      note: data.note || ""
    };
    db.put("transactions", tx).then(function () { return db.put("savingsMovements", movement); }).then(afterMutation).then(function () {
      state.modal = null;
      toast(t("message.saved"));
      render();
    });
  }

  function saveCategory(form) {
    var data = formData(form);
    var workspace = currentWorkspace();
    var existing = data.id ? categoryById(data.id) : null;
    db.put("categories", Object.assign({}, existing || {}, {
      id: data.id || db.createId("cat"),
      workspaceId: workspace.id,
      kind: data.kind,
      systemKey: "",
      name: String(data.name || "").trim(),
      icon: data.icon || "dot",
      color: "",
      archived: false,
      order: existing && existing.order || workspaceRows("categories").length + 1
    })).then(afterMutation).then(function () {
      state.modal = null;
      toast(t("message.saved"));
      render();
    });
  }

  function saveMember(form) {
    var data = formData(form);
    var workspace = currentWorkspace();
    var existing = data.id ? memberById(data.id) : null;
    db.put("familyMembers", Object.assign({}, existing || {}, {
      id: data.id || db.createId("member"),
      workspaceId: workspace.id,
      name: String(data.name || "").trim(),
      color: data.color || "#4f5b35",
      icon: "user",
      avatarAttachmentId: ""
    })).then(afterMutation).then(function () {
      state.modal = null;
      toast(t("message.saved"));
      render();
    });
  }

  function saveRate(form) {
    var data = formData(form);
    var workspace = currentWorkspace();
    var micros;
    try {
      micros = finance.parseExchangeRate(data.rate);
    } catch (e) {
      return toast(t("message.invalidAmount"));
    }
    var existing = workspaceRows("exchangeRates").find(function (rate) { return rate.currency === data.currency && rate.baseCurrency === workspace.baseCurrency; });
    db.put("exchangeRates", Object.assign({}, existing || {}, {
      id: existing && existing.id || db.createId("rate"),
      workspaceId: workspace.id,
      currency: data.currency,
      baseCurrency: workspace.baseCurrency,
      rate: String(data.rate),
      rateMicros: micros,
      archived: false
    })).then(afterMutation).then(function () {
      toast(t("message.saved"));
      render();
    });
  }

  function afterMutation() {
    return reloadData();
  }

  function deleteTransaction(id) {
    var tx = state.data.transactions.find(function (item) { return item.id === id; });
    if (!tx) return;
    if (!window.confirm(t("message.confirmDelete"))) return;
    var attachments = state.data.attachments.filter(function (item) { return item.transactionId === id || item.ownerId === id; });
    var movements = state.data.savingsMovements.filter(function (item) { return item.transactionId === id; });
    state.undo = { tx: tx, attachments: attachments, movements: movements };
    db.deleteTransactionCascade(id).then(afterMutation).then(function () {
      state.modal = null;
      toast(t("transaction.deleted"));
      render();
    });
  }

  function undoDelete() {
    if (!state.undo) return;
    db.put("transactions", state.undo.tx)
      .then(function () { return db.bulkPut("attachments", state.undo.attachments); })
      .then(function () { return db.bulkPut("savingsMovements", state.undo.movements); })
      .then(afterMutation)
      .then(function () {
        state.undo = null;
        toast(t("message.saved"));
        render();
      });
  }

  function markPaymentPaid(id) {
    if (state.busyPayments[id]) return;
    state.busyPayments[id] = true;
    var payment = state.data.recurringPayments.find(function (item) { return item.id === id; });
    if (!payment) return;
    var key = recur.occurrenceKey(payment.id, payment.nextDate);
    var duplicate = state.data.paymentHistory.some(function (item) { return item.occurrenceKey === key && item.status === "paid"; });
    if (duplicate) {
      state.busyPayments[id] = false;
      return toast(t("payment.paidOnce"));
    }
    var tx = {
      id: db.createId("tx"),
      workspaceId: payment.workspaceId,
      type: "expense",
      amount: payment.amount,
      accountId: payment.accountId,
      categoryId: payment.categoryId,
      recurringPaymentId: payment.id,
      paymentOccurrenceKey: key,
      occurredAt: new Date(payment.nextDate + "T12:00:00").toISOString(),
      note: payment.name,
      tags: []
    };
    var history = {
      id: db.createId("hist"),
      workspaceId: payment.workspaceId,
      recurringPaymentId: payment.id,
      occurrenceKey: key,
      dueDate: payment.nextDate,
      paidTransactionId: tx.id,
      status: "paid",
      amount: payment.amount
    };
    var next = Object.assign({}, payment, {
      nextDate: recur.nextRecurringDate(payment.nextDate, payment.frequency, { anchorDay: payment.anchorDay })
    });
    db.put("transactions", tx)
      .then(function () { return db.put("paymentHistory", history); })
      .then(function () { return db.put("recurringPayments", next); })
      .then(afterMutation)
      .then(function () {
        state.busyPayments[id] = false;
        toast(t("message.saved"));
        render();
      }).catch(function () {
        state.busyPayments[id] = false;
        toast(t("payment.paidOnce"));
      });
  }

  function skipPayment(id) {
    var payment = state.data.recurringPayments.find(function (item) { return item.id === id; });
    if (!payment) return;
    var key = recur.occurrenceKey(payment.id, payment.nextDate);
    db.put("paymentHistory", {
      id: db.createId("hist"),
      workspaceId: payment.workspaceId,
      recurringPaymentId: payment.id,
      occurrenceKey: key,
      dueDate: payment.nextDate,
      status: "skipped"
    }).then(function () {
      return db.put("recurringPayments", Object.assign({}, payment, {
        nextDate: recur.nextRecurringDate(payment.nextDate, payment.frequency, { anchorDay: payment.anchorDay })
      }));
    }).then(afterMutation).then(function () {
      toast(t("message.saved"));
      render();
    });
  }

  function togglePayment(id) {
    var payment = state.data.recurringPayments.find(function (item) { return item.id === id; });
    if (!payment) return;
    db.put("recurringPayments", Object.assign({}, payment, {
      status: payment.status === "paused" ? "active" : "paused"
    })).then(afterMutation).then(render);
  }

  function archiveCategory(id) {
    var category = categoryById(id);
    if (!category) return;
    db.put("categories", Object.assign({}, category, { archived: !category.archived })).then(afterMutation).then(render);
  }

  function handleOnboardingAction(action, target) {
    if (action === "onboardLanguage") {
      state.onboarding.locale = target.dataset.locale;
      changeLanguage(target.dataset.locale, true);
    } else if (action === "onboardNext") {
      state.onboarding.step = Math.min(4, state.onboarding.step + 1);
      render();
    } else if (action === "onboardBack") {
      state.onboarding.step = Math.max(0, state.onboarding.step - 1);
      render();
    } else if (action === "onboardSkip") {
      state.onboarding.step = 4;
      render();
    } else if (action === "removeOnboardAccount") {
      state.onboarding.accounts.splice(Number(target.dataset.index), 1);
      render();
    } else if (action === "removeOnboardPayment") {
      state.onboarding.payments.splice(Number(target.dataset.index), 1);
      render();
    } else if (action === "finishOnboarding") {
      finishOnboarding();
    }
  }

  function saveOnboardRegion(form) {
    var data = formData(form);
    state.onboarding.baseCurrency = data.baseCurrency;
    state.onboarding.regionalLocale = data.regionalLocale;
    state.onboarding.firstDayOfWeek = Number(data.firstDayOfWeek || 0);
    state.regionalLocale = data.regionalLocale;
    state.onboarding.step = 2;
    render();
  }

  function addOnboardAccount(form) {
    var data = formData(form);
    if (!data.name) return toast(t("message.required"));
    try {
      finance.parseMoney(data.amount || "0", data.currency, { allowNegative: true });
    } catch (e) {
      return toast(t("message.invalidAmount"));
    }
    state.onboarding.accounts.push({
      name: data.name,
      fundType: data.fundType,
      currency: data.currency,
      amount: data.amount || "0"
    });
    form.reset();
    render();
  }

  function addOnboardPayment(form) {
    var data = formData(form);
    if (!data.name) return toast(t("message.required"));
    try {
      finance.parseMoney(data.amount || "0", data.currency);
    } catch (e) {
      return toast(t("message.invalidAmount"));
    }
    state.onboarding.payments.push({
      name: data.name,
      amount: data.amount,
      currency: data.currency,
      nextDate: data.nextDate || todayIso()
    });
    form.reset();
    render();
  }

  function finishOnboarding() {
    var personal = state.data.workspaces.find(function (item) { return item.kind === "personal"; });
    var family = state.data.workspaces.find(function (item) { return item.kind === "family"; });
    var updates = [personal, family].filter(Boolean).map(function (workspace) {
      return db.put("workspaces", Object.assign({}, workspace, {
        baseCurrency: state.onboarding.baseCurrency,
        locale: state.onboarding.regionalLocale,
        firstDayOfWeek: state.onboarding.firstDayOfWeek
      }));
    });
    Promise.all(updates).then(function () {
      var accountWrites = state.onboarding.accounts.map(function (item) {
        return db.put("accounts", {
          id: db.createId("account"),
          workspaceId: personal.id,
          name: item.name,
          fundType: item.fundType,
          subtype: item.fundType === "cash" ? "cashWallet" : "card",
          currency: item.currency,
          openingBalance: finance.parseMoney(item.amount || "0", item.currency, { allowNegative: true }),
          icon: item.fundType === "cash" ? "cash" : "card",
          color: "",
          note: "",
          archived: false
        });
      });
      return Promise.all(accountWrites);
    }).then(function () {
      return reloadData();
    }).then(function () {
      var personalAccounts = state.data.accounts.filter(function (item) { return item.workspaceId === personal.id; });
      var firstAccount = personalAccounts[0];
      var category = state.data.categories.find(function (item) { return item.workspaceId === personal.id && item.systemKey === "expense.subscriptions"; }) || firstCategory("expense");
      if (!firstAccount || !category) return [];
      return Promise.all(state.onboarding.payments.map(function (item) {
        var amount = finance.parseMoney(item.amount || "0", item.currency);
        return db.put("recurringPayments", {
          id: db.createId("pay"),
          workspaceId: personal.id,
          name: item.name,
          paymentType: "subscription",
          categoryId: category.id,
          amount: amount,
          currency: item.currency,
          accountId: firstAccount.id,
          frequency: "monthly",
          startDate: item.nextDate,
          nextDate: item.nextDate,
          anchorDay: Number(String(item.nextDate).slice(8, 10)),
          remindDays: 3,
          autoRenew: true,
          note: "",
          status: "active"
        });
      }));
    }).then(function () {
      state.onboardingDone = true;
      storageSet("gg_onboarding_done", "true");
      state.regionalLocale = state.onboarding.regionalLocale;
      state.onboarding = null;
      saveActiveWorkspace(personal.id);
      return reloadData();
    }).then(render);
  }

  function changeLanguage(locale, keepOnboarding) {
    i18n.loadLocale(locale).then(function () {
      i18n.setLocale(locale);
      state.locale = locale;
      state.regionalLocale = i18n.regionalLocale(locale);
      if (keepOnboarding && state.onboarding) state.onboarding.locale = locale;
      render();
    });
  }

  function exportBackup() {
    db.allData().then(function (payload) {
      return backup.prepareExport(payload, APP_VERSION);
    }).then(function (pkg) {
      download("fin-curator-backup-" + todayIso() + ".json", JSON.stringify(pkg, null, 2), "application/json");
    });
  }

  function exportCsv() {
    var csv = backup.transactionsToCsv(workspaceRows("transactions"), workspaceRows("accounts"), workspaceRows("categories"), workspaceRows("familyMembers"));
    download("fin-curator-transactions-" + todayIso() + ".csv", csv, "text/csv");
  }

  function download(filename, content, type) {
    var blob = new Blob([content], { type: type });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function importBackupFile(file) {
    if (!file) return;
    file.text().then(JSON.parse).then(function (pkg) {
      return backup.restorePackage(pkg);
    }).then(function (data) {
      db.validateImportData(data);
      state.modal = { type: "backupPreview", restoreData: data };
      render();
    }).catch(function () {
      toast(t("backup.invalid"));
    });
  }

  function confirmRestore() {
    var data = state.modal && state.modal.restoreData;
    if (!data) return;
    if (!window.confirm(t("message.confirmDelete"))) return;
    db.replaceAll(data).then(reloadData).then(function () {
      state.modal = null;
      toast(t("backup.restored"));
      render();
    });
  }

  function clearData() {
    var answer = window.prompt(t("message.confirmClear"));
    if (answer !== "DELETE") return;
    db.clearAll().then(function () {
      storageSet("gg_onboarding_done", "false");
      state.onboardingDone = false;
      return db.ensureDefaults({ baseCurrency: "USD", locale: "en-US" });
    }).then(reloadData).then(render);
  }

  function updateStorageEstimate(showToast) {
    db.storageEstimate().then(function (estimate) {
      state.storageEstimate = estimate;
      if (showToast) toast(t("message.saved"));
      render();
    });
  }

  function loadLicense() {
    fetch("LICENSE").then(function (response) { return response.text(); }).then(function (text) {
      state.licenseText = text;
      render();
    });
  }

  function initServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("sw.js").then(function (registration) {
      function watch(worker) {
        if (!worker) return;
        worker.addEventListener("statechange", function () {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            state.updateReady = true;
            state.waitingWorker = worker;
            render();
          }
        });
      }
      watch(registration.installing);
      registration.addEventListener("updatefound", function () { watch(registration.installing); });
      if (registration.waiting && navigator.serviceWorker.controller) {
        state.updateReady = true;
        state.waitingWorker = registration.waiting;
        render();
      }
    }).catch(function () {
      // Service worker is optional; app remains functional without it.
    });
  }

  function boot() {
    loadSettings();
    applyTheme();
    i18n.init(state.locale).then(function () {
      document.title = t("app.name");
      state.regionalLocale = i18n.regionalLocale(state.locale);
      return db.ensureDefaults({ baseCurrency: "USD", locale: state.regionalLocale });
    }).then(reloadData).then(function () {
      if (currentWorkspace()) state.regionalLocale = currentWorkspace().locale || state.regionalLocale;
      render();
      initServiceWorker();
      db.requestPersistence().catch(function () {});
    }).catch(function () {
      $("#app").innerHTML = '<div class="boot-screen">' + h(t("message.storageBlocked")) + "</div>";
    });
  }

  document.addEventListener("click", handleClick);
  document.addEventListener("change", handleChange);
  document.addEventListener("input", handleChange);
  document.addEventListener("submit", handleSubmit);
  window.addEventListener("online", render);
  window.addEventListener("offline", render);
  boot();
})();
