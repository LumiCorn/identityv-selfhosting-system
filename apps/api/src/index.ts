interface Env {
  DB: D1Database;
  LEDGER_ACCESS_TOKEN: string;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Ledger-Token',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'X-Ledger-Token' },
});

const error = (message: string, status = 400) => json({ error: message }, status);
const newId = () => crypto.randomUUID();
const isApiPath = (pathname: string) => pathname === '/api' || pathname.startsWith('/api/');
const isAuthorized = (request: Request, env: Env) => {
  const header = request.headers.get('X-Ledger-Token') || request.headers.get('Authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  return Boolean(env.LEDGER_ACCESS_TOKEN) && token === env.LEDGER_ACCESS_TOKEN;
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

    const url = new URL(request.url);
    const segments = url.pathname.split('/').filter(Boolean);

      if (isApiPath(url.pathname) && !isAuthorized(request, env)) {
        return error('未授权：需要有效的访问密码', 401);
      }

    try {
      if (request.method === 'GET' && url.pathname === '/health') {
        return json({ ok: true, service: 'identityv-delivery-api' });
      }
      if (request.method === 'PUT' && url.pathname === '/api/snapshot') {
        const body = await request.json<{ accounts?: unknown; records?: unknown; contacts?: unknown }>();
        if (!Array.isArray(body.accounts) || !Array.isArray(body.records) || !Array.isArray(body.contacts)) {
          return error('数据格式不正确，需要 accounts、records、contacts 数组');
        }
        if (!body.accounts.every((item) => item && typeof item === 'object')
          || !body.records.every((item) => item && typeof item === 'object')
          || !body.contacts.every((item) => item && typeof item === 'object')) {
          return error('数据格式不正确');
        }
        const accounts = body.accounts.map((value) => {
          const item = value as Record<string, unknown>;
          return {
            id: String(item.id || '').trim(),
            name: String(item.name || '').trim(),
            dailyLimit: Number(item.dailyLimit),
            createdAt: Number(item.createdAt) || Date.now(),
          };
        });
        if (!accounts.length || accounts.some((item) => !item.id || !item.name || !Number.isInteger(item.dailyLimit) || item.dailyLimit < 1)) {
          return error('至少需要一个有效账号');
        }
        if (new Set(accounts.map((item) => item.id)).size !== accounts.length) return error('账号 ID 不能重复');
        const accountIds = new Set(accounts.map((item) => item.id));
        const records = body.records.map((value) => {
          const item = value as Record<string, unknown>;
          return {
            id: String(item.id || '').trim(),
            accountId: String(item.accountId || '').trim(),
            date: String(item.date || '').trim(),
            time: String(item.time || '').trim(),
            nickname: String(item.nickname || '').trim(),
            playerUid: String(item.playerUid || '').trim(),
            item: String(item.item || '').trim(),
            echoes: Number(item.echoes),
            status: item.status === 'sent' ? 'sent' : 'pending',
            createdAt: Number(item.createdAt) || Date.now(),
          };
        });
        if (records.some((item) => !item.id || !accountIds.has(item.accountId) || !item.date || !item.time || !item.nickname || !item.playerUid || !item.item || !Number.isFinite(item.echoes) || item.echoes < 0)) {
          return error('订单数据不完整，或引用了不存在的账号');
        }
        if (new Set(records.map((item) => item.id)).size !== records.length) return error('订单 ID 不能重复');
        const dailyCounts = new Map<string, number>();
        for (const item of records) {
          const key = `${item.accountId}|${item.date}`;
          dailyCounts.set(key, (dailyCounts.get(key) || 0) + 1);
        }
        for (const [key, count] of dailyCounts) {
          const accountId = key.split('|')[0];
          const account = accounts.find((item) => item.id === accountId);
          if (account && count > account.dailyLimit) return error(`账号「${account.name}」有日期超过每日上限`, 409);
        }
        const contacts = body.contacts.map((value) => {
          const item = value as Record<string, unknown>;
          return {
            id: String(item.id || '').trim(),
            name: String(item.name || '').trim(),
            playerUid: String(item.playerUid || '').trim(),
            type: item.type === 'white' ? 'white' : 'black',
            createdAt: Number(item.createdAt) || Date.now(),
          };
        });
        if (contacts.some((item) => !item.id || !item.playerUid)) return error('名单数据不完整');
        if (new Set(contacts.map((item) => item.id)).size !== contacts.length) return error('名单 ID 不能重复');
        const statements: D1PreparedStatement[] = [
          env.DB.prepare('DELETE FROM delivery_records'),
          env.DB.prepare('DELETE FROM contacts'),
          env.DB.prepare('DELETE FROM accounts'),
          ...accounts.map((item) => env.DB.prepare('INSERT INTO accounts (id, name, daily_limit, created_at) VALUES (?, ?, ?, ?)').bind(item.id, item.name, item.dailyLimit, item.createdAt)),
          ...records.map((item) => env.DB.prepare(`INSERT INTO delivery_records
            (id, account_id, delivery_date, delivery_time, nickname, player_uid, item, echoes, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(item.id, item.accountId, item.date, item.time, item.nickname, item.playerUid, item.item, item.echoes, item.status, item.createdAt)),
          ...contacts.map((item) => env.DB.prepare('INSERT INTO contacts (id, name, player_uid, type, created_at) VALUES (?, ?, ?, ?, ?)').bind(item.id, item.name, item.playerUid, item.type, item.createdAt)),
        ];
        await env.DB.batch(statements);
        return json({ ok: true, accounts: accounts.length, records: records.length, contacts: contacts.length });
      }
      if (request.method === 'GET' && segments[0] === 'api' && segments[1] === 'accounts') {
        const result = await env.DB.prepare('SELECT id, name, daily_limit AS dailyLimit, created_at AS createdAt FROM accounts ORDER BY created_at ASC').all();
        return json(result.results);
      }
      if (request.method === 'POST' && url.pathname === '/api/accounts') {
        const body = await request.json<{ name?: string; dailyLimit?: number }>();
        const name = body.name?.trim();
        const dailyLimit = Number(body.dailyLimit ?? 5);
        if (!name || !Number.isInteger(dailyLimit) || dailyLimit < 1) return error('账号名称和每日上限无效');
        const id = newId();
        const createdAt = Date.now();
        await env.DB.prepare('INSERT INTO accounts (id, name, daily_limit, created_at) VALUES (?, ?, ?, ?)').bind(id, name, dailyLimit, createdAt).run();
        return json({ id, name, dailyLimit, createdAt }, 201);
      }
      if (request.method === 'DELETE' && segments[0] === 'api' && segments[1] === 'accounts' && segments[2]) {
        if (segments[2] === 'main') return error('主号不能删除', 409);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM delivery_records WHERE account_id = ?').bind(segments[2]),
          env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(segments[2]),
        ]);
        return json({ ok: true });
      }
      if (request.method === 'GET' && segments[0] === 'api' && segments[1] === 'records') {
        const accountId = url.searchParams.get('accountId');
        const date = url.searchParams.get('date');
        if (!accountId || !date) return error('缺少 accountId 或 date');
        const result = await env.DB.prepare(`SELECT id, account_id AS accountId, delivery_date AS date, delivery_time AS time,
            nickname, player_uid AS playerUid, item, echoes, status, created_at AS createdAt
          FROM delivery_records WHERE account_id = ? AND delivery_date = ? ORDER BY delivery_time ASC, created_at ASC`).bind(accountId, date).all();
        return json(result.results);
      }
      if (request.method === 'POST' && url.pathname === '/api/records') {
        const body = await request.json<Record<string, unknown>>();
        const accountId = String(body.accountId || '');
        const date = String(body.date || '');
        const time = String(body.time || '');
        const nickname = String(body.nickname || '').trim();
        const playerUid = String(body.playerUid || '').trim();
        const item = String(body.item || '').trim();
        const echoes = Number(body.echoes);
        if (!accountId || !date || !time || !nickname || !playerUid || !item || !Number.isFinite(echoes) || echoes < 0) return error('订单字段不完整');
        const account = await env.DB.prepare('SELECT daily_limit AS dailyLimit FROM accounts WHERE id = ?').bind(accountId).first<{ dailyLimit: number }>();
        if (!account) return error('账号不存在', 404);
        const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM delivery_records WHERE account_id = ? AND delivery_date = ?').bind(accountId, date).first<{ count: number }>();
        if (Number(count?.count || 0) >= account.dailyLimit) return error(`该账号当天已达到 ${account.dailyLimit} 单上限`, 409);
        const id = newId();
        const createdAt = Date.now();
        await env.DB.prepare(`INSERT INTO delivery_records
          (id, account_id, delivery_date, delivery_time, nickname, player_uid, item, echoes, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`).bind(id, accountId, date, time, nickname, playerUid, item, echoes, createdAt).run();
        return json({ id, accountId, date, time, nickname, playerUid, item, echoes, status: 'pending', createdAt }, 201);
      }
      if (request.method === 'PATCH' && segments[0] === 'api' && segments[1] === 'records' && segments[2]) {
        const body = await request.json<Record<string, unknown>>();
        const fields = ['time', 'nickname', 'playerUid', 'item', 'echoes', 'status'] as const;
        const updates: string[] = [];
        const values: unknown[] = [];
        for (const field of fields) {
          if (body[field] !== undefined) {
            const column = field === 'playerUid' ? 'player_uid' : field;
            updates.push(`${column} = ?`);
            values.push(field === 'echoes' ? Number(body[field]) : body[field]);
          }
        }
        if (!updates.length) return error('没有需要修改的字段');
        values.push(segments[2]);
        await env.DB.prepare(`UPDATE delivery_records SET ${updates.join(', ')} WHERE id = ?`).bind(...values).run();
        return json({ ok: true });
      }
      if (request.method === 'DELETE' && segments[0] === 'api' && segments[1] === 'records' && segments[2]) {
        await env.DB.prepare('DELETE FROM delivery_records WHERE id = ?').bind(segments[2]).run();
        return json({ ok: true });
      }
      if (request.method === 'GET' && url.pathname === '/api/contacts') {
        const result = await env.DB.prepare('SELECT id, name, player_uid AS playerUid, type, created_at AS createdAt FROM contacts ORDER BY created_at DESC').all();
        return json(result.results);
      }
      if (request.method === 'POST' && url.pathname === '/api/contacts') {
        const body = await request.json<{ name?: string; playerUid?: string; type?: string }>();
        const playerUid = body.playerUid?.trim();
        if (!playerUid || (body.type !== 'black' && body.type !== 'white')) return error('名单字段不完整');
        const id = newId();
        const createdAt = Date.now();
        await env.DB.prepare('INSERT INTO contacts (id, name, player_uid, type, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, body.name?.trim() || '', playerUid, body.type, createdAt).run();
        return json({ id, name: body.name?.trim() || '', playerUid, type: body.type, createdAt }, 201);
      }
      if (request.method === 'DELETE' && segments[0] === 'api' && segments[1] === 'contacts' && segments[2]) {
        await env.DB.prepare('DELETE FROM contacts WHERE id = ?').bind(segments[2]).run();
        return json({ ok: true });
      }
      return error('Not found', 404);
    } catch (cause) {
      console.error(cause);
      return error('服务器处理失败', 500);
    }
  },
};
