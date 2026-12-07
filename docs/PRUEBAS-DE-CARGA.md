# Pruebas de carga y estrés

Requisito no funcional de la consigna: al menos un escenario de carga con usuarios concurrentes sobre los
endpoints críticos, incluida la entrega de mensajes en tiempo real, con resultados, cuellos de botella y
acciones tomadas. Cómo correrlo: [`loadtest/README.md`](../loadtest/README.md).

> Estado: corrieron en local `smoke` (3/12/2026), `load` (3/12 y 4/12) y tres `stress` (4/12: sin cambios, con el pool más grande y con el cache de `/access`) y en producción `prod` (4/12, con el cache desplegado). Las secciones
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
| Máquina / recursos | MacBook Air (Apple Silicon), Docker Desktop con 10 CPUs. Cada contenedor con los límites del compose, los mismos que en producción: Kong 0.5 CPU / 256 MB y 1 worker, Server-Roles 0.5 CPU (1 proceso de uvicorn), Chat 0.75 CPU, Auth 0.5 CPU, Notification 0.25 CPU | Tres EC2 `t3.micro` (2 vCPU, 1 GB; edge entre 83 y 89 % de memoria durante la corrida), RDS `db.t4g.micro` (Postgres 18, una zona), MongoDB Atlas M0. Mismos límites por contenedor que en local. k6 corre en la MacBook, contra `api.discordia.lol` por Cloudflare |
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

### Local — `stress` (0 → 300 WebSockets, 5 → 100 req/s, 7 min) — 4/12/2026 09:23

Se corrió después de las dos `load`, con el stack ya caliente. Umbrales: **fallaron 5 de 7**. Solo pasaron
`GET /users/me` (p95 149 ms) y la apertura de WebSockets (99.25 %, 934 de 941). Errores HTTP 7.35 % (1058 de
14 390).

| Métrica | p50 | p90 | p95 | p99 | Máx |
|---|---|---|---|---|---|
| `GET /users/me` (Auth-User) | 10.7 ms | 88 ms | 149 ms | 274 ms | 824 ms |
| `GET /servers` (Server-Roles) | 170 ms | 8.59 s | **9.69 s** | 17.4 s | 28.8 s |
| `GET messages` (Chat → Server-Roles) | 297 ms | 29.0 s | **44.3 s** | 58.6 s | 60 s |
| `POST message` (Chat → Server-Roles) | 532 ms | 10.04 s | **10.07 s** | 10.18 s | 11.3 s |
| Entrega por WebSocket | 3.72 s | 11.6 s | **12.6 s** | 21.2 s | 30.5 s |
| Apertura del WebSocket | 1.5 s | 21.4 s | 25.4 s | 31.8 s | 43.5 s |

<!-- CAPTURA 3: docs/img/carga/stress-0412-kong.png — latencia por ruta / upstream de Kong en el tiempo.
     Es la que muestra en qué etapa se rompe cada ruta y que /users/me se mantiene plana. -->

- **Kong no es el límite.** `GET /users/me` pasa por el mismo Kong (1 worker, 0.5 CPU), valida el mismo JWT y
  se mantiene en p95 149 ms con el resto colapsado. Lo que se rompe es lo que hay detrás.
- **Todo lo que pasa por Server-Roles colapsa.** `GET /servers` (Server-Roles directo) llega a p95 9.7 s, y el
  historial y el `POST` (que llaman al `channelAccessGuard`) quedan peor. Server-Roles corre un solo proceso
  de uvicorn con 0.5 CPU y el pool de SQLAlchemy por defecto (5 conexiones + 10 de overflow, espera de 30 s),
  y lo llaman a la vez `GET /servers`, cada historial, cada `POST`, cada WebSocket que se abre y cada mensaje
  (`/check-message`, palabras prohibidas y emojis). Los logs de Server-Roles lo confirman: 36 `QueuePool limit of size 5 overflow 10 reached` y
  56 timeouts al abrir conexiones nuevas a Postgres (el overflow abre y cierra conexiones en cada pico). Es el
  mismo `TimeoutError` de la `load` del 3/12, ahora reproducible.
- **`POST message` se corta en 10 s**: p95, p99 y máximo pegados a 10 s son el `read_timeout` de 10 s del
  servicio `chat-engine-rest` en Kong, que responde `504`. `GET messages` llega a 60 s, que es el timeout de k6
  (24 `request timeout` en el log); queda _pendiente_ ver por qué Kong no lo corta a los 10 s.
- **La entrega en tiempo real se degrada incluso en la mediana** (3.7 s). 11 826 mensajes generaron 2 052 719
  entregas (~174 conexiones por mensaje en promedio, ~4 300 frames/s) en un solo proceso de Chat con 0.75 CPU,
  que además atiende el REST y espera a Server-Roles. Ningún frame se pierde por error (18 `ws_errors`, 7
  aperturas fallidas), pero llegan tarde.
- **La carga REST real fue menor que la pedida.** k6 llegó al tope de 300 VUs a los ~5 min y descartó 5860
  iteraciones: con respuestas de 10–60 s cada VU queda bloqueado. Se sostuvieron ~30 req/s de promedio, nunca
  los 100. El sistema ya estaba roto antes de llegar al pico.
- **Punto de quiebre:** en la repetición con `docker stats`, Server-Roles llega a su límite de CPU hacia el
  minuto 4, al final de la segunda etapa (~200 WebSockets, ~60 req/s pedidos), y no baja hasta el final. Con
  la `load` sana a 50 WebSockets + 10 req/s, el quiebre está entre esos dos puntos. Afinar con Grafana
  (CAPTURA 3).

#### Repetición con el pool de Server-Roles más grande — 4/12/2026 09:42

Misma corrida después de subir el pool de Server-Roles a 15 + 5 (ver [Acciones tomadas](#acciones-tomadas)),
con `docker stats` cada 5 s. **Empeoró**: fallan 6 de 7 umbrales.

| p95 | 09:23 (pool 5 + 10) | 09:42 (pool 15 + 5) |
|---|---|---|
| `GET /users/me` | 149 ms | 86 ms |
| `GET /servers` | 9.69 s | 30.6 s |
| `GET messages` | 44.3 s | 30.7 s |
| `POST message` | 10.07 s | 10.04 s |
| Entrega por WebSocket | 12.6 s (p50 3.7 s) | 25.4 s (p50 483 ms) |
| WebSockets abiertos | 99.25 % | **70.57 %** (861 de 1220) |
| Errores HTTP | 7.35 % | 14.81 % |
| `QueuePool limit ... reached` en Server-Roles | 36 | 8016 |
| Timeouts al abrir conexiones a Postgres | 56 | 0 |
| Respuestas `500` de Server-Roles | 14 | 2672 |

CPU por contenedor (`docker stats`; 100 % = 1 CPU, así que el tope de cada uno es su límite del compose):

| Contenedor | Límite | Promedio | Máx | Comportamiento |
|---|---|---|---|---|
| `server-roles-service` | 0.5 | 32 % | 58 % | **Clavado en ~50 % desde el minuto 4 hasta el final** (de 200 WebSockets / 60 req/s en adelante) |
| `chat-engine-service` | 0.75 | 33 % | 77 % | Picos al límite (73–76 %) en la tercera etapa, el resto entre 30 y 65 % |
| `gateway` | 0.5 | 18 % | 43 % | Nunca al límite |
| `local-postgres` | — | 8 % | 42 % | 10–20 % mientras Server-Roles está saturado: la base no es el límite |

- **El pool no era la causa, era el síntoma.** Server-Roles se queda sin CPU (un proceso, 0.5 CPU). Cada
  pedido retiene su conexión mientras espera CPU, así que con más conexiones entran más pedidos a la vez y cada
  uno tarda más: los pedidos que esperan conexión llegan a los 30 s de `pool_timeout` y salen con `500`. Lo
  único que mejoró es que ya no abre y cierra conexiones (0 timeouts de conexión).
- **Postgres y Kong tienen margen**; Chat toca su límite en los picos (hipótesis #5).
- Las corridas en local varían (ver [Evolución](#evolución-entre-corridas)), así que una corrida de cada lado
  no alcanza para afirmar que el pool más grande empeora; sí alcanza para decir que no mejora.

#### Con el cache de `/access` en Chat — 4/12/2026 10:18

Pool de Server-Roles otra vez por defecto y Chat con el cache de `/access` (ver
[Acciones tomadas](#acciones-tomadas)). Fallan 4 de 7 umbrales, contra 5 de 7 al principio: pasan
`GET /servers`, `GET /users/me` y la apertura de WebSockets.

| p95 | 09:23 (sin cambios) | 09:42 (pool 15 + 5) | 10:18 (cache de `/access`) |
|---|---|---|---|
| `GET /users/me` | 149 ms | 86 ms | 145 ms |
| `GET /servers` | 9.69 s | 30.6 s | **433 ms** ✓ |
| `GET messages` | 44.3 s | 30.7 s | 59.0 s (p50 28 ms) |
| `POST message` | 10.07 s | 10.04 s | 10.04 s (p50 78 ms) |
| Entrega por WebSocket | 12.6 s (p50 3.7 s) | 25.4 s (p50 483 ms) | **1.73 s** (p50 365 ms) |
| Apertura del WebSocket | 25.4 s | 31.8 s | 17.8 s (p50 62 ms) |
| WebSockets abiertos | 99.25 % | 70.57 % | **100 %** (965 de 965) ✓ |
| Errores HTTP | 7.35 % | 14.81 % | 5.01 % |
| Mensajes enviados / entregas | 11 826 / 2.05 M | 10 804 / 1.27 M | 12 202 / 2.21 M |
| Pedidos REST hechos / descartados por k6 | 14 390 / 5860 | 13 058 / 7192 | 15 728 / 4521 |

Llamadas a Server-Roles durante la corrida: **403 a `/access`**. Sin el cache serían una por historial, por
`POST` y por WebSocket abierto, del orden de 9 000 (~96 % menos). `/check-message` recibió 12 819 (una por
mensaje, sin cambios).

| Contenedor | Límite | Promedio | Máx | Comportamiento |
|---|---|---|---|---|
| `chat-engine-service` | 0.75 | 38 % | 82 % | **Clavado en ~75 % desde el minuto 4 hasta el final** |
| `server-roles-service` | 0.5 | 22 % | 55 % | Entre 25 y 45 %; ya no queda en el límite |
| `gateway` | 0.5 | 21 % | 50 % | Toca el límite en un solo punto |
| `chat-mongo` | — | 12 % | 69 % | Picos aislados |

- **Server-Roles dejó de ser el cuello de botella.** `GET /servers`, que va directo a Server-Roles, pasó de
  p95 9.7 s a 433 ms, y su CPU ya no se queda en el límite. Lo que le queda es `/check-message`, uno por
  mensaje.
- **El cuello de botella pasó a Chat** (hipótesis #5): un proceso de Node con 0.75 CPU que reparte cada mensaje
  a hasta 300 conexiones (~4 700 entregas/s), guarda en Mongo y atiende el REST. Lo que solo pasa por Chat es
  lo que sigue fallando: `GET messages` (que ahora casi no consulta a Server-Roles) llega al timeout de 60 s de
  k6 y `POST message` al de 10 s de Kong. La mediana de los dos es buena (28 y 78 ms): fallan los pedidos que
  caen en los picos.
- **El tiempo real mejoró mucho**: la entrega bajó de p95 12.6 s a 1.73 s (mediana 365 ms) con más mensajes
  que la primera corrida, y abrieron todos los WebSockets. Sigue por encima de los 300 ms del umbral.
- k6 sostuvo más carga (15 728 pedidos, 4521 descartados contra 5860) porque las respuestas son más rápidas.

### Producción — `prod` (50 WebSockets + 2 req/s, 5 min) — 4/12/2026 20:26

Con el cache de `/access` de Chat ya en producción. Antes, un `smoke` contra producción (20:21) confirmó que
Cloudflare deja pasar a k6 y que el setup anda contra el RDS.

Umbrales: **pasaron 3 de 7** (errores HTTP, WebSockets abiertos y `GET /users/me`). Errores HTTP 0 % (0 de
750), 599/599 checks, 50/50 WebSockets abiertos, **ningún 429**, ningún 5xx ni 4xx en Kong.

| Métrica | p50 | p90 | p95 | p99 | Máx |
|---|---|---|---|---|---|
| `GET /users/me` (Auth-User) | 175 ms | 226 ms | 236 ms | 394 ms | 586 ms |
| `GET /servers` (Server-Roles) | 184 ms | 258 ms | **503 ms** | 1.86 s | 2.29 s |
| `GET messages` (Chat) | 354 ms | 912 ms | **1.33 s** | 2.52 s | 4.08 s |
| `POST message` (Chat) | 259 ms | 767 ms | **842 ms** | 1.09 s | 1.38 s |
| Entrega por WebSocket | 544 ms | 1.11 s | **1.31 s** | 1.74 s | 3.25 s |
| Apertura del WebSocket | 4.53 s | 4.76 s | 4.80 s | 4.96 s | 5.09 s |

Los tiempos de k6 incluyen el viaje MacBook → Cloudflare → edge. Lo que tarda cada servicio detrás de Kong
(*Latencia del servicio* en Grafana, sin la red):

| Upstream | p50 | p95 (por ruta, últimos 5 min) | Pico |
|---|---|---|---|
| `auth-user-service` | ~13 ms | 42–62 ms | 61 ms |
| `server-core-service` (Server-Roles) | ~13 ms | 91–164 ms | 1.9 s (20:28, arranque) |
| `chat-engine-rest` | ~19 ms | **648–934 ms** | 3.8 s (20:28, arranque) |

![Kong en producción](img/carga/prod-0412-kong.png)

![latencia del servicio](img/carga/prod-0412-latencia.png)

| Recurso | Máx en la corrida |
|---|---|
| CPU por nodo | edge 19.6 %, infra 16.1 %, realtime 13.3 % |
| CPU respecto del límite | `server-roles-service` 22 %, `chat-engine-service` 17 %, `gateway` 9 % |
| Memoria por nodo | edge 89 %, infra 80 %, realtime 77 % |
| Reinicios / OOM kills | 0 / 0 |
| RabbitMQ | ~10.8 msg/s publicados y entregados, sin cola |

![recursos en producción](img/carga/prod-0412-recursos.png)

- **El rate limit no molesta** (hipótesis #1): ~150 pedidos/min más los 50 upgrades desde una sola IP, sin un
  429.
- **Ningún mensaje se perdió.** 2965 enviados; esperados 2965 × 49 = 145 285 entregas, llegaron 144 733
  (99.6 %). Como en local, la diferencia son los mensajes de los últimos segundos.
- **No es CPU.** Ningún contenedor pasa el 22 % de su límite ni ningún nodo el 20 %. Chat, que en `stress`
  local quedaba clavado, acá usa el 17 %: con 50 usuarios no es el cuello de botella.
- **La red pone ~160 ms a todo.** `GET /users/me` tarda 175 ms de mediana en k6 y ~13 ms detrás de Kong. Por
  eso `GET /users/me` y `GET /servers` pasan o quedan en el borde del umbral de 500 ms, pensado para local.
- **Lo lento es lo que toca Atlas.** Chat tiene mediana de 19 ms pero p95 de 650–930 ms en el REST, con la CPU
  libre. Server-Roles, que usa el RDS, queda en p95 ≤ 164 ms. Lo que distingue a `GET messages`, `POST` y la
  entrega por WebSocket (que guarda cada mensaje antes de repartirlo) es Atlas M0, un tier compartido
  (hipótesis #6). La entrega pasa de p50 174 ms con 2 usuarios (`smoke` en producción) a 544 ms con 50.
  En Atlas, el primario recibe un pico de ~32 operaciones/s durante la corrida (las secundarias no se
  mueven): la carga es chica. M0 no expone latencia ni el panel de tiempo real, así que no se puede ver
  cuánto tarda cada operación de su lado.

  ![opcounters de Atlas (hora UTC: la corrida es 23:26–23:32)](img/carga/prod-0412-atlas.webp)
- **Abrir el WebSocket tarda ~4.5 s**, contra 1.2 s en el `smoke` de producción y 700 ms en local. Las 50
  conexiones abren a la vez con el cache de `/access` vacío. Coincide con el pico de 20:28 de Chat y
  Server-Roles. Solo pesa al conectar.
- Para leer las capturas: la latencia de `chat-engine-ws` en Kong (3.5 s, "1 min") es la duración de la
  conexión WebSocket, no una demora.
- **Memoria del nodo edge al 89 %** (1 GB): no viene de la carga (estaba en 83 % antes), pero queda poco margen
  para sumar contenedores ahí.

## Cuellos de botella

Hipótesis a confirmar o descartar con las corridas (las de arriba de todo son las más probables por el
diseño):

| # | Dónde | Por qué podría serlo | Cómo se ve | Resultado |
|---|---|---|---|---|
| 1 | Rate limit de Kong | 300 req/min por IP; detrás de Cloudflare es por IP real, pero en una red compartida (facultad, NAT) muchos usuarios son una IP | 429 en k6 sin subir el límite | No aplica en local (límite subido a 100 000). **Descartado en `prod`**: ~150 pedidos/min + 50 upgrades desde una IP, ningún 429. No se midió una red compartida con muchos usuarios |
| 2 | Kong con 1 worker (`KONG_NGINX_WORKER_PROCESSES=1`) | Toda la API y los WebSockets pasan por un solo proceso de nginx | CPU de `gateway` al 100 % y p95 de todas las rutas subiendo juntas | En `load`, secundario: el 3/12 la latencia propia de Kong llegó a p95 ~1.8 s en algunas rutas, muy por debajo del upstream; el 4/12 no se vio. **Descartado en `stress`**: `GET /users/me` pasa por Kong y queda en p95 149 ms con el resto colapsado |
| 3 | Identidad canónica (Kong → Auth-User) | `auth0_validator.lua` la resuelve contra Auth-User; está cacheada en memoria de Kong, así que solo debería pesar en el arranque (muchos usuarios nuevos a la vez) | Pico de latencia al principio de la corrida, atado a `auth-service` | **No es cuello de botella**: `GET /users/me` cumple el umbral en las tres corridas, incluida `stress` |
| 4 | Server-Roles (y el `channelAccessGuard` de Chat que lo consulta) | 0.5 CPU, un proceso de uvicorn y pool de SQLAlchemy por defecto; lo llaman `GET /servers`, cada historial, cada `POST` y cada WebSocket que se abre (`/access`), y cada mensaje por WebSocket o REST para revisar palabras prohibidas y emojis (`/check-message`). Notification solo lo consulta (`/viewers`) cuando el mensaje tiene a quién avisar, y los de k6 no | Conexiones lentas / fallidas con `server-roles-service` cargado | **Parcial**: en la corrida del 3/12, p95 de 0.6–1.3 s en todo lo que pasa por Server-Roles contra 86 ms en lo que no, upstream de Kong hasta 6.2 s y `TimeoutError` de conexión a Postgres. En la del 4/12 (sin cambios de código) p95 ≤ 113 ms y solo el p99 más alto (420–550 ms). Con 50 WebSockets + 10 req/s aguanta. **Confirmado en `stress`**, por CPU (clavado en 0.5 desde ~200 WebSockets / 60 req/s), no por la base. **Mitigado con el cache de `/access` en Chat** (10:18: `GET /servers` p95 433 ms, CPU fuera del límite). Antes: `GET /servers` p95 9.7 s, historial 44 s, `POST` cortado por el timeout de Kong (10 s) |
| 5 | Chat en un solo proceso Node | Recibe, guarda en Mongo y hace el fan-out a todas las conexiones del canal | `ws_delivery_ms` sube con los VUs y CPU de `chat-engine-service` alta | **Candidato principal** en `load`: la entrega por WebSocket es lo único que falla en las dos corridas (p95 382 ms el 4/12) y no pasa por Server-Roles. **Confirmado en `stress`**: entrega p50 3.7 s / p95 12.6 s con ~174 conexiones por mensaje. **Confirmado como siguiente cuello de botella**: con el cache de `/access`, Chat queda clavado en su límite (0.75 CPU) desde el minuto 4 y lo que solo pasa por él (`GET messages`, `POST`) es lo que sigue fallando. En `prod` (50 usuarios) usa el 17 % de su límite: ahí no es el cuello |
| 6 | Atlas / RDS (producción) | Tiers chicos | Latencia de historial y `POST` en prod muy por encima de local | **RDS descartado**: Server-Roles p95 ≤ 164 ms detrás de Kong. **Atlas, probable**: en `prod` Chat tiene p95 de 650–930 ms en el REST con la CPU al 17 % de su límite, y la entrega por WebSocket (que guarda en Atlas antes de repartir) sube de p50 174 ms a 544 ms entre 2 y 50 usuarios. En Atlas, ~32 operaciones/s en el primario durante la corrida: no es volumen. M0 no expone latencia, así que queda **probable por descarte, sin confirmar**. Para confirmarlo: medir el tiempo de las consultas a Mongo dentro de Chat o probar con un tier dedicado (M10) |

## Acciones tomadas

| Cuello de botella | Cambio | Antes | Después |
|---|---|---|---|
| Rate limit global sin forma de ajustarlo para pruebas | `GLOBAL_RATE_LIMIT_MINUTE` en el Gateway (default 300, producción sin cambios) | k6 recibe 429 al pasar 300 req/min | `load` y `stress` sin ningún 429 |
| Pool de conexiones de Server-Roles agotado (#4) | `pool_size` 5 → 15 y `max_overflow` 10 → 5, configurables con `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` (Server-Roles). El máximo sube de 15 a 20 conexiones, no más, porque el RDS `db.t4g.micro` admite ~80 entre todos los servicios; lo que cambia es que 15 quedan abiertas en vez de abrir y cerrar conexiones en cada pico | `stress` 4/12 09:23: 36 `QueuePool limit of size 5 overflow 10 reached` y 56 timeouts al abrir conexiones nuevas a Postgres; `GET /servers` p95 9.7 s, historial 44 s, 7.35 % de errores | `stress` 4/12 09:42: no mejora. 8016 `QueuePool limit` y 2672 `500`; `GET /servers` p95 30.6 s; 14.81 % de errores. Server-Roles clavado en su límite de CPU: el pool era el síntoma (ver la repetición en `stress`). **Revertido** |
| Server-Roles sin CPU (#4): Chat le pregunta `/access` en cada historial, `POST`, edición, reacción, pin, búsqueda y apertura de WebSocket | Cache de `/access` en Chat (ADR-008 de Chat-Engine-Service): en memoria por usuario y canal, 30 s o hasta que vence el mute, y se vacía con cualquier evento de permisos. Pedidos simultáneos comparten una consulta. Cubre ~30 % de las llamadas a Server-Roles en `stress` (el resto es `/check-message`, uno por mensaje, y `GET /servers`) | `stress` 4/12 09:23 (pool por defecto): `GET /servers` p95 9.7 s, historial 44 s, `POST` 10 s, apertura de WebSocket p95 25 s, 7.35 % de errores | `stress` 4/12 10:18: `GET /servers` p95 433 ms (cumple), apertura de WebSocket 100 % (965/965), entrega p95 1.73 s, errores 5.01 %; 403 llamadas a `/access` en toda la corrida (~96 % menos) y Server-Roles fuera de su límite de CPU. El cuello de botella pasa a Chat (#5) |

Cada acción sobre un servicio va en su repo; si es una decisión de arquitectura (por ejemplo, cachear permisos
en Chat), con su ADR.
