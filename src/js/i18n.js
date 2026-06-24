(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(root);
  else root.GGI18n = factory(root);
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  var SUPPORTED = ["uk", "en", "ru"];
  var FALLBACK = "uk";
  var dictionaries = {};
  var currentLocale = FALLBACK;

  function localeToHtml(locale) {
    if (locale === "uk") return "uk";
    if (locale === "ru") return "ru";
    return "en";
  }

  function regionalLocale(locale) {
    if (locale === "uk") return "uk-UA";
    if (locale === "ru") return "ru-RU";
    return "en-US";
  }

  function interpolate(text, vars) {
    return String(text || "").replace(/\{([a-zA-Z0-9_]+)\}/g, function (_, key) {
      return vars && Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : "";
    });
  }

  function loadLocale(locale) {
    if (dictionaries[locale]) return Promise.resolve(dictionaries[locale]);
    return fetch("src/i18n/locales/" + locale + ".json", { cache: "no-cache" })
      .then(function (response) {
        if (!response.ok) throw new Error("locale-load-failed");
        return response.json();
      })
      .then(function (dict) {
        dictionaries[locale] = dict;
        return dict;
      });
  }

  function init(locale) {
    var wanted = SUPPORTED.indexOf(locale) >= 0 ? locale : FALLBACK;
    return Promise.all([loadLocale(FALLBACK), loadLocale(wanted)]).then(function () {
      setLocale(wanted);
      return wanted;
    });
  }

  function setLocale(locale) {
    currentLocale = SUPPORTED.indexOf(locale) >= 0 ? locale : FALLBACK;
    if (root && root.document) root.document.documentElement.lang = localeToHtml(currentLocale);
    try {
      if (root && root.localStorage) root.localStorage.setItem("gg_locale", currentLocale);
    } catch (e) {
      // UI preference only; failure is non-fatal.
    }
    return currentLocale;
  }

  function getLocale() {
    return currentLocale;
  }

  function t(key, vars) {
    var dict = dictionaries[currentLocale] || {};
    var fallback = dictionaries[FALLBACK] || {};
    return interpolate(dict[key] || fallback[key] || key, vars || {});
  }

  function plural(baseKey, count, vars) {
    var rule = "many";
    try {
      rule = new Intl.PluralRules(regionalLocale(currentLocale)).select(Number(count));
    } catch (e) {
      rule = Number(count) === 1 ? "one" : "many";
    }
    if (rule !== "one" && rule !== "few" && rule !== "many") rule = "many";
    return t(baseKey + "." + rule, Object.assign({ count: count }, vars || {}));
  }

  function knownLocales() {
    return SUPPORTED.slice();
  }

  return {
    SUPPORTED: SUPPORTED,
    FALLBACK: FALLBACK,
    init: init,
    loadLocale: loadLocale,
    setLocale: setLocale,
    getLocale: getLocale,
    regionalLocale: regionalLocale,
    t: t,
    plural: plural,
    knownLocales: knownLocales
  };
});
