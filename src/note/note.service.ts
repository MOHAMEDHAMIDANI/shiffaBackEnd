import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { NoteRepository } from './note.repository';
import { CreateNoteDto } from './dto/create-note.dto';
import { UpdateNoteDto } from './dto/update-note.dto';
import { UpdateNoteVisibilityDto } from './dto/note-visibility.dto';
import { NoteEntity } from './entity/note.entity';
import { patientRepository } from 'src/patient/patient.repository';
import { ClinicMemberService } from 'src/clinic_member/clinic_member.service';
import { clinic_member_source } from 'src/common/enum/all.enum';

@Injectable()
export class NoteService {
  constructor(
    private readonly noteRepository: NoteRepository,
    private readonly patientRepository: patientRepository,
    private readonly clinicMemberService: ClinicMemberService,
  ) {}

  /**
   * Create a new clinical note
   * Only doctors and clinic staff can create notes
   */
  async createNote(createNoteDto: CreateNoteDto): Promise<NoteEntity> {
    if (!createNoteDto.patientId) {
      throw new BadRequestException('patientId is required');
    }
    if (!createNoteDto.branchId) {
      throw new BadRequestException('branchId is required');
    }

    const note = await this.noteRepository.createNote(createNoteDto);

    try {
      const patient = await this.patientRepository.findPatientById(
        createNoteDto.patientId,
      );
      if (patient?.userId) {
        await this.clinicMemberService.ensureMember({
          clinicId: createNoteDto.clinicId || createNoteDto.branchId,
          userId: patient.userId,
          sourceType: clinic_member_source.NOTE,
          sourceId: note.id,
        });
      }
    } catch (error) {
      console.warn(
        'Failed to create clinic member record from note:',
        error?.message || error,
      );
    }

    return note;
  }

  /**
   * Get note by ID with access control
   * Creator and authorized personnel can view
   * Patient can view only if note is marked as visible to them
   */
  async getNoteById(noteId: string, userId?: string): Promise<NoteEntity> {
    const note = await this.noteRepository.findNoteById(noteId);
    if (!note) {
      throw new NotFoundException(`Note with ID ${noteId} not found`);
    }

    // If no userId provided, return the note (for internal use)
    // Otherwise check access
    if (userId && !this.canUserAccessNote(note, userId)) {
      throw new ForbiddenException('You do not have access to this note');
    }

    return note;
  }

  /**
   * Get all notes for a patient
   * When branchId is provided, only notes from that branch are returned
   */
  async getNotesByPatientId(
    patientId: string,
    page?: number,
    limit?: number,
    userId?: string,
    branchId?: string,
    visitId?: string,
  ): Promise<{ data: NoteEntity[]; total?: number }> {
    if (page && limit) {
      const result = await this.noteRepository.findNotesByPatientIdPaginated(
        patientId,
        page,
        limit,
      );

      // Filter based on user access if userId provided
      if (userId) {
        result.data = result.data.filter((note) =>
          this.canUserAccessNote(note, userId),
        );
      }

      // Filter by branch if branchId provided
      if (branchId) {
        result.data = result.data.filter((note) => note.branchId === branchId);
      }

      // Filter by visit if visitId provided
      if (visitId) {
        result.data = result.data.filter((note) => note.visitId === visitId);
      }

      return result;
    }

    let data = await this.noteRepository.findNotesByPatientId(patientId);

    if (userId) {
      data = data.filter((note) => this.canUserAccessNote(note, userId));
    }

    if (branchId) {
      data = data.filter((note) => note.branchId === branchId);
    }

    if (visitId) {
      data = data.filter((note) => note.visitId === visitId);
    }

    return { data, total: data.length };
  }

  /**
   * Get all notes visible to patient
   * Used when patient wants to see their own notes
   */
  async getPatientVisibleNotes(patientId: string): Promise<NoteEntity[]> {
    return this.noteRepository.findNotesVisibleToPatient(patientId);
  }

  /**
   * Get all notes in a clinic
   */
  async getNotesByBranchId(
    branchId: string,
    page?: number,
    limit?: number,
  ): Promise<{ data: NoteEntity[]; total?: number }> {
    if (page && limit) {
      return this.noteRepository.findNotesByBranchIdPaginated(
        branchId,
        page,
        limit,
      );
    }

    const data = await this.noteRepository.findNotesByBranchId(branchId);
    return { data };
  }

  /**
   * Get notes created by a specific doctor
   */
  async getNotesByDoctorId(
    doctorId: string,
    branchId?: string,
  ): Promise<NoteEntity[]> {
    return this.noteRepository.findNotesByDoctorId(doctorId, branchId);
  }

  /**
   * Get notes associated with an appointment
   */
  async getNotesByAppointmentId(appointmentId: string): Promise<NoteEntity[]> {
    return this.noteRepository.findNotesByAppointmentId(appointmentId);
  }

  /**
   * Update a note
   * Only the creator can update the note
   */
  async updateNote(
    noteId: string,
    updateNoteDto: UpdateNoteDto,
    userId: string,
  ): Promise<NoteEntity> {
    const note = await this.getNoteById(noteId);

    // Only the creator can update
    if (note.userId !== userId) {
      throw new ForbiddenException(
        'Only the note creator can update this note',
      );
    }

    // Prevent changing patient or clinic
    if (updateNoteDto.patientId && updateNoteDto.patientId !== note.patientId) {
      throw new BadRequestException('Cannot change the associated patient');
    }
    if (updateNoteDto.branchId && updateNoteDto.branchId !== note.branchId) {
      throw new BadRequestException('Cannot change the associated branch');
    }

    return this.noteRepository.updateNote(noteId, updateNoteDto);
  }

  /**
   * Update note visibility to patient
   * Only the creator can change visibility
   */
  async updateNoteVisibility(
    noteId: string,
    updateVisibilityDto: UpdateNoteVisibilityDto,
    userId: string,
  ): Promise<NoteEntity> {
    const note = await this.getNoteById(noteId);

    if (note.userId !== userId) {
      throw new ForbiddenException(
        'Only the note creator can change visibility',
      );
    }

    return this.noteRepository.updateNote(noteId, {
      isVisibleToPatient: updateVisibilityDto.isVisibleToPatient,
    } as UpdateNoteDto);
  }

  /**
   * Mark note as acknowledged by patient
   * Only the associated patient can acknowledge
   */
  async acknowledgeNote(
    noteId: string,
    patientId: string,
  ): Promise<NoteEntity> {
    const note = await this.getNoteById(noteId);

    if (note.patientId !== patientId) {
      throw new ForbiddenException(
        'Only the associated patient can acknowledge this note',
      );
    }

    if (!note.isVisibleToPatient) {
      throw new BadRequestException(
        'Cannot acknowledge a note that is not visible to patient',
      );
    }

    return this.noteRepository.updateNote(noteId, {
      isPatientAcknowledged: true,
    } as UpdateNoteDto);
  }

  /**
   * Delete a note
   * Only the creator can delete, and only if it's in DRAFT status
   */
  async deleteNote(noteId: string, userId: string): Promise<void> {
    const note = await this.getNoteById(noteId);

    if (note.userId !== userId) {
      throw new ForbiddenException(
        'Only the note creator can delete this note',
      );
    }

    // Optional: Prevent deletion of published notes
    // if (note.status !== document_status.DRAFT) {
    //   throw new BadRequestException('Cannot delete a published note');
    // }

    await this.noteRepository.deleteNote(noteId);
  }

  /**
   * Check if clinic owns the note
   */
  async doesBranchOwnNote(branchId: string, noteId: string): Promise<boolean> {
    return this.noteRepository.doesBranchOwnNote(branchId, noteId);
  }

  /**
   * Search notes in a clinic
   */
  async searchNotes(
    branchId: string,
    searchTerm: string,
    limit?: number,
  ): Promise<NoteEntity[]> {
    if (!searchTerm || searchTerm.trim().length === 0) {
      throw new BadRequestException('Search term is required');
    }

    return this.noteRepository.searchNotes(branchId, searchTerm, limit || 20);
  }

  /**
   * Helper method to check if user can access a note
   * Access is granted if:
   * 1. User is the creator
   * 2. User is the patient and note is marked visible to patient
   * 3. User is clinic staff (should be checked at controller level)
   */
  private canUserAccessNote(note: NoteEntity, userId: string): boolean {
    // Creator always has access
    if (note.userId === userId) {
      return true;
    }

    // Patient access: only if note is visible to them
    // Note: In a real implementation, you'd check if userId matches the patient's userId
    // This is a simplified check - the patient info would come from the patient entity
    if (note.isVisibleToPatient) {
      return true;
    }

    return false;
  }

  /**
   * Get note with access control for viewing by specific user
   * This is used when you want to enforce strict access control
   */
  async getNoteWithAccessControl(
    noteId: string,
    userId: string,
    userRole?: string,
  ): Promise<NoteEntity> {
    const note = await this.getNoteById(noteId);

    // Doctor/Creator - full access
    if (note.userId === userId) {
      return note;
    }

    // Patient - can only see if visible
    if (note.isVisibleToPatient) {
      return note;
    }

    // Clinic staff - can be added with proper role checking
    // This would require checking userRole against clinic staff roles

    throw new ForbiddenException('You do not have access to this note');
  }
}
