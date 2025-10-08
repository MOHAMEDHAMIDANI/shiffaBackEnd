import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('auth')
export class AuthEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
