(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GGRecurrence = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function dateOnly(date) {
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  }

  function parseDate(value) {
    var parts = String(value || "").slice(0, 10).split("-").map(Number);
    if (parts.length !== 3 || parts.some(function (part) { return !Number.isFinite(part); })) return null;
    var date = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
    if (date.getFullYear() !== parts[0] || date.getMonth() !== parts[1] - 1 || date.getDate() !== parts[2]) return null;
    return date;
  }

  function daysInMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0).getDate();
  }

  function addDays(date, days) {
    var next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
  }

  function addMonthsClamped(date, months, anchorDay) {
    var year = date.getFullYear();
    var month = date.getMonth() + months;
    var target = new Date(year, month, 1, 12, 0, 0, 0);
    var day = Math.min(anchorDay || date.getDate(), daysInMonth(target.getFullYear(), target.getMonth()));
    target.setDate(day);
    return target;
  }

  function nextRecurringDate(currentIso, frequency, options) {
    var date = parseDate(currentIso);
    if (!date) throw new Error("invalid-date");
    var opts = options || {};
    var anchorDay = opts.anchorDay || date.getDate();
    if (frequency === "weekly") return dateOnly(addDays(date, 7));
    if (frequency === "biweekly") return dateOnly(addDays(date, 14));
    if (frequency === "monthly") return dateOnly(addMonthsClamped(date, 1, anchorDay));
    if (frequency === "quarterly") return dateOnly(addMonthsClamped(date, 3, anchorDay));
    if (frequency === "semiannual") return dateOnly(addMonthsClamped(date, 6, anchorDay));
    if (frequency === "yearly") return dateOnly(addMonthsClamped(date, 12, anchorDay));
    if (frequency === "custom") {
      if (opts.intervalUnit === "day") return dateOnly(addDays(date, Number(opts.intervalCount || 1)));
      if (opts.intervalUnit === "month") return dateOnly(addMonthsClamped(date, Number(opts.intervalCount || 1), anchorDay));
    }
    throw new Error("unsupported-frequency");
  }

  function compareDateOnly(leftIso, rightIso) {
    var left = parseDate(leftIso);
    var right = parseDate(rightIso);
    if (!left || !right) return 0;
    if (left.getTime() < right.getTime()) return -1;
    if (left.getTime() > right.getTime()) return 1;
    return 0;
  }

  function daysBetween(leftIso, rightIso) {
    var left = parseDate(leftIso);
    var right = parseDate(rightIso);
    if (!left || !right) return 0;
    return Math.round((right.getTime() - left.getTime()) / 86400000);
  }

  function occurrenceKey(paymentId, dueDate) {
    return paymentId + "::" + String(dueDate || "").slice(0, 10);
  }

  function paymentStatus(payment, todayIso, history) {
    if (!payment || payment.status === "paused") return "paused";
    var dueDate = payment.nextDate;
    var key = occurrenceKey(payment.id, dueDate);
    var found = (history || []).find(function (item) {
      return item.recurringPaymentId === payment.id && item.occurrenceKey === key && item.status === "paid";
    });
    if (found) return "paid";
    var delta = daysBetween(todayIso, dueDate);
    if (delta < 0) return "overdue";
    if (delta === 0) return "today";
    if (delta <= Number(payment.remindDays || 3)) return "soon";
    return "upcoming";
  }

  return {
    dateOnly: dateOnly,
    parseDate: parseDate,
    daysInMonth: daysInMonth,
    addMonthsClamped: addMonthsClamped,
    nextRecurringDate: nextRecurringDate,
    occurrenceKey: occurrenceKey,
    paymentStatus: paymentStatus,
    daysBetween: daysBetween,
    compareDateOnly: compareDateOnly
  };
});
