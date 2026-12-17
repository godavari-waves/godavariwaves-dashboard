'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Sequelize = require('sequelize');
const legacy = new Set(require('./schema/legacy-migrations.json'));
const { verifyBaseline, verifyForeignKeyData } = require('./schema/baseline');

const directory = path.join(__dirname, 'migrations');
const filenames = fs.readdirSync(directory).filter((name) => name.endsWith('.js')).sort();
const active = filenames.filter((name) => !legacy.has(name));
const known = new Set(filenames);

async function migrationState(db, createLedger = false) {
  const qi = db.getQueryInterface();
  const ledgers = (await qi.showAllTables()).filter((name) => name.toLowerCase() === 'sequelizemeta');
  if (ledgers.length > 1) throw new Error('Multiple Sequelize migration ledgers exist.');
  if (!ledgers.length && !createLedger) return { pending: active, applied: [] };
  const ledger = ledgers[0] ?? 'SequelizeMeta';
  if (!ledgers.length) {
    await qi.createTable(ledger, {
      name: { type: Sequelize.STRING(255), allowNull: false, primaryKey: true },
    });
  }
  const stored = await db.query(`SELECT name FROM ${qi.quoteIdentifier(ledger)} ORDER BY name`,
    { type: Sequelize.QueryTypes.SELECT });
  const unknown = stored.filter(({ name }) => !known.has(name));
  if (unknown.length) throw new Error(`Unknown migration history: ${unknown.map(({ name }) => name).join(', ')}`);
  const appliedSet = new Set(stored.map(({ name }) => name));
  const applied = active.filter((name) => appliedSet.has(name));
  const pending = active.filter((name) => !appliedSet.has(name));
  if (applied.length && pending.some((name) => name < applied.at(-1))) {
    // First adoption can follow a deployment that ran the designation migration independently.
    const adoption = pending.filter((name) => name < applied.at(-1));
    if (!adoption.every((name) => name.startsWith('20261207'))) {
      throw new Error(`Out-of-order migrations: ${adoption.join(', ')}`);
    }
  }
  return { ledger, applied, pending };
}

async function assertMigrationsCurrent(db) {
  const { pending } = await migrationState(db);
  if (pending.length) throw new Error(`Pending migrations: ${pending.join(', ')}. Run npm run migrate before starting the server.`);
}

function runQuery(connection, sql, parameters) {
  return new Promise((resolve, reject) => {
    connection.query(sql, parameters, (error, rows) => (error ? reject(error) : resolve(rows)));
  });
}

async function withMigrationLock(db, operation) {
  const digest = createHash('sha256').update(db.getDatabaseName().toLowerCase()).digest('hex').slice(0, 40);
  const key = `hrms:migrate:${digest}`;
  const connection = await db.connectionManager.getConnection({ useMaster: true });
  let locked = false;
  try {
    const [row] = await runQuery(connection, 'SELECT GET_LOCK(?, 60) AS acquired', [key]);
    locked = row.acquired === 1;
    if (!locked) throw new Error('Could not acquire the HRMS migration lock.');
    await operation();
  } finally {
    try {
      if (locked) await runQuery(connection, 'SELECT RELEASE_LOCK(?)', [key]);
    } finally {
      await db.connectionManager.releaseConnection(connection);
    }
  }
}

function loadMigration(name) {
  const migration = require(path.join(directory, name));
  if (typeof migration.up !== 'function' || typeof migration.down !== 'function') {
    throw new Error(`Migration ${name} must export up and down.`);
  }
  return migration;
}

async function run(db, command) {
  const qi = db.getQueryInterface();
  if (command === 'status') {
    const { pending, applied } = await migrationState(db);
    for (const name of applied) console.log(`applied  ${name}`);
    for (const name of pending) console.log(`pending  ${name}`);
    return;
  }

  if (command === 'verify') {
    await assertMigrationsCurrent(db);
    await verifyBaseline(qi);
    const designation = (await qi.describeTable('designations')).department_id;
    if (designation.allowNull) throw new Error('designations.department_id must be NOT NULL.');
    const [key] = await db.query(`
      SELECT DELETE_RULE AS deleteRule
      FROM information_schema.REFERENTIAL_CONSTRAINTS
      WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'designations'
        AND CONSTRAINT_NAME = 'fk_designations_department'
    `, { type: Sequelize.QueryTypes.SELECT });
    if (key?.deleteRule !== 'RESTRICT') throw new Error('Designation department foreign key must restrict deletion.');
    await verifyForeignKeyData(qi);
    console.log('All migrations are recorded and the schema checks passed.');
    return;
  }

  if (command !== 'up' && command !== 'down') throw new Error(`Unknown migration command: ${command}`);

  await withMigrationLock(db, async () => {
    const { ledger, applied, pending } = await migrationState(db, command === 'up');
    const names = command === 'up' ? pending : applied.slice(-1);
    for (const name of names) {
      console.log(`[migration] ${command} ${name}`);
      try {
        const migration = loadMigration(name);
        await migration[command](qi, Sequelize);
        if (command === 'up') {
          await qi.bulkInsert(ledger, [{ name }]);
        } else {
          await qi.bulkDelete(ledger, { name });
        }
        console.log(`[migration] completed ${name}`);
      } catch (cause) {
        throw new Error(`Migration ${name} failed during ${command}; remaining migrations were skipped.`, { cause });
      }
    }
    if (command === 'up') await assertMigrationsCurrent(db);
  });
}

module.exports = { run, assertMigrationsCurrent };

if (require.main === module) {
  const config = require('./config/config');
  const { database, username, password, ...options } = config[process.env.NODE_ENV || 'development'] ?? config.development;
  const db = new Sequelize(database, username, password, { ...options, logging: false });
  run(db, process.argv[2] || 'up')
    .finally(() => db.close())
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
