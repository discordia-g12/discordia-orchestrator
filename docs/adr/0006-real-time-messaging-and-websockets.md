# ADR 0006: Mensajería en tiempo real con WebSockets y Redis Pub/Sub

- **Estado:** Aceptado
- **Fecha:** 06/09/2026

## Contexto
La mensajería en canales y DMs es el núcleo de Discordia. Tiene que entregarse en tiempo real, funcionar con varias réplicas de Chat, persistir el historial y recuperar los mensajes perdidos tras un corte de red, algo habitual en mobile.

## Decisión
1. **WebSocket** bidireccional sobre Node.js (`ws` con `@fastify/websocket`), a través de Kong.
2. **Redis Pub/Sub entre réplicas.** La réplica que recibe un mensaje valida permisos, lo guarda en MongoDB y lo publica en Redis. Todas las réplicas con clientes conectados a ese canal lo reciben y lo envían por sus sockets.
3. **Recuperación tras una desconexión.** Al reconectar, el cliente manda `last_message_id_seen` y el servidor devuelve los mensajes posteriores desde MongoDB.

Cómo se conecta el cliente (un socket por canal y uno por usuario, el inbox) está en [ADR-006 de la WebApp](https://github.com/discordia-g12/Discordia-WebApp/blob/develop/docs/ADR-006-cliente-de-tiempo-real.md) y en los ADR 0011 y 0013.

## Alternativas descartadas
- **Polling HTTP:** carga de pedidos, latencia y consumo de batería en mobile.
- **Server-Sent Events:** son unidireccionales, y los eventos de escritura (escribiendo, confirmaciones) necesitan canal de ida.

## Consecuencias
- La entrega es inmediata y se escala sumando réplicas de Chat.
- Los clientes se recuperan de cortes sin perder mensajes.
- Cada conexión abierta consume un socket y memoria del servidor: hace falta probarlo con carga (ver las pruebas de carga del orquestador).
