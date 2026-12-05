# ADR 0005: Kong como API Gateway

- **Estado:** Aceptado
- **Fecha:** 06/09/2026

## Contexto
Hay tres clientes (mobile, web y backoffice) que hablan con varios microservicios. Hace falta un único punto de entrada que centralice la autenticación, el enrutamiento, el CORS y el rate limiting.

## Decisión
**Kong Gateway** (open source, modo DB-less, configuración en `Gateway/kong.yml`) como API Gateway perimetral. Se evaluó NGINX como alternativa y se eligió Kong. El detalle de su configuración y de la identidad con Auth0 está en el [ADR-001 del Gateway](https://github.com/discordia-g12/Gateway/blob/develop/docs/ADR-001-kong-db-less-y-auth0.md).

- **Enrutamiento:** una URL base con un prefijo por servicio (`/api/v1/users`, `/api/v1/servers`, `/api/v1/chat`, `/api/v1/voice`, `/api/v1/payments`, `/api/v1/notifications`, entre otros), más `/ws/voice` y el WebSocket de chat.
- **Autenticación:** valida el JWT de Auth0 en el borde y reenvía la identidad en headers `X-User-Id`, `X-User-Email`, `X-User-Email-Verified` y `X-User-Role`. Los servicios internos no vuelven a validar la firma.
- **Rate limiting:** global por IP (300 por minuto por defecto), más estricto en lo que cobra o gasta puntos (30 por minuto) y en el recupero de contraseña (5 por minuto por IP).
- **Correlación:** agrega `X-Correlation-ID` a cada pedido.
- **WebSocket:** enruta las conexiones de chat y de voz.

## Alternativas descartadas
- **NGINX como reverse proxy:** el motivo del descarte no quedó escrito. > Pendiente: completar.
- **Cliente directo a cada microservicio:** expone endpoints internos y repite la autenticación en cada servicio.
- **Un Backend for Frontend por cliente:** tres gateways que mantener y lógica duplicada para un equipo de 6.

## Consecuencias
- Los servicios confían en los headers del Gateway, así que solo Kong tiene que poder alcanzarlos desde internet. Lo interno no se publica por Kong, salvo las rutas de readiness restringidas a IPs privadas ([ADR-003 del Gateway](https://github.com/discordia-g12/Gateway/blob/develop/docs/ADR-003-rutas-internas-y-metricas.md)).
- Kong es un único punto de falla: hoy corre como un contenedor en el nodo edge, sin réplicas.
