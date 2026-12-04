// Prueba de carga de Discordia: API REST a través de Kong y entrega de mensajes por el WebSocket del chat.
// Cómo correrlo y qué mide: loadtest/README.md. Resultados: docs/PRUEBAS-DE-CARGA.md.
import http from 'k6/http';
import ws from 'k6/ws';
import { check, fail } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const env = (name, fallback) => __ENV[name] || fallback;
const BASE_URL = env('BASE_URL', 'http://localhost:8000');
const WS_URL = env('WS_URL', BASE_URL.replace(/^http/, 'ws'));
const AUTH0_DOMAIN = env('AUTH0_DOMAIN', 'dev-dppme5iaqg60gkmo.us.auth0.com');
const AUTH0_AUDIENCE = env('AUTH0_AUDIENCE', 'https://api.discordia.com');
const USERS = Number(env('USERS', '50'));
const PROFILE = env('PROFILE', 'smoke');
const SERVER_NAME = env('SERVER_NAME', 'loadtest');
const SEND_INTERVAL_MS = Number(env('SEND_INTERVAL_S', '5')) * 1000;
const EMAIL = env('LOADTEST_EMAIL', 'loadtest+{n}@discordia.test'); // {n} = 000, 001, ...
const MARK = 'lt|';
const DEBUG = __ENV.DEBUG === '1'; // loguea cada mensaje mandado y recibido por WebSocket // prefijo de los mensajes de k6: así se reconocen al recibirlos

// Perfiles: chat = VUs con un WebSocket abierto cada uno; api = pedidos REST por segundo
const PROFILES = {
  smoke: {
    chat: { executor: 'constant-vus', vus: 2, duration: '30s' },
    api: { executor: 'constant-arrival-rate', rate: 1, timeUnit: '1s', duration: '30s', preAllocatedVUs: 2 },
  },
  load: {
    chat: { executor: 'constant-vus', vus: 50, duration: '5m' },
    api: { executor: 'constant-arrival-rate', rate: 10, timeUnit: '1s', duration: '5m', preAllocatedVUs: 20, maxVUs: 150 },
  },
  stress: {
    chat: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '2m', target: 100 },
        { duration: '2m', target: 200 },
        { duration: '2m', target: 300 },
        { duration: '1m', target: 0 },
      ],
    },
    api: {
      executor: 'ramping-arrival-rate',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 300,
      stages: [
        { duration: '2m', target: 30 },
        { duration: '2m', target: 60 },
        { duration: '2m', target: 100 },
        { duration: '1m', target: 0 },
      ],
    },
  },
  // Producción: los frames de WebSocket no cuentan para el rate limit de Kong (300/min por IP), los pedidos
  // REST sí: 2 req/s = 120/min, más los upgrades de los WebSockets, queda debajo
  prod: {
    chat: { executor: 'constant-vus', vus: 50, duration: '5m' },
    api: { executor: 'constant-arrival-rate', rate: 2, timeUnit: '1s', duration: '5m', preAllocatedVUs: 5, maxVUs: 50 },
  },
};
if (!PROFILES[PROFILE]) throw new Error(`PROFILE desconocido: ${PROFILE} (${Object.keys(PROFILES).join(', ')})`);
const profile = PROFILES[PROFILE];
// Cuánto mantiene cada VU su WebSocket: la duración del escenario (en stress, hasta el final de cada etapa)
const WS_HOLD_MS = Number(env('WS_HOLD_S', PROFILE === 'stress' ? '60' : String(parseDuration(profile.chat.duration)))) * 1000;

const wsDelivery = new Trend('ws_delivery_ms', true);
const wsSent = new Counter('chat_msgs_sent');
const wsReceived = new Counter('chat_msgs_received');
const wsDuplicated = new Counter('chat_msgs_duplicated'); // el mismo mensaje llegó más de una vez al mismo socket
const wsConnectOk = new Rate('ws_connect_ok');
const wsErrors = new Counter('ws_errors');

const p95 = (ms) => [{ threshold: `p(95)<${ms}`, abortOnFail: false }];
export const options = {
  setupTimeout: '5m',
  scenarios: {
    chat_realtime: { ...profile.chat, exec: 'chat' },
    api_browse: { ...profile.api, exec: 'browse' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:GET /users/me}': p95(500),
    'http_req_duration{name:GET /servers}': p95(500),
    'http_req_duration{name:GET messages}': p95(500),
    'http_req_duration{name:POST message}': p95(500),
    ws_delivery_ms: p95(300),
    ws_connect_ok: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

function parseDuration(d) {
  const m = /^(\d+)(s|m)$/.exec(d);
  return m[2] === 'm' ? Number(m[1]) * 60 : Number(m[1]);
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });
// Respuestas que en el setup no son error: 409 = ya existía (corridas anteriores), 403 = usuario sin crear
const setupOk = http.expectedStatuses(200, 201, 204, 403, 409);

function auth0(path, body, headers = {}) {
  return http.post(`https://${AUTH0_DOMAIN}${path}`, JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', ...headers },
    responseCallback: setupOk,
    tags: { name: `auth0 ${path}` },
  });
}

function passwordToken(email) {
  return auth0('/oauth/token', {
    grant_type: 'http://auth0.com/oauth/grant-type/password-realm',
    realm: 'Username-Password-Authentication',
    client_id: __ENV.AUTH0_CLIENT_ID,
    client_secret: __ENV.AUTH0_CLIENT_SECRET,
    username: email,
    password: __ENV.LOADTEST_PASSWORD,
    audience: AUTH0_AUDIENCE,
    scope: 'openid profile email',
  });
}

// Crea el usuario ya verificado: Auth0 (post-login action) y Auth-User rechazan emails sin verificar, así
// que /dbconnections/signup no sirve. Necesita una app M2M con create:users
function createUser(mgmtToken, email, username) {
  const res = auth0(
    '/api/v2/users',
    { email, username, password: __ENV.LOADTEST_PASSWORD, connection: 'Username-Password-Authentication', email_verified: true },
    auth(mgmtToken),
  );
  if (res.status !== 201 && res.status !== 409) fail(`no se pudo crear ${email}: ${res.status} ${res.body}`);
}

function managementToken() {
  if (!__ENV.AUTH0_MGMT_CLIENT_ID) fail('faltan usuarios en Auth0 y no hay AUTH0_MGMT_CLIENT_ID para crearlos');
  const res = auth0('/oauth/token', {
    grant_type: 'client_credentials',
    client_id: __ENV.AUTH0_MGMT_CLIENT_ID,
    client_secret: __ENV.AUTH0_MGMT_CLIENT_SECRET,
    audience: `https://${AUTH0_DOMAIN}/api/v2/`,
  });
  if (res.status !== 200) fail(`token de la Management API: ${res.status} ${res.body}`);
  return res.json('access_token');
}

function api(method, path, token, body, params = {}) {
  return http.request(method, `${BASE_URL}${path}`, body === undefined ? null : JSON.stringify(body), {
    headers: { ...auth(token), 'Content-Type': 'application/json' },
    ...params,
  });
}

export function setup() {
  for (const name of ['AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET', 'LOADTEST_PASSWORD']) {
    if (!__ENV[name]) fail(`falta ${name} (ver loadtest/.env.example)`);
  }

  // 1. Un token por usuario; los que no existen se crean y se reintenta
  let mgmt = null;
  const tokens = [];
  for (let i = 0; i < USERS; i++) {
    const email = EMAIL.replace('{n}', String(i).padStart(3, '0'));
    let res = passwordToken(email);
    // invalid_grant = usuario inexistente (o contraseña distinta); cualquier otro 403 (grant no habilitado,
    // secret mal, email sin verificar) no se arregla creando el usuario
    if (res.status === 403 && res.json('error') === 'invalid_grant') {
      mgmt = mgmt || managementToken();
      createUser(mgmt, email, username(i)); // la connection de Auth0 exige username
      res = passwordToken(email);
    }
    if (res.status !== 200) fail(`token de ${email}: ${res.status} ${res.body}`);
    tokens.push(res.json('access_token'));
  }

  // 2. Perfil en Auth-User (409 = ya registrado)
  tokens.forEach((t, i) => {
    const res = api('POST', '/api/v1/users/me', t, { username: username(i) }, {
      responseCallback: setupOk,
    });
    if (res.status !== 201 && res.status !== 409) fail(`perfil ${i}: ${res.status} ${res.body}`);
  });

  // 3. El usuario 0 reusa o crea el servidor de prueba (crearlo agrega un canal de texto por defecto)
  const owner = tokens[0];
  let server = api('GET', '/api/v1/servers', owner).json().find((s) => s.name === SERVER_NAME);
  if (!server) {
    const res = http.post(`${BASE_URL}/api/v1/servers`, { name: SERVER_NAME }, { headers: auth(owner) });
    if (res.status !== 201) fail(`crear servidor: ${res.status} ${res.body}`);
    server = res.json();
  }
  const channel = server.channels.find((c) => c.type === 'text');
  if (!channel) fail(`el servidor ${SERVER_NAME} no tiene canal de texto`);

  // 4. Todos se unen (unirse siendo miembro no duplica la membresía)
  const invite = api('POST', `/api/v1/servers/${server.id}/invites`, owner, {});
  if (invite.status !== 201) fail(`invitación: ${invite.status} ${invite.body}`);
  const code = invite.json('code');
  tokens.slice(1).forEach((t, i) => {
    const res = api('POST', `/api/v1/invites/${code}/join`, t, {});
    if (res.status !== 200) fail(`join ${i + 1}: ${res.status} ${res.body}`);
  });

  return { tokens, serverId: server.id, channelId: channel.id };
}

const username = (i) => `loadtest_${String(i).padStart(3, '0')}`;
const tokenFor = (data) => data.tokens[(__VU - 1) % data.tokens.length];

// Cada VU abre el WebSocket del canal, manda un mensaje cada SEND_INTERVAL_S y mide cuánto tarda en llegarle
// cada mensaje de los otros VUs. Todos corren en el mismo proceso: Date.now() es el mismo reloj
export function chat(data) {
  const url = `${WS_URL}/api/v1/chat/channels/${data.channelId}/ws?token=${tokenFor(data)}`;
  const me = `${MARK}${__VU}|`;
  const seen = new Set();

  const res = ws.connect(url, { tags: { name: 'WS channel' } }, (socket) => {
    socket.on('open', () => {
      socket.setInterval(() => {
        const content = `${me}${Date.now()}`;
        if (DEBUG) console.log(`sent vu=${__VU} ${content}`);
        socket.send(JSON.stringify({ content }));
        wsSent.add(1);
      }, SEND_INTERVAL_MS);
      socket.setTimeout(() => socket.close(), WS_HOLD_MS);
    });

    socket.on('message', (raw) => {
      if (DEBUG) console.log(`recv vu=${__VU} me=${me} ${String(raw).slice(0, 200)}`);
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg.error) {
        wsErrors.add(1, { code: String(msg.code || msg.status) });
        return;
      }
      const content = msg.content;
      if (typeof content !== 'string' || !content.startsWith(MARK) || content.startsWith(me)) return;
      if (seen.has(content)) {
        wsDuplicated.add(1);
        return;
      }
      seen.add(content);
      wsReceived.add(1);
      wsDelivery.add(Date.now() - Number(content.slice(content.lastIndexOf('|') + 1)));
    });

    socket.on('error', () => wsErrors.add(1, { code: 'socket' }));
  });

  wsConnectOk.add(res && res.status === 101);
}

// Lo que hace un cliente al navegar: perfil, servidores, historial del canal y mandar un mensaje por REST
export function browse(data) {
  const token = tokenFor(data);
  const messages = `/api/v1/chat/channels/${data.channelId}/messages`;
  const calls = [
    () => api('GET', '/api/v1/users/me', token, undefined, { tags: { name: 'GET /users/me' } }),
    () => api('GET', '/api/v1/servers', token, undefined, { tags: { name: 'GET /servers' } }),
    () => api('GET', `${messages}?limit=50`, token, undefined, { tags: { name: 'GET messages' } }),
    () => api('POST', messages, token, { content: `rest ${Date.now()}` }, { tags: { name: 'POST message' } }),
  ];
  const res = calls[Math.floor(Math.random() * calls.length)]();
  check(res, { 'status 2xx': (r) => r.status >= 200 && r.status < 300 });
}
