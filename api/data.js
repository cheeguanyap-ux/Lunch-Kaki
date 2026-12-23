const BASE = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const DRINKS = ['Kopi', 'Kopi O', 'Kopi C', 'Teh', 'Teh O', 'Teh C', 'Yuan Yang', 'Milo', 'Milo Dinosaur', 'Teh Halia', 'Bandung', 'Lime Juice', 'Barley', 'Chrysanthemum Tea', 'Sugarcane Juice', 'Soya Bean Milk', 'Coke Zero', '100 Plus', 'Plain Water'];

async function redis(cmds) {
  const r = await fetch(BASE + '/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN }, body: JSON.stringify(cmds) });
  const out = await r.json();
  if (!r.ok || out.some(x => x.error)) throw new Error('db');
  return out.map(x => x.result);
}
const parse = a => {
  const rows = [];
  for (let i = 0; i < (a || []).length; i += 2) rows.push({ ...JSON.parse(a[i + 1]), id: a[i] });
  return rows.sort((x, y) => x.id.localeCompare(y.id));
};
async function seed() {
  const [done] = await redis([['EXISTS', 'kaki:seeded']]);
  if (done) return;
  await redis([...DRINKS.map((name, i) => ['HSETNX', 'kaki:drinks', 'a' + String(i).padStart(2, '0'), JSON.stringify({ name })]), ['SET', 'kaki:seeded', '1']]);
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!BASE || !TOKEN) return res.status(500).json({ error: 'Database not connected. Add Upstash Redis in Vercel, then redeploy.' });
  const { col, id, value } = req.body || {};
  const date = req.method === 'GET' ? req.query.date : (req.body || {}).date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Bad date' });
  try {
    if (req.method === 'GET') {
      await seed();
      const [drinks, people, orders] = await redis([['HGETALL', 'kaki:drinks'], ['HGETALL', 'kaki:people'], ['HGETALL', 'kaki:orders:' + date]]);
      return res.json({ drinks: parse(drinks), people: parse(people), orders: parse(orders) });
    }
    if (req.method !== 'POST') return res.status(405).end();
    if (!['drinks', 'people', 'orders'].includes(col) || !/^\w{1,40}$/.test(id)) return res.status(400).json({ error: 'Bad request' });
    const key = 'kaki:' + col + (col === 'orders' ? ':' + date : '');
    if (value === null) await redis([['HDEL', key, id]]);
    else {
      const json = JSON.stringify(value);
      if (json.length > 500) return res.status(400).json({ error: 'Entry too long' });
      await redis([['HSET', key, id, json]]);
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Could not reach the database. Try again.' });
  }
};
