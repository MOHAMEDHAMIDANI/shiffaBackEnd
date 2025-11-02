import {Repository } from 'typeorm';
import { MessageEntity } from './entity/message.entity';


export class ChatSystemRepository  {
    constructor(
        private readonly chatSystemRepository: Repository<MessageEntity>,
    ) { }
}
