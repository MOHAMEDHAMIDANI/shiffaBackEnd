import { PartialType } from '@nestjs/swagger';
import { CreateMessageReadReceiptDto } from './create-message_read_receipt.dto';

export class UpdateMessageReadReceiptDto extends PartialType(
  CreateMessageReadReceiptDto,
) {}
