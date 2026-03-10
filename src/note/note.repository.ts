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
      relations: ['patient', 'user', 'clinic', 'doctor', 'appointment'],
    });
  }

  /**
   * Find all notes for a patient
   */
  async findNotesByPatientId(patientId: string): Promise<NoteEntity[]> {
    return this.noteRepository.find({
      where: { patientId },
      relations: ['patient', 'user', 'clinic', 'doctor', 'appointment'],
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
      relations: ['patient', 'user', 'clinic', 'doctor', 'appointment'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data, total };
  }

  /**
   * Find all notes in a clinic
   */
  async findNotesByClinicId(clinicId: string): Promise<NoteEntity[]> {
    return this.noteRepository.find({
      where: { clinicId },
      relations: ['patient', 'user', 'clinic', 'doctor', 'appointment'],
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Find notes by clinic with pagination
   */
  async findNotesByClinicIdPaginated(
    clinicId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: NoteEntity[]; total: number }> {
    const [data, total] = await this.noteRepository.findAndCount({
      where: { clinicId },
      relations: ['patient', 'user', 'clinic', 'doctor', 'appointment'],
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
    clinicId?: string,
  ): Promise<NoteEntity[]> {
    const query = this.noteRepository
      .createQueryBuilder('note')
      .leftJoinAndSelect('note.patient', 'patient')
      .leftJoinAndSelect('note.user', 'user')
      .leftJoinAndSelect('note.clinic', 'clinic')
      .leftJoinAndSelect('note.doctor', 'doctor')
      .where('note.doctorId = :doctorId', { doctorId });

    if (clinicId) {
      query.andWhere('note.clinicId = :clinicId', { clinicId });
    }

    return query.orderBy('note.createdAt', 'DESC').getMany();
  }

  /**
   * Find notes visible to patient
   */
  async findNotesVisibleToPatient(patientId: string): Promise<NoteEntity[]> {
    return this.noteRepository.find({
      where: { patientId, isVisibleToPatient: true },
      relations: ['patient', 'user', 'clinic', 'doctor', 'appointment'],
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
    await this.noteRepository.update(noteId, updateNoteDto);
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
  async doesClinicOwnNote(clinicId: string, noteId: string): Promise<boolean> {
    const count = await this.noteRepository.count({
      where: { id: noteId, clinicId },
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
    clinicId: string,
    searchTerm: string,
    limit: number = 20,
  ): Promise<NoteEntity[]> {
    return this.noteRepository
      .createQueryBuilder('note')
      .leftJoinAndSelect('note.patient', 'patient')
      .leftJoinAndSelect('note.user', 'user')
      .leftJoinAndSelect('note.clinic', 'clinic')
      .leftJoinAndSelect('note.doctor', 'doctor')
      .where('note.clinicId = :clinicId', { clinicId })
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
      relations: ['patient', 'user', 'clinic', 'doctor', 'appointment'],
      order: { createdAt: 'DESC' },
    });
  }
}
