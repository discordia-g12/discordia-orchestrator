# Arquitectura de Discordia

> Qué es el sistema y cómo funciona: servicios, cómo se comunican, datos, gateway, clientes, resiliencia y
> observabilidad. Nodos, red, Security Groups, despliegue (CD) y Terraform están en
> [`deploy/README.md`](../deploy/README.md).

## Índice

1. [Resumen](#1-resumen)
2. [Servicios](#2-servicios)
3. [Vista general](#3-vista-general)
4. [Modelo C4](#4-modelo-c4)
5. [Cómo se comunican los servicios](#5-cómo-se-comunican-los-servicios)
6. [Datos](#6-datos)
7. [Gateway (Kong)](#7-gateway-kong)
8. [Frontend y mobile](#8-frontend-y-mobile)
9. [Resiliencia: qué pasa si se cae un nodo](#9-resiliencia-qué-pasa-si-se-cae-un-nodo)
10. [Observabilidad](#10-observabilidad)
11. [Decisiones y alternativas descartadas](#11-decisiones-y-alternativas-descartadas)

---

## 1. Resumen

Discordia es una plataforma de comunicación en tiempo real: servidores con canales de texto y voz, mensajes
directos, llamadas privadas, roles y permisos, moderación, notificaciones, puntos y boosts, y un backoffice
para el staff. Corre en tres nodos (edge, realtime, infra) sobre una VPC de AWS; el detalle de nodos, red y
despliegue está en [`deploy/README.md`](../deploy/README.md).

| Tema | Decisión |
|---|---|
| Entrada de la API | `api.discordia.lol` → **Cloudflare** (proxy, TLS) → **Kong** en edge (443, solo IPs de Cloudflare) |
| Frontend | SPA en **Cloudflare Pages** (`app.discordia.lol`) y backoffice del staff, otro proyecto de Pages (`backoffice.discordia.lol`, [ADR-002](../Gateway/docs/ADR-002-rol-staff-backoffice.md)) |
| Bases relacionales | **Un RDS** (`discordia-db-cluster`, Postgres 18, `db.t4g.micro`) con una base por servicio. Ningún nodo corre Postgres |
| Historial del chat | **MongoDB Atlas M0** |
| Mensajería | **RabbitMQ** en infra; eventos publicados con el patrón **Outbox** |
| Audio de voz | **LiveKit** en realtime; el audio va directo por UDP 7882 (no pasa por Cloudflare) |
| Avatares, íconos y banners de servidor | **Bucket S3** `discordia-g12-media`: Auth y Server-Roles suben (los banners van en `server-icons/banners/`), los clientes leen directo del bucket ([ADR-003](../Auth-User-Service/docs/ADR-003-avatares.md)) |
| Observabilidad | Prometheus + Grafana en infra; Node Exporter + cAdvisor en los tres nodos |

---

## 2. Servicios

| Servicio | Responsabilidad | Stack | Datos | Publica | Consume |
|---|---|---|---|---|---|
| [Gateway](../Gateway) | Entrada única: valida el JWT de Auth0, rate limiting, CORS, enrutamiento HTTP y WebSocket | Kong 3.9 DB-less, Lua | Redis (rate limit, suspensiones) | — | — |
| [Auth-User](../Auth-User-Service) | Perfiles, relaciones (amigos, bloqueos), 2FA, avatares, suspensión de cuentas | Python, FastAPI | PostgreSQL | `user.events` | — |
| [Server-Roles-Core](../Server-Roles-Core-Service) | Servidores, categorías, canales, roles y permisos (bitmask), invitaciones, miembros, moderación | Python, FastAPI | PostgreSQL | `server.events` | `payments.events` |
| [Chat-Engine](../Chat-Engine-Service) | Mensajes de canales y DMs por WebSocket, historial, hilos, menciones, reacciones, fijados, búsqueda, adjuntos, no leídos, presencia | Node.js, Fastify, `ws` | MongoDB, Redis | `server.events` | `server.events`, `user.events` |
| [Voice-Signaling-Session](../Voice-Signaling-Session-Service) | Tokens de LiveKit, presencia en canales de voz, llamadas privadas | Node.js, Fastify | Redis | — | `server.events`, `user.events` |
| [Notification-Audit-Metrics](../Notification-Audit-Metrics-Service) | Notificaciones in-app y push, preferencias, auditoría de servidores, estado de la plataforma e incidentes, métricas | Node.js, Fastify | PostgreSQL | — | `server.events` |
| [Payments-Monetization](../Payments-Monetization-Service) | Billetera de puntos, compra simulada, boosts de servidor | Python, FastAPI | PostgreSQL | `payments.events` | — |
| [Discordia-WebApp](../Discordia-WebApp) | Web, backoffice y app mobile | React 19, Vite, Expo / React Native | — | — | — |

Los servicios se comunican por HTTP a través de Kong (clientes), por HTTP interno sincrónico en pocos casos
(permisos, membresía, relaciones) y por eventos en RabbitMQ publicados con Outbox
([ADR 0004](adr/0004-asynchronous-communication-and-outbox-pattern.md)). El detalle de cada llamada y cada
evento está en la [sección 5](#5-cómo-se-comunican-los-servicios).

---

## 3. Vista general

Dónde corre cada cosa (nodos, VPC, servicios externos). Qué hay en cada nodo y cómo se conecta: [`deploy/README.md`](../deploy/README.md).

```mermaid
flowchart LR
    subgraph Clientes
        WEB[Navegador]
        APK[App mobile]
    end

    subgraph CF[Cloudflare]
        DNS[DNS discordia.lol]
        PROXY[Proxy + TLS<br/>api.discordia.lol]
        PAGES[Pages<br/>app.discordia.lol]
        BO[Pages<br/>backoffice.discordia.lol]
    end

    subgraph VPC[VPC 10.0.0.0/16]
        subgraph EDGE[Nodo edge · 10.0.1.10]
            KONG[Kong :443]
            AUTH[Auth-User]
            SR[Server-Roles]
        end

        subgraph RT[Nodo realtime · 10.0.1.20]
            CHAT[Chat-Engine :3000]
            VOICE[Voice-Signaling :8082]
            LK[LiveKit :7880 / 7882 udp]
            NOTIF[Notification :3001]
        end

        subgraph INF[Nodo infra · 10.0.1.30]
            RMQ[RabbitMQ :5672]
            PAY[Payments :8003]
            PROM[Prometheus + Grafana]
        end

        RDS[(RDS Postgres 18<br/>auth_db · server_roles_db<br/>notification_db · payments_db)]
    end

    ATLAS[(MongoDB Atlas M0)]
    S3[(S3 discordia-g12-media<br/>avatars/ · server-icons/)]
    AUTH0[Auth0]
    GHCR[GHCR<br/>imágenes]

    WEB -->|HTTPS| PAGES
    WEB -->|HTTPS, solo staff| BO
    WEB & APK -.->|GET imágenes| S3
    AUTH & SR -->|PUT / DELETE| S3
    WEB & APK -->|HTTPS / WSS| PROXY --> KONG
    WEB & APK -.->|audio UDP 7882| LK
    KONG --> AUTH & SR
    KONG --> CHAT & VOICE & NOTIF & LK
    KONG --> PAY
    AUTH & SR & NOTIF & PAY -->|5432 TLS| RDS
    CHAT --> ATLAS
    AUTH & SR -->|eventos outbox| RMQ
    RMQ -->|member.*| CHAT & VOICE
    CHAT & VOICE -->|access / can-connect| SR
    WEB & APK --> AUTH0
    EDGE & RT & INF -.->|docker pull| GHCR
```

---

## 4. Modelo C4

Contexto, contenedores y componentes.

### 4.1. Contexto (nivel 1)

```mermaid
C4Context
    title Contexto - Discordia

    Person(user, "Usuario", "Usa la web o la app mobile")
    Person(staff, "Staff", "Administra la plataforma desde el backoffice")

    System(discordia, "Discordia", "Servidores, canales de texto y voz, DMs, llamadas, notificaciones, puntos y boosts")

    System_Ext(auth0, "Auth0", "Identidad: login con contraseña o Google, emite el JWT")
    System_Ext(s3, "AWS S3", "Avatares, íconos, banners y adjuntos")
    System_Ext(push, "Expo Push / Web Push", "Entrega de notificaciones push")
    System_Ext(cloudflare, "Cloudflare", "DNS, proxy con TLS y hosting de la web y el backoffice (Pages)")

    Rel(user, discordia, "Usa", "HTTPS, WSS, WebRTC")
    Rel(staff, discordia, "Administra", "HTTPS")
    Rel(user, auth0, "Inicia sesión")
    Rel(staff, auth0, "Inicia sesión")
    Rel(discordia, auth0, "Valida tokens y gestiona cuentas")
    Rel(discordia, s3, "Sube y lee archivos")
    Rel(discordia, push, "Envía avisos")
    Rel(user, cloudflare, "Llega a la API y a la web")
```

### 4.2. Contenedores (nivel 2)

```mermaid
C4Container
    title Contenedores - Discordia

    Person(user, "Usuario")
    Person(staff, "Staff")
    System_Ext(auth0, "Auth0")
    System_Ext(s3, "AWS S3")
    System_Ext(push, "Expo Push / Web Push")

    Container_Boundary(clients, "Discordia-WebApp") {
        Container(web, "Web", "React, Vite", "SPA en Cloudflare Pages")
        Container(mobile, "App mobile", "Expo, React Native", "Android e iOS")
        Container(backoffice, "Backoffice", "React, Vite", "Solo staff")
    }

    Container(kong, "API Gateway", "Kong 3.9", "JWT, rate limit, enrutamiento")
    Container(livekit, "LiveKit", "SFU WebRTC", "Audio, video y pantalla")

    Container(auth, "Auth-User", "FastAPI")
    Container(roles, "Server-Roles-Core", "FastAPI")
    Container(chat, "Chat-Engine", "Fastify, ws")
    Container(voice, "Voice-Signaling", "Fastify")
    Container(notif, "Notification-Audit-Metrics", "Fastify")
    Container(pay, "Payments", "FastAPI")

    ContainerQueue(rabbit, "RabbitMQ", "Exchanges topic", "user.events, server.events, payments.events")
    ContainerDb(pg, "PostgreSQL (RDS)", "Una base por servicio")
    ContainerDb(mongo, "MongoDB Atlas", "Mensajes y conversaciones")
    ContainerDb(redis, "Redis", "Pub/sub del chat, presencia, sesiones de voz, rate limit")

    Rel(user, web, "Usa")
    Rel(user, mobile, "Usa")
    Rel(staff, backoffice, "Usa")
    Rel(web, kong, "HTTPS, WSS")
    Rel(mobile, kong, "HTTPS, WSS")
    Rel(backoffice, kong, "HTTPS")
    Rel(web, livekit, "Media WebRTC (UDP)")
    Rel(mobile, livekit, "Media WebRTC (UDP)")

    Rel(kong, auth, "HTTP")
    Rel(kong, roles, "HTTP")
    Rel(kong, chat, "HTTP, WS")
    Rel(kong, voice, "HTTP, WS")
    Rel(kong, livekit, "WS de señalización")
    Rel(kong, notif, "HTTP")
    Rel(kong, pay, "HTTP")

    Rel(chat, roles, "Acceso a canales, miembros", "HTTP interno")
    Rel(chat, auth, "Relaciones, identidad", "HTTP interno")
    Rel(voice, roles, "Puede conectarse", "HTTP interno")
    Rel(voice, chat, "Llamadas por el inbox", "HTTP interno")
    Rel(notif, chat, "Avisos en vivo, métricas", "HTTP interno")
    Rel(notif, roles, "Miembros y visibilidad", "HTTP interno")
    Rel(pay, roles, "Membresía", "HTTP interno")
    Rel(voice, livekit, "Salas y tokens")

    Rel(auth, rabbit, "Publica")
    Rel(roles, rabbit, "Publica y consume")
    Rel(chat, rabbit, "Publica y consume")
    Rel(pay, rabbit, "Publica")
    Rel(rabbit, voice, "Entrega")
    Rel(rabbit, notif, "Entrega")

    Rel(auth, pg, "")
    Rel(roles, pg, "")
    Rel(notif, pg, "")
    Rel(pay, pg, "")
    Rel(chat, mongo, "")
    Rel(chat, redis, "")
    Rel(voice, redis, "")
    Rel(kong, redis, "")
    Rel(kong, auth0, "JWKS")
    Rel(auth, auth0, "Management API")
    Rel(auth, s3, "Sube")
    Rel(roles, s3, "Sube")
    Rel(notif, push, "Envía")
```

### 4.3. Componentes (nivel 3)

#### Clientes (Discordia-WebApp)

Monorepo con tres apps y dos paquetes compartidos
([ADR-005](../Discordia-WebApp/docs/ADR-005-monorepo-y-core-compartido.md)).
Toda la lógica sin interfaz vive una sola vez en `@discordia/core`; lo que depende de la plataforma entra por
adaptadores. Cada app tiene su propia interfaz, con el mismo catálogo de componentes y los mismos tokens
([ADR-002](../Discordia-WebApp/docs/ADR-002-lenguaje-visual.md)).

```mermaid
C4Component
    title Componentes - Discordia-WebApp

    Container(kong, "API Gateway", "Kong")
    Container(livekit, "LiveKit", "SFU")
    System_Ext(auth0, "Auth0")

    Container_Boundary(apps, "Apps") {
        Component(webui, "Web: features y ui", "React, CSS Modules", "Pantallas por funcionalidad y catálogo de componentes")
        Component(webplat, "Web: platform", "TypeScript", "Adaptadores de la web: Auth0 SPA, voz, Web Push")
        Component(boui, "Backoffice: sections", "React", "Usuarios, servidores, métricas, estado; reusa el catálogo de la web")
        Component(mobui, "Mobile: views y ui", "React Native", "Pantallas y catálogo nativo")
        Component(mobplat, "Mobile: api y utils", "TypeScript", "Adaptadores de mobile: token en memoria, LiveKit nativo, push de Expo")
    }

    Container_Boundary(core, "@discordia/core") {
        Component(api, "api", "fetch", "Cliente HTTP y funciones por recurso")
        Component(session, "auth", "AuthAdapter", "Sesión única: login, registro, logout, rol")
        Component(hooks, "hooks", "React Query", "Consultas y mutaciones; el caché es el estado del servidor")
        Component(rt, "realtime", "WebSocket", "Socket por canal e inbox: reconexión, recuperación, presencia")
        Component(voz, "voice y calls", "VoicePlatform", "Sala de voz y llamadas privadas")
    }

    Component(tokens, "@discordia/tokens", "TypeScript", "tokens.css para la web y nativeTheme() para mobile")

    Rel(webui, hooks, "Usa")
    Rel(boui, hooks, "Usa")
    Rel(mobui, hooks, "Usa")
    Rel(webui, tokens, "Estilos")
    Rel(mobui, tokens, "Estilos")
    Rel(webplat, session, "Implementa AuthAdapter")
    Rel(mobplat, session, "Implementa AuthAdapter")
    Rel(webplat, voz, "Implementa VoicePlatform")
    Rel(mobplat, voz, "Implementa VoicePlatform")
    Rel(hooks, api, "Llama")
    Rel(rt, hooks, "Escribe eventos en el caché")
    Rel(api, kong, "HTTPS")
    Rel(rt, kong, "WSS")
    Rel(session, auth0, "Login")
    Rel(voz, livekit, "WebRTC")
```

- **Estado:** el caché de React Query es la única fuente del estado del servidor. Lo que llega por WebSocket
  se escribe en las mismas claves que las consultas HTTP
  ([ADR-006](../Discordia-WebApp/docs/ADR-006-cliente-de-tiempo-real.md)).
- **Tiempo real:** un socket por canal abierto y un inbox por sesión (DMs, menciones, presencia, llamadas),
  con reconexión con backoff y recuperación de lo perdido.
- **Voz:** la misma lógica en web y mobile. Mobile necesita un development build para WebRTC
  ([ADR-001](../Discordia-WebApp/docs/ADR-001-voz-en-mobile.md)).
- **Backoffice:** app aparte con su propia aplicación de Auth0 y el token solo en memoria
  ([ADR-003](../Discordia-WebApp/docs/ADR-003-login-backoffice.md)).

#### Chat-Engine

El servicio con más responsabilidades y el único con estado de conexión.

```mermaid
C4Component
    title Componentes - Chat-Engine

    Container(kong, "API Gateway", "Kong")
    Container(roles, "Server-Roles-Core", "FastAPI")
    Container(auth, "Auth-User", "FastAPI")
    ContainerQueue(rabbit, "RabbitMQ")
    ContainerDb(mongo, "MongoDB")
    ContainerDb(redis, "Redis")
    System_Ext(s3, "AWS S3")

    Container_Boundary(chat, "Chat-Engine") {
        Component(ws, "websocket", "Fastify plugin", "Sockets de canal e inbox; recibe y difunde")
        Component(http, "Plugins HTTP", "Fastify", "Historial, mensajes, hilos, búsqueda, no leídos, adjuntos, conversaciones")
        Component(internal, "Plugins internos", "Fastify", "Eventos al inbox y métricas para otros servicios")
        Component(sessions, "SessionManager", "", "Qué sockets tiene cada usuario y en qué servidor")
        Component(chatsvc, "ChatService / ThreadService / ConversationService", "", "Reglas de mensajes, hilos y DMs")
        Component(perm, "PermissionService", "", "Acceso al canal, con caché de 30 s")
        Component(rel, "RelationsService", "", "Bloqueos e identidad; falla cerrado")
        Component(pubsub, "PubSubService", "", "Difusión entre instancias")
        Component(presence, "PresenceService / PresenceHub", "", "Estado de presencia y suscripciones")
        Component(outbox, "ThreadOutbox", "", "Outbox y relay de eventos")
        Component(consumer, "EventConsumer", "amqplib", "Ban, mute, salida, suspensión, cambios de servidor")
        Component(storage, "StorageService", "", "Adjuntos con URLs firmadas y límite por boost")
    }

    Rel(kong, ws, "WS")
    Rel(kong, http, "HTTP")
    Rel(ws, chatsvc, "Usa")
    Rel(http, chatsvc, "Usa")
    Rel(ws, perm, "Verifica")
    Rel(http, perm, "Verifica")
    Rel(chatsvc, rel, "DMs")
    Rel(perm, roles, "/internal/channels/{id}/access")
    Rel(rel, auth, "/internal/relations")
    Rel(chatsvc, mongo, "Guarda")
    Rel(chatsvc, pubsub, "Publica")
    Rel(pubsub, redis, "Pub/sub")
    Rel(presence, redis, "Estado")
    Rel(chatsvc, outbox, "Encola eventos")
    Rel(outbox, rabbit, "chat.message.created")
    Rel(consumer, rabbit, "Consume")
    Rel(consumer, sessions, "Cierra o actualiza sockets")
    Rel(storage, s3, "Presign")
```

Decisiones: [ADRs de Chat-Engine](../Chat-Engine-Service/docs) (lecturas, menciones,
búsqueda, fijados, presencia, hilos, caché de acceso).

---

## 5. Cómo se comunican los servicios

### Reglas generales

- **Dentro de un nodo**: por nombre de contenedor, en la red de Docker del nodo (`edge`, `realtime`,
  `infra`). Un contenedor **no ve** los de otro nodo.
- **Entre nodos**: a la **IP del host + puerto publicado**, como entre máquinas distintas. Las direcciones
  son variables: `EDGE_HOST`, `REALTIME_HOST`, `INFRA_HOST` (en local `host.docker.internal`; en
  producción las IPs privadas).
- **Desde los clientes**: todo entra por Kong (`api.discordia.lol`), salvo el audio (directo a LiveKit).

### Mapa de llamadas

| Origen | Destino | Tipo | Dirección |
|---|---|---|---|
| Kong | Auth, Server-Roles | HTTP | mismo nodo (`auth-service:8000`, `server-roles-service:8080`) |
| Kong | Chat (REST y WS), Voice (REST y `/ws/voice`), Notification, LiveKit | HTTP / WebSocket | `REALTIME_HOST:3000/8082/3001/7880` |
| Kong | Payments | HTTP | `INFRA_HOST:8003` |
| Chat | Auth `/internal/users/{id}/canonical` y `/internal/relations` | HTTP síncrono (timeout 2 s) | `EDGE_HOST:8001` — al abrir el inbox y en cada DM; si no responde, 503 |
| Chat | Server-Roles `/internal/channels/{id}/access` | HTTP síncrono | `EDGE_HOST:8002` — al abrir cada WebSocket y al pedir el historial |
| Chat | Server-Roles `/internal/servers/{id}/member-ids` | HTTP síncrono | `EDGE_HOST:8002` — al recibir `server.updated`, para avisar a los miembros por el inbox |
| Voice | Server-Roles `/internal/channels/{id}/can-connect` | HTTP síncrono (timeout + 3 reintentos) | `EDGE_HOST:8002` — al unirse a voz |
| Voice | Chat `/internal/conversations/{id}/call-access`, `/internal/users/{id}/canonical` | HTTP síncrono (timeout 2 s, 3 intentos) | mismo nodo (`chat-engine-service:3000`) — al iniciar, aceptar, rechazar o cortar una llamada privada; si no responde, iniciar y aceptar dan 503 |
| Voice | Chat `/internal/inbox/events` | HTTP síncrono (timeout 2 s, sin reintento), con `X-Internal-Token` | mismo nodo — avisa `CALL_RINGING` / `CALL_ACCEPTED` / `CALL_ENDED` por el inbox de los dos |
| Notification | Chat `/internal/inbox/events` | HTTP síncrono (timeout 2 s, sin reintento), con `X-Internal-Token` | mismo nodo — `NOTIFICATION_CREATED` en lotes de 10; si falla, el aviso queda en la bandeja |
| Notification | Chat `/internal/metrics/messages` | HTTP síncrono (timeout 2 s) | mismo nodo (`chat-engine-service:3000`) — métricas globales del backoffice; si no responde, ese dato sale en `null` |
| Notification | Server-Roles `/internal/servers/{id}/member-ids` y `/internal/servers/{id}/roles/{role}/member-ids` | HTTP síncrono (timeout 2 s) | `EDGE_HOST:8002` — `@everyone`, menciones de rol y nivel `all`; solo si el mensaje los tiene o alguien pidió `all`. Si no responde, el evento va a la DLQ (un 404 no avisa a nadie) |
| Notification | Server-Roles `POST /internal/channels/{id}/viewers` | HTTP síncrono (timeout 2 s) | `EDGE_HOST:8002` — en cada mensaje de servidor con candidatos, deja solo a quienes pueden ver el canal, así el preview de un canal privado no le llega a quien no lo ve. Si no responde, el evento va a la DLQ: nunca se avisa sin filtrar |
| Notification | Expo Push API (`exp.host`) y servicios de Web Push | HTTPS saliente | internet — push después de guardar el aviso; si falla, la bandeja no cambia (ADR-008 de Notification) |
| Notification | Server-Roles `/internal/metrics/servers` | HTTP síncrono (timeout 2 s) | `EDGE_HOST:8002` — métricas globales del backoffice; si no responde, ese dato sale en `null` |
| Auth / Server-Roles (workers) | RabbitMQ | AMQP (publica) | `INFRA_HOST:5672` |
| Chat | RabbitMQ | AMQP (consume `member.*`, `role.*`, `server.deleted`, `server.updated`, `channel.deleted`, `user.suspended`) | `INFRA_HOST:5672` |
| Voice | RabbitMQ | AMQP (consume `member.banned`, `member.kicked`, `member.left`, `user.suspended`) | `INFRA_HOST:5672` |
| Voice | LiveKit | API de servidor | mismo nodo (`livekit:7880`) |
| LiveKit | Voice `/webhooks/livekit` | Webhook HTTP | mismo nodo |
| Prometheus | Exportadores de los 3 nodos | HTTP (scrape) | `<NODO>_HOST:9100/9180` |
| Auth, Server-Roles, Notification, Payments | RDS | Postgres con TLS | `DB_HOST:5432` (endpoint del RDS, por la VPC) |
| Chat | MongoDB Atlas | TLS | internet (allowlist: Elastic IP de realtime) |
| Auth | Auth0 | HTTPS | internet |
| Payments | API de Mercado Pago | HTTPS saliente (timeout 10 s) | internet — crea preferencias y suscripciones, consulta pagos y devuelve cobros (ADR-012 de Payments) |
| Mercado Pago | Kong → Payments `/api/v1/payments/webhooks/mercadopago` | Webhook HTTPS (ruta pública, firma `x-signature`) | internet → `INFRA_HOST:8003` — avisa pagos y cobros de suscripciones; Payments no confía en el cuerpo y le vuelve a pedir el recurso a MP |
| Auth, Server-Roles | S3 (`PutObject` / `DeleteObject` en su prefijo) | HTTPS con su usuario IAM | internet (sin NAT ni VPC endpoint: sale por la IP pública de edge) |
| Clientes | S3 (avatares e íconos) | HTTPS (`GET` público) | internet, directo al bucket (no pasa por Kong ni por Cloudflare) |

### Pedido a la API

```mermaid
sequenceDiagram
    participant C as Cliente
    participant CF as Cloudflare
    participant K as Kong (edge)
    participant A as Auth0 (JWKS)
    participant S as Servicio

    C->>CF: HTTPS api.discordia.lol + Bearer token
    CF->>K: HTTPS (Origin Certificate)
    K->>A: valida firma del JWT (JWKS cacheada 1 h)
    K->>K: rate limit por IP real (CF-Connecting-IP)
    K->>S: HTTP + X-User-Id (identidad ya validada)
    S-->>C: respuesta
```

Los servicios confían en el header `X-User-Id` que agrega Kong: **por eso nadie fuera de Kong puede llegar a
sus puertos** (Security Groups).

### Pago con Mercado Pago

Comprar puntos o Premium no cobra en el pedido: Payments deja el pago `pending` y responde `202` con la URL de
Mercado Pago. El comprador paga allá y el pago se confirma por una de tres vías, que terminan en el mismo paso de
la saga (aplicar el efecto, marcar `completed` y escribir el outbox en una transacción):

1. El **webhook** de MP (ruta pública de Kong, firmada).
2. La **consulta de la web** al volver (`GET /api/v1/payments/{id}` cada 2 s): si sigue pendiente, Payments le
   pregunta a MP antes de responder.
3. La **conciliación** de Payments, cada minuto. Un pago sin cobrar después de una hora queda `failed`.

En las tres, el estado lo dice la API de MP, nunca el cuerpo del webhook. Repetirlas no acredita dos veces. Las
renovaciones de Premium las cobra MP y llegan como webhook `subscription_authorized_payment`. Decisión: [ADR 0018](adr/0018-pagos-con-mercado-pago.md).

### Eventos (Outbox + RabbitMQ)

Los servicios que cambian datos guardan el evento en una tabla `outbox_events` **en la misma transacción**
que el cambio. Un worker aparte lo publica en RabbitMQ (al menos una vez; los consumidores deduplican por
`message_id`). Si RabbitMQ está caído, los eventos esperan en la base.

| Productor | Exchange (topic) | Eventos |
|---|---|---|
| Auth-User | `user.events` | `user.registered`, `user.profile.updated` |
| Payments | `payments.events` | `payment.completed`, `payment.failed`, `payment.refunded`, `points.purchased`, `server.boosted`, `server.boost_removed`, `server.boost_level_changed` (ADR-006 de Payments). Los publica `payments-outbox-worker` |
| Chat-Engine | `server.events` | `message.deleted_by_moderator`, `chat.message.created` (todo mensaje de DM, con `recipient_ids`, y de canal de servidor; las respuestas de hilo con sus participantes; ADR-007 de Chat, ADR 0017) |
| Server-Roles | `server.events` | `server.updated` (nombre, descripción, ícono o banner), `server.deleted`, `channel.created/updated/deleted`, `channels.reordered`, `category.created/updated/deleted`, `categories.reordered`, `role.permissions_updated`, `role.deleted`, `member.role_assigned/removed`, `member.left`, `member.kicked`, `member.banned/unbanned`, `member.muted/unmuted` |

| Consumidor | Cola | Binding | Qué hace |
|---|---|---|---|
| Chat-Engine | `chat_engine_events` (durable) | `member.*` | ban / kick / salida → cierra el WebSocket; mute / unmute → habilita o bloquea el envío |
| Chat-Engine | `chat_engine_events` (durable) | `server.updated` | Pide los miembros a Server-Roles y les manda `SERVER_UPDATED` por el inbox; el cliente vuelve a pedir sus servidores ([ADR 0013](adr/0013-cambios-de-servidor-en-vivo.md)) |
| Notification | `notification_message_events` (durable, DLQ `notification_message_events.dlq`, prefetch 10) | `chat.message.created`, `channel.deleted`, `server.deleted` | Arma los candidatos (mención > DM > hilo > nivel `all`), guarda los avisos según las preferencias, los avisa en vivo por el inbox de Chat y manda push; borra avisos y preferencias de un canal o servidor borrado (ADR-007 de Notification) |
| Server-Roles | `server_roles_payments_events` (durable, DLQ `server_roles_payments_events.dlq`, prefetch 10) | `server.boost_level_changed` (`payments.events`) | Guarda el nivel de boost del servidor (ignora eventos viejos), libera la invitación propia si baja del nivel 3 y avisa con `server.updated`. Con el nivel habilita ícono animado (1), banner (2) e invitación propia (3); Chat lo lee en `/internal/channels/{id}/access` para el límite de adjuntos (ADR-008 de Payments) |
| Voice-Signaling | `voice_signaling_events` (durable) | `member.banned`, `member.kicked`, `member.left` | Saca al usuario de la llamada de ese servidor y lo bloquea para que no vuelva a entrar con un token viejo |
| Voice-Signaling | `voice_signaling_events` (durable) | `user.suspended` (`user.events`) | Saca la cuenta de los canales de voz y termina su llamada privada (`unavailable`) |

**Ver y escribir son permisos distintos** en el chat: `/internal/channels/{id}/access` responde 403 si el
usuario no es miembro, está baneado o no tiene `VIEW_CHANNELS`. Si puede ver, devuelve `can_send`
(`SEND_MESSAGES` y sin mute vigente) y `muted_until`. Un usuario muteado abre el canal y lee el historial,
pero no puede escribir; al abrir el WebSocket recibe `{ "type": "PERMISSIONS_UPDATED", "canSend": false }`
y, si el mute tiene vencimiento, el chat lo habilita solo cuando vence.

### Mensaje de chat y ban en vivo

```mermaid
sequenceDiagram
    participant U as Usuario
    participant K as Kong
    participant CH as Chat (realtime)
    participant SR as Server-Roles (edge)
    participant DB as RDS
    participant MQ as RabbitMQ (infra)
    participant M as Atlas

    U->>K: WSS /api/v1/chat/channels/{id}/ws
    K->>CH: WebSocket + X-User-Id
    CH->>SR: GET /internal/channels/{id}/access
    SR-->>CH: 200 + server_id, can_send, muted_until
    CH->>CH: registra la sesión (canSend según la respuesta)
    U->>CH: mensaje
    CH->>M: guarda
    CH-->>U: broadcast a los del canal

    Note over SR,MQ: Un admin banea al usuario
    SR->>DB: ban + evento outbox (misma transacción)
    SR->>MQ: worker publica member.banned
    MQ->>CH: member.banned
    CH-->>U: cierra el WebSocket (4003)
```

### Mensaje directo

Decisión completa en
[ADR 0011](adr/0011-mensajes-directos.md). Un DM usa las rutas de canal
con un id `dm-<ObjectId>`: `channelAccessGuard` valida que sea participante y no consulta a Server-Roles. La
relación se revisa en cada envío, nunca se cachea en el socket.

```mermaid
sequenceDiagram
    participant A as Emisor
    participant K as Kong
    participant CH as Chat (realtime)
    participant AU as Auth (edge)
    participant M as Atlas
    participant R as chat-redis
    participant B as Destinatario

    A->>K: POST /api/v1/chat/channels/dm-…/messages
    K->>CH: X-User-Id
    CH->>AU: GET /internal/users/{id}/canonical
    CH->>AU: GET /internal/relations?actor=…&other=…
    AU-->>CH: friends, blocked_by_actor, blocked_by_other, suspended
    alt bloqueo o cuenta suspendida
        CH-->>A: 403 DM_NOT_DELIVERABLE (genérico)
    else conversación sin aceptar
        CH-->>A: 403 DM_PENDING
    else entregable
        CH->>M: guarda el mensaje y actualiza la conversación
        CH->>R: publica en inbox:<usuario> y en el canal dm-…
        R-->>B: DM_MESSAGE por /inbox/ws (si está conectado)
        CH-->>A: 201
    end
```

Si el destinatario no está conectado, el mensaje queda en Atlas y aparece en `unreadCount` de
`GET /conversations`, que el cliente vuelve a pedir al reconectar. La presencia es una clave en `chat-redis`
con TTL de 60 s que renueva el heartbeat del inbox.

### Voz

```mermaid
sequenceDiagram
    participant U as Usuario
    participant K as Kong
    participant V as Voice (realtime)
    participant SR as Server-Roles
    participant LK as LiveKit (realtime)

    U->>K: POST /api/v1/voice/rooms/{id}/join
    K->>V: + X-User-Id
    V->>SR: can-connect (timeout 2 s, 3 intentos)
    V-->>U: token de LiveKit (vence en 10 min) + wss://api.discordia.lol/livekit
    U->>K: WSS /livekit (señalización)
    K->>LK: :7880 (sin /livekit)
    U-->>LK: audio UDP 7882 directo a la Elastic IP (TCP 7881 de respaldo)
    LK->>V: webhook (alguien entró / salió)
    V-->>U: presencia por /ws/voice

    Note over SR,V: Un admin banea o expulsa al usuario
    SR->>V: member.banned / member.kicked (por RabbitMQ)
    V->>LK: removeParticipant (si la llamada es de ese servidor)
    V-->>U: presencia actualizada
```

Voice guarda en Redis de qué servidor es cada llamada (`user:{id}:voice_server`, `channel:{id}:server`).
Al recibir un ban, una expulsión o una salida, saca al usuario de la sala solo si la llamada es de ese
servidor, y guarda un bloqueo (`voice:blocked:{servidor}:{usuario}`, 24 h). Si el usuario entra a una sala
de ese servidor con un token emitido antes, el webhook `participant_joined` lo saca. El bloqueo se borra
cuando vuelve a pasar por `/join` (que chequea `can-connect`).

### Llamada privada

Decisión completa en
[ADR 0015](adr/0015-llamadas-privadas.md). Una llamada 1 a 1 es una
sala de LiveKit `call-<id>` de 2 personas, separada de los canales de voz. Voice no decide si se puede llamar:
le pregunta a Chat, que aplica las mismas reglas que a un DM, y el aviso viaja por el inbox de Chat.

```mermaid
sequenceDiagram
    participant A as Quien llama
    participant K as Kong
    participant V as Voice (realtime)
    participant CH as Chat (realtime)
    participant VR as voice-redis
    participant LK as LiveKit (realtime)
    participant B as Quien recibe

    A->>K: POST /api/v1/voice/calls (conversationId)
    K->>V: + X-User-Id
    V->>CH: GET /internal/conversations/dm-…/call-access
    alt bloqueo, cuenta suspendida o conversación sin aceptar
        CH-->>V: 403 DM_NOT_DELIVERABLE / DM_PENDING
        V-->>A: 403 (mismo error que un DM)
    else puede llamar
        CH-->>V: 200 + ids canónicos de los dos
        V->>VR: reserva el ocupado de los dos y crea call:<id> (Lua)
        V->>LK: createRoom call-<id> (máx. 2)
        V->>CH: POST /internal/inbox/events CALL_RINGING
        CH-->>B: CALL_RINGING por /inbox/ws (todos sus dispositivos)
        V-->>A: 201 + token (solo micrófono), entra a la sala
        B->>K: POST /api/v1/voice/calls/{id}/accept
        V->>CH: call-access otra vez (bloqueo mientras sonaba)
        V->>VR: ringing → active (compare-and-set)
        V->>CH: CALL_ACCEPTED a los dos
        V-->>B: 200 + token, entra a la sala
        A-->>LK: audio (directo, como en canales)
        B-->>LK: audio
    end

    Note over A,B: Cualquiera corta, B rechaza o pasan 30 s sin respuesta
    V->>VR: → ended (ended / declined / missed) y libera el ocupado
    V->>LK: deleteRoom
    V->>CH: CALL_ENDED a los dos (motivo en call.endReason)
```

- **Ocupado:** si cualquiera de los dos ya tiene una llamada sonando o activa, `409 CALL_BUSY`.
- **Sin cortar:** si alguien se va de la sala (cerró la pestaña, se quedó sin red), el webhook de LiveKit la
  termina (`canceled` si sonaba, `ended` si estaba activa). Los webhooks de salas `call-` no tocan la presencia
  de los canales.
- **Chat caído:** iniciar y aceptar dan 503 y no se crea nada; rechazar y cortar siguen andando con la
  identidad guardada en la llamada (el aviso de fin se pierde y se loguea).

---

## 6. Datos

| Dato | Dónde | Detalle |
|---|---|---|
| `auth_db` | RDS | La usa Auth-User (edge) |
| `server_roles_db` | RDS | La usa Server-Roles (edge) |
| `notification_db` | RDS | La usa Notification (realtime): `incidents` y `audit_logs`, creadas por sus migraciones al arrancar ([ADR-003](../Notification-Audit-Metrics-Service/docs/ADR-003-incidentes-y-migraciones.md)) |
| `payments_db` | RDS | La usa Payments (infra) |
| Historial del chat y conversaciones directas | MongoDB Atlas M0 | En local, `chat-mongo` (profile `local`) |
| Amistades, solicitudes de amistad y bloqueos | `auth_db` (RDS) | `friendships`, `friend_requests`, `user_blocks`, siempre con el id canónico |
| Avatares | S3 `discordia-g12-media/avatars/` | Los sube Auth; la URL queda en `auth_db` (`user_profiles.avatar_url`) |
| Íconos de servidor | S3 `discordia-g12-media/server-icons/` | Los sube Server-Roles; la URL queda en `server_roles_db` (`servers.icon_url`) |
| Sesiones de voz, presencia, llamadas privadas | `voice-redis` (realtime) | Local al nodo. Llamadas: `call:<id>`, `call:user:<id>` (ocupado) y `call:identity:<id>`, con TTL (45 s sonando, 12 h activa) |
| Pub/sub del chat, inbox de DMs y presencia | `chat-redis` (realtime) | `noeviction` |
| Rate limiting y cuentas suspendidas | `gateway-redis` (edge) | `volatile-lru`: las suspensiones las escribe Auth y las lee Kong; la clave por email no tiene TTL y nunca se descarta ([ADR-002 de Auth-User](../Auth-User-Service/docs/ADR-002-suspension-usuarios.md)) |
| Eventos | RabbitMQ (infra) | Volumen persistente `rabbitmq-data` |

- **Una base por servicio, en una sola instancia**: ningún servicio lee la base de otro (se hablan por
  eventos).
- **Un solo usuario** (`discordia_admin`) para las cuatro. 
- **TLS**: Postgres 18 en RDS lo exige. Los servicios Python (asyncpg, psycopg2) lo negocian solos; el de
  Node (Notification) necesita `sslmode=no-verify` en la URL (`NOTIFICATION_DB_SSLMODE`): cifra pero no valida
  el certificado, porque Node no trae la CA de Amazon. CHEQUEAR SI hay que: montar el bundle de la CA de RDS y
  usar `verify-full`.
- **Backups**: los automáticos del RDS (snapshots diarios y restauración a un punto en el tiempo).
- En local, `local-postgres` (profile `local`) hace de RDS con las mismas bases (`init-dbs.sql`).

**Importante:** RabbitMQ y Grafana toman usuario y contraseña **solo la primera vez que arrancan** (con el
volumen vacío). Si después se cambia el valor en `nodes.env`, hay que cambiarlo también adentro
(`rabbitmqctl change_password`, etc.). Ver [`deploy/README.md`](../deploy/README.md#operación).

---

## 7. Gateway (Kong)

- `Gateway/kong.yml` es una **plantilla**: los destinos son variables (`${CHAT_ENGINE_URL}`, ...).
  `Gateway/render-config.sh` las completa al arrancar el contenedor; si queda alguna sin completar, Kong no
  arranca. Sin variables usa los nombres del compose local.
- La configuración (plantilla, `.lua`, `nginx/`) va **dentro de la imagen**.
- Rutas:

| Ruta | Destino | Auth |
|---|---|---|
| `/api/v1/users`, `/api/v1/profile` | Auth-User | JWT |
| `/api/v1/auth/password-reset` | Auth-User | pública + rate limit |
| `/api/v1/servers`, `/channels`, `/roles`, `/moderation`, `/invites` | Server-Roles | JWT |
| `/api/v1/chat` (REST y WebSocket) | Chat-Engine | JWT |
| `/api/v1/voice`, `/ws/voice` | Voice-Signaling | JWT |
| `/livekit` | LiveKit (señalización, sin el prefijo) | token propio de LiveKit |
| `/api/v1/payments`, `/points`, `/boosts` | Payments | JWT + rate limit |
| `/api/v1/notifications` | Notification | JWT |
| `/api/v1/audit`, `/metrics`, `/admin/status`, `/admin/incidents`, `/admin/metrics` | Notification | JWT + rol staff ([ADR-002](../Gateway/docs/ADR-002-rol-staff-backoffice.md)) |
| `/api/v1/status` | Notification | pública (estado e incidentes activos) |
| `/livez`, `/readyz` | Kong | pública |

- En producción (`deploy/gateway.env`): TLS con el Origin Certificate (`KONG_SSL_CERT`), `KONG_TRUSTED_IPS`
  (rangos de Cloudflare, `terraform output -raw cloudflare_trusted_ips`), `KONG_REAL_IP_HEADER=CF-Connecting-IP`.
  Admin API solo en `127.0.0.1` del contenedor.

---

## 8. Frontend y mobile

- **Web**: Cloudflare Pages compila `Discordia-WebApp` en cada push a `main` (`npm run build`, Node 22) y
  sirve `dist/`. Variables de build: `VITE_API_URL=https://api.discordia.lol` y `VITE_AUTH0_*` (públicas).
  Sin previews por PR (apuntarían a la API de producción). Headers de seguridad y caché en `public/_headers`.
- **Backoffice**: otro proyecto de Pages (`discordia-backoffice`) sobre el mismo repo: compila
  `npm run build:backoffice` y sirve `apps/backoffice/dist` en `backoffice.discordia.lol`. Usa su propia
  aplicación de Auth0 (`VITE_AUTH0_CLIENT_ID` = variable `auth0_backoffice_client_id` de Terraform) y headers
  más estrictos (`apps/backoffice/public/_headers`). Solo entra el staff ([ADR-002](../Gateway/docs/ADR-002-rol-staff-backoffice.md)).
- **Mobile**: `eas.json` fija `EXPO_PUBLIC_API_URL=https://api.discordia.lol` en los perfiles `preview` y
  `production`.
- **Reconexión**: web y mobile usan la misma lógica de `@discordia/core` (`realtime/chatSocket.ts`): se
  reconectan solas con backoff exponencial y recuperan los mensajes perdidos durante el corte
  ([ADR-006 del WebApp](../Discordia-WebApp/docs/ADR-006-cliente-de-tiempo-real.md)).
- **Componentes de los clientes**: diagrama C4 en la [sección 4.3](#43-componentes-nivel-3).

---

## 9. Resiliencia: qué pasa si se cae un nodo

| Se cae | Sigue funcionando | Deja de funcionar |
|---|---|---|
| **infra** | Login, servidores, canales, chat y voz | Payments; eventos en vivo (bans y mutes se aplican al volver: quedan en la cola o en el outbox); métricas |
| **realtime** | Login, servidores, canales, roles, Payments | Chat, voz, notificaciones, estado y métricas globales del backoffice |
| **edge** | Nada desde afuera (es la única entrada) | Toda la API. Los WebSockets abiertos se cortan |
| **RDS** | Chat ya abierto (mensajes en Atlas) y voz ya conectada | Login, servidores, canales, permisos (nuevos WebSockets y joins de voz fallan en `access` / `can-connect`), notificaciones y Payments |
| **S3** | Todo lo demás | Subir avatar y crear un servidor con ícono (503, sin dejar nada a medias); las imágenes no se ven |

**El RDS es el punto único de falla de los datos relacionales.** Se aceptó a cambio de no administrar
Postgres en tres máquinas.

Mecanismos:

- **Heartbeat**: Chat (`/channels/:id/ws`) y Voice (`/ws/voice`) mandan un ping de protocolo cada 30 s y
  cierran las conexiones que no responden. Evita el corte de Cloudflare a los ~100 s.
- **Consumidor del chat**: no bloquea el arranque, reintenta para siempre con backoff (1 s → 30 s) y se
  reconecta si RabbitMQ se cae. `/readyz` del chat informa `rabbitmq: ok | disconnected` **sin** marcarse
  no-ready (para no propagar una caída de infra).
- **Outbox**: si RabbitMQ no está, los eventos esperan en la base del productor (en el RDS).
- **Voice → Server-Roles**: timeout de 2 s y 3 intentos; si no responde, el join da 503 (ADR-003 de Voice).
- **Chat → Auth**: los DMs **fallan cerrados**: si Auth no responde, 503 y no se entrega nada. Los canales no
  dependen de Auth y siguen funcionando.
- **Voice → Chat** (llamadas privadas): timeout de 2 s y 3 intentos en las lecturas. Sin Chat no se puede
  iniciar ni aceptar una llamada (503); cortar sigue andando. Chat no entra en el `/readyz` de Voice: los
  canales de voz no dependen de Chat (ADR-004 de Voice).
- **`restart: unless-stopped`** y healthchecks en todos los contenedores.

**Dependencias síncronas que quedan**: Chat y Voice consultan a Server-Roles (edge) al abrir un WebSocket o
unirse a voz, Chat consulta a Auth (edge) en cada DM, y Voice consulta a Chat (mismo nodo) en cada llamada
privada. Si edge cae, ya no importa (tampoco hay API). La de Server-Roles se puede eliminar con la "foto de
permisos por eventos" (pendiente, P1 en `DEUDA-TECNICA.md`).

---

## 10. Observabilidad

Tres niveles, en el orden de ADR-002 (`observability/docs/`): recursos → comportamiento → negocio. Los dos
primeros van a Prometheus; el de negocio no (sale de eventos que consume Notification).

- **Prometheus** (infra) lee por IP:puerto:
  - los **Node Exporter** (9100) y **cAdvisor** (9180) de los tres nodos;
  - las métricas de **Kong** (plugin `prometheus` en la Status API, 8100 de edge), que dan el RED del
    gateway por servicio de Kong (`upstream`) y ruta;
  - el plugin de Prometheus de **RabbitMQ**.

  La configuración está en `deploy/observability/prometheus.yml.tmpl` (las IPs se completan al arrancar).
  Retención: 7 días o 2 GB. Los servicios todavía no exponen `/metrics` propio (deuda O1).
- **Alertas**: reglas de Prometheus del submódulo (`observability/prometheus/rules/`): target caído, OOM,
  reinicios, memoria cerca del límite, memoria y disco del host, 5xx del gateway. **No hay Alertmanager**
  (ADR-004): se ven en *Alerts* de Prometheus y en el Overview de Grafana, nadie recibe un aviso (deuda O2).
- **Grafana** (infra) usa el datasource y los dashboards del submódulo `observability`, provisionados por
  archivo (no se editan desde la UI) y ordenados en carpetas por nivel: *Overview*, *Recursos* (variables
  `node` y `service`) y *Comportamiento*.
- **Estado de la plataforma** (historia 74): Notification sondea cada 15 s los `/readyz` de todos los
  servicios a través de Kong (`/internal/readyz/*`, solo IPs privadas) y los sirve desde memoria:
  - `GET /api/v1/status` es público: da el estado combinado con los incidentes activos (operativo, degradado o
    en mantenimiento) y los incidentes;
  - `GET /api/v1/admin/status` es staff (Kong y el servicio) y suma la latencia y el motivo;
  - `/api/v1/admin/incidents` (staff) publica, lista y resuelve incidentes, guardados en `notification_db` con
    su registro en `audit_logs` ([ADR-003](../Notification-Audit-Metrics-Service/docs/ADR-003-incidentes-y-migraciones.md)).

  La web consulta el estado público cada 60 s y muestra un aviso mientras haya incidentes activos. El
  backoffice sugiere publicar uno cuando un servicio queda degradado y ningún incidente lo cubre.

- **Métricas globales** (backoffice, [ADR 0014](adr/0014-metricas-globales-de-la-plataforma.md)):
  `GET /api/v1/admin/metrics?from&to` (staff, Kong y el servicio) devuelve usuarios activos, servidores
  creados y mensajes enviados en el período. Notification no guarda nada: pide los conteos en el momento a
  Chat (mensajes y autores distintos) y a Server-Roles (servidores creados). Usuario activo = envió al menos
  un mensaje, en un canal o por DM. Si uno no responde, devuelve el resto con `partial: true`.

  El backoffice muestra la versión staff y un link a Grafana. Grafana **no se embebe ni se publica**: la
  autorización del backoffice la hace el backend (ADR-002 del Gateway) y Grafana tiene su propio login.
- **Fallas de observabilidad**: Prometheus, Grafana y los exportadores son opcionales en el deploy: si no quedan sanos, el deploy avisa pero no revierte ([`deploy/README.md`](../deploy/README.md#deploy-de-la-configuración)).
- **Pruebas de carga**: k6 en `loadtest/` (API a través de Kong y entrega de mensajes por WebSocket). Los
  resultados se cruzan con las métricas de Kong y cAdvisor de este mismo Prometheus; ver
  [`PRUEBAS-DE-CARGA.md`](PRUEBAS-DE-CARGA.md).
- Acceso a Grafana y Prometheus (no están publicados): port forwarding de SSM, ver [`deploy/README.md`](../deploy/README.md#configuración-por-funcionalidad).

---

## 11. Decisiones y alternativas descartadas

Decisiones generales en [`docs/adr/`](adr/); las de cada servicio, en el `docs/` de su repo. Las de despliegue (VPC,
Security Groups, Compose por nodo, CD) están en [`deploy/README.md`](../deploy/README.md#decisiones-de-despliegue).

| Decisión | En lugar de | Por qué |
|---|---|---|
| Un RDS con una base por servicio ([ADR 0003](adr/0003-database-per-service-strategy.md)) | Postgres en contenedor por nodo; un RDS por servicio | Uno por servicio cuadruplicaría el costo. Contra: punto único de falla ([sección 9](#9-resiliencia-qué-pasa-si-se-cae-un-nodo)) |
| Cambios de configuración del servidor por el inbox de cada miembro (`server.updated` → Chat → `SERVER_UPDATED`) ([ADR 0013](adr/0013-cambios-de-servidor-en-vivo.md)) | Avisar por el WebSocket de canal; polling de la lista de servidores | El socket de canal no le llega a quien está en otro servidor, y la barra muestra todos. El evento lleva solo el id y el cliente vuelve a pedir |
| Llamadas privadas: sala de LiveKit 1 a 1 en Voice, autorización delegada a Chat y aviso por el inbox ([ADR 0015](adr/0015-llamadas-privadas.md)) | WebRTC P2P; Voice consultando a Auth (lo que sugería ADR 0011); avisar por `/ws/voice` o por RabbitMQ | La regla "¿puede contactarlo?" ya está en Chat, en el mismo nodo; el inbox ya está abierto en todos los dispositivos; al iniciar hay que saber que el aviso salió |
| Notificaciones in-app: Chat publica `chat.message.created` con los participantes y Notification decide según las preferencias; el aviso en vivo va por el inbox de Chat ([ADR 0017](adr/0017-notificaciones-in-app.md)) | Todo en Chat; Chat leyendo las preferencias; WebSocket propio en Notification | Las preferencias y la bandeja son de Notification, Chat no las consulta al escribir y el inbox ya está abierto en todos los clientes. Outbox en el mensaje y `event_id` único: el aviso no se pierde ni se duplica |
| S3 para avatares e íconos, subida a través del servicio ([ADR-003 de Auth-User](../Auth-User-Service/docs/ADR-003-avatares.md)) | Cloudinary; presigned POST; rol IAM de la EC2 | Un solo proveedor (AWS, mismos créditos y budget); el servicio valida y normaliza la imagen; un usuario IAM por servicio lo deja desplegable en cualquier nodo |
| Cloudflare Pages | Vercel | Vercel desaconseja un proxy adelante; Pages convive con la nube naranja |
| Cloudflare proxy en `api` | DNS directo / Vercel rewrites | Oculta la IP, TLS gratis, anti-DDoS. Vercel no soporta WebSockets hacia afuera |
| Redis local en cada nodo | Un Redis compartido en infra | Si cae infra, chat y presencia de voz siguen |
| Sesión + eventos `member.*` en el chat ([ADR 0006](adr/0006-real-time-messaging-and-websockets.md)) | `access` en cada mensaje | Saca la llamada síncrona de cada mensaje |
| Exportadores expuestos solo a infra ([ADR-003 de observability](../observability/docs/ADR-003-recoleccion-de-metricas.md)) | Alloy + `remote_write` | Más simple para empezar |
