import { IsNotEmpty, IsUUID } from 'class-validator';

/**
 * DTO for linking a clinic patient record to an existing user account
 * This allows clinic staff to assign their clinic's patient record
 * to an existing user account (of role USER or PATIENT)
 */
export class LinkPatientToUserDto {
    @IsUUID()
    @IsNotEmpty()
    patientId: string;

    @IsUUID()
    @IsNotEmpty()
    userId: string;
}
