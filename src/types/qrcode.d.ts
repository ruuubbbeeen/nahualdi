declare module "qrcode" {
  const QRCode: {
    toDataURL(text: string, options?: Record<string, unknown>): Promise<string>;
    create(text: string, options?: Record<string, unknown>): { modules: { size: number; get(row: number, col: number): number } };
  };
  export default QRCode;
}

declare module "pngjs" {
  export class PNG {
    constructor(opts: { width: number; height: number });
    data: Uint8Array;
    width: number;
    height: number;
    static sync: { write(png: PNG): Buffer };
  }
}
