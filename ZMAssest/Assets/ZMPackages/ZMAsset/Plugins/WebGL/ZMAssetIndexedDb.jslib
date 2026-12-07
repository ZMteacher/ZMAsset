mergeInto(LibraryManager.library, {
  ZMAssetIndexedDbGet__deps: ['$ZMAssetIndexedDb'],
  ZMAssetIndexedDbGet: function (databaseNamePtr, keyPtr, requestId, success, error) {
    // IL2CPP 传入的 UTF-8 指针只保证在本次原生调用期间有效；回调触发时
    // 原内存可能已经复用，因此所有输入必须在进入异步边界前复制为 JS 字符串。
    var databaseName = UTF8ToString(databaseNamePtr);
    var key = UTF8ToString(keyPtr);
    ZMAssetIndexedDb.request(databaseName, 'get', key, null, requestId, success, error, function (db) {
      try {
        var request = db.transaction('metadata', 'readonly').objectStore('metadata').get(key);
        request.onsuccess = function () {
          var valuePtr = 0;
          try {
            var value = request.result;
            valuePtr = value === undefined ? 0 : stringToNewUTF8(value);
          } catch (allocError) {
            ZMAssetIndexedDb.fail(requestId, error, allocError);
            return;
          }
          try { {{{ makeDynCall('vii', 'success') }}}(requestId, valuePtr); }
          finally { if (valuePtr) _free(valuePtr); }
        };
        request.onerror = function () { ZMAssetIndexedDb.fail(requestId, error, request.error); };
      } catch (exception) {
        ZMAssetIndexedDb.fail(requestId, error, exception);
      }
    });
  },

  ZMAssetIndexedDbPut__deps: ['$ZMAssetIndexedDb'],
  ZMAssetIndexedDbPut: function (databaseNamePtr, keyPtr, valuePtr, requestId, success, error) {
    var databaseName = UTF8ToString(databaseNamePtr);
    var key = UTF8ToString(keyPtr);
    var value = UTF8ToString(valuePtr);
    ZMAssetIndexedDb.request(databaseName, 'put', key, value, requestId, success, error, function (db) {
      var settled = false;
      var failOnce = function (reason) {
        if (settled) return;
        settled = true;
        ZMAssetIndexedDb.fail(requestId, error, reason);
      };
      try {
        var transaction = db.transaction('metadata', 'readwrite');
        transaction.objectStore('metadata').put(value, key);
        transaction.oncomplete = function () {
          if (settled) return;
          settled = true;
          {{{ makeDynCall('vii', 'success') }}}(requestId, 0);
        };
        transaction.onerror = function () { failOnce(transaction.error); };
        transaction.onabort = function () { failOnce(transaction.error || 'transaction aborted'); };
      } catch (exception) {
        failOnce(exception);
      }
    });
  },

  ZMAssetIndexedDbDelete__deps: ['$ZMAssetIndexedDb'],
  ZMAssetIndexedDbDelete: function (databaseNamePtr, keyPtr, requestId, success, error) {
    var databaseName = UTF8ToString(databaseNamePtr);
    var key = UTF8ToString(keyPtr);
    ZMAssetIndexedDb.request(databaseName, 'delete', key, null, requestId, success, error, function (db) {
      var settled = false;
      var failOnce = function (reason) {
        if (settled) return;
        settled = true;
        ZMAssetIndexedDb.fail(requestId, error, reason);
      };
      try {
        var transaction = db.transaction('metadata', 'readwrite');
        transaction.objectStore('metadata').delete(key);
        transaction.oncomplete = function () {
          if (settled) return;
          settled = true;
          {{{ makeDynCall('vii', 'success') }}}(requestId, 0);
        };
        transaction.onerror = function () { failOnce(transaction.error); };
        transaction.onabort = function () { failOnce(transaction.error || 'transaction aborted'); };
      } catch (exception) {
        failOnce(exception);
      }
    });
  },

  ZMAssetIndexedDbList__deps: ['$ZMAssetIndexedDb'],
  ZMAssetIndexedDbList: function (databaseNamePtr, prefixPtr, requestId, success, error) {
    var databaseName = UTF8ToString(databaseNamePtr);
    var prefix = UTF8ToString(prefixPtr);
    ZMAssetIndexedDb.request(databaseName, 'list', prefix, null, requestId, success, error, function (db) {
      try {
        var keys = [];
        var request = db.transaction('metadata', 'readonly').objectStore('metadata').openKeyCursor();
        request.onsuccess = function () {
          var cursor = request.result;
          if (cursor) {
            if (typeof cursor.key === 'string' && cursor.key.indexOf(prefix) === 0) keys.push(cursor.key);
            cursor.continue();
            return;
          }
          var resultPtr = 0;
          try {
            resultPtr = stringToNewUTF8(JSON.stringify(keys));
          } catch (allocError) {
            ZMAssetIndexedDb.fail(requestId, error, allocError);
            return;
          }
          try { {{{ makeDynCall('vii', 'success') }}}(requestId, resultPtr); }
          finally { if (resultPtr) _free(resultPtr); }
        };
        request.onerror = function () { ZMAssetIndexedDb.fail(requestId, error, request.error); };
      } catch (exception) {
        ZMAssetIndexedDb.fail(requestId, error, exception);
      }
    });
  },

  $ZMAssetIndexedDb__deps: (typeof LibraryManager !== 'undefined' && LibraryManager.library && ('$UTF8ToString' in LibraryManager.library))
    ? ['$ZMAssetWeChatMetadata', '$UTF8ToString', '$stringToNewUTF8', 'free']
    : ['$ZMAssetWeChatMetadata', '$stringToNewUTF8', 'free'],
  $ZMAssetIndexedDb: {
    databases: {},
    opening: {},
    request: function (name, operation, key, value, requestId, success, error, browserOperation) {
      if (ZMAssetWeChatMetadata.isHost()) {
        ZMAssetWeChatMetadata.request(name, operation, key, value, requestId, success, error);
        return;
      }
      ZMAssetIndexedDb.open(name, browserOperation, requestId, error);
    },
    open: function (name, onSuccess, requestId, error) {
      if (ZMAssetIndexedDb.databases[name]) {
        onSuccess(ZMAssetIndexedDb.databases[name]);
        return;
      }
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        ZMAssetIndexedDb.fail(requestId, error, 'indexedDB is not available in current runtime');
        return;
      }
      var waiter = { onSuccess: onSuccess, requestId: requestId, error: error };
      if (ZMAssetIndexedDb.opening[name]) {
        ZMAssetIndexedDb.opening[name].push(waiter);
        return;
      }
      var waiters = [waiter];
      var settled = false;
      ZMAssetIndexedDb.opening[name] = waiters;
      var registerDb = function (db) {
        db.onclose = function () {
          if (ZMAssetIndexedDb.databases[name] === db) delete ZMAssetIndexedDb.databases[name];
        };
        db.onversionchange = function () {
          if (ZMAssetIndexedDb.databases[name] === db) delete ZMAssetIndexedDb.databases[name];
          try { db.close(); } catch (ignore) {}
        };
        ZMAssetIndexedDb.databases[name] = db;
      };
      var settleError = function (reason) {
        if (settled) return;
        settled = true;
        if (ZMAssetIndexedDb.opening[name] === waiters) delete ZMAssetIndexedDb.opening[name];
        for (var i = 0; i < waiters.length; i++) {
          ZMAssetIndexedDb.fail(waiters[i].requestId, waiters[i].error, reason);
        }
      };
      try {
        var request = indexedDB.open(name, 1);
        request.onupgradeneeded = function () {
          if (!request.result.objectStoreNames.contains('metadata')) {
            request.result.createObjectStore('metadata');
          }
        };
        request.onsuccess = function () {
          var db = request.result;
          if (settled) {
            if (!ZMAssetIndexedDb.databases[name]) registerDb(db);
            else { try { db.close(); } catch (ignore) {} }
            return;
          }
          settled = true;
          registerDb(db);
          if (ZMAssetIndexedDb.opening[name] === waiters) delete ZMAssetIndexedDb.opening[name];
          for (var i = 0; i < waiters.length; i++) {
            waiters[i].onSuccess(db);
          }
        };
        request.onerror = function () { settleError(request.error); };
        request.onblocked = function () { settleError('database open blocked'); };
      } catch (exception) {
        settleError(exception);
      }
    },
    fail: function (requestId, error, value) {
      var message = value && value.message ? value.message : String(value || 'unknown IndexedDB error');
      var messagePtr = 0;
      try { messagePtr = stringToNewUTF8(message); }
      catch (ignore) { messagePtr = 0; }
      try { {{{ makeDynCall('vii', 'error') }}}(requestId, messagePtr); }
      finally { if (messagePtr) _free(messagePtr); }
    }
  }
});
