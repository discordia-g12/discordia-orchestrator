# ADR 0002: Stack backend políglota (Python y Node.js)

- **Estado:** Aceptado
- **Fecha:** 06/09/2026

## Contexto
La consigna exige al menos dos lenguajes en el backend. Hay dos perfiles de carga: servicios transaccionales con lógica de negocio (Auth, Server-Roles, Payments) y servicios de I/O concurrente en tiempo real (Chat, Voice, Notification).

## Decisión
- **Python (FastAPI, Pydantic, SQLAlchemy async)** en Auth, Server-Roles y Payments: tipado con Pydantic, OpenAPI automático y buen soporte para modelos relacionales.
- **Node.js / TypeScript (Fastify)** en Chat, Voice y Notification: event loop no bloqueante para muchas conexiones WebSocket y SDK de LiveKit nativo. Chat usa `ws` sobre `@fastify/websocket`.

## Alternativas descartadas
- **Go:** buen rendimiento, pero más verboso para lógica de negocio y con curva de aprendizaje para el equipo.
- **Java / Kotlin (Spring Boot):** más memoria por contenedor y arranque más lento para desarrollo local y entornos gratuitos.

## Consecuencias
- Cumple los dos lenguajes y ajusta la herramienta al patrón de carga.
- OpenAPI sale de FastAPI y de Fastify.
- El equipo mantiene tooling de dos ecosistemas (Python y TypeScript).
