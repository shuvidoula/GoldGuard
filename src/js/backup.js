(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(root);
  else root.GGBackup = factory(root);
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  var BACKUP_KIND = "personal-financial-curator-backup";

  function cloneWithoutBlobs(value) {
    if (Array.isArray(value)) return value.map(cloneWithoutBlobs);
    if (value && typeof value === "object") {
      var out = {};
      Object.keys(value).forEach(function (key) {
        if (key !== "blob" && key !== "thumbnail") out[key] = cloneWithoutBlobs(value[key]);
      });
      return out;
    }
    return value;
  }

  function blobToDataUrl(blob) {
    if (!blob) return Promise.resolve("");
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || "")); };
      reader.onerror = function () { reject(reader.error || new Error("blob-read-failed")); };
      reader.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    if (!dataUrl) return null;
    var parts = String(dataUrl).split(",");
    var meta = parts[0] || "";
    var mimeMatch = meta.match(/data:([^;]+);base64/);
    var mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
    var raw = atob(parts[1] || "");
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function sha256(text) {
    if (root && root.crypto && root.crypto.subtle && root.TextEncoder) {
      return root.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (hash) {
        return Array.prototype.map.call(new Uint8Array(hash), function (byte) {
          return byte.toString(16).padStart(2, "0");
        }).join("");
      });
    }
    if (typeof require === "function") {
      var crypto = require("node:crypto");
      return Promise.resolve(crypto.createHash("sha256").update(text).digest("hex"));
    }
    var h = 2166136261;
    for (var i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
    }
    return Promise.resolve((h >>> 0).toString(16));
  }

  function prepareExport(data, appVersion) {
    var safeData = cloneWithoutBlobs(data);
    var attachments = data.attachments || [];
    return Promise.all(attachments.map(function (attachment, index) {
      return Promise.all([blobToDataUrl(attachment.blob), blobToDataUrl(attachment.thumbnail)]).then(function (urls) {
        safeData.attachments[index] = Object.assign({}, safeData.attachments[index], {
          blobDataUrl: urls[0],
          thumbnailDataUrl: urls[1]
        });
      });
    })).then(function () {
      var backup = {
        kind: BACKUP_KIND,
        schemaVersion: data.schemaVersion || 1,
        appVersion: appVersion || "0.1.0",
        createdAt: new Date().toISOString(),
        data: safeData
      };
      return sha256(JSON.stringify(backup)).then(function (hash) {
        backup.integrity = { alg: "SHA-256", hash: hash };
        return backup;
      });
    });
  }

  function restorePackage(packageData) {
    if (!packageData || packageData.kind !== BACKUP_KIND || !packageData.data) {
      return Promise.reject(new Error("invalid-backup"));
    }
    var integrity = packageData.integrity;
    var withoutIntegrity = Object.assign({}, packageData);
    delete withoutIntegrity.integrity;
    return sha256(JSON.stringify(withoutIntegrity)).then(function (hash) {
      if (integrity && integrity.hash && integrity.hash !== hash) throw new Error("backup-integrity-failed");
      var data = cloneWithoutBlobs(packageData.data);
      data.attachments = (data.attachments || []).map(function (attachment) {
        var next = Object.assign({}, attachment);
        if (next.blobDataUrl) next.blob = dataUrlToBlob(next.blobDataUrl);
        if (next.thumbnailDataUrl) next.thumbnail = dataUrlToBlob(next.thumbnailDataUrl);
        delete next.blobDataUrl;
        delete next.thumbnailDataUrl;
        return next;
      });
      return data;
    });
  }

  function csvEscape(value) {
    var text = String(value == null ? "" : value);
    if (/[",\n]/.test(text)) return "\"" + text.replace(/"/g, "\"\"") + "\"";
    return text;
  }

  function transactionsToCsv(transactions, accounts, categories, members) {
    var accountMap = {};
    var categoryMap = {};
    var memberMap = {};
    (accounts || []).forEach(function (item) { accountMap[item.id] = item.name; });
    (categories || []).forEach(function (item) { categoryMap[item.id] = item.systemKey || item.name; });
    (members || []).forEach(function (item) { memberMap[item.id] = item.name; });
    var rows = [["id", "date", "type", "amount_minor", "currency", "account", "category", "member", "note", "tags"]];
    (transactions || []).forEach(function (tx) {
      rows.push([
        tx.id,
        tx.occurredAt,
        tx.type,
        tx.amount ? tx.amount.minor : "",
        tx.amount ? tx.amount.currency : "",
        accountMap[tx.accountId || tx.fromAccountId || ""] || "",
        categoryMap[tx.categoryId || ""] || "",
        memberMap[tx.memberId || ""] || "",
        tx.note || "",
        (tx.tags || []).join(" ")
      ]);
    });
    return rows.map(function (row) { return row.map(csvEscape).join(","); }).join("\n");
  }

  return {
    BACKUP_KIND: BACKUP_KIND,
    prepareExport: prepareExport,
    restorePackage: restorePackage,
    transactionsToCsv: transactionsToCsv,
    sha256: sha256
  };
});
