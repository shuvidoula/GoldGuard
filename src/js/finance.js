(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GGFinance = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CURRENCY_DECIMALS = {
    USD: 2, EUR: 2, GBP: 2, UAH: 2, PLN: 2, CZK: 2, RON: 2, MDL: 2,
    GEL: 2, AMD: 2, AZN: 2, KZT: 2, UZS: 2, RUB: 2, BYN: 2,
    JPY: 0, KRW: 0, CHF: 2, CAD: 2, AUD: 2, SEK: 2, NOK: 2, DKK: 2
  };
  var RATE_SCALE = 1000000;

  function decimalsFor(currency) {
    return Object.prototype.hasOwnProperty.call(CURRENCY_DECIMALS, currency) ? CURRENCY_DECIMALS[currency] : 2;
  }

  function pow10(count) {
    var value = 1;
    for (var i = 0; i < count; i += 1) value *= 10;
    return value;
  }

  function assertSafeInteger(value, label) {
    if (!Number.isSafeInteger(value)) throw new Error((label || "value") + "-not-safe-integer");
    return value;
  }

  function normalizeDecimalInput(input) {
    return String(input || "")
      .trim()
      .replace(/\s+/g, "")
      .replace(",", ".");
  }

  function parseMoney(input, currency, options) {
    var opts = options || {};
    var normalized = normalizeDecimalInput(input);
    var negative = normalized.charAt(0) === "-";
    if (negative) normalized = normalized.slice(1);
    if (!opts.allowNegative && negative) throw new Error("negative-not-allowed");
    if (!/^\d+(\.\d+)?$/.test(normalized)) throw new Error("invalid-money");
    var decimals = decimalsFor(currency);
    var parts = normalized.split(".");
    var whole = parts[0] || "0";
    var fraction = parts[1] || "";
    if (fraction.length > decimals) throw new Error("too-many-decimals");
    while (fraction.length < decimals) fraction += "0";
    var minorText = whole + fraction;
    var minor = Number(minorText || "0");
    if (!Number.isFinite(minor)) throw new Error("invalid-money");
    assertSafeInteger(minor, "money");
    return { minor: negative ? -minor : minor, currency: currency };
  }

  function parseExchangeRate(input) {
    var normalized = normalizeDecimalInput(input);
    if (!/^\d+(\.\d+)?$/.test(normalized)) throw new Error("invalid-rate");
    var parts = normalized.split(".");
    var whole = parts[0] || "0";
    var fraction = (parts[1] || "").slice(0, 6);
    while (fraction.length < 6) fraction += "0";
    var micros = Number(whole + fraction);
    if (!Number.isFinite(micros) || micros <= 0) throw new Error("invalid-rate");
    return assertSafeInteger(micros, "rate");
  }

  function formatMoney(money, locale, hidden) {
    if (!money) return "";
    if (hidden) return "••••";
    var decimals = decimalsFor(money.currency);
    var major = money.minor / pow10(decimals);
    return new Intl.NumberFormat(locale || "en-US", {
      style: "currency",
      currency: money.currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).format(major);
  }

  function emptyCurrencyMap() {
    return {};
  }

  function addToCurrencyMap(map, money, sign) {
    if (!money || !money.currency) return map;
    var next = map || emptyCurrencyMap();
    var value = Number(money.minor || 0) * (sign || 1);
    assertSafeInteger(value, "money");
    next[money.currency] = assertSafeInteger((next[money.currency] || 0) + value, "sum");
    return next;
  }

  function moneyFromMap(map) {
    return Object.keys(map || {}).sort().map(function (currency) {
      return { currency: currency, minor: map[currency] || 0 };
    });
  }

  function addCurrencyMaps() {
    var out = {};
    Array.prototype.slice.call(arguments).forEach(function (map) {
      Object.keys(map || {}).forEach(function (currency) {
        out[currency] = assertSafeInteger((out[currency] || 0) + map[currency], "sum");
      });
    });
    return out;
  }

  function rateFor(currency, baseCurrency, rates) {
    if (currency === baseCurrency) return RATE_SCALE;
    var found = (rates || []).find(function (rate) {
      return rate.currency === currency && rate.baseCurrency === baseCurrency && !rate.archived;
    });
    if (!found) return 0;
    if (Number.isSafeInteger(found.rateMicros)) return found.rateMicros;
    if (found.rate) return parseExchangeRate(found.rate);
    return 0;
  }

  function convertMoney(money, baseCurrency, rates) {
    if (!money) return null;
    if (money.currency === baseCurrency) return { minor: money.minor, currency: baseCurrency };
    var rateMicros = rateFor(money.currency, baseCurrency, rates);
    if (!rateMicros) return null;
    var fromDecimals = BigInt(pow10(decimalsFor(money.currency)));
    var baseDecimals = BigInt(pow10(decimalsFor(baseCurrency)));
    var numerator = BigInt(money.minor) * BigInt(rateMicros) * baseDecimals;
    var denominator = fromDecimals * BigInt(RATE_SCALE);
    var rounded = (numerator + denominator / BigInt(2)) / denominator;
    var value = Number(rounded);
    assertSafeInteger(value, "converted-money");
    return { minor: value, currency: baseCurrency };
  }

  function summarizeCurrencyMap(map, baseCurrency, rates) {
    var byCurrency = moneyFromMap(map);
    var missingCurrencies = [];
    var convertedMinor = 0;
    byCurrency.forEach(function (money) {
      var converted = convertMoney(money, baseCurrency, rates);
      if (!converted) missingCurrencies.push(money.currency);
      else convertedMinor = assertSafeInteger(convertedMinor + converted.minor, "converted-sum");
    });
    return {
      byCurrency: byCurrency,
      converted: missingCurrencies.length ? null : { minor: convertedMinor, currency: baseCurrency },
      missingCurrencies: missingCurrencies,
      convertedByManualRate: byCurrency.some(function (money) { return money.currency !== baseCurrency; })
    };
  }

  function amountForTransaction(tx) {
    return tx && tx.amount ? tx.amount : null;
  }

  function accountTransactionImpact(accountId, tx) {
    if (!tx || tx.voidedAt) return null;
    var amount = amountForTransaction(tx);
    if (!amount) return null;
    if (tx.type === "income" && tx.accountId === accountId) return { minor: amount.minor, currency: amount.currency };
    if (tx.type === "expense" && tx.accountId === accountId) return { minor: -amount.minor, currency: amount.currency };
    if (tx.type === "adjustment" && tx.accountId === accountId) return { minor: amount.minor, currency: amount.currency };
    if (tx.type === "savingsContribution" && tx.accountId === accountId) return { minor: -amount.minor, currency: amount.currency };
    if (tx.type === "savingsWithdrawal" && tx.accountId === accountId) return { minor: amount.minor, currency: amount.currency };
    if (tx.type === "transfer" && tx.fromAccountId === accountId) return { minor: -amount.minor, currency: amount.currency };
    if (tx.type === "transfer" && tx.toAccountId === accountId) {
      var target = tx.targetAmount || amount;
      return { minor: target.minor, currency: target.currency };
    }
    return null;
  }

  function accountBalance(account, transactions) {
    var map = {};
    addToCurrencyMap(map, account.openingBalance || { minor: 0, currency: account.currency }, 1);
    (transactions || []).forEach(function (tx) {
      var impact = accountTransactionImpact(account.id, tx);
      if (impact) addToCurrencyMap(map, impact, 1);
    });
    return { minor: map[account.currency] || 0, currency: account.currency };
  }

  function savingsGoalBalance(goal, movements) {
    var map = {};
    (movements || []).filter(function (movement) {
      return movement.goalId === goal.id && !movement.voidedAt;
    }).forEach(function (movement) {
      addToCurrencyMap(map, movement.amount, movement.type === "withdrawal" ? -1 : 1);
    });
    return { minor: map[goal.currency] || 0, currency: goal.currency };
  }

  function workspaceFinancials(workspace, accounts, transactions, goals, movements, rates) {
    var available = {};
    var cash = {};
    var electronic = {};
    var savings = {};
    var accountBalances = (accounts || []).filter(function (account) {
      return account.workspaceId === workspace.id && !account.archived;
    }).map(function (account) {
      var balance = accountBalance(account, transactions || []);
      addToCurrencyMap(available, balance, 1);
      addToCurrencyMap(account.fundType === "cash" ? cash : electronic, balance, 1);
      return { account: account, balance: balance };
    });
    var goalBalances = (goals || []).filter(function (goal) {
      return goal.workspaceId === workspace.id && goal.status !== "archived";
    }).map(function (goal) {
      var balance = savingsGoalBalance(goal, movements || []);
      addToCurrencyMap(savings, balance, 1);
      return { goal: goal, balance: balance };
    });
    var totalAssets = addCurrencyMaps(available, savings);
    return {
      accountBalances: accountBalances,
      goalBalances: goalBalances,
      available: summarizeCurrencyMap(available, workspace.baseCurrency, rates),
      savings: summarizeCurrencyMap(savings, workspace.baseCurrency, rates),
      totalAssets: summarizeCurrencyMap(totalAssets, workspace.baseCurrency, rates),
      cash: summarizeCurrencyMap(cash, workspace.baseCurrency, rates),
      electronic: summarizeCurrencyMap(electronic, workspace.baseCurrency, rates)
    };
  }

  function inMonth(iso, year, monthIndex) {
    var date = new Date(iso);
    return !Number.isNaN(date.getTime()) && date.getFullYear() === year && date.getMonth() === monthIndex;
  }

  function monthlyIncomeExpense(workspace, transactions, year, monthIndex, rates) {
    var income = {};
    var expense = {};
    (transactions || []).forEach(function (tx) {
      if (tx.workspaceId !== workspace.id || tx.voidedAt || !inMonth(tx.occurredAt, year, monthIndex)) return;
      if (tx.type === "income") addToCurrencyMap(income, tx.amount, 1);
      if (tx.type === "expense") addToCurrencyMap(expense, tx.amount, 1);
    });
    return {
      income: summarizeCurrencyMap(income, workspace.baseCurrency, rates),
      expense: summarizeCurrencyMap(expense, workspace.baseCurrency, rates)
    };
  }

  function groupExpensesBy(transactions, keyGetter) {
    var result = {};
    (transactions || []).forEach(function (tx) {
      if (tx.type !== "expense" || tx.voidedAt) return;
      var key = keyGetter(tx) || "unknown";
      if (!result[key]) result[key] = {};
      addToCurrencyMap(result[key], tx.amount, 1);
    });
    return result;
  }

  return {
    CURRENCY_DECIMALS: CURRENCY_DECIMALS,
    RATE_SCALE: RATE_SCALE,
    decimalsFor: decimalsFor,
    parseMoney: parseMoney,
    parseExchangeRate: parseExchangeRate,
    formatMoney: formatMoney,
    addToCurrencyMap: addToCurrencyMap,
    addCurrencyMaps: addCurrencyMaps,
    moneyFromMap: moneyFromMap,
    summarizeCurrencyMap: summarizeCurrencyMap,
    convertMoney: convertMoney,
    accountBalance: accountBalance,
    savingsGoalBalance: savingsGoalBalance,
    workspaceFinancials: workspaceFinancials,
    monthlyIncomeExpense: monthlyIncomeExpense,
    groupExpensesBy: groupExpensesBy
  };
});
