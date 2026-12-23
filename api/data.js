const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(cmds) {
  const r = await fetch(URL_ + '/pipeline', {
    method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN }, body: JSON.stringify(cmds)
  });
  const out = await r.json();
  if (!r.ok || out.some(x => x.error)) throw new Error('Database error');
  return out.map(x => x.result);
}
const parse = a => {
  const rows = [];
  for (let i = 0; i < (a || []).length; i += 2) rows.push({ ...JSON.parse(a[i + 1]), id: a[i] });
  return rows;
};
const DRINKS = ['Kopi', 'Kopi O', 'Kopi C', 'Teh', 'Teh O', 'Teh C', 'Yuan Yang', 'Milo', 'Milo Dinosaur', 'Teh Halia', 'Bandung', 'Lime Juice', 'Barley', 'Chrysanthemum Tea', 'Sugarcane Juice', 'Soya Bean Milk', 'Coke Zero', '100 Plus', 'Plain Water'];
async function seed() {
  const [first] = await redis([['SET', 'lunch:seeded_drinks', '1', 'NX']]);
  if (!first) return;
  try {
    await redis(DRINKS.map((name, i) => ['HSET', 'lunch:menu', 'std' + String(i).padStart(2, '0'), JSON.stringify({ name, shop: 'Drinks stall', type: 'Drink' })]));
  } catch (e) {
    await redis([['DEL', 'lunch:seeded_drinks']]);
    throw e;
  }
}
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(500).json({ error: 'Database not connected. Add Upstash Redis in Vercel, then redeploy.' });
  try {
    if (req.method === 'GET') {
      const date = req.query.date;
      if (!isDate(date)) return res.status(400).json({ error: 'Bad date' });
      await seed();
      const [menu, people, orders, dates] = await redis([
        ['HGETALL', 'lunch:menu'], ['HGETALL', 'lunch:people'],
        ['HGETALL', 'lunch:orders:' + date], ['SMEMBERS', 'lunch:dates']
      ]);
      return res.json({ menu: parse(menu), people: parse(people), orders: parse(orders), dates: dates.sort().reverse() });
    }
    if (req.method === 'POST') {
      const { col, id, value, date } = req.body || {};
      if (!['menu', 'people', 'orders'].includes(col) || !/^[\w-]{1,40}$/.test(id) || (col === 'orders' && !isDate(date)))
        return res.status(400).json({ error: 'Bad request' });
      const key = 'lunch:' + col + (col === 'orders' ? ':' + date : '');
      if (value === null) await redis([['HDEL', key, id]]);
      else {
        const json = JSON.stringify(value);
        if (json.length > 600) return res.status(400).json({ error: 'Entry too long' });
        const cmds = [['HSET', key, id, json]];
        if (col === 'orders') cmds.push(['SADD', 'lunch:dates', date]);
        await redis(cmds);
      }
      return res.json({ ok: true });
    }
    res.status(405).end();
  } catch (e) {
    res.status(500).json({ error: 'Could not reach the database. Try again.' });
  }
};
