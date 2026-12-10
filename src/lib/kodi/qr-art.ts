import QRCode from "qrcode";

export async function paintQr(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: "M",
    margin: 4,
    width: 520,
    color: { dark: "#000000", light: "#ffffff" },
  });
}
