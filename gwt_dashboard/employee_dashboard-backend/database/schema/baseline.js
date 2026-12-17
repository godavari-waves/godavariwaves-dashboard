'use strict';

const fs = require('node:fs');
const path = require('node:path');

const snapshot = fs.readFileSync(path.join(__dirname, '20261207-mysql-8.sql'), 'utf8').replace(/\r\n/g, '\n');
const tables = Array.from(snapshot.matchAll(/CREATE TABLE `(\w+)` \(\n([\s\S]*?)\n\) (ENGINE=InnoDB[^;]+);/g),
  ([sql, name, body]) => ({
    sql, name,
    columns: body.split('\n').filter((line) => line.startsWith('  `')).map((line) => {
      const [, column, definition] = line.match(/^  `(\w+)` (.*?),?$/);
      return { column, definition };
    }),
    indexes: body.split('\n').flatMap((line) => {
      const match = line.match(/^  (?:(UNIQUE) )?KEY `(\w+)` \(([^)]+)\),?$/);
      return match ? [{ unique: Boolean(match[1]), fields: identifiers(match[3]), sql: line.trim().replace(/,$/, '') }] : [];
    }),
    keys: body.split('\n').flatMap((line) => {
      const match = line.match(/^  CONSTRAINT `\w+` FOREIGN KEY \(`(\w+)`\) REFERENCES `(\w+)` \(`(\w+)`\)/);
      return match ? [{ column: match[1], table: match[2], target: match[3], sql: line.trim().replace(/,$/, '') }] : [];
    }),
  }));

function identifiers(sql) {
  return Array.from(sql.matchAll(/`(\w+)`/g), (match) => match[1]);
}

function orderedTables() {
  if (tables.length !== 33) throw new Error('The frozen baseline must define 33 tables.');
  const pending = [...tables];
  const ordered = [];
  const available = new Set();
  while (pending.length) {
    const index = pending.findIndex(({ name, keys }) =>
      keys.every((key) => key.table === name || available.has(key.table)));
    if (index === -1) throw new Error('Circular or missing table dependency in baseline schema.');
    const [table] = pending.splice(index, 1);
    ordered.push(table);
    available.add(table.name);
  }
  return ordered;
}

const legacyUniqueColumns = {
  departments: ['name', 'code'],
  holidays: ['date'],
};

async function inspectTable(queryInterface, table) {
  const [columns, indexes, keys] = await Promise.all([
    queryInterface.describeTable(table.name),
    queryInterface.showIndex(table.name),
    queryInterface.getForeignKeyReferencesForTable(table.name),
  ]);
  const missingColumns = table.columns.filter(({ column }) => !columns[column]);
  const missingIndexes = table.indexes.filter((expected) => !indexes.some((actual) =>
    actual.unique === expected.unique &&
    actual.fields.map(({ attribute }) => attribute).join(',') === expected.fields.join(',')));
  const missingKeys = table.keys.filter((expected) => !keys.some((actual) =>
    actual.columnName === expected.column && actual.referencedTableName === expected.table &&
    actual.referencedColumnName === expected.target));
  const obsoleteIndexes = indexes.filter((index) => index.unique && index.fields.length === 1 &&
    legacyUniqueColumns[table.name]?.includes(index.fields[0].attribute));
  return { missingColumns, missingIndexes, missingKeys, obsoleteIndexes, hasPrimaryKey: indexes.some((index) => index.primary) };
}

async function adoptBaseline(queryInterface) {
  const existing = new Set(await queryInterface.showAllTables());
  for (const table of orderedTables()) {
    if (!existing.has(table.name)) {
      await queryInterface.sequelize.query(table.sql);
      continue;
    }
    const { missingColumns, missingIndexes, missingKeys, obsoleteIndexes } =
      await inspectTable(queryInterface, table);
    const missingIdentity = missingColumns.filter(({ definition }) =>
      /(?:AUTO_INCREMENT|NOT NULL)/i.test(definition) && !/ DEFAULT /i.test(definition));
    if (missingIdentity.length) {
      const [rows] = await queryInterface.sequelize.query(`SELECT 1 FROM \`${table.name}\` LIMIT 1`);
      if (rows.length) {
        throw new Error(`${table.name}: missing columns require a data backfill: ${missingIdentity.map(({ column }) => column).join(', ')}`);
      }
    }
    const clauses = [
      ...missingColumns.map(({ column, definition }) => `ADD COLUMN \`${column}\` ${definition}`),
      ...missingIndexes.map(({ sql }) => `ADD ${sql}`),
      ...missingKeys.map(({ sql }) => `ADD ${sql}`),
      ...obsoleteIndexes.map(({ name }) => `DROP INDEX ${queryInterface.quoteIdentifier(name)}`),
    ];
    if (clauses.length) {
      try {
        await queryInterface.sequelize.query(`ALTER TABLE \`${table.name}\` ${clauses.join(', ')}`);
      } catch (cause) {
        throw new Error(`Could not reconcile table ${table.name}`, { cause });
      }
    }
  }
}

async function verifyBaseline(queryInterface) {
  const existing = new Set(await queryInterface.showAllTables());
  const problems = [];
  for (const table of tables) {
    if (!existing.has(table.name)) {
      problems.push(`missing table ${table.name}`);
      continue;
    }
    const { missingColumns, missingIndexes, missingKeys, obsoleteIndexes, hasPrimaryKey } =
      await inspectTable(queryInterface, table);
    if (!hasPrimaryKey) problems.push(`missing primary key ${table.name}`);
    problems.push(
      ...missingColumns.map(({ column }) => `missing column ${table.name}.${column}`),
      ...missingIndexes.map(({ fields }) => `missing index ${table.name}(${fields.join(', ')})`),
      ...missingKeys.map(({ column }) => `missing foreign key ${table.name}.${column}`),
      ...obsoleteIndexes.map(({ name }) => `obsolete unique index ${table.name}.${name}`),
    );
  }
  if (problems.length) throw new Error(`Schema verification failed:\n${problems.join('\n')}`);
}

async function verifyForeignKeyData(queryInterface) {
  for (const { name, keys } of tables) {
    for (const { column, table, target } of keys) {
      const [orphans] = await queryInterface.sequelize.query(`
        SELECT 1 FROM \`${name}\` child
        LEFT JOIN \`${table}\` parent ON parent.\`${target}\` = child.\`${column}\`
        WHERE child.\`${column}\` IS NOT NULL AND parent.\`${target}\` IS NULL
        LIMIT 1
      `);
      if (orphans.length) throw new Error(`Orphaned references in ${name}.${column}.`);
    }
  }
}

module.exports = { adoptBaseline, verifyBaseline, verifyForeignKeyData, orderedTables };
