# Discordia

Plataforma de comunicación en tiempo real (grupo 12, Ingeniería del Software II): servidores con canales de
texto y voz, mensajes directos, llamadas, roles y moderación, notificaciones, puntos y boosts, y un backoffice
para el staff.

Este repo es el **punto de entrada**: junta todos los repos como submódulos y tiene la documentación general,
el compose de los tres nodos, el despliegue continuo y la infraestructura.

## Indice

1. **Este README:** qué es cada repo y cómo levantar todo en local.
2. **[Arquitectura](docs/ARQUITECTURA.md):** diagramas C4 (contexto, contenedores y componentes), cómo se
   comunican los servicios, datos, resiliencia y observabilidad.
3. **[Decisiones generales](docs/adr/):** ADRs que afectan a más de un servicio.
4. **README de cada repo** (tabla de abajo): cómo levantarlo solo, su API y sus ADRs propios en `docs/`.
5. **[Despliegue](deploy/README.md):** nodos, red, CD y Terraform.
6. **[Bitácora](docs/BITACORA.md):** puntos por historia, qué se entregó en cada checkpoint y evolución del
   backlog.

## Repos

| Carpeta (submódulo) | Qué es | Stack | Nodo en producción |
|---|---|---|---|
| [`Gateway`](Gateway/README.md) | API Gateway: valida los tokens de Auth0, rate limiting, enrutamiento | Kong 3.9 (Lua) | edge |
| [`Auth-User-Service`](Auth-User-Service/README.md) | Usuarios y perfiles | Python, FastAPI, PostgreSQL | edge |
| [`Server-Roles-Core-Service`](Server-Roles-Core-Service/README.md) | Servidores, canales, roles, permisos, moderación | Python, FastAPI, PostgreSQL | edge |
| [`Chat-Engine-Service`](Chat-Engine-Service/README.md) | Mensajería en tiempo real (WebSocket) e historial | Node.js, Fastify, MongoDB, Redis | realtime |
| [`Voice-Signaling-Session-Service`](Voice-Signaling-Session-Service/README.md) | Canales de voz: tokens de LiveKit y presencia | Node.js, Fastify, Redis, LiveKit | realtime |
| [`Notification-Audit-Metrics-Service`](Notification-Audit-Metrics-Service/README.md) | Notificaciones, push, auditoría, estado de la plataforma y métricas | Node.js, Fastify, PostgreSQL | realtime |
| [`Payments-Monetization-Service`](Payments-Monetization-Service/README.md) | Puntos y boosts de servidor | Python, FastAPI, PostgreSQL | infra |
| [`Discordia-WebApp`](Discordia-WebApp/README.md) | Web, backoffice y app mobile (monorepo) | React + Vite, Expo / React Native | Cloudflare Pages |
| [`observability`](observability/README.md) | Dashboards y configuración de Prometheus y Grafana | Grafana, Prometheus | infra |

Los servicios se hablan por HTTP a través de Kong y por eventos en RabbitMQ (patrón Outbox). El detalle está
en [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

## Clonar

```bash
git clone --recurse-submodules https://github.com/discordia-g12/discordia-orchestrator.git
cd discordia-orchestrator

# Si ya estaba clonado sin submódulos
git submodule update --init --recursive
```

Cada submódulo queda en el commit que fija este repo. Para trabajar en uno, entrar a su carpeta y cambiar de
rama (`git -C Chat-Engine-Service switch develop`).

## Levantar todo en local

`deploy/docker-compose.yml` es el mismo compose que corre en producción, separado en tres nodos (*profiles*
`edge`, `realtime` e `infra`). Con el profile `local` además levanta PostgreSQL y MongoDB en contenedores, en
lugar del RDS y de Atlas.

**Requisitos:** Docker con memoria de sobra: los límites de los contenedores suman unos 4 GB, así que conviene
darle 6 GB a Docker Desktop. También estos puertos libres en el host: 3000, 3001, 5432, 5672,
7880 a 7882, 8000, 8001, 8002, 8003, 8082, 8443, 9090, 9100, 9180 y 3030. Si algún servicio está corriendo con el
compose de su propio repo, bajarlo antes.

```bash
cp deploy/.env.example deploy/.env      # COMPOSE_PROFILES=edge,realtime,infra,local
docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml ps   # esperar a que todos estén "healthy"
```

| Qué | Dónde |
|---|---|
| API (Kong) | `http://localhost:8000` y `https://localhost:8443` (certificado autofirmado) |
| Grafana | `http://localhost:3030` (usuario `admin`, contraseña `dev-grafana`) |
| Prometheus | `http://localhost:9090` |
| Panel de RabbitMQ | `http://localhost:15672` |
| PostgreSQL | `localhost:5432` (las cuatro bases: `auth_db`, `server_roles_db`, `notification_db`, `payments_db`) |

Probarlo:

```bash
curl localhost:8000/livez                      # Kong
curl -i localhost:8000/api/v1/users/me         # 401: hace falta un token de Auth0
```

Para usarlo como usuario, levantar la web desde `Discordia-WebApp` (`npm install && npm run dev`, en
`http://localhost:5173`): apunta a `localhost:8000` por defecto y el login es el de Auth0.

Bajar todo: `docker compose -f deploy/docker-compose.yml down` (con `-v` también borra los datos).

Más detalle (nodos, redes, cómo probar que la caída de un nodo no tumba a los otros) en
[`deploy/README.md`](deploy/README.md).

## Producción y despliegue

Tres EC2 (edge, realtime e infra) en una VPC, un RDS, un bucket S3, Cloudflare (DNS, proxy y Pages) y
Terraform. Cada merge a `main` de un servicio lo despliega solo en su nodo, con healthcheck y rollback. Todo
el detalle en [`deploy/README.md`](deploy/README.md).

## Estructura

```text
deploy/               compose de los tres nodos, scripts del CD (deploy-service.sh, deploy-config.sh)
.github/workflows/    deploy.yml (reutilizable, lo llama el CI de cada servicio) y deploy-config.yml
infra/terraform/      infraestructura de AWS y Cloudflare
livekit/              configuración del servidor de LiveKit
rabbitmq/             configuración de RabbitMQ
docs/                 arquitectura, ADRs generales, bitácora, deuda técnica y pruebas de carga
loadtest/             pruebas de carga con k6 (API y entrega de mensajes por WebSocket)
init-dbs.sql          crea las cuatro bases en el PostgreSQL local
```

## Documentación

| Documento | Contenido |
|---|---|
| [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) | Arquitectura del sistema (C4), comunicación, datos, resiliencia y observabilidad |
| [`docs/adr/`](docs/adr/) | ADRs generales, numerados `NNNN` |
| [`deploy/README.md`](deploy/README.md) | Nodos, red, compose por nodo, CD y Terraform |
| [`docs/BITACORA.md`](docs/BITACORA.md) | Puntos, checkpoints y evolución semanal del backlog |
| [`docs/DEUDA-TECNICA.md`](docs/DEUDA-TECNICA.md) | Lo que queda pendiente a propósito, con el motivo |
| [`docs/PRUEBAS-DE-CARGA.md`](docs/PRUEBAS-DE-CARGA.md) | Escenarios de k6, resultados y cuellos de botella |
| [`docs/GUIA-DOCUMENTACION.md`](docs/GUIA-DOCUMENTACION.md) | Cómo se documenta cada repo (plantillas de README y ADR) |
| [`docs/CONSIGNA.md`](docs/CONSIGNA.md) | Enunciado del trabajo práctico |
