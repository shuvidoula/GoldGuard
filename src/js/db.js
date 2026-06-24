(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GGDB = factory(root);
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  var DB_NAME = "personal_financial_curator";
  var SCHEMA_VERSION = 1;
  var STORE_NAMES = [
    "meta",
    "workspaces",
    "familyMembers",
    "accounts",
    "categories",
    "transactions",
    "attachments",
    "savingsGoals",
    "savingsMovements",
    "recurringPayments",
    "paymentHistory",
    "exchangeRates"
  ];

  var EXPENSE_CATEGORIES = [
    "groceries", "cafe", "transport", "housing", "utilities", "subscriptions",
    "health", "education", "clothes", "shopping", "entertainment", "travel",
    "kids", "pets", "gifts", "taxes", "debts", "insurance", "other"
  ];
  var INCOME_CATEGORIES = [
    "salary", "freelance", "business", "benefits", "gifts", "refunds",
    "investment", "other"
  ];
  var CATEGORY_ICONS = {
    groceries: "bag", cafe: "cup", transport: "car", housing: "home",
    utilities: "bolt", subscriptions: "cycle", health: "plus",
    education: "book", clothes: "shirt", shopping: "cart",
    entertainment: "play", travel: "plane", kids: "kid", pets: "paw",
    gifts: "gift", taxes: "tax", debts: "debt", insurance: "shield",
    other: "dot", salary: "brief", freelance: "pen", business: "store",
    benefits: "heart", refunds: "return", investment: "chart"
  };

  var dbPromise = null;

  function nowIso() {
    return new Date().toISOString();
  }

  function createId(prefix) {
    var id = root && root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
    return prefix ? prefix + "_" + id : id;
  }

  function createStore(db, name, indexes) {
    if (db.objectStoreNames.contains(name)) return;
    var store = db.createObjectStore(name, { keyPath: "id" });
    (indexes || []).forEach(function (index) {
      store.createIndex(index.name, index.keyPath, { unique: !!index.unique });
    });
  }

  function upgrade(db, oldVersion) {
    if (oldVersion < 1) {
      createStore(db, "meta");
      createStore(db, "workspaces", [{ name: "kind", keyPath: "kind" }]);
      createStore(db, "familyMembers", [{ name: "workspaceId", keyPath: "workspaceId" }]);
      createStore(db, "accounts", [{ name: "workspaceId", keyPath: "workspaceId" }]);
      createStore(db, "categories", [
        { name: "workspaceId", keyPath: "workspaceId" },
        { name: "systemKey", keyPath: "systemKey" }
      ]);
      createStore(db, "transactions", [
        { name: "workspaceId", keyPath: "workspaceId" },
        { name: "accountId", keyPath: "accountId" },
        { name: "categoryId", keyPath: "categoryId" },
        { name: "memberId", keyPath: "memberId" },
        { name: "occurredAt", keyPath: "occurredAt" },
        { name: "recurringPaymentId", keyPath: "recurringPaymentId" }
      ]);
      createStore(db, "attachments", [
        { name: "ownerId", keyPath: "ownerId" },
        { name: "transactionId", keyPath: "transactionId" }
      ]);
      createStore(db, "savingsGoals", [{ name: "workspaceId", keyPath: "workspaceId" }]);
      createStore(db, "savingsMovements", [
        { name: "workspaceId", keyPath: "workspaceId" },
        { name: "goalId", keyPath: "goalId" },
        { name: "transactionId", keyPath: "transactionId" }
      ]);
      createStore(db, "recurringPayments", [{ name: "workspaceId", keyPath: "workspaceId" }]);
      createStore(db, "paymentHistory", [
        { name: "workspaceId", keyPath: "workspaceId" },
        { name: "recurringPaymentId", keyPath: "recurringPaymentId" },
        { name: "occurrenceKey", keyPath: "occurrenceKey", unique: true }
      ]);
      createStore(db, "exchangeRates", [
        { name: "workspaceId", keyPath: "workspaceId" },
        { name: "currency", keyPath: "currency" }
      ]);
    }
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!root || !root.indexedDB) {
        reject(new Error("indexeddb-unavailable"));
        return;
      }
      var request = root.indexedDB.open(DB_NAME, SCHEMA_VERSION);
      request.onupgradeneeded = function (event) {
        upgrade(request.result, event.oldVersion || 0);
      };
      request.onsuccess = function () {
        resolve(request.result);
      };
      request.onerror = function () {
        reject(request.error || new Error("indexeddb-open-failed"));
      };
      request.onblocked = function () {
        reject(new Error("indexeddb-blocked"));
      };
    });
    return dbPromise;
  }

  function withStore(storeNames, mode, handler) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeNames, mode);
        var result;
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error || new Error("transaction-failed")); };
        tx.onabort = function () { reject(tx.error || new Error("transaction-aborted")); };
        result = handler(tx);
      });
    });
  }

  function requestToPromise(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error("request-failed")); };
    });
  }

  function getAll(storeName) {
    return withStore([storeName], "readonly", function (tx) {
      return requestToPromise(tx.objectStore(storeName).getAll());
    });
  }

  function get(storeName, id) {
    return withStore([storeName], "readonly", function (tx) {
      return requestToPromise(tx.objectStore(storeName).get(id));
    });
  }

  function put(storeName, item) {
    var next = Object.assign({}, item);
    var stamp = nowIso();
    if (!next.id) next.id = createId(storeName);
    if (!next.createdAt) next.createdAt = stamp;
    next.updatedAt = stamp;
    return withStore([storeName], "readwrite", function (tx) {
      tx.objectStore(storeName).put(next);
      return next;
    });
  }

  function bulkPut(storeName, items) {
    var stamp = nowIso();
    var nextItems = (items || []).map(function (item) {
      var next = Object.assign({}, item);
      if (!next.id) next.id = createId(storeName);
      if (!next.createdAt) next.createdAt = stamp;
      if (!next.updatedAt) next.updatedAt = stamp;
      return next;
    });
    return withStore([storeName], "readwrite", function (tx) {
      var store = tx.objectStore(storeName);
      nextItems.forEach(function (item) { store.put(item); });
      return nextItems;
    });
  }

  function remove(storeName, id) {
    return withStore([storeName], "readwrite", function (tx) {
      tx.objectStore(storeName).delete(id);
      return true;
    });
  }

  function clearStore(storeName) {
    return withStore([storeName], "readwrite", function (tx) {
      tx.objectStore(storeName).clear();
      return true;
    });
  }

  function where(storeName, predicate) {
    return getAll(storeName).then(function (items) {
      return items.filter(predicate);
    });
  }

  function seedCategories(workspaceId) {
    var order = 0;
    var rows = [];
    EXPENSE_CATEGORIES.forEach(function (key) {
      rows.push({
        id: workspaceId + "_expense_" + key,
        workspaceId: workspaceId,
        kind: "expense",
        systemKey: "expense." + key,
        name: "",
        icon: CATEGORY_ICONS[key] || "dot",
        color: "",
        archived: false,
        order: order += 1
      });
    });
    INCOME_CATEGORIES.forEach(function (key) {
      rows.push({
        id: workspaceId + "_income_" + key,
        workspaceId: workspaceId,
        kind: "income",
        systemKey: "income." + key,
        name: "",
        icon: CATEGORY_ICONS[key] || "dot",
        color: "",
        archived: false,
        order: order += 1
      });
    });
    return rows;
  }

  function createWorkspace(kind, baseCurrency, locale) {
    var stamp = nowIso();
    return {
      id: createId(kind),
      kind: kind,
      nameKey: "workspace." + kind,
      baseCurrency: baseCurrency || "USD",
      locale: locale || "en-US",
      dateFormat: "medium",
      firstDayOfWeek: locale === "en-US" ? 0 : 1,
      createdAt: stamp,
      updatedAt: stamp
    };
  }

  function ensureDefaults(options) {
    var opts = options || {};
    return getAll("workspaces").then(function (workspaces) {
      if (workspaces.length) return workspaces;
      var personal = createWorkspace("personal", opts.baseCurrency, opts.locale);
      var family = createWorkspace("family", opts.baseCurrency, opts.locale);
      var familyMembers = [
        { id: createId("member"), workspaceId: family.id, name: "Me", color: "#4f5b35", icon: "user", avatarAttachmentId: "", createdAt: nowIso(), updatedAt: nowIso() },
        { id: createId("member"), workspaceId: family.id, name: "Family", color: "#927044", icon: "users", avatarAttachmentId: "", createdAt: nowIso(), updatedAt: nowIso() }
      ];
      return withStore(["workspaces", "familyMembers", "categories", "meta"], "readwrite", function (tx) {
        tx.objectStore("workspaces").put(personal);
        tx.objectStore("workspaces").put(family);
        familyMembers.forEach(function (member) { tx.objectStore("familyMembers").put(member); });
        seedCategories(personal.id).concat(seedCategories(family.id)).forEach(function (category) {
          category.createdAt = nowIso();
          category.updatedAt = category.createdAt;
          tx.objectStore("categories").put(category);
        });
        tx.objectStore("meta").put({ id: "schema", schemaVersion: SCHEMA_VERSION, createdAt: nowIso(), updatedAt: nowIso() });
        return [personal, family];
      });
    }).then(function (workspaces) {
      return getAll("categories").then(function (categories) {
        var writes = [];
        workspaces.forEach(function (workspace) {
          var existing = categories.filter(function (category) { return category.workspaceId === workspace.id; });
          if (!existing.length) writes = writes.concat(seedCategories(workspace.id));
        });
        if (!writes.length) return workspaces;
        return bulkPut("categories", writes).then(function () { return workspaces; });
      });
    });
  }

  function allData() {
    var payload = {};
    return Promise.all(STORE_NAMES.map(function (storeName) {
      return getAll(storeName).then(function (items) { payload[storeName] = items; });
    })).then(function () {
      payload.schemaVersion = SCHEMA_VERSION;
      return payload;
    });
  }

  function validateImportData(data) {
    if (!data || typeof data !== "object") throw new Error("invalid-backup");
    if (Number(data.schemaVersion || 0) > SCHEMA_VERSION) throw new Error("unsupported-backup-version");
    STORE_NAMES.forEach(function (storeName) {
      if (!Array.isArray(data[storeName])) throw new Error("missing-store-" + storeName);
    });
    return true;
  }

  function replaceAll(data) {
    validateImportData(data);
    return withStore(STORE_NAMES, "readwrite", function (tx) {
      STORE_NAMES.forEach(function (storeName) {
        tx.objectStore(storeName).clear();
      });
      STORE_NAMES.forEach(function (storeName) {
        var store = tx.objectStore(storeName);
        data[storeName].forEach(function (item) {
          store.put(item);
        });
      });
      return true;
    });
  }

  function clearAll() {
    return withStore(STORE_NAMES, "readwrite", function (tx) {
      STORE_NAMES.forEach(function (storeName) { tx.objectStore(storeName).clear(); });
      return true;
    });
  }

  function deleteTransactionCascade(transactionId) {
    return Promise.all([
      getAll("attachments"),
      getAll("savingsMovements")
    ]).then(function (rows) {
      var attachments = rows[0].filter(function (item) {
        return item.transactionId === transactionId || item.ownerId === transactionId;
      });
      var movements = rows[1].filter(function (item) {
        return item.transactionId === transactionId;
      });
      return withStore(["transactions", "attachments", "savingsMovements"], "readwrite", function (tx) {
        tx.objectStore("transactions").delete(transactionId);
        attachments.forEach(function (item) { tx.objectStore("attachments").delete(item.id); });
        movements.forEach(function (item) { tx.objectStore("savingsMovements").delete(item.id); });
        return true;
      });
    });
  }

  function storageEstimate() {
    if (root && root.navigator && root.navigator.storage && root.navigator.storage.estimate) {
      return root.navigator.storage.estimate();
    }
    return Promise.resolve({ usage: 0, quota: 0 });
  }

  function requestPersistence() {
    if (root && root.navigator && root.navigator.storage && root.navigator.storage.persist) {
      return root.navigator.storage.persist();
    }
    return Promise.resolve(false);
  }

  function isStorageAvailable() {
    return openDb().then(function () { return true; }).catch(function () { return false; });
  }

  return {
    DB_NAME: DB_NAME,
    SCHEMA_VERSION: SCHEMA_VERSION,
    STORE_NAMES: STORE_NAMES,
    EXPENSE_CATEGORIES: EXPENSE_CATEGORIES,
    INCOME_CATEGORIES: INCOME_CATEGORIES,
    openDb: openDb,
    getAll: getAll,
    get: get,
    put: put,
    bulkPut: bulkPut,
    remove: remove,
    clearStore: clearStore,
    where: where,
    ensureDefaults: ensureDefaults,
    seedCategories: seedCategories,
    allData: allData,
    validateImportData: validateImportData,
    replaceAll: replaceAll,
    clearAll: clearAll,
    deleteTransactionCascade: deleteTransactionCascade,
    storageEstimate: storageEstimate,
    requestPersistence: requestPersistence,
    isStorageAvailable: isStorageAvailable,
    createId: createId,
    nowIso: nowIso
  };
});
