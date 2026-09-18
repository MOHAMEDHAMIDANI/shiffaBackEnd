import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NoteEntity } from './entity/note.entity';
import { CreateNoteDto } from './dto/create-note.dto';
import { UpdateNoteDto } from './dto/update-note.dto';

@Injectable()
export class NoteRepository {
  constructor(
    @InjectRepository(NoteEntity)
    private readonly noteRepository: Repository<NoteEntity>,
  ) {}

  /**
   * Create a new note
   */
  async createNote(createNoteDto: CreateNoteDto): Promise<NoteEntity> {
    const note = this.noteRepository.create(createNoteDto);
    return this.noteRepository.save(note);
  }

  /**
   * Find note by ID
   */
  async findNoteById(noteId: string): Promise<NoteEntity | null> {
    return this.noteRepository.findOne({
      where: { id: noteId },
      relations: ['patient', 'user', 'branch', 'doctor', 'appointment'],
    });
  }

  /**
   * Find all notes for a patient
   */
  async findNotesByPatientId(patientId: string): Promise<NoteEntity[]> {
    return this.noteRepository.find({
      where: { patientId },
      relations: ['patient', 'user', 'branch', 'doctor', 'appointment'],
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Find notes for a patient with pagination
   */
  async findNotesByPatientIdPaginated(
    patientId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: NoteEntity[]; total: number }> {
    const [data, total] = await this.noteRepository.findAndCount({
      where: { patientId },
      relations: ['patient', 'user', 'branch', 'doctor', 'appointment'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data, total };
  }

  /**
   * Find all notes in a clinic
   */
  async findNotesByBranchId(branchId: string): Promise<NoteEntity[]> {
    return this.noteRepository.find({
      where: { branchId },
      relations: ['patient', 'user', 'branch', 'doctor', 'appointment'],
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Find notes by clinic with pagination
   */
  async findNotesByBranchIdPaginated(
    branchId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: NoteEntity[]; total: number }> {
    const [data, total] = await this.noteRepository.findAndCount({
      where: { branchId },
      relations: ['patient', 'user', 'branch', 'doctor', 'appointment'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data, total };
  }

  /**
   * Find notes created by a doctor
   */
  async findNotesByDoctorId(
    doctorId: string,
    branchId?: string,
  ): Promise<NoteEntity[]> {
    const query = this.noteRepository
      .createQueryBuilder('note')
      .leftJoinAndSelect('note.patient', 'patient')
      .leftJoinAndSelect('note.user', 'user')
      .leftJoinAndSelect('note.branch', 'branch')
      .leftJoinAndSelect('note.doctor', 'doctor')
      .where('note.doctorId = :doctorId', { doctorId });

    if (branchId) {
      query.andWhere('note.branchId = :branchId', { branchId });
    }

    return query.orderBy('note.createdAt', 'DESC').getMany();
  }

  /**
   * Find notes visible to patient
   */
  async findNotesVisibleToPatient(patientId: string): Promise<NoteEntity[]> {
    return this.noteRepository.find({
      where: { patientId, isVisibleToPatient: true },
      relations: ['patient', 'user', 'branch', 'doctor', 'appointment'],
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Update note
   */
  async updateNote(
    noteId: string,
    updateNoteDto: UpdateNoteDto,
  ): Promise<NoteEntity> {
    const { clinicId, ...updateData } = updateNoteDto as any;
    if (Object.keys(updateData).length > 0) {
      await this.noteRepository.update(noteId, updateData);
    }
    return this.findNoteById(noteId);
  }

  /**
   * Delete note (hard delete - use with caution)
   */
  async deleteNote(noteId: string): Promise<void> {
    await this.noteRepository.delete(noteId);
  }

  /**
   * Check if note belongs to clinic
   */
  async doesBranchOwnNote(branchId: string, noteId: string): Promise<boolean> {
    const count = await this.noteRepository.count({
      where: { id: noteId, branchId },
    });
    return count > 0;
  }

  /**
   * Check if note is accessible to user (as creator or as patient)
   */
  async isNoteAccessibleToUser(
    noteId: string,
    userId: string,
    patientId?: string,
  ): Promise<boolean> {
    const note = await this.noteRepository.findOne({
      where: { id: noteId },
      relations: ['patient'],
    });

    if (!note) {
      return false;
    }

    // User is the creator
    if (note.userId === userId) {
      return true;
    }

    // User is the patient and note is visible to patient
    if (patientId && note.patientId === patientId && note.isVisibleToPatient) {
      return true;
    }

    return false;
  }

  /**
   * Search notes by title or content
   */
  async searchNotes(
    branchId: string,
    searchTerm: string,
    limit: number = 20,
  ): Promise<NoteEntity[]> {
    return this.noteRepository
      .createQueryBuilder('note')
      .leftJoinAndSelect('note.patient', 'patient')
      .leftJoinAndSelect('note.user', 'user')
      .leftJoinAndSelect('note.branch', 'branch')
      .leftJoinAndSelect('note.doctor', 'doctor')
      .where('note.branchId = :branchId', { branchId })
      .andWhere(
        'LOWER(note.title) LIKE LOWER(:searchTerm) OR LOWER(note.content) LIKE LOWER(:searchTerm)',
        { searchTerm: `%${searchTerm}%` },
      )
      .orderBy('note.createdAt', 'DESC')
      .take(limit)
      .getMany();
  }

  /**
   * Get notes by appointment
   */
  async findNotesByAppointmentId(appointmentId: string): Promise<NoteEntity[]> {
    return this.noteRepository.find({
      where: { appointmentId },
      relations: ['patient', 'user', 'branch', 'doctor', 'appointment'],
      order: { createdAt: 'DESC' },
    });
  }
}
