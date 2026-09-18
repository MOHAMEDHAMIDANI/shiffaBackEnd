import { Injectable } from '@nestjs/common';
import * as bwipjs from 'bwip-js';

@Injectable()
export class QrBarcodeService {
  /**
   * Generates a high-quality QR code PNG buffer using pure JS bwip-js.
   */
  async generateQrBuffer(text: string): Promise<Buffer> {
    return bwipjs.toBuffer({
      bcid: 'qrcode',
      text,
      scale: 3,
      includetext: false,
    });
  }

  /**
   * Generates a Code128 barcode PNG buffer using bwip-js.
   */
  async generateCode128Buffer(text: string): Promise<Buffer> {
    return bwipjs.toBuffer({
      bcid: 'code128',
      text,
      scale: 2,
      height: 10,
      includetext: true,
      textxalign: 'center',
    });
  }
}
