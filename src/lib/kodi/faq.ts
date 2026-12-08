const ANSWERS: { test: RegExp; text: string }[] = [
  { test: /comisi/i, text: "CoDi no cobra comisión por el pago. El dinero va de una cuenta a otra. Pey tampoco te cobra por armar el QR." },
  { test: /tarda|tiempo|cuándo|cuando llega/i, text: "Cuando el banco lo suelta, cae al momento. Si el QR ya venció, hay que armar otro." },
  { test: /clabe/i, text: "La CLABE tiene 18 números. Es de tu cuenta. Con CoDi no se la dictas a nadie: el QR ya trae el cobro." },
  { test: /muere|apago|no pago/i, text: "No se apaga ni se muere si no hay pago. Solo crece cuando entra o sale dinero de verdad, o en la prueba cuando tú lo marcas." },
  { test: /vaquita/i, text: "Armas la meta y la parte de cada quien. Mandas el cobro por WhatsApp. Aquí se marca cuando ese dinero ya cayó." },
  { test: /qr|no se lee|no lee|escane/i, text: "Acerca el celular, sube el brillo y checa que el monto sea el que acordaron. Si no se lee, arma el QR otra vez." },
];

export function answerLocal(question: string): string | null {
  const hit = ANSWERS.find((item) => item.test.test(question));
  return hit?.text ?? null;
}
