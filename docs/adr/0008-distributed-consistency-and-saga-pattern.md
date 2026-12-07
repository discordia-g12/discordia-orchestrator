# ADR 0008: Consistencia en pagos: saga local, idempotencia y eventos

- **Estado:** Aceptado. Actualizado: lo implementado en Payments difiere del plan original. Con Mercado Pago el
  cobro se confirma después del pedido ([ADR 0018](0018-pagos-con-mercado-pago.md))
- **Fecha:** 06/09/2026

## Contexto
La compra de puntos y el boost de un servidor involucran a Payments, a Server-Roles y a una pasarela de pago externa. Ante una falla parcial o un reintento no puede haber estados incoherentes: cobrar sin acreditar, o gastar el mismo saldo dos veces.

## Decisión
1. **Saga de compra de puntos dentro de Payments.** La compra se registra como `pending`, se cobra, se acreditan los puntos y se marca `completed` en una sola transacción. Si acreditar falla, se devuelve el cobro y queda `refunded`. Una conciliación periódica resuelve las compras que quedaron `pending` ([ADR-009 de Payments](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-009-saga-de-compra-de-puntos.md)).
2. **Idempotencia.** Comprar y boostear exigen el header `Idempotency-Key`; un reintento con la misma clave devuelve el resultado anterior ([ADR-003 de Payments](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-003-idempotency-key.md)).
3. **El boost no es una saga entre servicios.** Payments decide el nivel del servidor y publica `server.boost_level_changed`; Server-Roles lo consume y cada servicio aplica sus beneficios ([ADR-008 de Payments](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-008-beneficios-aplicados-por-cada-servicio.md)). La pertenencia al servidor se consulta por HTTP a Server-Roles, con timeout, y si no responde se rechaza (503).
4. **Pasarela simulada.** No hay integración con Stripe ni MercadoPago ([ADR-004 de Payments](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-004-pasarela-de-pago-simulada.md)).

## Alternativas descartadas
- **Commit en dos fases (2PC):** bloqueos prolongados y acoplamiento, sin soporte entre servicios heterogéneos ni pasarelas externas.
- **Saga coreografiada:** sin coordinador, el estado del flujo financiero es difícil de seguir y depurar.
- **Una saga orquestada para el boost entre Payments y Server-Roles** (el plan original de este ADR): se descartó al implementar, porque el boost se resuelve con una transacción local más un evento.

## Consecuencias
- Un cobro no se pierde ante una falla de escritura, y reintentar es seguro.
- Una compra puede quedar `pending` unos minutos y el cliente tiene que mostrar los estados `pending`, `completed`, `failed` y `refunded`.
- Si Server-Roles está caído no se puede boostear; comprar puntos no depende de nadie.
