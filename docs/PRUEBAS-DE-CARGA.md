# Pruebas de carga y estrés

Requisito no funcional de la consigna: al menos un escenario de carga con usuarios concurrentes sobre los
endpoints críticos, incluida la entrega de mensajes en tiempo real, con resultados, cuellos de botella y
acciones tomadas. Cómo correrlo: [`loadtest/README.md`](../loadtest/README.md).

> Estado: corrieron `smoke` (3/12/2026) y `load` (3/12 y 4/12/2026) en local. Faltan `stress` en local y `prod`. Las secciones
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
| Máquina / recursos | MacBook Air (Apple Silicon), Docker Desktop con 10 CPUs. Cada contenedor con los límites del compose, los mismos que en producción: Kong 0.5 CPU / 256 MB y 1 worker, Server-Roles 0.5 CPU (1 proceso de uvicorn), Chat 0.75 CPU, Auth 0.5 CPU, Notification 0.25 CPU | _pendiente_ (tipos de instancia, tier de RDS y Atlas) |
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

Hubo dos corridas completas con la misma configuración. Se toma como resultado la del **4/12** y la del 3/12
queda como comparación (ver [Evolución](#evolución-entre-corridas)).

#### Resultado vigente — 4/12/2026 08:52

Umbrales: **pasaron 6 de 7**; solo falla el p95 de la entrega por WebSocket (382 ms contra 300 ms). Errores
HTTP 0 % (0 de 3152), 3001/3001 checks, 50/50 WebSockets abiertos, 0 iteraciones descartadas.

| Métrica | p50 | p90 | p95 | p99 | Máx |
|---|---|---|---|---|---|
| `GET /users/me` (Auth-User) | 8.8 ms | 16.5 ms | 30.9 ms | 54.5 ms | 591 ms |
| `GET /servers` (Server-Roles) | 12.5 ms | 24.3 ms | 38.9 ms | 471 ms | 1.02 s |
| `GET messages` (Chat → Server-Roles) | 18.5 ms | 34.9 ms | 59.7 ms | 422 ms | 1.01 s |
| `POST message` (Chat → Server-Roles) | 24.8 ms | 52.7 ms | 112.5 ms | 550 ms | 751 ms |
| Entrega por WebSocket | 29 ms | 146 ms | **382 ms** | 764 ms | 1.02 s |
| Apertura del WebSocket | 708 ms | 915 ms | 926 ms | 966 ms | 999 ms |

![latencia por ruta](img/carga/load-0412-kong.png)

- **Ningún mensaje se perdió ni se duplicó.** 2963 enviados por WebSocket; esperados 2963 × 49 = 145 187
  entregas, llegaron 144 841 (99.8 %). La diferencia son los mensajes de los últimos segundos, con los sockets
  cerrándose.
- **Las lecturas y el `POST` quedan muy por debajo del umbral** (p95 de 31 a 113 ms). Lo que pasa por
  Server-Roles sigue teniendo la cola un poco más larga (p99 de 420–550 ms contra 54 ms de `GET /users/me`),
  pero con esta carga no se satura.
- **La entrega por WebSocket es lo único que no cumple.** La mediana es 29 ms, pero el 5 % más lento tarda
  más de 380 ms y el máximo llega a 1 s. El envío por socket no pasa por Server-Roles: el candidato es Chat
  (0.75 CPU, un proceso), que guarda cada mensaje y lo reparte a 50 conexiones (~440 frames/s), además de
  atender los pedidos REST (hipótesis #5). Se confirma con `docker stats` durante `stress`.
- **Abrir el WebSocket tarda ~700 ms en las dos corridas**, aunque el 4/12 Server-Roles respondía rápido.
  Con 2 usuarios (`smoke`) eran ~200 ms: el costo está en abrir las 50 conexiones a la vez (validación del
  JWT en Kong, `channelAccessGuard` en Chat). Solo pesa al conectar.

  ![CPU/memoria de chat-engine-service](img/carga/load-0412-chat.png)

#### Corrida anterior — 3/12/2026 15:45

Umbrales: **fallaron 4 de 7** (p95 de `GET /servers`, `GET messages`, `POST message` y de la entrega por
WebSocket). Errores HTTP 0.19 % (6 de 3040, todos `504` de Kong en las rutas REST del chat).

| Métrica | p50 | p90 | p95 | p99 | Máx |
|---|---|---|---|---|---|
| `GET /users/me` (Auth-User) | 9.6 ms | 41 ms | 86 ms | 2.34 s | 4.0 s |
| `GET /servers` (Server-Roles) | 14.5 ms | 130 ms | **1.03 s** | 4.31 s | 12.1 s |
| `GET messages` (Chat → Server-Roles) | 20.9 ms | 157 ms | **1.31 s** | 4.53 s | 10.0 s |
| `POST message` (Chat → Server-Roles) | 26.0 ms | 130 ms | **622 ms** | 9.27 s | 12.9 s |
| Entrega por WebSocket | 76 ms | 915 ms | **3.49 s** | 9.09 s | 36 s |
| Apertura del WebSocket | 623 ms | 748 ms | 808 ms | 826 ms | 833 ms |

- Mismas entregas (144 719 de 145 089, 99.7 %) y 50/50 WebSockets: el sistema no perdió nada, solo fue lento.
- Mediana igual que el 4/12, pero colas de segundos en todo lo que pasa por Server-Roles. En Kong, el
  upstream de `server-core-routes` llegó a p95 6.2 s y el `/readyz` de Server-Roles a 4.5 s, con la latencia
  propia de Kong ≤ 350 ms. En los logs de Server-Roles hubo `TimeoutError` al pedir conexión a Postgres.
- La VM de Docker estuvo entre 4 % y 37 % de CPU: no era la máquina sino los contenedores con su límite.
- k6 descartó 112 pedidos REST (3.7 %): con respuestas lentas, 20 VUs no alcanzaban para 10 req/s. Se subió
  `maxVUs` del perfil (es el único cambio antes del 4/12).

#### Evolución entre corridas

| p95 | 3/12 | 4/12 | Cambio |
|---|---|---|---|
| `GET /users/me` | 86 ms | 31 ms | ÷ 2.8 |
| `GET /servers` | 1.03 s | 39 ms | ÷ 26 |
| `GET messages` | 1.31 s | 60 ms | ÷ 22 |
| `POST message` | 622 ms | 113 ms | ÷ 5.5 |
| Entrega por WebSocket | 3.49 s | 382 ms | ÷ 9 |
| Apertura del WebSocket | 808 ms | 926 ms | ≈ igual |
| Errores HTTP | 0.19 % | 0 % | |
| Umbrales que fallan | 4 de 7 | 1 de 7 | |

- **Entre las dos no cambió código** en ningún servicio ni en el compose. El único cambio es `maxVUs` en el
  script, que agrega carga (3152 pedidos contra 3040), así que no explica la mejora.
- La diferencia es del entorno. No se aisló la causa; los candidatos son la corrida en frío (la del 3/12 fue
  la primera `load`, con pools de conexiones a Postgres y cachés todavía vacíos) y otros
  procesos en la Mac compitiendo con Docker. Una corrida intermedia (4/12 08:47) se cortó a los ~3 min y no
  se usa.
- **Conclusión:** en local una sola corrida no alcanza. Server-Roles es el servicio que primero muestra cola
  cuando algo anda mal (el 3/12 fue el único que se degradó, y el 4/12 sigue con el p99 más alto), pero con
  50 WebSockets + 10 req/s y el stack caliente aguanta. Lo que no cumple en las dos corridas es la entrega por
  WebSocket. Para `stress` se hace una corrida corta de calentamiento antes de medir.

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
| 2 | Kong con 1 worker (`KONG_NGINX_WORKER_PROCESSES=1`) | Toda la API y los WebSockets pasan por un solo proceso de nginx | CPU de `gateway` al 100 % y p95 de todas las rutas subiendo juntas | En `load`, secundario: el 3/12 la latencia propia de Kong llegó a p95 ~1.8 s en algunas rutas, muy por debajo del upstream; el 4/12 no se vio. Revisar en `stress` |
| 3 | Identidad canónica (Kong → Auth-User) | `auth0_validator.lua` la resuelve contra Auth-User; está cacheada en memoria de Kong, así que solo debería pesar en el arranque (muchos usuarios nuevos a la vez) | Pico de latencia al principio de la corrida, atado a `auth-service` | _pendiente_ |
| 4 | Server-Roles (y el `channelAccessGuard` de Chat que lo consulta) | 0.5 CPU, un proceso de uvicorn y pool de SQLAlchemy por defecto; lo llaman `GET /servers`, cada historial, cada `POST` y cada WebSocket que se abre, y Notification en cada mensaje (`/internal/channels/{id}/viewers`) | Conexiones lentas / fallidas con `server-roles-service` cargado | **Parcial**: en la corrida del 3/12, p95 de 0.6–1.3 s en todo lo que pasa por Server-Roles contra 86 ms en lo que no, upstream de Kong hasta 6.2 s y `TimeoutError` de conexión a Postgres. En la del 4/12 (sin cambios de código) p95 ≤ 113 ms y solo el p99 más alto (420–550 ms). Con 50 WebSockets + 10 req/s aguanta; se define en `stress` |
| 5 | Chat en un solo proceso Node | Recibe, guarda en Mongo y hace el fan-out a todas las conexiones del canal | `ws_delivery_ms` sube con los VUs y CPU de `chat-engine-service` alta | **Candidato principal** en `load`: la entrega por WebSocket es lo único que falla en las dos corridas (p95 382 ms el 4/12) y no pasa por Server-Roles. Falta medir CPU de Chat con `docker stats` en `stress` |
| 6 | Atlas / RDS (producción) | Tiers chicos | Latencia de historial y `POST` en prod muy por encima de local | _pendiente_ |

## Acciones tomadas

| Cuello de botella | Cambio | Antes | Después |
|---|---|---|---|
| Rate limit global sin forma de ajustarlo para pruebas | `GLOBAL_RATE_LIMIT_MINUTE` en el Gateway (default 300, producción sin cambios) | k6 recibe 429 al pasar 300 req/min | _pendiente_ |
| _pendiente_ | | | |

Cada acción sobre un servicio va en su repo; si es una decisión de arquitectura (por ejemplo, cachear permisos
en Chat), con su ADR.
