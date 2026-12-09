'use strict';

const { createMemoryStore } = require('../src/services/memory-store');
const store = createMemoryStore();
const [command = 'status', ...args] = process.argv.slice(2);
const value = command.toLowerCase();

try {
  if (value === 'reindex') {
    console.log('Rebuilt SQLite Memory search indexes: ' + store.rebuildCatalogue() + ' records.');
  } else if (value === 'status') {
    console.log(JSON.stringify(store.getStatus(), null, 2));
  } else if (value === 'verify') {
    const result = store.verifyIntegrity();
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 2;
  } else if (value === 'optimize') {
    console.log(JSON.stringify(store.optimize(), null, 2));
  } else if (value === 'history') {
    const [id, limit] = args;
    if (!id) throw new Error('Usage: Aster Memory History <record-id> [limit]');
    console.log(JSON.stringify(store.getRecordHistory(id, Number(limit) || 50), null, 2));
  } else if (value === 'search') {
    const query = args.join(' ').trim();
    if (!query) throw new Error('Usage: Aster Memory Search <terms>');
    console.log(JSON.stringify(store.search(query), null, 2));
  } else if (value === 'events') {
    const [guildId, type] = args;
    if (!guildId) throw new Error('Usage: Aster Memory Events <guild-id> [event-type]');
    console.log(JSON.stringify(store.getEventHistory({ guildId, type, limit: 100 }), null, 2));
  } else if (value === 'messages') {
    const [guildId, ...queryParts] = args;
    if (!guildId) throw new Error('Usage: Aster Memory Messages <guild-id> [search terms]');
    const query = queryParts.join(' ').trim();
    const result = query ? store.searchMessages({ guildId, query, limit: 100 }) : store.getMessageHistory({ guildId, limit: 100 });
    console.log(JSON.stringify(result, null, 2));
  } else if (value === 'snapshot') {
    const [guildId] = args;
    if (!guildId) throw new Error('Usage: Aster Memory Snapshot <guild-id>');
    console.log(JSON.stringify(store.getSnapshot(guildId), null, 2));
  } else {
    throw new Error('Usage: Aster Memory Status | Verify | Optimize | Reindex | Search <terms> | History <record-id> [limit] | Events <guild-id> [type] | Messages <guild-id> [search] | Snapshot <guild-id>');
  }
} catch (error) {
  process.stderr.write('Aster Memory: ' + String(error.message || error) + '\n');
  process.exitCode = 1;
} finally {
  store.close();
}
