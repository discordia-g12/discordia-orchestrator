# ADR 0018: Pagos con Mercado Pago y confirmación asincrónica

- **Estado:** Aceptado
- **Fecha:** 06/12/2026

## Contexto
Puntos y Premium se cobraban con la pasarela simulada de Payments: el usuario escribía una tarjeta de prueba en
la web o en mobile y el cobro se resolvía dentro del pedido (ADR 0008). Queremos cobrar con Mercado Pago, con
dinero en cuenta o un medio de MP, sin formulario de tarjeta en Discordia y sin mover dinero real.

Con MP el comprador paga en la página de MP, fuera de Discordia, y MP avisa el resultado por webhook. Eso toca a
más de un repo: Payments cobra de otra forma, Kong tiene que dejar entrar un pedido sin token, los clientes ya no
reciben "pagado" en la respuesta y el nodo infra necesita credenciales nuevas.

## Decisión
1. **Usuarios de prueba de MP.** Un vendedor y un comprador de prueba. Payments usa el Access Token de producción
   del vendedor de prueba: no mueve dinero real. Puntos se paga con Checkout Pro (pago único) y Premium con una
   suscripción de MP, que MP cobra sola cada período. El detalle interno está en el
   [ADR-012 de Payments](https://github.com/discordia-g12/Payments-Monetization-Service/blob/develop/docs/ADR-012-mercadopago.md).
2. **El pedido no cobra.** `POST` de compra o suscripción deja el pago `pending` y responde `202` con
   `checkout_url`. El cliente lleva al usuario a MP: la web redirige y mobile abre el navegador
   (`Linking.openURL`, sin dependencia nueva).
3. **Tres vías de confirmación, un solo paso.** El pago se confirma por:
   - el **webhook** de MP;
   - la **consulta del cliente** (`GET /api/v1/payments/{id}` cada 2 s): si sigue pendiente, Payments le pregunta
     a MP antes de responder;
   - la **conciliación** de Payments, cada minuto. Un pago sin cobrar a la hora queda `failed` (el checkout
     vence a esa misma hora).

   Las tres le piden el estado a la API de MP, nunca confían en el cuerpo del webhook, y terminan en el paso 3 de
   la saga (efecto, `completed` y outbox en una transacción). Repetirlas no acredita dos veces. Los eventos
   (`points.purchased`, `premium.activated`, `premium.renewed`) no cambian: Server-Roles no se toca.
4. **Webhook público en Kong.** Ruta `payments-mp-webhook` (`POST /api/v1/payments/webhooks/mercadopago`) sin
   `auth0_validator`: MP no manda token. Saca los headers de identidad (`strip_identity_headers()`) y limita a
   120/min por IP, como `password-reset`. Gana sobre `payments-write-routes` por ser el prefijo más largo. La
   protección es de Payments: verifica la firma `x-signature` (HMAC-SHA256 con `MP_WEBHOOK_SECRET`) y vuelve a
   pedir el recurso a MP. Sin clave configurada rechaza todos los webhooks.
5. **Vuelta a la web.** MP vuelve a `WEB_APP_URL/?payment=<id>`: la web abre Ajustes en Factura, consulta el pago
   hasta que se cierra y limpia la URL. Ajustes no es una ruta, por eso la vuelta va a la raíz.
6. **Configuración.** Variables nuevas en `payments-service`, a mano en el `nodes.env` de infra como los demás
   secretos: `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `PUBLIC_API_URL`, `WEB_APP_URL`, `MP_ARS_PER_USD`. El
   compose usa `PAYMENT_GATEWAY=mercadopago` por defecto; la app sigue en `simulated` por defecto, así los tests
   y el CI no dependen de MP. Payments sale a `api.mercadopago.com` por el egress que ya está abierto.

## Alternativas descartadas
- **Checkout API o Bricks (tarjeta en Discordia, cobro en el pedido):** vuelve a poner el formulario de tarjeta y
  los datos de tarjeta pasan por nuestros clientes.
- **Confirmar solo por webhook:** sin túnel (en local) o con un webhook perdido el pago queda colgado; la consulta
  y la conciliación lo cierran igual.
- **Validar el webhook en Kong:** la firma depende de la clave de la app de MP y del recurso; Payments igual
  tiene que consultar a MP. Kong solo limita y limpia headers.
- **`expo-web-browser` con deep link de vuelta:** la `back_url` es una sola por preferencia y la usa la web; mobile
  consulta el pago desde que abre el navegador.
- **Pasar el catálogo a ARS:** cambia lo que muestran los clientes y los eventos; para pruebas alcanza con una
  cotización fija.

## Consecuencias
- Es la primera ruta pública que mueve plata. Si se filtra `MP_WEBHOOK_SECRET`, alguien puede mandar webhooks
  válidos, pero no acreditar nada que MP no haya cobrado: el estado sale de la API.
- Comprar depende de MP y de internet desde el nodo infra. Si MP no responde, el pedido da `503` y no se cobra.
- La web ya no pide tarjeta: con `PAYMENT_GATEWAY=simulated` solo se compra por la API.
- En local, para recibir webhooks hace falta un túnel a Kong (`cloudflared`). Sin él, los puntos se confirman
  igual al volver a la web.
- Un merge a `main` sin las variables en el `nodes.env` de infra deja la compra en `503` hasta cargarlas.
