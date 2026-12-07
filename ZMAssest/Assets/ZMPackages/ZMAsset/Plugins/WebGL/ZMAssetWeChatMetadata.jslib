// WeChat implements the existing metadata bridge; it does not emulate IndexedDB.
mergeInto(LibraryManager.library, {
  $ZMAssetWeChatMetadata__deps: ['$stringToNewUTF8', 'free'],
  $ZMAssetWeChatMetadata: {
    queues: {},
    inFlightWrites: {},
    getWx: function () {
      if (typeof wx !== 'undefined' && wx !== null) return wx;
      if (typeof GameGlobal !== 'undefined' && GameGlobal !== null && GameGlobal.wx) return GameGlobal.wx;
      return null;
    },
    isHost: function () {
      var host = ZMAssetWeChatMetadata.getWx();
      return !!(host && typeof host.getFileSystemManager === 'function');
    },
    cache: function () {
      return typeof GameGlobal !== 'undefined' && GameGlobal !== null ? GameGlobal.ZMResourceCache : null;
    },
    hasFn: function (obj, name) {
      return !!(obj && typeof obj[name] === 'function');
    },
    getErrorCode: function (error) {
      if (!error || typeof error !== 'object') return null;
      if (typeof error.errno === 'number') return error.errno;
      if (typeof error.errCode === 'number') return error.errCode;
      return null;
    },
    isMissingError: function (error, path) {
      if (!error) return false;
      var code = ZMAssetWeChatMetadata.getErrorCode(error);
      if (code === 1300002) return true;
      if (code !== null && code >= 1300000) return false;
      var message = String(error.errMsg || error.message || '');
      if (path && (message === 'readFile:fail ' + path + ' not found' ||
                   message === 'unlink:fail ' + path + ' not found' ||
                   message === 'stat:fail ' + path + ' not found' ||
                   message === 'access:fail ' + path + ' not found')) {
        return true;
      }
      return /no such file or directory|\bENOENT\b|file (?:does )?not exist|file not found/i.test(message);
    },
    isAlreadyExistsError: function (error) {
      if (!error) return false;
      var code = ZMAssetWeChatMetadata.getErrorCode(error);
      if (code === 1301005) return true;
      var message = String(error.errMsg || error.message || '');
      return /file already exists|already exists|\bEEXIST\b/i.test(message);
    },
    call: function (fs, method, options, dbKey, isWrite) {
      var api = ZMAssetWeChatMetadata;
      return new Promise(function (resolve, reject) {
        if (isWrite && (api.inFlightWrites[dbKey] || 0) > 0) {
          reject(new Error('微信资源元数据存在未完成的写入操作，请稍后重试。'));
          return;
        }
        var settled = false;
        var nativeFinished = false;
        if (isWrite) {
          api.inFlightWrites[dbKey] = (api.inFlightWrites[dbKey] || 0) + 1;
        }
        var markNativeDone = function () {
          if (nativeFinished) return;
          nativeFinished = true;
          if (isWrite) {
            var next = (api.inFlightWrites[dbKey] || 1) - 1;
            if (next <= 0) delete api.inFlightWrites[dbKey];
            else api.inFlightWrites[dbKey] = next;
          }
        };
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          reject(new Error('微信资源元数据操作超时：' + method));
        }, 15000);
        options.success = function (value) {
          markNativeDone();
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        };
        options.fail = function (error) {
          markNativeDone();
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(error);
        };
        try {
          fs[method](options);
        } catch (error) {
          markNativeDone();
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(error);
        }
      });
    },
    unlinkIgnoreMissing: function (fs, filePath, dbKey) {
      var api = ZMAssetWeChatMetadata;
      return api.call(fs, 'unlink', { filePath: filePath }, dbKey, true).catch(function (error) {
        if (api.isMissingError(error, filePath)) return;
        throw error;
      });
    },
    exists: function (fs, targetPath, dbKey) {
      var api = ZMAssetWeChatMetadata;
      return api.call(fs, 'access', { path: targetPath }, dbKey, false).then(function () {
        return true;
      }, function () {
        return false;
      });
    },
    parseSnapshot: function (raw) {
      var snapshot = JSON.parse(raw);
      if (!snapshot || snapshot.version !== 1 || !snapshot.records ||
          typeof snapshot.records !== 'object' || Array.isArray(snapshot.records)) {
        throw new Error('Invalid WeChat resource metadata snapshot.');
      }
      // Null prototype allows arbitrary logical keys without prototype collisions.
      var records = Object.create(null);
      Object.keys(snapshot.records).forEach(function (key) {
        if (typeof snapshot.records[key] !== 'string') {
          throw new Error('Invalid WeChat resource metadata record.');
        }
        records[key] = snapshot.records[key];
      });
      return records;
    },
    read: function (fs, path, dbKey) {
      var api = ZMAssetWeChatMetadata;
      return api.call(fs, 'readFile', { filePath: path, encoding: 'utf8' }, dbKey, false).then(function (result) {
        return api.parseSnapshot(result.data);
      }, function (error) {
        if (!api.isMissingError(error, path)) throw error;
        // Recover if an earlier iOS non-overwriting swap crashed between path -> path.bak and tmp -> path.
        var bakPath = path + '.bak';
        return api.call(fs, 'readFile', { filePath: bakPath, encoding: 'utf8' }, dbKey, false).then(function (bakResult) {
          var records = api.parseSnapshot(bakResult.data);
          return api.call(fs, 'rename', { oldPath: bakPath, newPath: path }, dbKey, true).then(function () {
            return records;
          }, function () {
            return records;
          });
        }, function (bakError) {
          if (api.isMissingError(bakError, bakPath)) return Object.create(null);
          throw bakError;
        });
      });
    },
    write: function (fs, directory, path, records, dbKey) {
      var api = ZMAssetWeChatMetadata;
      var cache = api.cache();
      var data = JSON.stringify({ version: 1, records: records });
      var temporaryBytes = data.length * 3;
      var tmpPath = path + '.tmp';
      var bakPath = path + '.bak';
      if (api.hasFn(cache, 'protectRecords')) cache.protectRecords(records);

      function ensureDir() {
        return api.call(fs, 'mkdir', { dirPath: directory, recursive: true }, dbKey, true).catch(function (mkdirError) {
          if ((api.inFlightWrites[dbKey] || 0) > 0) throw mkdirError;
          return api.call(fs, 'stat', { path: directory }, dbKey, false).then(function (result) {
            if (!result || !result.stats || typeof result.stats.isDirectory !== 'function' || !result.stats.isDirectory()) {
              throw mkdirError;
            }
          }, function () {
            throw mkdirError;
          });
        });
      }

      function swapFiles() {
        return api.call(fs, 'rename', { oldPath: tmpPath, newPath: path }, dbKey, true).then(function () {
          return api.unlinkIgnoreMissing(fs, bakPath, dbKey).catch(function () {});
        }, function (renameError) {
          if ((api.inFlightWrites[dbKey] || 0) > 0) throw renameError;
          if (api.hasFn(cache, 'isQuota') && cache.isQuota(renameError)) throw renameError;
          var checkDest = api.isAlreadyExistsError(renameError)
            ? Promise.resolve(true)
            : api.exists(fs, path, dbKey);
          return checkDest.then(function (destExists) {
            if (!destExists) throw renameError;
            // WeChat iOS rename does not overwrite existing targets: swap via .bak to preserve crash safety.
            return api.unlinkIgnoreMissing(fs, bakPath, dbKey).then(function () {
              return api.call(fs, 'rename', { oldPath: path, newPath: bakPath }, dbKey, true);
            }).then(function () {
              return api.call(fs, 'rename', { oldPath: tmpPath, newPath: path }, dbKey, true).catch(function (secondErr) {
                if ((api.inFlightWrites[dbKey] || 0) > 0) throw secondErr;
                return api.call(fs, 'rename', { oldPath: bakPath, newPath: path }, dbKey, true).catch(function () {}).then(function () {
                  throw secondErr;
                });
              });
            }).then(function () {
              return api.unlinkIgnoreMissing(fs, bakPath, dbKey).catch(function () {});
            });
          });
        });
      }

      function replace() {
        return ensureDir().then(function () {
          return api.call(fs, 'writeFile', { filePath: tmpPath, encoding: 'utf8', data: data }, dbKey, true);
        }).then(swapFiles).catch(function (err) {
          if ((api.inFlightWrites[dbKey] || 0) > 0) throw err;
          return api.unlinkIgnoreMissing(fs, tmpPath, dbKey).catch(function () {}).then(function () {
            throw err;
          });
        });
      }

      var reserve = api.hasFn(cache, 'metadataSpace')
        ? Promise.resolve(cache.metadataSpace(temporaryBytes))
        : Promise.resolve();
      return reserve.then(function () {
        return replace().catch(function (error) {
          if (!api.hasFn(cache, 'isQuota') || !api.hasFn(cache, 'recoverQuota') || !cache.isQuota(error)) {
            throw error;
          }
          // Exactly one quota recovery and retry.
          return Promise.resolve(cache.recoverQuota(error, temporaryBytes, false)).then(replace);
        });
      });
    },
    run: function (database, operation, key, value) {
      var api = ZMAssetWeChatMetadata;
      var host = api.getWx();
      if (!host || !host.env || !host.env.USER_DATA_PATH) {
        throw new Error('WeChat file system unavailable for resource metadata.');
      }
      if (!/^[A-Za-z0-9_.-]+$/.test(database)) {
        throw new Error('Invalid metadata database name.');
      }
      var dbKey = 'db:' + database;
      if ((api.inFlightWrites[dbKey] || 0) > 0) {
        throw new Error('微信资源元数据存在未完成的写入操作，请稍后重试。');
      }
      var fs = host.getFileSystemManager();
      var root = String(host.env.USER_DATA_PATH).replace(/\/+$/, '');
      var directory = root + '/ZMAssetMetadata/v1';
      var path = directory + '/' + database + '.json';
      return api.read(fs, path, dbKey).then(function (records) {
        var exists = Object.prototype.hasOwnProperty.call(records, key);
        if (operation === 'get') return exists ? records[key] : null;
        if (operation === 'list') {
          return JSON.stringify(Object.keys(records).filter(function (item) {
            return item.indexOf(key) === 0;
          }).sort());
        }
        if (operation === 'put') {
          records[key] = value;
        } else if (operation === 'delete') {
          if (!exists) return null;
          delete records[key];
        } else {
          throw new Error('Unknown metadata operation.');
        }
        return api.write(fs, directory, path, records, dbKey).then(function () { return null; });
      });
    },
    formatError: function (operation, database, key, reason) {
      var detail = '';
      if (reason && typeof reason === 'object') {
        detail = reason.errMsg || reason.message ||
          (reason.errno !== undefined ? 'errno=' + reason.errno : '') ||
          (reason.errCode !== undefined ? 'errCode=' + reason.errCode : '');
      }
      if (!detail) detail = String(reason || 'Unknown WeChat metadata error');
      return 'WeChat metadata ' + operation + ' [' + database + '/' + key + ']: ' + detail;
    },
    invokeError: function (requestId, error, message) {
      var ptr = 0;
      try { ptr = stringToNewUTF8(message); }
      catch (ignore) { ptr = 0; }
      try { {{{ makeDynCall('vii', 'error') }}}(requestId, ptr); }
      finally { if (ptr) _free(ptr); }
    },
    request: function (database, operation, key, value, requestId, success, error) {
      var api = ZMAssetWeChatMetadata;
      var job = api.enqueue(database, operation, key, value);
      job.then(function (result) {
        var ptr = 0;
        try {
          ptr = result == null ? 0 : stringToNewUTF8(String(result));
        } catch (allocError) {
          api.invokeError(requestId, error, api.formatError(operation, database, key, allocError));
          return;
        }
        try { {{{ makeDynCall('vii', 'success') }}}(requestId, ptr); }
        finally { if (ptr) _free(ptr); }
      }, function (reason) {
        api.invokeError(requestId, error, api.formatError(operation, database, key, reason));
      });
    },
    enqueue: function (database, operation, key, value) {
      var api = ZMAssetWeChatMetadata;
      var queueKey = 'db:' + database;
      // Reads join the queue too: an acknowledged write is visible to every later request.
      var previous = api.queues[queueKey] || Promise.resolve();
      var job = previous.then(function () {
        return api.run(database, operation, key, value);
      });
      // A failed job must not poison later operations; never publish an in-memory success.
      api.queues[queueKey] = job.then(function () {}, function () {});
      return job;
    }
  }
});
