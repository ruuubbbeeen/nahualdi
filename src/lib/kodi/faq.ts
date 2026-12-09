export const TOPICS: { q: string; a: string }[] = [
  { q: "¿Qué puedo hacer aquí?", a: "Puedes cobrar con código QR, enviar recordatorios de pago por WhatsApp u organizar una vaquita entre amigos. Cada vez que recibes un pago, tu ajolote sale a combatir para celebrarlo contigo." },
  { q: "¿Cómo cobro?", a: "Ingresa el monto, el concepto y el nombre de quien paga para generar el código QR. Muéstraselo a tu cliente; en cuanto pague desde su banco, el cobro quedará registrado y tu mascota iniciará un combate." },
  { q: "¿Cómo envío un aviso de cobro?", a: "Tu dinero nunca sale de tu cuenta. A la otra persona le llega una notificación y un código QR para que pague desde su banco cuando guste. El estado aparecerá como Pendiente y cambiará automáticamente a Ya pagó en cuanto se complete la transferencia." },
  { q: "¿Puedo cancelar un aviso enviado?", a: "Sí, siempre y cuando siga en estado Pendiente. Al cancelarlo se anula por completo; si aún necesitas cobrarlo, solo genera un aviso nuevo. Si el pago ya se realizó, el registro se conserva porque el dinero ya entró a tu cuenta." },
  { q: "¿Cómo funciona la vaquita?", a: "Define la meta total y cuánto aporta cada participante. Cubre tu parte escaneando el código QR y envía el enlace de pago por WhatsApp a los demás; desde ahí podrás ver quién ya pagó y cuánto falta para completar el monto." },
  { q: "¿Cuándo ocurre una batalla?", a: "De forma automática cada vez que recibes un pago. Tú eliges la estrategia antes de cobrar y tu mascota hace el resto; si gana el combate, te regala un consejo práctico para cuidar mejor tus ingresos." },
  { q: "¿Cómo funcionan los ataques?", a: "Cada mascota cuenta con tres movimientos que funcionan como piedra, papel o tijera: uno vence al otro y el rival elige el suyo al azar. Korilotl domina el agua, Elxidotl el fuego y Cacaolotl la naturaleza." },
  { q: "¿Para qué sirven las monedas?", a: "Cuando tu mascota gana un combate, obtienes de 1 a 3 monedas. Próximamente podrás canjearlas por boletos para participar en rifas: es nuestra forma de premiar que cobres con la app y hagas crecer a tu compañero." },
  { q: "¿Dónde consulto mis pagos?", a: "En las secciones Cobrar y Vaquita. Selecciona cualquier movimiento para revisar su referencia, imprimir el comprobante o enviarlo por WhatsApp." },
  { q: "¿Qué diferencia hay entre el modo Demo y usar mi llave?", a: "Al ingresar tu llave de Pey, generas cobros reales con CoDi. El modo Demo simula los pagos sin mover dinero real para que explores la app sin riesgo; toma en cuenta que, si vuelves al inicio, tendrás que configurar tu sesión de nuevo." },
  { q: "¿Puedo cambiar de mascota?", a: "El ajolote que elijas al iniciar te acompañará de forma permanente. Crece con cada venta y nunca pierde su progreso, incluso si pasas días sin recibir cobros." },
  { q: "¿Qué hago si el código QR no se escanea bien?", a: "Sube el brillo de tu pantalla, acerca un poco más el celular y verifica que el monto sea correcto. Si el problema continúa, genera un código QR nuevo. Recuerda que los pagos con CoDi no cobran comisiones." },
];

const COBROS = [
  "¿Qué puedo hacer aquí?",
  "¿Cómo cobro?",
  "¿Cómo envío un aviso de cobro?",
  "¿Puedo cancelar un aviso enviado?",
  "¿Cómo funciona la vaquita?",
  "¿Dónde consulto mis pagos?",
];
const MASCOTA = [
  "¿Cuándo ocurre una batalla?",
  "¿Cómo funcionan los ataques?",
  "¿Para qué sirven las monedas?",
  "¿Puedo cambiar de mascota?",
];
const CUENTA = [
  "¿Qué diferencia hay entre el modo Demo y usar mi llave?",
  "¿Qué hago si el código QR no se escanea bien?",
];

function pick(order: string[]) {
  return order.map((q) => {
    const item = TOPICS.find((row) => row.q === q);
    if (!item) throw new Error(q);
    return item;
  });
}

export const FAQ_GROUPS: { title: string; items: { q: string; a: string }[] }[] = [
  { title: "Cobros y Vaquita", items: pick(COBROS) },
  { title: "Ajolote y Batallas", items: pick(MASCOTA) },
  { title: "Cuenta y CoDi", items: pick(CUENTA) },
];
