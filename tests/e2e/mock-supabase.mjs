/**
 * REL-001 — Local mock of the Supabase API surface (GoTrue + PostgREST subset)
 * used by the Playwright smoke suite.
 *
 * WHY A MOCK: the live project host is unreachable (INFRA-001, NXDOMAIN), so
 * the smoke suite runs the real UI against this contract-shaped stand-in. It
 * intentionally mirrors only the request/response shapes the application
 * exercises. It does NOT implement RLS, and GoTrue beyond the password grant.
 *
 * Realtime is emulated just far enough to be honest: the WebSocket endpoint
 * accepts the `phx_join` handshake and the mock pushes `postgres_changes`
 * frames after each REST mutation, so the client reaches SUBSCRIBED instead of
 * logging a handshake failure. That exercises the client's CDC path; it is not
 * Postgres CDC, and it does not model server-side filters or RLS. An e2e pass
 * here validates client behaviour, not the real PostgREST/GoTrue contract (same
 * caveat as the audit's MOCK suites).
 *
 * Run: `node tests/e2e/mock-supabase.mjs` (port 45454 by default).
 */
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 45454);

const USER_ID = '11111111-1111-4111-8111-111111111111';
const EMAIL = 'smoke@example.com';
const PASSWORD = 'Password123!';
const CREATED = '2026-01-01T00:00:00.000Z';

const authUser = {
  id: USER_ID,
  aud: 'authenticated',
  role: 'authenticated',
  email: EMAIL,
  email_confirmed_at: CREATED,
  phone: '',
  created_at: CREATED,
  updated_at: CREATED,
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  identities: [],
  is_anonymous: false,
};

const profiles = [
  {
    id: USER_ID,
    email: EMAIL,
    full_name: 'Smoke Tester',
    avatar_url: null,
    created_at: CREATED,
    updated_at: CREATED,
  },
];

const categories = [
  {
    id: '22222222-2222-4222-8222-222222222222',
    user_id: USER_ID,
    name: 'Work',
    color_hex: '#545ccb', // iris-500
    created_at: CREATED,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    user_id: USER_ID,
    name: 'Home',
    color_hex: '#1e6b3d', // moss-600
    created_at: CREATED,
  },
];

/**
 * Fixture rows so a fresh dashboard has something to look at (and so the manual
 * QA pass can exercise filters, priorities and the overdue count without
 * hand-building a dataset first). This is test data with invented content — it
 * is never served by the application itself.
 */
const SEED_TODOS = [
  {
    id: '44444444-4444-4444-8444-444444444401',
    category_id: categories[0].id,
    title: 'Write the Q4 planning note',
    description: 'Draft, then circulate for comment before Friday.',
    priority: 'high',
    is_completed: false,
    due_date: '2027-01-08T17:00:00.000Z',
  },
  {
    id: '44444444-4444-4444-8444-444444444402',
    category_id: categories[0].id,
    title: 'Book the venue deposit',
    description: null,
    priority: 'urgent',
    is_completed: false,
    due_date: '2026-11-02T09:00:00.000Z', // deliberately in the past: overdue
  },
  {
    id: '44444444-4444-4444-8444-444444444403',
    category_id: categories[1].id,
    title: 'Replace the kitchen filter',
    description: 'Cartridge arrived; the housing needs a quarter turn.',
    priority: 'medium',
    is_completed: false,
    due_date: null,
  },
  {
    id: '44444444-4444-4444-8444-444444444404',
    category_id: categories[1].id,
    title: 'Sort the winter storage bin',
    description: null,
    priority: 'low',
    is_completed: true,
    due_date: null,
  },
  {
    id: '44444444-4444-4444-8444-444444444405',
    category_id: null,
    title: 'Read the accessibility guidance before the next design review and write up the three points that affect this dashboard',
    description: 'Long title on purpose — it exercises the truncation and the title attribute.',
    priority: 'medium',
    is_completed: false,
    due_date: '2027-02-01T12:00:00.000Z',
  },
];

const todos = SEED_TODOS.map((todo, index) => ({
  user_id: USER_ID,
  position: index,
  completed_at: todo.is_completed ? CREATED : null,
  created_at: CREATED,
  updated_at: CREATED,
  ...todo,
}));

let positionCounter = todos.length;

/** access_token -> user id; refresh_token -> user id */
const accessTokens = new Map();
const refreshTokens = new Map();

function base64url(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function issueSession() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  // Structurally valid JWT so client-side expiry decoding succeeds.
  const accessToken = [
    base64url({ alg: 'HS256', typ: 'JWT' }),
    base64url({
      sub: USER_ID,
      aud: 'authenticated',
      role: 'authenticated',
      email: EMAIL,
      exp,
      iat: exp - 3600,
      session_id: 'smoke-session',
    }),
    'smoke-signature',
  ].join('.');

  const refreshToken = `smoke-refresh-${randomUUID()}`;
  accessTokens.set(accessToken, USER_ID);
  refreshTokens.set(refreshToken, USER_ID);

  return {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: refreshToken,
    user: authUser,
  };
}

/* ------------------------------------------------------------------ */
/* HTTP plumbing                                                       */
/* ------------------------------------------------------------------ */

function cors(res, req) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Expose-Headers', 'content-range');
  res.setHeader('Vary', 'Origin');
}

function send(res, req, status, body, extraHeaders = {}) {
  cors(res, req);
  for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
  if (body === null) {
    res.writeHead(status);
    res.end();
    return;
  }
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw === '' ? {} : JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
  });
}

function bearerUserId(req) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : header;
  return accessTokens.get(token) ?? null;
}

/* ------------------------------------------------------------------ */
/* PostgREST subset                                                    */
/* ------------------------------------------------------------------ */

const tables = { todos, categories, profiles };

const EQ_ONLY_PARAMS = new Set(['select', 'order', 'on_conflict', 'columns', 'limit', 'offset']);

function applyFilters(rows, params) {
  const filters = [];
  for (const [key, value] of params.entries()) {
    if (EQ_ONLY_PARAMS.has(key)) continue;
    if (typeof value === 'string' && value.startsWith('eq.')) {
      filters.push([key, value.slice(3)]);
    }
  }
  return rows.filter((row) => filters.every(([field, expected]) => String(row[field]) === expected));
}

function applyOrder(rows, params) {
  const keys = params
    .getAll('order')
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [field, direction] = entry.split('.');
      return { field, direction: direction === 'desc' ? -1 : 1 };
    });
  if (keys.length === 0) return rows;

  return rows.slice().sort((a, b) => {
    for (const { field, direction } of keys) {
      const left = a[field];
      const right = b[field];
      let comparison = 0;
      if (typeof left === 'number' && typeof right === 'number') {
        comparison = left - right;
      } else {
        const leftTime = Date.parse(left);
        const rightTime = Date.parse(right);
        comparison =
          Number.isNaN(leftTime) || Number.isNaN(rightTime)
            ? String(left).localeCompare(String(right))
            : leftTime - rightTime;
      }
      if (comparison !== 0) return comparison * direction;
    }
    return 0;
  });
}

function withEmbed(rows, selectValue) {
  if (typeof selectValue === 'string' && selectValue.includes('category:categories(')) {
    return rows.map((row) => ({
      ...row,
      category: categories.find((category) => category.id === row.category_id) ?? null,
    }));
  }
  return rows.map((row) => ({ ...row }));
}

function wantsSingleObject(req) {
  return (req.headers.accept ?? '').includes('vnd.pgrst.object+json');
}

function representation(res, req, rows, statusWhenEmpty = 200) {
  if (wantsSingleObject(req)) {
    if (rows.length === 1) {
      send(res, req, 200, rows[0]);
    } else {
      send(res, req, 406, {
        code: 'PGRST116',
        details: `The result contains ${rows.length} rows`,
        hint: null,
        message: 'JSON object requested, multiple (or no) rows returned',
      });
    }
    return;
  }
  send(res, req, rows.length === 0 ? statusWhenEmpty : 200, rows);
}

function todoDefaults(body) {
  positionCounter += 1;
  return {
    id: randomUUID(),
    user_id: body.user_id ?? USER_ID,
    category_id: body.category_id ?? null,
    title: body.title ?? '',
    description: body.description ?? null,
    priority: body.priority ?? 'medium',
    is_completed: body.is_completed ?? false,
    completed_at: body.completed_at ?? null,
    due_date: body.due_date ?? null,
    position: body.position ?? positionCounter,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function categoryDefaults(body) {
  return {
    id: randomUUID(),
    user_id: body.user_id ?? USER_ID,
    name: body.name ?? '',
    color_hex: body.color_hex ?? '#3366ff',
    created_at: new Date().toISOString(),
  };
}

async function handleRest(req, res, tableName, params) {
  const rows = tables[tableName];
  if (!rows) {
    send(res, req, 404, { code: 'PGRST205', message: `Could not find the table 'public.${tableName}'` });
    return;
  }

  const selectValue = params.get('select');

  if (req.method === 'GET') {
    const matched = withEmbed(applyOrder(applyFilters(rows, params), params), selectValue);
    representation(res, req, matched);
    return;
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    const inputs = Array.isArray(body) ? body : [body];
    const inserted = inputs.map((input) => {
      const row = tableName === 'todos' ? todoDefaults(input) : categoryDefaults(input);
      rows.push(row);
      broadcastChange(tableName, 'INSERT', row, {});
      return row;
    });
    const returnRepresentation = (req.headers.prefer ?? '').includes('return=representation');
    if (!returnRepresentation) {
      send(res, req, 201, null, { Location: `/${tableName}` });
      return;
    }
    representation(res, req, withEmbed(inserted, selectValue), 201);
    return;
  }

  if (req.method === 'PATCH') {
    const body = await readBody(req);
    const matched = applyFilters(rows, params);
    for (const row of matched) {
      const previous = { ...row };
      Object.assign(row, body, { updated_at: new Date().toISOString() });
      broadcastChange(tableName, 'UPDATE', row, previous);
    }
    const returnRepresentation = (req.headers.prefer ?? '').includes('return=representation');
    if (!returnRepresentation) {
      send(res, req, 204, null);
      return;
    }
    representation(res, req, withEmbed(matched, selectValue), 200);
    return;
  }

  if (req.method === 'DELETE') {
    const matched = new Set(applyFilters(rows, params));
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      if (matched.has(rows[index])) {
        broadcastChange(tableName, 'DELETE', {}, rows[index]);
        rows.splice(index, 1);
      }
    }
    send(res, req, 204, null);
    return;
  }

  send(res, req, 405, { message: 'Method not allowed' });
}

/* ------------------------------------------------------------------ */
/* GoTrue subset                                                       */
/* ------------------------------------------------------------------ */

async function handleAuth(req, res, action, params) {
  if (req.method === 'GET' && action === 'user') {
    const userId = bearerUserId(req);
    if (userId) {
      send(res, req, 200, authUser);
    } else {
      send(res, req, 401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT: unable to parse' });
    }
    return;
  }

  if (req.method === 'POST' && action === 'logout') {
    accessTokens.clear();
    refreshTokens.clear();
    send(res, req, 204, null);
    return;
  }

  if (req.method === 'POST' && action === 'token') {
    const grantType = params.get('grant_type');
    const body = await readBody(req);
    if (grantType === 'password') {
      if (body.email === EMAIL && body.password === PASSWORD) {
        send(res, req, 200, issueSession());
      } else {
        send(res, req, 400, {
          error: 'invalid_grant',
          error_description: 'Invalid login credentials',
        });
      }
      return;
    }
    if (grantType === 'refresh_token') {
      if (refreshTokens.has(body.refresh_token)) {
        send(res, req, 200, issueSession());
      } else {
        send(res, req, 400, {
          error: 'invalid_grant',
          error_description: 'Invalid Refresh Token',
        });
      }
      return;
    }
    send(res, req, 400, { error: 'unsupported_grant_type' });
    return;
  }

  if (req.method === 'POST' && action === 'signup') {
    send(res, req, 200, issueSession());
    return;
  }

  send(res, req, 404, { code: 404, msg: `Unknown auth route: ${action}` });
}

/* ------------------------------------------------------------------ */
/* Realtime subset (Phoenix channels over WebSocket)                   */
/* ------------------------------------------------------------------ */

/** socket -> Map<topic, { id, event, schema, table, filter }[]> */
const subscribers = new Map();

/**
 * One `postgres_changes` frame in the shape @supabase/realtime-js >= 2.x
 * expects: `{ ids: [server binding ids], data: { type, record, old_record } }`.
 * `columns` is empty so the client keeps the values as sent instead of
 * re-parsing them as Postgres text columns.
 */
function changeFrame(bindingIds, tableName, eventType, newRow, oldRow) {
  return {
    ids: bindingIds,
    data: {
      schema: 'public',
      table: tableName,
      commit_timestamp: new Date().toISOString(),
      type: eventType,
      errors: null,
      columns: [],
      record: eventType === 'DELETE' ? {} : newRow,
      old_record: eventType === 'INSERT' ? {} : oldRow,
    },
  };
}

function bindingMatches(binding, tableName, eventType) {
  const eventOk = binding.event === '*' || String(binding.event).toUpperCase() === eventType;
  const schemaOk = !binding.schema || binding.schema === '*' || binding.schema === 'public';
  const tableOk = !binding.table || binding.table === '*' || binding.table === tableName;
  return eventOk && schemaOk && tableOk;
}

/** Push one change frame to every socket whose bindings match it. */
function broadcastChange(tableName, eventType, newRow, oldRow) {
  for (const [socket, topics] of subscribers) {
    if (socket.readyState !== socket.OPEN) continue;
    for (const [topic, bindings] of topics) {
      const ids = bindings
        .filter((binding) => bindingMatches(binding, tableName, eventType))
        .map((binding) => binding.id);
      if (ids.length === 0) continue;
      socket.send(
        JSON.stringify([
          null,
          null,
          topic,
          'postgres_changes',
          changeFrame(ids, tableName, eventType, newRow, oldRow),
        ])
      );
    }
  }
}

function attachRealtime(server) {
  const wss = new WebSocketServer({ server, path: '/realtime/v1/websocket' });
  let bindingCounter = 0;

  wss.on('connection', (socket) => {
    const topics = new Map();
    subscribers.set(socket, topics);

    const reply = (joinRef, ref, topic, response) => {
      socket.send(
        JSON.stringify([
          joinRef ?? null,
          ref ?? null,
          topic,
          'phx_reply',
          { status: 'ok', response: response ?? {} },
        ])
      );
    };

    socket.on('message', (raw) => {
      let frame;
      try {
        frame = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!Array.isArray(frame)) return;
      const [joinRef, ref, topic, event, payload] = frame;
      if (typeof topic !== 'string') return;

      if (event === 'phx_join') {
        // The client sends the filters it wants in `config.postgres_changes`;
        // realtime-js refuses the subscription unless the reply echoes them
        // back with a server-assigned id per binding.
        const requested = payload?.config?.postgres_changes ?? [];
        const bindings = requested.map((binding) => {
          bindingCounter += 1;
          return {
            event: binding.event,
            schema: binding.schema,
            table: binding.table,
            filter: binding.filter,
            id: `mock-binding-${bindingCounter}`,
          };
        });
        topics.set(topic, bindings);
        reply(joinRef, ref, topic, { postgres_changes: bindings });
        socket.send(
          JSON.stringify([
            joinRef ?? null,
            ref ?? null,
            topic,
            'system',
            {
              status: 'ok',
              message: 'Subscribed to PostgreSQL',
              extension: 'postgres_changes',
              channel: topic,
            },
          ])
        );
        return;
      }
      if (event === 'phx_leave') {
        topics.delete(topic);
        reply(joinRef, ref, topic, {});
        return;
      }
      // heartbeat / access_token / anything else: acknowledge so the client
      // does not tear the socket down.
      reply(joinRef, ref, topic, {});
    });

    socket.on('close', () => subscribers.delete(socket));
    socket.on('error', () => subscribers.delete(socket));
  });

  return wss;
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);

  if (req.method === 'OPTIONS') {
    cors(res, req);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      req.headers['access-control-request-headers'] ?? '*'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
    res.writeHead(204);
    res.end();
    return;
  }

  if (url.pathname === '/health') {
    send(res, req, 200, 'ok');
    return;
  }

  const authMatch = url.pathname.match(/^\/auth\/v1\/([^/]+)$/);
  if (authMatch) {
    await handleAuth(req, res, authMatch[1], url.searchParams);
    return;
  }

  const restMatch = url.pathname.match(/^\/rest\/v1\/([^/]+)$/);
  if (restMatch) {
    if (!bearerUserId(req)) {
      send(res, req, 401, {
        code: 'PGRST301',
        details: null,
        hint: null,
        message: 'JWT expired',
      });
      return;
    }
    await handleRest(req, res, restMatch[1], url.searchParams);
    return;
  }

  send(res, req, 404, { message: `No route: ${req.method} ${url.pathname}` });
});

attachRealtime(server);

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock-supabase] listening on http://127.0.0.1:${PORT}`);
});
