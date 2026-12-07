# Despliegue

Nodos, red, cómo se levanta en local y cómo se despliega en producción (CD y Terraform). Qué es cada servicio
y cómo se comunican: [`docs/ARQUITECTURA.md`](../docs/ARQUITECTURA.md).

Hay un solo compose (`deploy/docker-compose.yml`) para los tres nodos, igual en local y en producción. Qué se
levanta lo decide `COMPOSE_PROFILES`:

| Dónde | `COMPOSE_PROFILES` |
|---|---|
| Local (los tres juntos) | `edge,realtime,infra,local` |
| EC2 edge / realtime / infra | `edge` / `realtime` / `infra` |

## Índice

1. [Nodos y servicios](#nodos-y-servicios)
2. [Red y seguridad](#red-y-seguridad)
3. [Configuración por funcionalidad](#configuración-por-funcionalidad)
4. [Local: los tres nodos en tu máquina](#local-los-tres-nodos-en-tu-máquina)
5. [Producción](#producción): [CD](#del-commit-al-nodo), [nodo nuevo](#preparar-un-nodo-nuevo-una-sola-vez), [operación](#operación), [limitaciones](#limitaciones-conocidas), [Terraform](#terraform)
6. [Decisiones de despliegue](#decisiones-de-despliegue)

## Nodos y servicios

Cada nodo es una EC2 en la subnet pública de la VPC, con IP privada fija y su propio Security Group. Cada nodo
tiene además **su propia red de Docker**: los contenedores de un nodo se ven por nombre entre ellos, pero no
ven los de otro nodo. Lo que cruza de un nodo a otro va a la IP del host y al puerto publicado, igual que
entre máquinas distintas:

- Local: la IP del host es `host.docker.internal` (default de `EDGE_HOST`, `REALTIME_HOST`, `INFRA_HOST`).
- Producción: las IPs privadas de las EC2 (`terraform output nodes`).

### Edge — `10.0.1.10` (Elastic IP, origen de Cloudflare)

| Servicio | Imagen | Puerto publicado | Memoria |
|---|---|---|---|
| `gateway` (Kong 3.4) | `ghcr.io/discordia-g12/gateway` | 443 → 8443 (TLS), 127.0.0.1:8000, 8100 (métricas, solo infra) | 256 MB |
| `gateway-redis` | `redis:7-alpine` | — | 64 MB |
| `auth-service` | `ghcr.io/discordia-g12/auth-service` | 8001 → 8000 (solo realtime: Chat, ADR 0011) | 256 MB |
| `auth-outbox-worker` | misma imagen que Auth | — | 128 MB |
| `server-roles-service` | `ghcr.io/discordia-g12/server-roles-service` | 8002 → 8080 (temporal, solo realtime) | 256 MB |
| `server-roles-outbox-worker` | misma imagen que Server-Roles | — | 128 MB |
| `server-roles-payments-consumer` | misma imagen que Server-Roles | — | 96 MB |

### Realtime — `10.0.1.20` (Elastic IP: `NODE_IP` de LiveKit y allowlist de Atlas)

| Servicio | Imagen | Puerto publicado | Memoria |
|---|---|---|---|
| `chat-engine-service` | `ghcr.io/discordia-g12/chat-engine-service` | 3000 | 256 MB |
| `chat-redis` | `redis:7-alpine` | — | 160 MB |
| `voice-signaling-service` | `ghcr.io/discordia-g12/voice-signaling-service` | 8082 → 8080 | 256 MB |
| `livekit` | `livekit/livekit-server:v1.13.7` | 7880, 7881/tcp, 7882/udp | 384 MB |
| `voice-redis` | `redis:7-alpine` | — | 64 MB |
| `notification-service` | `ghcr.io/discordia-g12/notification-service` | 3001 → 3000 | 128 MB |
| `chat-mongo` | `mongo:7.0` | — | 512 MB — **solo local** (profile `local`) |

### Infra — `10.0.1.30` (IP pública automática, solo para salir a internet)

| Servicio | Imagen | Puerto publicado | Memoria |
|---|---|---|---|
| `rabbitmq` | `rabbitmq:3-management-alpine` | 5672, 127.0.0.1:15672 (panel) | 320 MB |
| `payments-service` | `ghcr.io/discordia-g12/payments-service` | 8003 → 8000 | 192 MB |
| `payments-outbox-worker` | misma imagen que Payments | — | 96 MB |
| `prometheus` | `prom/prometheus:v2.53.0` | 127.0.0.1:9090 | 256 MB |
| `grafana` | `grafana/grafana-oss:11.6.0` | 127.0.0.1:3030 | 128 MB |

### RDS (fuera de los nodos, en la misma VPC)

| Dato | Valor |
|---|---|
| Identificador | `discordia-db-cluster` (ya existía; es el del monolito) |
| Motor / clase | Postgres 18 / `db.t4g.micro`, una sola zona (sin Multi-AZ) |
| Usuario | `discordia_admin` (el maestro), el mismo para las cuatro bases |
| Red | DB subnet group `discordia-data` (subnets privadas en `us-east-1a` / `use1-az1` y `us-east-1f`, donde vive el RDS), Security Group `discordia-rds`, sin IP pública |
| TLS | Obligatorio (`rds.force_ssl = 1`, default de Postgres 18) |

### S3 (fuera de la VPC)

| Dato | Valor |
|---|---|
| Bucket | `discordia-g12-media` (`us-east-1`), creado por Terraform (`infra/terraform/storage.tf`) |
| Contenido | `avatars/` (lo escribe Auth) y `server-icons/` (lo escribe Server-Roles). Cada archivo es un WebP de 256×256 con nombre único (`<prefijo>/<uuid>.webp`, `Cache-Control: immutable`) |
| Lectura | Pública solo en esos dos prefijos (bucket policy); el resto del bucket es privado y las ACLs están desactivadas |
| Escritura | Un usuario IAM por servicio (`discordia-auth-media`, `discordia-server-roles-media`) que solo puede hacer `PutObject` / `DeleteObject` en su prefijo. No se usa el rol de la EC2: el servicio funciona igual en cualquier nodo |
| Claves | Las access keys no las crea Terraform (quedarían en el estado): se crean con `terraform output media_access_key_commands` y van al `nodes.env` de edge (`AUTH_AWS_*`, `SERVER_ROLES_AWS_*`) |
| Configuración de los servicios | `S3_BUCKET`, `S3_PUBLIC_BASE_URL` (`terraform output media_bucket`), `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`. Sin bucket o sin claves, la subida responde 503 y el resto del servicio funciona igual |

El binario pasa por el servicio (lo valida y lo normaliza con Pillow) pero no se guarda en él: la base
guarda solo la URL pública (`user_profiles.avatar_url`, `servers.icon_url`). Los clientes cargan las
imágenes directo desde la URL del bucket, sin pasar por Kong.

### Solo en local (profile `local`)

| Servicio | Para qué |
|---|---|
| `chat-mongo` | Hace de Atlas |
| `local-postgres` (`postgres:18-alpine`) | Hace de RDS: se publica en el 5432 del host y crea las cuatro bases con `init-dbs.sql` |

### En los tres nodos

| Servicio | Puerto | Memoria |
|---|---|---|
| `node-exporter` (métricas de la máquina) | 9100 (solo infra) | 32 MB |
| `cadvisor` (métricas de cada contenedor) | 9180 (solo infra) | 96 MB |

### Fuera de AWS

| Servicio | Plan | Para qué |
|---|---|---|
| Cloudflare | Free | DNS, proxy y TLS de la API, Pages (SPA y backoffice) |
| Amazon S3 | (misma cuenta de AWS, fuera de la VPC) | Avatares e íconos de servidor |
| MongoDB Atlas | M0 | Historial del chat |
| Auth0 | (existente) | Identidad: login, tokens |
| GitHub / GHCR | Free | Código, CI, imágenes |

## Red y seguridad

```mermaid
flowchart TB
    INET((Internet))
    CFP[Cloudflare<br/>rangos IPv4]

    subgraph VPC[VPC 10.0.0.0/16 · Internet Gateway, sin NAT]
        subgraph PUB[Subnet pública 10.0.1.0/24 · use1-az1]
            E[EC2 edge 10.0.1.10<br/>SG discordia-edge]
            R[EC2 realtime 10.0.1.20<br/>SG discordia-realtime]
            I[EC2 infra 10.0.1.30<br/>SG discordia-infra]
        end
        subgraph DATA[Subnets de datos sin ruta a internet<br/>10.0.64.0/24 us-east-1a · 10.0.66.0/24 us-east-1f]
            DB[(RDS<br/>SG discordia-rds)]
        end
    end

    CFP -->|443| E
    INET -->|7881 tcp · 7882 udp| R
    E -->|3000 · 8082 · 3001 · 7880| R
    E -->|8003| I
    E & R -->|5672| I
    R -->|8001 · 8002| E
    I -->|9100 · 9180| E & R
    E & R & I -->|5432| DB
```

- **Una VPC** con una subnet pública (`10.0.1.0/24`) para las tres EC2 y dos subnets de datos
  (`10.0.64.0/24` en `us-east-1a`, `10.0.66.0/24` en `us-east-1f`) para el RDS. Las de datos no tienen ruta
  a internet; son dos porque AWS exige que un DB subnet group cubra al menos dos zonas. La de `us-east-1f`
  existe porque el RDS ya vivía en esa zona y al cambiarlo de VPC AWS no lo cambia de zona.
- **Sin NAT Gateway** (por un tema de costos mayormente): cada EC2 sale a internet con su IP pública y el Security Group
  bloquea la entrada.
- **El aislamiento lo dan los Security Groups, no la red**: cada nodo tiene el suyo y las reglas entre
  nodos apuntan al **grupo de origen** ("el RDS acepta 5432 del grupo de edge"), no a rangos de IP. Separar
  en VPCs no agregaba seguridad: con peering, lo que pasa o no pasa lo deciden igual los Security Groups.
- Las tres EC2 están en la misma zona (`us-east-1a` / `use1-az1`).
- **Sin SSH ni puerto 22**: se entra por **SSM Session Manager**.
- **IMDSv2 obligatorio**, disco cifrado, créditos de CPU en `standard` (si se agotan, la máquina se frena en
  vez de cobrar el excedente).

### Puertos abiertos (Security Groups)

Todo lo que no está en esta tabla está cerrado. El Admin API de Kong (8001 dentro de su contenedor, no es el 8001
del host, que es Auth), el panel de RabbitMQ,
Prometheus y Grafana **no se publican** (quedan en `127.0.0.1` del host; se accede con port forwarding de SSM).

| Security Group | Puerto | Desde | Para qué |
|---|---|---|---|
| `discordia-edge` | 443/tcp | Rangos de Cloudflare | Kong (API y WebSockets) |
| `discordia-edge` | 8002/tcp | grupo realtime | `access` / `can-connect` de Server-Roles (**temporal**) y conteos de las métricas globales |
| `discordia-edge` | 8001/tcp | grupo realtime | Chat → Auth: id canónico y relaciones (inbox y DMs, ADR 0011) |
| `discordia-edge` | 443/tcp | grupo realtime | Notification → `/internal/readyz/*` de Kong (estado de la plataforma; Kong solo acepta IPs privadas en esas rutas) |
| `discordia-realtime` | 3000, 8082, 3001/tcp | grupo edge | Kong → Chat, Voice, Notification |
| `discordia-realtime` | 7880/tcp | grupo edge | Kong → señalización de LiveKit (`/livekit`) |
| `discordia-realtime` | 7881/tcp, 7882/udp | 0.0.0.0/0 | Audio WebRTC (LiveKit valida su propio token) |
| `discordia-infra` | 5672/tcp | grupos edge y realtime | RabbitMQ (workers de outbox y consumidores) |
| `discordia-infra` | 8003/tcp | grupo edge | Kong → Payments |
| `discordia-edge`, `discordia-realtime` | 9100, 9180/tcp | grupo infra | Prometheus → Node Exporter y cAdvisor |
| `discordia-edge` | 8100/tcp | grupo infra | Prometheus → métricas de Kong (Status API) |
| `discordia-rds` | 5432/tcp | grupos edge, realtime e infra | Auth, Server-Roles, Notification, Payments → RDS |

### Cloudflare

| Registro | Tipo | Destino | Proxy |
|---|---|---|---|
| `api` | A | Elastic IP de edge | **Proxied** (nube naranja) |
| `app` | CNAME | `discordia-webapp.pages.dev` | Proxied |
| `backoffice` | CNAME | `discordia-backoffice.pages.dev` | Proxied |

- TLS público lo da Cloudflare; entre Cloudflare y Kong, **Origin Certificate** (modo **Full (strict)**).
- Kong solo acepta a Cloudflare (Security Group) y toma la IP real del usuario del header
  `CF-Connecting-IP` (`KONG_TRUSTED_IPS`), así el rate limiting es por usuario y no por IP de Cloudflare.
- Cloudflare corta los WebSockets inactivos (~100 s): por eso el **heartbeat** ([`ARQUITECTURA.md` §9](../docs/ARQUITECTURA.md#9-resiliencia-qué-pasa-si-se-cae-un-nodo)).

## Configuración por funcionalidad

Lo que hay que tener en cuenta en `nodes.env`, en el Security Group y en el orden de puesta en marcha.

**Base de datos:** ningún nodo corre Postgres. Los cuatro servicios con base relacional usan el RDS
(`DB_HOST`), cada uno con su base: `auth_db`, `server_roles_db` (edge), `notification_db` (realtime) y
`payments_db` (infra). En local, el profile `local` levanta un Postgres que hace de RDS en el 5432 del host
(crea las bases con `init-dbs.sql`) y los servicios le llegan por `host.docker.internal:5432`.

**Observabilidad:** Prometheus (infra) lee por IP:puerto los exportadores de los tres nodos y las métricas
de Kong (8100), según `observability/prometheus.yml.tmpl`. Grafana usa los dashboards del submódulo
`observability`, ordenados por nivel (Overview → Recursos → Comportamiento). Las reglas de alerta también
salen del submódulo (`observability/prometheus/rules/`) y se ven en Prometheus (*Alerts*) y en el Overview:
no hay Alertmanager.
Los paneles quedan en el host: Grafana en `http://localhost:3030` (usuario `admin`, contraseña
`GRAFANA_ADMIN_PASSWORD`; en local `dev-grafana`) y Prometheus en `http://localhost:9090` (*Status →
Targets*). En producción se entra por port forwarding de SSM:
`aws ssm start-session --target <id de infra> --document-name AWS-StartPortForwardingSession --parameters portNumber=3030,localPortNumber=3030` (Prometheus: 9090).

- En local los tres `*_HOST` son el mismo, así que Prometheus deja un solo target por exportador con
  `node=local` (si no, cada serie aparecería tres veces).
- Prometheus, Grafana, Node Exporter y cAdvisor llevan el label `discordia.deploy.optional`: si no quedan
  sanos, `deploy-config.sh` lo avisa en el log pero no revierte el nodo. Por eso la plantilla se valida
  antes, en el CI (`.github/workflows/validate-config.yml`, con `promtool`).

**Estado de la plataforma:** Notification (realtime) sondea los `/readyz` de todos los servicios a través de
Kong, por las rutas `/internal/readyz/*`, que solo aceptan IPs privadas. La URL de Kong es
`STATUS_GATEWAY_URL` (en local `https://host.docker.internal:8443`, en `.env.example`). Sin ella, esos
servicios quedan "Sin datos". El backoffice lo consume en `/api/v1/admin/status` (solo staff).

En producción, orden de puesta en marcha:

1. `terraform apply` con las reglas edge 443 desde realtime y edge 8100 desde infra.
2. `KONG_STATUS_BIND=0.0.0.0` en el `nodes.env` de edge y deploy del Gateway (con `/internal/readyz/*`).
3. Recién entonces, `STATUS_GATEWAY_URL=https://10.0.1.10:443` en el `nodes.env` de realtime.

Si se agrega antes, el estado público muestra una caída falsa.

**Métricas globales:** Notification arma `/api/v1/admin/metrics` (solo staff) pidiendo los conteos a
`/internal/metrics/*` de Chat (`CHAT_ENGINE_URL`, mismo nodo) y de Server-Roles (`CORE_SERVICE_URL`, el 8002
de edge). No hay variable nueva en `nodes.env`: salen de `EDGE_HOST`, y la regla edge 8002 desde realtime ya
existe. Si uno de los dos no responde, el dato sale vacío y el resto se muestra igual.

**Llamadas privadas:** Voice le pregunta a Chat si alguien puede llamar en una conversación y le pide que
avise por el inbox (`/internal/conversations/{id}/call-access`, `/internal/users/{id}/canonical` y
`/internal/inbox/events`), por `CHAT_SERVICE_URL` (mismo nodo, por nombre). No hay variable nueva en
`nodes.env` ni regla de Security Group: Voice y Chat están en realtime. Sin Chat, iniciar o aceptar una
llamada responde 503 y cortarla sigue andando. Va a `main` antes que los servicios: Voice nuevo sin la
variable cae al mismo default (`http://chat-engine-service:3000`), pero así queda explícito
([ADR 0015](../docs/adr/0015-llamadas-privadas.md)).

**Inbox interno (V9):** `POST /internal/inbox/events` de Chat exige el header `X-Internal-Token` igual a
`INTERNAL_API_TOKEN`; lo mandan Voice (avisos de llamadas) y Notification (avisos en vivo). Los tres están en
realtime y leen la misma variable del `nodes.env`. Si la variable está vacía, Chat no la exige: es el modo de
transición. Orden en producción:

1. Mergear a `main` el compose con `INTERNAL_API_TOKEN` (pasa vacío: nada cambia).
2. Desplegar Chat y Voice con soporte para el token (y Notification, cuando lo use).
3. Agregar `INTERNAL_API_TOKEN=<openssl rand -hex 32>` al `nodes.env` de realtime y recrear los tres
   contenedores (`deploy-config`, o `docker compose ... up -d --no-build chat-engine-service
   voice-signaling-service notification-service`). Verificar que una llamada privada sigue sonando.

Si se carga antes del paso 2, Voice recibe `401` y las llamadas privadas no avisan.

**Push (ADR-008 de Notification):** Notification manda push a mobile por la API de Expo y a la web por Web
Push (VAPID). Variables de realtime: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (un par por entorno, con
`npx web-push generate-vapid-keys`), `VAPID_SUBJECT=mailto:<contacto>` y, solo si el proyecto de Expo tiene push
seguro, `EXPO_ACCESS_TOKEN`. Sin las tres VAPID el push web queda apagado (`/push/vapid-public-key` da `null`) y
el resto anda igual. Sale a `exp.host` y a los servicios de push del navegador por HTTPS: el Security Group ya
deja todo el egress, no hay regla nueva. Cambiar el par VAPID invalida las suscripciones web: cada usuario
tiene que volver a activar el push.

**Mercado Pago (ADR-012 de Payments):** puntos se pagan con Checkout Pro y Premium es una suscripción de MP. El
cobro es asincrónico: la web redirige a MP y el pago se confirma por webhook, por la consulta de la web al volver
(`GET /api/v1/payments/{id}`) o por la conciliación (cada minuto). Se usan **usuarios de prueba** de MP: no se
mueve dinero real. Variables del `nodes.env` de infra (a mano, como los demás secretos):

| Variable | Valor |
|---|---|
| `PAYMENT_GATEWAY` | `mercadopago` (default del compose). `simulated` vuelve a las tarjetas 4242 (la web ya no las pide) |
| `MP_ACCESS_TOKEN` | Access Token de producción (`APP_USR-...`) de la app creada **con el vendedor de prueba** |
| `MP_WEBHOOK_SECRET` | Clave secreta de *Webhooks* del panel de esa app. Sin ella, todo webhook da 401 |
| `PUBLIC_API_URL` | `https://api.discordia.lol` (arma la `notification_url`). Vacía: solo llegan los webhooks del panel |
| `WEB_APP_URL` | `https://app.discordia.lol` (adonde vuelve el comprador: `/?payment=<id>`) |
| `MP_ARS_PER_USD` | Cotización fija para cobrar en ARS el catálogo en USD (default 1000) |

El webhook entra por Kong sin token: ruta pública `POST /api/v1/payments/webhooks/mercadopago` (sin
`auth0_validator`, sin headers de identidad, 120/min por IP). Lo protegen la firma `x-signature` y que Payments
vuelve a pedir el recurso a la API de MP. Payments sale a `api.mercadopago.com` por HTTPS: el egress ya está
abierto, no hay regla nueva.

Puesta en marcha (una vez):

1. En el [panel de developers](https://www.mercadopago.com.ar/developers/panel), *Cuentas de prueba*: crear
   un vendedor y un comprador de prueba y cargarle saldo al comprador.
2. Entrar al panel **con el vendedor de prueba**, crear una aplicación (Checkout Pro + Suscripciones) y copiar
   su Access Token de producción → `MP_ACCESS_TOKEN`.
3. En *Webhooks* de esa app: URL `https://api.discordia.lol/api/v1/payments/webhooks/mercadopago`, eventos
   *Pagos* y *Planes y suscripciones*; copiar la clave secreta → `MP_WEBHOOK_SECRET`.
4. Cargar las variables en el `nodes.env` de infra y recrear `payments-service` (`deploy-config` o
   `dcn up -d --no-build payments-service`).

En local hace falta un túnel para que MP llegue a Kong: `cloudflared tunnel --url http://localhost:8000`, y esa
URL en `PUBLIC_API_URL` (`deploy/.env`) y en el panel de *Webhooks*. Sin túnel, Puntos igual se confirma al
volver a la web (la consulta le pregunta a MP); Premium también, si se vuelve por la `back_url`.

Notification también llama a Server-Roles (`EDGE_HOST:8002`) para `@everyone`, menciones de rol y el nivel
`all` (`/internal/servers/{id}/member-ids` y `/internal/servers/{id}/roles/{role}/member-ids`). Usa el
`SERVER_ROLES_URL` que ya tenía: va a `main` después de Server-Roles con el endpoint de roles; antes, una
mención de rol no avisa a nadie (404) pero no falla.

## Local: los tres nodos en tu máquina

```bash
cp deploy/.env.example deploy/.env   # COMPOSE_PROFILES=edge,realtime,infra,local
docker compose -f deploy/docker-compose.yml up -d --build
```

La API queda en `http://localhost:8000` (y con TLS autofirmado en `https://localhost:8443`).

**App mobile en un teléfono:** el 8000 se publica solo en `127.0.0.1`, así que el teléfono no le llega
(`Could not connect to the server`) y el 8443 no sirve porque iOS y Android rechazan el certificado
autofirmado. Con `GATEWAY_HTTP_BIND=0.0.0.0` en `deploy/.env` el 8000 queda en la red local y la app le
pega a la IP de esta máquina (la misma de Metro). Hay que recrear el Gateway
(`docker compose -f deploy/docker-compose.yml up -d gateway`) y tener el teléfono en la misma red. Solo en
redes de confianza: es la API sin TLS.

**Pruebas de carga:** el rate limit global de Kong es 300 pedidos/min por IP (`GLOBAL_RATE_LIMIT_MINUTE`,
default 300) y k6 sale de una sola IP. Para correr [`loadtest/`](../loadtest/README.md) en local, poner
`GLOBAL_RATE_LIMIT_MINUTE=100000` en `deploy/.env` y recrear el Gateway. En producción no se define y queda en 300.

**Probar que un nodo no tumba a los otros** (nombres de servicio: ver la tabla):

```bash
docker compose -f deploy/docker-compose.yml stop rabbitmq payments-service payments-outbox-worker   # "apagar" infra
# el chat y la voz siguen andando; /readyz del chat (localhost:3000/readyz) muestra rabbitmq: disconnected
docker compose -f deploy/docker-compose.yml start rabbitmq payments-service payments-outbox-worker
```

Para verificar el aislamiento entre redes: desde un contenedor de edge, un nombre de otro nodo no resuelve
(`docker compose -f deploy/docker-compose.yml exec auth-service python -c "import socket; socket.gethostbyname('rabbitmq')"`
falla), pero `host.docker.internal:5672` sí responde.

## Producción

Hay un solo entorno, **producción**, y se despliega solo desde `main`. `develop` integra y publica imágenes,
pero no despliega. Un push a `main` de un servicio despliega ese servicio; un push a `main` del orquestador
que toca la configuración (compose, LiveKit, RabbitMQ, observabilidad) la aplica en los tres nodos. Nadie
entra a una EC2 para desplegar.

### Del commit al nodo

```mermaid
flowchart LR
    PR[PR a develop o main] --> TEST[CI: test]
    TEST -->|pasa| IMG[CI: docker build]
    IMG -->|solo en push| GHCR[ghcr.io/discordia-g12/servicio<br/>tags: SHA y rama]
    GHCR -->|solo en push a main| DEP[CI: deploy<br/>workflow del orquestador]
    DEP -->|OIDC| AWS[rol discordia-cd]
    AWS -->|SSM send-command| NODE[EC2 del nodo<br/>deploy-service.sh]
    NODE --> HC{healthy?}
    HC -->|sí| OK[queda la versión nueva]
    HC -->|no| RB[rollback al tag anterior<br/>y el job falla]
```

- **CI por repo** (`.github/workflows/ci.yml`), tres jobs encadenados con `needs`:
  - `test`: lint, tests y análisis estático;
  - `docker`: en push a `main` o `develop`, construye la imagen y la publica en GHCR. En los PRs no corre
    (salvo los de Dependabot que cambian la imagen base, donde solo la construye), para ahorrar minutos de
    Actions; en Gateway sí corre en los PRs, porque valida `kong.yml` con Kong, pero sin el segundo build;
  - `deploy`: solo en push a `main`, llama al workflow reutilizable del orquestador.

  Si los tests fallan, no hay imagen, y sin imagen no hay deploy. Un push nuevo a un PR cancela el run
  anterior del mismo PR (`concurrency`); los push a `main`/`develop` nunca se cancelan.
- Etiquetas de la imagen: **SHA completo del commit** (40 caracteres: lo que se despliega, no cambia) y nombre
  de la rama. Sin `latest`.
- La SPA no usa imagen: Cloudflare Pages publica la web desde `main` de Discordia-WebApp.

| Repo | Imagen | Nodo | Contenedores que reinicia |
|---|---|---|---|
| Gateway | `gateway` | edge | `gateway` |
| Auth-User-Service | `auth-service` | edge | `auth-service`, `auth-outbox-worker` |
| Server-Roles-Core-Service | `server-roles-service` | edge | `server-roles-service`, `server-roles-outbox-worker`, `server-roles-payments-consumer` |
| Chat-Engine-Service | `chat-engine-service` | realtime | `chat-engine-service` |
| Voice-Signaling-Session-Service | `voice-signaling-service` | realtime | `voice-signaling-service` |
| Notification-Audit-Metrics-Service | `notification-service` | realtime | `notification-service` |
| Payments-Monetization-Service | `payments-service` | infra | `payments-service`, `payments-outbox-worker` |

### Deploy de un servicio

```mermaid
sequenceDiagram
    participant CI as CI del servicio (main)
    participant WF as deploy.yml (orquestador)
    participant STS as AWS STS
    participant SSM as AWS SSM
    participant N as EC2 del nodo
    CI->>WF: uses: ...deploy.yml@main (service, node, sha)
    WF->>STS: token OIDC firmado por GitHub
    STS-->>WF: credenciales temporales del rol discordia-cd (1 h)
    WF->>SSM: describe-instances (tag Name=discordia-node) y send-command
    SSM->>N: git pull + deploy-service.sh imagen sha
    N->>N: pull de la imagen, cambio del tag, up --no-deps y espera a healthy
    WF->>SSM: get-command-invocation (cada 5 s, hasta 15 min)
    SSM-->>WF: Success, o Failed si hubo rollback
```

**Workflow reutilizable** (`.github/workflows/deploy.yml` del orquestador, `on: workflow_call`):

1. Valida los inputs (`service`, `node`, `sha`). Entran al script por variables de entorno y no con `${{ }}`
   dentro de `run`, para que no se puedan inyectar comandos.
2. Pide credenciales con `aws-actions/configure-aws-credentials` y el rol `discordia-cd`. El ARN está fijo
   en el workflow: no es un secreto, y una variable de organización necesita permisos de admin de la org.
3. Busca la instancia por su tag `Name=discordia-<nodo>`, sin IDs fijos en el código. Si no hay exactamente
   una corriendo, falla.
4. Manda por SSM el documento `discordia-deploy-service` (definido en `infra/terraform/iam-cd.tf`), que hace
   `git fetch` y corre `deploy-service.sh <imagen> <sha>` tal como está en `origin/main`, desde un archivo
   temporal. No hace `git pull` antes del lock, porque chocaría con un deploy de configuración en curso: el
   `pull` lo hace el script, ya con el lock tomado.
5. Espera el resultado y muestra la salida del nodo en el log del job. No usa `aws ssm wait`, que se corta a
   los 100 s. Si el comando no termina en `Success`, el job falla.

Dos deploys del mismo repo no se pisan (`concurrency` por repo). Entre repos distintos, el lock lo pone el
script en el nodo.

**Script del nodo** (`deploy/deploy-service.sh`, corre como root):

1. Valida que la imagen sea una de las siete, que corresponda a este nodo (`/etc/discordia/node-name`) y que
   el SHA tenga 40 caracteres hexadecimales.
2. Toma el lock del nodo (`flock`): los servicios de un mismo nodo comparten `nodes.env`.
3. Baja la imagen nueva **antes** de tocar `nodes.env`. Si no existe en GHCR, no cambia nada.
4. Guarda el tag anterior, escribe `<SERVICIO>_TAG=<sha>` en `nodes.env` y corre
   `up -d --no-build --no-deps` solo con los contenedores de ese repo.
5. Espera hasta 120 s (`HEALTH_TIMEOUT`) a que todos queden `healthy`. Si alguno no llega, muestra sus logs,
   vuelve al tag anterior, lo levanta de nuevo y sale con error.
6. Si quedó `healthy`, borra las imágenes que no usa ningún contenedor (`docker image prune -af`): si no, cada
   deploy deja la anterior en el disco de 20 GB. Para volver a una versión vieja a mano, sigue en GHCR.
7. Registra el resultado en `/var/log/discordia-deploy.log`: `ok`, `rolled-back`, `rollback-failed` o
   `pull-failed`.

Los healthchecks de los servicios en el compose usan `/readyz`: un servicio que arranca pero no llega a su base o a RabbitMQ
no queda `healthy`, y el deploy vuelve atrás.

**Migraciones.** Auth-User corre `alembic upgrade head`; Notification aplica las suyas al arrancar, antes de
escuchar ([ADR-003](../Notification-Audit-Metrics-Service/docs/ADR-003-incidentes-y-migraciones.md)). Si una
falla, el contenedor no queda `healthy` y el deploy vuelve al tag anterior. El rollback no deshace el esquema:
las migraciones tienen que ser aditivas para que la imagen anterior siga arrancando.

### Deploy de la configuración

`.github/workflows/deploy-config.yml` corre en push a `main` del orquestador cuando cambia `deploy/**`
(salvo `README.md` y los `*.example`), `livekit/**`, `rabbitmq/**` o el puntero del submódulo
`observability`. También se puede correr a mano (`workflow_dispatch`), por ejemplo después de arreglar un
nodo.

- Usa el mismo rol y el mismo mecanismo de SSM que el deploy de servicios.
- Recorre los nodos en orden **infra → realtime → edge**. Si uno falla, los siguientes no se tocan.
- En cada nodo corre `deploy/deploy-config.sh <sha>`, tomado del commit que se despliega (`git show`): el
  que está en el nodo puede ser viejo.

El script (`deploy/deploy-config.sh`):

1. Verifica que `/opt/discordia` esté en `main`, sin cambios locales, y que el commit esté en `main`.
2. Lleva el repo a ese commit (solo fast-forward) y actualiza el submódulo `observability`.
3. Corre `up -d --no-build` de todo el nodo: Compose recrea los contenedores cuya definición cambió.
4. Recrea a mano los que montan un archivo que cambió, porque Compose no se entera de eso: `livekit`,
   `rabbitmq`, `prometheus` o `grafana`, y solo si son de ese nodo.
5. Espera hasta 180 s a que todo el nodo quede `healthy` (o `running`, si no tiene healthcheck). Si no,
   vuelve al commit anterior. Los servicios con el label `discordia.deploy.optional=true` (Prometheus,
   Grafana, Node Exporter, cAdvisor) se esperan igual, pero si no quedan sanos solo se avisa en el log: una
   falla de observabilidad no revierte el nodo (ni los cambios de RabbitMQ que vinieran en el mismo commit).
6. Guarda el último commit aplicado en `/etc/discordia/config-sha`. No alcanza con el `HEAD` del repo: el
   deploy de un servicio también hace `git pull`, y puede traer un `livekit.yaml` nuevo sin recrear
   `livekit`.

Comparte el lock y el log con `deploy-service.sh` (en el log aparece como `image=config`).

Como el deploy ya no frena un Prometheus roto, la configuración se valida antes:
`.github/workflows/validate-config.yml` (PR y push a `develop`) corre `docker compose config`,
`shellcheck` sobre los scripts de deploy y `promtool check config` sobre la plantilla. Las reglas de alerta las valida el CI de `observability`
(`promtool check rules` y `test rules`).

### Seguridad del deploy

- **Sin claves guardadas en GitHub.** GitHub Actions entra a AWS por **OIDC**: cada run recibe un token
  firmado por GitHub y lo cambia por credenciales temporales de una hora.
- **Sin SSH ni puerto 22.** El comando llega a la EC2 por **SSM**.
- **El rol `discordia-cd` solo lo puede asumir `main`** de los repos de `local.cd_repos`: los siete servicios
  y el orquestador. Es una lista explícita, así que la WebApp y `observability` no pueden desplegar.
  GitHub firma el `sub` en formato inmutable (`repo:discordia-g12@<id org>/<repo>@<id repo>:ref:refs/heads/main`):
  renombrar un repo no le da acceso a otro.
- **Permisos mínimos:**
  - `ssm:SendCommand`, solo sobre las tres instancias y los documentos `discordia-deploy-service` y
    `discordia-deploy-config`. Cada uno corre un único script y solo acepta parámetros que cumplen su
    `allowedPattern` (imagen `^[a-z-]+$`, SHA de 40 caracteres hex), así que un workflow que asume el rol
    no puede correr otro comando en los nodos ni leer `nodes.env`. Como mucho puede desplegar una imagen
    de GHCR o volver a aplicar la configuración de `main`;
  - `ssm:GetCommandInvocation`, `ssm:ListCommandInvocations` y `ec2:DescribeInstances` (no admiten
    permisos por recurso).
- Las EC2 bajan las imágenes de GHCR con un `docker login` de solo lectura (`read:packages`) y hacen
  `git pull` con un credential store de root.
- El CD llama a los scripts por SSM con los documentos `discordia-deploy-service` y `discordia-deploy-config`
  (`infra/terraform/iam-cd.tf`): el rol `discordia-cd` no puede mandar ningún otro comando a los nodos. Si
  cambia el comando que corre un documento, va por `terraform apply`, no por el CD.
- El CD no aplica Terraform (ver [limitaciones](#limitaciones-conocidas)).

### Archivos

Archivos del despliegue (los perfiles de `COMPOSE_PROFILES` están al principio):

| Archivo | Para qué |
|---|---|
| `deploy/docker-compose.yml` | Servicios, redes por nodo, límites, healthchecks |
| `deploy/deploy-service.sh` | Deploy de un servicio en su nodo (lo llama el CD) |
| `deploy/deploy-config.sh` | Deploy de la configuración en un nodo (lo llama el CD) |
| `deploy/.env.example` | Variables: local y la lista completa de producción por nodo |
| `deploy/gateway.env.example` | Solo edge: TLS e IPs de confianza de Cloudflare |
| `deploy/observability/prometheus.yml.tmpl` | Destinos de Prometheus y carga de las reglas de alerta |
| `.github/workflows/deploy.yml` | Workflow reutilizable del deploy de servicios |
| `.github/workflows/deploy-config.yml` | Deploy de la configuración |
| `.github/workflows/validate-config.yml` | Valida el compose, los scripts de deploy y la plantilla de Prometheus antes de `main` |
| `init-dbs.sql` (raíz) | Solo local: crea las cuatro bases en `local-postgres` |
| `infra/terraform/` | Infraestructura (ver abajo) |

### Configuración de cada EC2

- Código: `/opt/discordia`, un clon del orquestador en `main` con el submódulo `observability`.
- Nombre del nodo: `/etc/discordia/node-name` (`edge`, `realtime` o `infra`; lo escribe cloud-init).
- Variables y secretos: `/etc/discordia/nodes.env` (permisos 600). Contiene:
  - `COMPOSE_PROFILES`, `REGISTRY` y un `<SERVICIO>_TAG` por servicio (lo actualiza el CD);
  - `EDGE_HOST`, `REALTIME_HOST` e `INFRA_HOST`;
  - el RDS (`DB_HOST`, `DB_USER`, `DB_PASSWORD`; en realtime también `NOTIFICATION_DB_SSLMODE=no-verify`);
  - los secretos del nodo. En realtime, `INTERNAL_API_TOKEN`: lo comparten Chat, Voice y Notification para
    `/internal/inbox/events`; vacío, Chat no lo exige (transición, ver [Inbox interno](#configuración-por-funcionalidad)). También en realtime,
    `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (push web; sin ellas queda apagado) y, opcional,
    `EXPO_ACCESS_TOKEN` (ADR-008 de Notification).

  Generar los secretos con `openssl rand -hex 32` (no `-base64`: sus `/ + =` rompen las URLs).
- Estado del CD: `/etc/discordia/config-sha` (última configuración aplicada), `/var/log/discordia-deploy.log`
  (historial de deploys) y `/var/lock/discordia-deploy.lock`.
- Atajo para Compose: `/usr/local/bin/dcn` (no `dc`, que es una calculadora del sistema):

```bash
#!/bin/sh
exec docker compose -f /opt/discordia/deploy/docker-compose.yml --env-file /etc/discordia/nodes.env "$@"
```


### Preparar un nodo nuevo (una sola vez)

1. Entrar por SSM (`terraform output ssm_connect`) y clonar el orquestador en `main`, con submódulos, en
   `/opt/discordia`. Root tiene que poder hacer `git pull` sin que le pidan credenciales.
2. Crear `/etc/discordia/nodes.env` (contenido en [Configuración de cada EC2](#configuración-de-cada-ec2);
   lista completa en `.env.example`). **Todos los secretos tienen que estar
   definidos**: los defaults del compose son solo para desarrollo. `RABBITMQ_*` y `LIVEKIT_*` no tienen
   default: si faltan, RabbitMQ, LiveKit y sus clientes no arrancan. El CD necesita que cada `<SERVICIO>_TAG`
   exista, porque guarda el anterior para el rollback.
3. Verificar `/etc/discordia/node-name`: el script de deploy rechaza una imagen de otro nodo.
4. Los paquetes de GHCR son privados: `docker login ghcr.io` como root, con un token de GitHub de solo
   lectura (`read:packages`).
5. Solo edge: `deploy/gateway.env` (de `gateway.env.example`) y el Origin Certificate de Cloudflare en
   `deploy/tls/` (`origin.pem`, `origin.key`). Kong corre como el usuario `kong` de la imagen, no como root,
   así que `origin.key` lo tiene que poder leer ese UID. Cambió con Kong 3.9: la imagen pasó a Ubuntu 24.04,
   que ya trae un usuario `ubuntu` con UID 1000. Con permiso para los dos, también anda un rollback a una
   imagen anterior (ver el UID con `docker run --rm --entrypoint id ghcr.io/discordia-g12/gateway:<sha>`):
   ```bash
   sudo setfacl -m u:1000:r,u:1001:r /opt/discordia/deploy/tls/origin.key
   ```
   Sin esto, Kong no arranca (`cannot load certificate key ... Permission denied`) y el deploy vuelve al tag
   anterior.
6. Levantar en orden (infra → realtime → edge). En el servidor no se construye nada: se bajan las imágenes
   que publicó el CI de cada repo en GHCR:
   ```bash
   dcn pull && dcn up -d --no-build && dcn ps
   ```

### Operación

| Necesito... | Cómo |
|---|---|
| Desplegar un servicio | Merge a `main` de su repo |
| Desplegar la configuración | Merge a `main` del orquestador. Para volver a aplicarla: *Actions → Deploy config → Run workflow* |
| Ver qué pasó en un deploy | El log del job `deploy` (trae la salida del nodo) o `/var/log/discordia-deploy.log` en el nodo |
| Volver a una versión anterior | `git revert` en `main` del repo: el CD despliega el revert y `main` sigue reflejando lo que corre |
| Desplegar a mano (emergencia) | Ver [A mano](#a-mano-emergencias). El próximo push a `main` lo pisa |
| Saber qué versión corre | `grep _TAG /etc/discordia/nodes.env` en el nodo, o `dcn ps` |

Entrar a un nodo: `aws ssm start-session --target <id>` (`terraform output ssm_connect`). En un nodo cuyo
`origin/main` está viejo, primero `git fetch` y después `git checkout -B main origin/main`: un
`git checkout main` directo puede dejar un commit viejo del monolito.

RabbitMQ y Grafana toman usuario y contraseña solo la primera vez que arrancan (con el volumen vacío). Si
después se cambia el valor en `nodes.env`, hay que cambiarlo también adentro (`rabbitmqctl change_password`,
etc.).

### A mano (emergencias)

Desde una sesión de SSM en el nodo:

```bash
sudo /opt/discordia/deploy/deploy-service.sh auth-service <sha de 40 caracteres>   # un servicio
sudo /opt/discordia/deploy/deploy-config.sh <sha de main>                           # la configuración
tail /var/log/discordia-deploy.log                                                  # qué se desplegó
```

### Limitaciones conocidas

- **`main` no está protegida.** La organización está en el plan Free y los repos son privados: GitHub no
  permite protección de ramas ni rulesets. Mientras tanto, `deploy` depende de `test` y `docker` (`needs`):
  un cambio con tests rotos no llega a producción, aunque el merge no quede bloqueado.
- **El rollback es por healthcheck.** Detecta un servicio que no arranca o no está listo, no un error de
  lógica: para eso está el `git revert`.
- **Un rollback de configuración no cambia `main`.** El nodo vuelve al commit anterior, pero el próximo
  `git pull` (por ejemplo, el deploy de un servicio) vuelve a traer el commit roto. Hay que corregirlo en
  `main`.
- **Sin despliegue sin corte.** Hay una sola instancia de cada servicio: mientras se recrea el contenedor (unos
  segundos), ese servicio no responde. Los clientes reconectan el WebSocket solos.
- **El estado de Terraform es local** (deuda I1 en [`DEUDA-TECNICA.md`](../docs/DEUDA-TECNICA.md)): el rol `discordia-cd` lo aplica
  quien tiene el `terraform.tfstate`.
- **El puerto 8001 necesita `terraform apply` antes del deploy.** El CD no aplica Terraform: si el compose con
  `AUTH_SERVICE_URL` llega a realtime sin la regla en el Security Group, los DMs fallan cerrados (503). Los
  canales no se enteran.
- **Llamadas privadas: Chat antes que Voice.** Voice nuevo con Chat viejo (sin
  `/internal/conversations/{id}/call-access`) no puede iniciar llamadas: Chat responde 404 sin `code` a la ruta
  que no conoce y Voice lo toma como Chat no disponible (`503 CHAT_UNAVAILABLE`). No se crea nada y el resto de
  la voz no se entera. `CHAT_SERVICE_URL` no necesita Terraform: Voice y Chat están en el mismo nodo.

### Terraform

```
infra/terraform/
├── network.tf       VPC, Internet Gateway, subnet pública, subnets de datos, DB subnet group
├── security.tf      Security Group por nodo + RDS, y todas las reglas de entrada
├── main.tf          los 3 nodos, lectura del RDS (data source), budget, registro DNS api
├── iam-cd.tf        proveedor OIDC de GitHub y rol discordia-cd para el deploy por SSM
├── pages.tf         proyectos de Cloudflare Pages (web y backoffice) + dominios app y backoffice + CNAME
├── storage.tf       bucket S3 de imágenes, policy de lectura pública por prefijo, usuario IAM por servicio
├── providers.tf     AWS (un perfil) + Cloudflare
├── variables.tf · locals.tf · outputs.tf · versions.tf
└── modules/
    └── node/        EC2, Elastic IP, rol SSM, cloud-init
```

- **El RDS no lo crea ni lo borra Terraform**: lo lee con un `data "aws_db_instance"` (para el endpoint) y
  crea el subnet group y el Security Group adonde se lo mueve. Moverlo es un comando aparte
  (`terraform output -raw rds_move_command`), así ningún `terraform destroy` puede borrar la base.
- **Estado local** (`terraform.tfstate`, no se commitea): tiene que aplicarlo una sola persona y guardar
  una copia. Alternativa: HCP Terraform (bloque `cloud` comentado en `versions.tf`).
- **DNS**: Terraform administra `api`, `app` y `backoffice` de `discordia.lol` (`manage_dns = true`, el
  default). Los registros de `api` y `app` y el dominio de Pages de la app se crearon antes de que estuvieran
  en este state y se importaron (`terraform import`). **No poner `manage_dns = false`**: el próximo `apply`
  los borraría de Cloudflare.
- Un **budget de $1 sobre el gasto neto** (avisa si algo se cobra fuera de los créditos).
- `terraform output`: IPs de cada nodo, comandos de SSM, `rds_endpoint`, `rds_move_command`,
  `cloudflare_trusted_ips`, `media_bucket` (`S3_BUCKET` y `S3_PUBLIC_BASE_URL`),
  `media_access_key_commands` (crear o rotar las claves de cada servicio) y `cd_role_arn`.
- Para sumar un repo que despliega: agregarlo con su ID a `cd_repos` (`locals.tf`) y aplicar
  (`gh api repos/discordia-g12/<repo> -q .id`).

## Decisiones de despliegue

| Decisión | En lugar de | Por qué |
|---|---|---|
| Una VPC con un Security Group por nodo | Una VPC por nodo + peering | Los tres nodos están en la misma cuenta, así que las VPCs separadas solo sumaban peerings y rutas. El aislamiento entre nodos lo dan los Security Groups igual |
| RDS movido a la VPC de los nodos | Dejarlo en su VPC + peering | Sin peering ni rutas; la base queda en subnets sin salida a internet y solo la ven los tres nodos |
| Compose por nodo + imágenes en GHCR | systemd por contenedor, ECS | Mismo archivo en local y producción; despliegue por servicio con `--no-deps` |
| Acceso administrativo por SSM, sin puertos de administración ([ADR 0010](../docs/adr/0010-acceso-administrativo-por-ssm.md)) | SSH | Sin puerto 22; el CD y la operación entran por el mismo canal |
