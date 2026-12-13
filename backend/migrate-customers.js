'use strict';
// Köhnə xanliqlar customers.json → customers cədvəli. Təkrar işlədilə bilər (yalnız yeni müştəriləri əlavə edir).
// İstifadə: node --env-file=.env migrate-customers.js /var/www/xanliqlar/data/customers.json
const fs = require('fs'), { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const { matchZone } = require('./zones');
(async () => {
  const src = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).customers;
  const zones = (await pool.query('SELECT id, name FROM zones')).rows;
  let added = 0, zoned = 0, debt = 0;
  for (const c of src) {
    const zone = matchZone(c.address, zones);
    // id = E-sistem nömrəsi saxlanılır (sürücülər müştərini bu nömrə ilə tanıyır)
    const r = await pool.query(
      `INSERT INTO customers (id, source_id, name, phone, address, address_url, note, zone_id, canister_count, opening_debt, last_order_at, created_at)
       VALUES ($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,COALESCE($11, now())) ON CONFLICT DO NOTHING`,
      [c.id, c.name || `Müştəri ${c.id}`, c.phone || '', c.address || '', c.address_url || '', c.note || '', zone,
        Math.max(0, parseInt(c.canister_count, 10) || 0), parseFloat(c.debt) || 0, c.updated_at || null, c.created_at || null]);
    if (r.rowCount) { added++; if (zone) zoned++; debt += parseFloat(c.debt) || 0; }
  }
  await pool.query(`SELECT setval('customers_id_seq', (SELECT COALESCE(max(id), 1) FROM customers))`);
  const t = (await pool.query('SELECT count(*)::int n, COALESCE(sum(opening_debt),0)::float d FROM customers')).rows[0];
  const srcDebt = src.reduce((s, c) => s + (parseFloat(c.debt) || 0), 0);
  console.log(`mənbə: ${src.length} müştəri, borc cəmi ${srcDebt.toFixed(2)}`);
  console.log(`əlavə edildi: ${added} (zona tapıldı: ${zoned}), bazada: ${t.n} müştəri, borc cəmi ${t.d.toFixed(2)}`);
  await pool.end();
})().catch(e => { console.error(e); process.exit(1); });
