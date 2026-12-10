# Nahualdini

Caja de un puesto, del Equipo dunfunk. Eliges un ajolote y se queda contigo: Korilotl (agua), Elxidotl (fuego) o Cacaolotl (plantas). Cada cobro con CoDi lo recibe él.

El dinero no pasa por la app. Llega a la cuenta del puesto. Pey arma el mensaje de cobro. Nahualdini enseña el QR, el aviso, la vaquita, el ticket y el combate.

No hay usuario ni contraseña. No hay llaves de Pey ni secretos en este repositorio.

## Qué hace

- **Cobrar.** Monto, concepto y quién paga. Sale un QR de CoDi. Cuando el banco liquida el mismo monto, se cierra el QR, queda el comprobante y la mascota combate.
- **Enviar.** Aviso al celular de quien debe, más un QR por si prefiere escanear. De la cuenta de quien cobra no sale dinero. La tarjeta queda pendiente hasta que cae el pago.
- **Vaquita.** Un gasto entre varios. Cada quien tiene su parte, su QR y su aviso por WhatsApp. Se ve quién ya pagó.
- **Batalla.** Tres movimientos, como piedra, papel o tijera. El rival saca el suyo. Si ganas, de 1 a 3 monedas y un consejo para cuidar el ingreso. El juego no mueve el dinero. La barra dice cuánto falta, en pesos, para el siguiente nivel.
- **Comprobantes.** Referencia, impresión y ticket por WhatsApp. Borrar los pagos de la pantalla pide confirmación. Lo ya cobrado sigue en Pey.
- **Dudas.** Respuestas por tema y el correo del equipo.
- **Tutorial.** La primera vez recorre cobrar, el QR, el combate, el ticket, enviar, la vaquita y la batalla. Ese cobro es de prueba y se borra al terminar.

## Cómo probarlo

1. Entra y elige un ajolote.
2. Toca **Demo**. Nadie paga y no se llama a Pey. Las casillas traen un ejemplo.
3. Sigue el tutorial o sáltalo. En Cobrar toca **Cobrar**. El QR dice que es prueba. Al simular el pago salen el ticket y el combate.
4. **Enviar.** Completa el aviso y mira el QR de esa tarjeta.
5. **Vaquita.** Toca **Armar la vaquita**, cubre tu parte y revisa quién ya pagó.
6. En los comprobantes elige un cobro. Puedes imprimir el ticket o mandarlo por WhatsApp.
7. **Batalla.** Elige el movimiento antes de cobrar. El combate ocurre cuando entra el pago.

Si tienes llave de Pey, pégala y toca **Entrar**. La caja la prueba con Pey. El botón pasa a **Sacar QR de CoDi** y, al terminar el tutorial, Cobrar, Enviar y Vaquita quedan vacíos. Si vuelves al inicio, hay que elegir otra vez al ajolote y pegar la llave de nuevo.

## Pey

La llave se guarda en una cookie cifrada. La página no la muestra después de entrar.

- `GET https://api.pey.mx/transaction/api-key` comprueba la llave.
- `POST https://api.pey.mx/codi/qr` arma el QR. El código es negro sobre blanco, con margen, para que el banco lo lea.
- `POST https://api.pey.mx/codi/pn` manda el aviso al celular.
- `GET https://api.pey.mx/transaction/codi/qr/{id}` y `GET https://api.pey.mx/transaction/{id}` preguntan si ya liquidó.

Un pago solo cuenta si el monto que reporta Pey es el mismo que se cobró. Un aviso repetido no suma dos veces. El modo Demo no habla con Pey.

## Avisos

En el pie están el aviso de privacidad y el de autoría. Nahualdini no pide CLABE, tarjeta ni NIP. No es un banco. Contacto: psicologoruben9@gmail.com.

Autor: Rubén Muñoz Ramírez / Equipo dunfunk. Korilotl, Elxidotl y Cacaolotl son personajes originales. CoDi es de Banco de México y Pey es de su titular. Solo se usan para cobrar.

## Imágenes

- `public/og.jpg` es el preview del enlace (1200×630).
- `public/x-banner.jpg` es el banner de X (1500×500).
