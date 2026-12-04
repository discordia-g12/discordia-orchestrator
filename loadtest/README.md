# Pruebas de carga (k6)

Un script, `discordia.js`, con dos escenarios que corren a la vez:

- **`chat_realtime`**: cada usuario virtual abre el WebSocket de un canal
  (`/api/v1/chat/channels/<id>/ws`) y manda un mensaje cada `SEND_INTERVAL_S` (5 s). Mide cuánto tarda cada
  mensaje en llegarle a los demás (`ws_delivery_ms`), cuántos se mandan y reciben (`chat_msgs_sent`,
  `chat_msgs_received`; en régimen, recibidos ≈ enviados × (VUs − 1)), si un mismo mensaje llega dos veces
  (`chat_msgs_duplicated`) y si el WebSocket abre (`ws_connect_ok`). `ws_msgs_sent` / `ws_msgs_received`
  son las de k6: cuentan todos los frames, incluido el eco de los propios y los mensajes mandados por REST.
  `-e DEBUG=1` loguea cada mensaje mandado y recibido.
- **`api_browse`**: pedidos REST a ritmo fijo, mezclando `GET /users/me`, `GET /servers`, el historial del
  canal y `POST` de un mensaje.

Todo pasa por Kong con tokens reales de Auth0. El `setup()` es idempotente: crea en Auth0 los usuarios
`loadtest+000…@discordia.test` que falten (ya verificados), les da de alta el perfil, reusa o crea el
servidor `loadtest` y los une con una invitación.

Resultados y análisis: [`docs/PRUEBAS-DE-CARGA.md`](../docs/PRUEBAS-DE-CARGA.md).

## Perfiles (`PROFILE`)

| Perfil | WebSockets | REST | Duración | Para qué |
|---|---|---|---|---|
| `smoke` | 2 | 1 req/s | 30 s | Ver que el setup y los checks andan |
| `load` | 50 | 10 req/s | 5 min | Línea base (local) |
| `stress` | 0 → 300 | 5 → 100 req/s | 7 min | Buscar el punto de quiebre (local) |
| `prod` | 50 | 2 req/s | 5 min | Una corrida contra producción, debajo del rate limit |

Umbrales: error HTTP < 1 %, p95 < 500 ms por endpoint, p95 de entrega por WebSocket < 300 ms y > 99 % de
WebSockets abiertos. Si uno falla, k6 termina con código 99 (en `stress` es lo esperado).

## Correr en local

1. Instalar k6 (`brew install k6`, o la imagen `grafana/k6`).
2. En `deploy/.env`, subir el rate limit de Kong: k6 sale de una sola IP y el límite global es 300/min.

   ```
   GLOBAL_RATE_LIMIT_MINUTE=100000
   ```

   y levantar todo: `docker compose -f deploy/docker-compose.yml up -d --build`.
3. `cp loadtest/.env.example loadtest/.env` y completar los secretos. La primera vez hace falta
   `AUTH0_MGMT_CLIENT_*` (una app M2M con `create:users`) para crear los usuarios; después ya no.
4. Correr:

   ```bash
   set -a; source loadtest/.env; set +a
   mkdir -p loadtest/results
   k6 run -e PROFILE=smoke --summary-export loadtest/results/smoke-$(date +%F-%H%M).json loadtest/discordia.js
   ```

Mientras corre, mirar en Grafana (`http://localhost:3030`) *Comportamiento* (latencia y 5xx de Kong por
ruta) y *Recursos* (CPU y memoria por contenedor).

## Contra producción

Solo el perfil `prod` (50 WebSockets + 2 req/s, 5 min), una vez, avisando al equipo y en horario sin uso.

**Qué cambia respecto de local**

- **Rate limit**: en producción es 300 pedidos/min por IP y no se toca. Kong cuenta por la IP real
  (`CF-Connecting-IP`): la de tu conexión, compartida con cualquiera que use la app desde la misma red. Los
  frames del WebSocket no cuentan, solo el upgrade. El `setup()` hace ~100 pedidos a Kong y el perfil `prod`
  ~120/min más los 50 upgrades: entra, pero **dejá pasar un minuto entre corridas** y no uses la app desde
  la misma red mientras corre.
- **Datos**: los usuarios de Auth0 ya existen (es el mismo tenant), pero el perfil, el servidor `loadtest` y
  las membresías se crean en el RDS de producción la primera vez, y los mensajes quedan en Atlas
  (~3000 por corrida: 50 VUs × un mensaje cada 5 s × 5 min). Se reusan en las corridas siguientes.
- **Latencia**: incluye el viaje tu máquina → Cloudflare → edge → realtime. La entrega por WebSocket se sigue
  midiendo bien porque envío y recepción salen de la misma máquina.

**Pasos**

1. Avisar en el canal del equipo y elegir un horario sin uso.
2. Abrir Grafana de producción (port forward por SSM, ver `docs/ARQUITECTURA.md` §10) en *Comportamiento* y
   *Recursos*.
3. Un `smoke` para confirmar que Cloudflare deja pasar a k6 y que el setup anda contra el RDS:

   ```bash
   set -a; source loadtest/.env; set +a
   BASE_URL=https://api.discordia.lol k6 run -e PROFILE=smoke --summary-export loadtest/results/prod-smoke-$(date +%F-%H%M).json loadtest/discordia.js
   ```

   Si el setup falla con 403 y HTML en vez de JSON, es Cloudflare (Bot Fight Mode / WAF): no forzarlo,
   revisar la regla antes de seguir.
4. Esperar un minuto (ventana del rate limit) y correr el perfil `prod`:

   ```bash
   BASE_URL=https://api.discordia.lol k6 run -e PROFILE=prod --summary-export loadtest/results/prod-$(date +%F-%H%M).json loadtest/discordia.js
   ```

5. Si aparecen 429 en el resumen, la corrida no mide al sistema sino al rate limit: anotarlo y no subir la
   carga.
6. Capturas de Grafana (latencia de Kong por ruta, CPU y memoria de `chat-engine-service`,
   `server-roles-service` y `gateway`) y pasar los números a `docs/PRUEBAS-DE-CARGA.md`.

`AUTH0_MGMT_CLIENT_*` ya no hace falta (los usuarios existen). Después de la corrida se puede borrar la app
`discordia-loadtest` de Auth0 o sacarle `create:users`.
