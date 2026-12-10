/** db.js — transação com commit/rollback garantidos. */
const { pool } = require('../config/database');

async function comTransacao(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (err) {
    try { await conn.rollback(); } catch (e) { console.error('Falha no rollback:', e.message); }
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { comTransacao };
