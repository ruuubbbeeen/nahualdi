# Nahualdini

Caja para cobrar en el puesto, del Equipo dunfunk. Al entrar eliges un ajolote y ese se queda contigo: Korilotl, del agua; Elxidotl, del fuego; o Cacaolotl, de las plantas. Cada cobro con CoDi lo recibe él.

El dinero no pasa por Nahualdini. Llega directo a la cuenta del puesto. Pey arma el mensaje de cobro. La app enseña el QR, el aviso, la vaquita, el ticket y el combate.

No hay usuario ni contraseña. En este repositorio no hay llaves de Pey ni secretos.

## Qué hace

- **Cobrar.** Escribes el monto, el concepto y quién paga. Sale el QR de CoDi. Cuando el banco liquida exactamente ese monto, el QR se cierra, queda el comprobante y tu mascota sale a combatir.
- **Enviar.** Le avisas al celular de quien te debe y le dejas un QR por si prefiere escanear. De tu cuenta no sale nada. La tarjeta se queda en pendiente hasta que el pago cae.
- **Vaquita.** Para un gasto entre varios. Cada quien tiene su parte, su QR y su aviso por WhatsApp. En la misma pantalla ves quién ya pagó.
- **Batalla.** Tres movimientos, como piedra, papel o tijera. El rival elige el suyo. Si ganas, suelta de 1 a 3 monedas para comprar skins futuras de tu mascota, y un consejo para cuidar lo que cobraste. No hay sorteo ni premio en dinero. La barra te dice cuántos pesos faltan para el siguiente nivel.
- **Comprobantes.** Ahí está la referencia. Puedes imprimir el ticket o mandarlo por WhatsApp. Si borras los pagos de esta pantalla, la app pide confirmación. Lo que ya se cobró sigue en Pey.
- **Dudas.** Respuestas por tema y el correo del equipo.
- **Tutorial.** La primera vez te enseña cobrar, el QR, el combate, el ticket, enviar, la vaquita y la batalla. Ese cobro es de prueba y se borra al terminar.

## Cómo probarlo

1. Entra y elige tu ajolote.
2. Toca **Demo**. Nadie paga y no se llama a Pey. Las casillas vienen con un ejemplo para que solo pruebes.
3. Sigue el tutorial o sáltalo. En Cobrar toca **Cobrar**. El QR dice que es una prueba. Al simular el pago aparecen el ticket y el combate.
4. En **Enviar**, completa el aviso y abre el QR de esa tarjeta.
5. En **Vaquita**, toca **Armar la vaquita**, cubre tu parte y revisa quién ya pagó.
6. En los comprobantes elige un cobro. Puedes imprimirlo o mandarlo por WhatsApp.
7. En **Batalla**, elige el movimiento antes de cobrar. El combate ocurre cuando entra el pago, no con un botón aparte.

Si ya tienes llave de Pey, pégala y toca **Entrar**. La caja la prueba con Pey. El botón cambia a **Sacar QR de CoDi**. Al terminar el tutorial, Cobrar, Enviar y Vaquita quedan vacíos. Si vuelves al inicio, hay que elegir de nuevo al ajolote y pegar la llave otra vez.

## Pey

La llave se guarda en una cookie cifrada. Después de entrar, la página ya no la muestra.

- `GET https://api.pey.mx/transaction/api-key` comprueba que la llave sirva.
- `POST https://api.pey.mx/codi/qr` arma el QR. El código es negro sobre blanco, con margen, para que la app del banco lo lea.
- `POST https://api.pey.mx/codi/pn` manda el aviso al celular.
- `GET https://api.pey.mx/transaction/codi/qr/{id}` y `GET https://api.pey.mx/transaction/{id}` preguntan si el pago ya se liquidó.

Nahualdini solo da el cobro por bueno si el monto que reporta Pey es el mismo que se cobró. Si el aviso llega dos veces, no se suma otra vez. El modo Demo no habla con Pey.

## Avisos

En el pie están el aviso de privacidad y el de autoría. Nahualdini no pide CLABE, tarjeta ni NIP. No es un banco. Contacto: psicologoruben9@gmail.com.

Autor: Rubén Muñoz Ramírez / Equipo dunfunk. Korilotl, Elxidotl y Cacaolotl son personajes originales. CoDi es de Banco de México y Pey es de su titular. Solo se usan para cobrar.

## Imágenes

- `public/og.jpg` es el preview del enlace (1200×630).
- `public/x-banner.jpg` es el banner de X (1500×500).
