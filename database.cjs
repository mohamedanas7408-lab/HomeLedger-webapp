'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');
const { mkdirSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

function openDatabase(connectionString, filename) {
  const context = new AsyncLocalStorage();
  const postgres = Boolean(connectionString);
  let pool, sqlite;
  let sqliteQueue = Promise.resolve();
  if (postgres) {
    const { Pool } = require('pg');
    const url = new URL(connectionString);
    url.searchParams.delete('sslmode');
    pool = new Pool({
      connectionString: url.href,
      ssl: process.env.HOMELEDGER_DB_SSL === 'disable' ? false : {
        ca: process.env.HOMELEDGER_DB_CA?.replace(/\\n/g, '\n'),
      },
      max: 3,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 10000,
      allowExitOnIdle: true,
    });
    pool.on('error', error => console.error('Idle database connection failed:', error.code));
  } else {
    const { DatabaseSync } = require('node:sqlite');
    const path = resolve(filename);
    mkdirSync(dirname(path), { recursive: true });
    sqlite = new DatabaseSync(path);
    sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  }

  function useSqlite(operation) {
    const result = sqliteQueue.then(operation);
    sqliteQueue = result.catch(() => {});
    return result;
  }

  function query(sql, args, method) {
    const connection = context.getStore();
    if (postgres) {
      return (connection ?? pool).query(sql, args).then(result => {
        if (method === 'get') return result.rows[0];
        if (method === 'all') return result.rows;
        if (method === 'run') return { changes: result.rowCount };
      });
    }
    const operation = () => method === 'exec' ? sqlite.exec(sql) : sqlite.prepare(sql)[method](...args);
    return connection ? operation() : useSqlite(operation);
  }

  const exec = sql => query(sql, undefined, 'exec');
  const prepare = sql => {
    if (postgres) {
      let index = 0;
      sql = sql.replace(/\?/g, () => '$' + ++index);
    }
    return {
      get: (...args) => query(sql, args, 'get'),
      all: (...args) => query(sql, args, 'all'),
      run: (...args) => query(sql, args, 'run'),
    };
  };

  async function transact(connection, operation) {
    const execute = sql => postgres ? connection.query(sql) : sqlite.exec(sql);
    let rollbackError;
    try {
      await execute(postgres ? 'BEGIN' : 'BEGIN IMMEDIATE');
      const result = await context.run(connection, operation);
      await execute('COMMIT');
      return result;
    } catch (error) {
      try { await execute('ROLLBACK'); } catch (failure) { rollbackError = failure; }
      throw error;
    } finally {
      if (postgres) connection.release(rollbackError);
    }
  }

  return {
    postgres, exec, prepare,
    transaction: async operation => postgres
      ? transact(await pool.connect(), operation)
      : useSqlite(() => transact(sqlite, operation)),
    close: () => postgres ? pool.end() : sqlite.close(),
  };
}

module.exports = openDatabase;
