# Pruebas de carga y estrés

Requisito no funcional de la consigna: al menos un escenario de carga con usuarios concurrentes sobre los
endpoints críticos, incluida la entrega de mensajes en tiempo real, con resultados, cuellos de botella y
acciones tomadas. Cómo correrlo: [`loadtest/README.md`](../loadtest/README.md).

> Estado: corrió el `smoke` en local (3/12/2026). Faltan `load` y `stress` en local y `prod`. Las secciones
> con _pendiente_ se completan con los números de cada corrida (`loadtest/results/*.json`, no versionados) y
> capturas de Grafana.

## Qué se prueba

Todo entra por Kong con tokens reales de Auth0, como un cliente de verdad: se mide también la validación del
JWT, el rate limit y la resolución de identidad.

| Escenario | Qué hace | Métricas |
|---|---|---|
| `chat_realtime` | Cada usuario virtual abre el WebSocket de un mismo canal y manda un mensaje cada 5 s | `ws_delivery_ms` (envío → llegada a los otros), `chat_msgs_sent` / `chat_msgs_received` / `chat_msgs_duplicated`, `ws_connect_ok`, `ws_errors` |
| `api_browse` | Pedidos REST a ritmo fijo: `GET /users/me`, `GET /servers`, historial del canal (`limit=50`) y `POST` de mensaje | `http_req_duration` por endpoint, `http_req_failed` |

Un canal con todos adentro es el peor caso del fan-out: cada mensaje se entrega a VUs − 1 conexiones.

Cómo se mide la entrega en tiempo real: cada mensaje lleva en el texto quién lo mandó y cuándo
(`lt|<vu>|<Date.now()>`). Cuando a otro VU le llega por su WebSocket, la diferencia con `Date.now()` es la
latencia de punta a punta: Kong, Chat, guardado en Mongo, Redis pub/sub y el envío a cada conexión. Todos los
VUs corren en el mismo proceso de k6, así que no hay diferencia de relojes.

Antes de medir, el `setup()` prepara los datos a través de la misma API: pide un token a Auth0 por usuario
(los crea ya verificados si no existen), da de alta el perfil (`POST /users/me`), reusa o crea el servidor
`loadtest` y une a todos con una invitación. Es idempotente: se puede correr varias veces.

**Umbrales**: error HTTP < 1 %, p95 < 500 ms por endpoint, p95 de entrega por WebSocket < 300 ms, > 99 % de
WebSockets abiertos.

## Entorno

| | Local | Producción |
|---|---|---|
| Dónde | Los tres nodos en una máquina (`deploy/docker-compose.yml`, profile `local`) | `api.discordia.lol`: tres EC2, RDS, Atlas, detrás de Cloudflare |
| Máquina / recursos | _pendiente_ (CPU, RAM, memoria de Docker) | _pendiente_ (tipos de instancia, tier de RDS y Atlas) |
| Rate limit de Kong | `GLOBAL_RATE_LIMIT_MINUTE=100000` | 300/min por IP (sin cambios) |
| Perfiles | `smoke`, `load`, `stress` | `prod` (50 WebSockets + 2 req/s) |

Limitación de local: k6 y todos los servicios comparten CPU, así que los números son una cota inferior y
sirven para comparar antes/después, no para dimensionar producción.

## Resultados

### Local — `smoke` (2 WebSockets + 1 req/s, 30 s) — 3/12/2026

Sirve para validar el script y el entorno, no para sacar conclusiones de capacidad: con 2 usuarios no hay
contención. Todos los umbrales pasaron, 0 errores en 284 pedidos HTTP y 31/31 checks.

| Métrica | Promedio | p50 | p95 | Máx | Error |
|---|---|---|---|---|---|
| `GET /users/me` | 13.6 ms | 14.9 ms | 18.3 ms | 18.4 ms | 0 % |
| `GET /servers` | 20.6 ms | 22.0 ms | 30.4 ms | 31.5 ms | 0 % |
| `GET messages` (`limit=50`) | 25.8 ms | 25.4 ms | 35.8 ms | 36.9 ms | 0 % |
| `POST message` | 86.4 ms | 47.7 ms | 233.2 ms | 285.5 ms | 0 % |
| Entrega por WebSocket | 22.1 ms | 24.5 ms | 30.6 ms | 31.0 ms | — |
| Apertura del WebSocket | 201 ms | — | — | 203 ms | 0 % (2/2) |

- El total de `http_req_duration` (p95 513 ms, máx 1.04 s) no sirve como dato del sistema: incluye los pedidos
  del `setup()` a Auth0, que es un servicio externo. Por eso los umbrales son por endpoint.
- **`POST message` es el endpoint más lento** (p95 233 ms contra ≤ 36 ms de las lecturas): además de guardar
  en Mongo, valida el acceso contra Server-Roles y publica el evento `chat.message.created`. Es el primero a
  mirar en `load`.
- **Abrir el WebSocket tarda ~200 ms**: incluye el `channelAccessGuard` (Chat → Server-Roles). Solo pesa al
  conectar, no en cada mensaje.
- **Entrega por WebSocket: correcta.** Se verificó con una corrida con `DEBUG=1` (cada mensaje mandado y
  recibido logueado): 11 enviados, 10 recibidos por el otro usuario (el último salió al cerrar el socket),
  0 duplicados, p95 de entrega 21 ms. Cada mensaje se guarda una vez y llega una sola vez a **todas** las
  conexiones del canal, incluida la de quien lo mandó (el cliente usa ese eco como confirmación); los
  mensajes mandados por REST también llegan en vivo, y el orden se respeta (los `id` llegan crecientes y
  iguales en las dos conexiones).
- **Error del script, corregido.** Las primeras corridas mostraban 20–22 enviados y 40–50 recibidos. No era
  el sistema: los contadores se llamaban `ws_msgs_sent` / `ws_msgs_received`, que son métricas propias de
  k6 (cuentan todos los frames), así que el resumen sumaba las dos. Se reprodujo con un servidor WebSocket
  local y se renombraron a `chat_msgs_*`. Los tiempos de esas corridas siguen valiendo.

### Local — `load` (50 WebSockets + 10 req/s, 5 min)

_pendiente_

| Métrica | p50 | p95 | p99 | Error |
|---|---|---|---|---|
| `GET /users/me` | | | | |
| `GET /servers` | | | | |
| `GET messages` | | | | |
| `POST message` | | | | |
| Entrega por WebSocket | | | | |

Mensajes enviados / recibidos (esperado ≈ enviados × 49): _pendiente_

### Local — `stress` (0 → 300 WebSockets, 5 → 100 req/s)

_pendiente_: en qué punto se rompe cada umbral, qué contenedor se satura (CPU / memoria en Grafana) y qué
errores aparecen (429, 502, 503, timeouts, cierres de WebSocket).

### Producción — `prod`

_pendiente_

## Cuellos de botella

Hipótesis a confirmar o descartar con las corridas (las de arriba de todo son las más probables por el
diseño):

| # | Dónde | Por qué podría serlo | Cómo se ve | Resultado |
|---|---|---|---|---|
| 1 | Rate limit de Kong | 300 req/min por IP; detrás de Cloudflare es por IP real, pero en una red compartida (facultad, NAT) muchos usuarios son una IP | 429 en k6 sin subir el límite | _pendiente_ |
| 2 | Kong con 1 worker (`KONG_NGINX_WORKER_PROCESSES=1`) | Toda la API y los WebSockets pasan por un solo proceso de nginx | CPU de `gateway` al 100 % en cAdvisor y p95 de todas las rutas subiendo juntas | _pendiente_ |
| 3 | Identidad canónica (Kong → Auth-User) | `auth0_validator.lua` la resuelve contra Auth-User; está cacheada en memoria de Kong, así que solo debería pesar en el arranque (muchos usuarios nuevos a la vez) | Pico de latencia al principio de la corrida, atado a `auth-service` | _pendiente_ |
| 4 | `channelAccessGuard` (Chat → Server-Roles) | Cada WebSocket que se abre y cada pedido de historial consulta `/internal/channels/{id}/access` | Conexiones lentas / fallidas con `server-roles-service` cargado | _pendiente_ |
| 5 | Chat en un solo proceso Node | Recibe, guarda en Mongo y hace el fan-out a todas las conexiones del canal | `ws_delivery_ms` sube con los VUs y CPU de `chat-engine-service` alta | _pendiente_ |
| 6 | Atlas / RDS (producción) | Tiers chicos | Latencia de historial y `POST` en prod muy por encima de local | _pendiente_ |

## Acciones tomadas

| Cuello de botella | Cambio | Antes | Después |
|---|---|---|---|
| Rate limit global sin forma de ajustarlo para pruebas | `GLOBAL_RATE_LIMIT_MINUTE` en el Gateway (default 300, producción sin cambios) | k6 recibe 429 al pasar 300 req/min | _pendiente_ |
| _pendiente_ | | | |

Cada acción sobre un servicio va en su repo; si es una decisión de arquitectura (por ejemplo, cachear permisos
en Chat), con su ADR.
