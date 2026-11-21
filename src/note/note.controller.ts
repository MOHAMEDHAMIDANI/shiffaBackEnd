import {
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Body,
  Param,
  Query,
  BadRequestException,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Scope } from 'src/common/scope/scope.decorator';
import { AuthGuard } from '../auth/auth.guard';
import { NoteService } from './note.service';
import { CreateNoteDto } from './dto/create-note.dto';
import { UpdateNoteDto } from './dto/update-note.dto';
import {
  UpdateNoteVisibilityDto,
  AcknowledgeNoteDto,
} from './dto/note-visibility.dto';
import { NoteEntity } from './entity/note.entity';
import { PatientAccessGuard, PatientAccess } from 'src/patient/patient-access.guard';

@Controller('note')
@UseGuards(AuthGuard)
export class NoteController {
  constructor(private readonly noteService: NoteService) {}

  /**
   * Create a new clinical note
   * POST /note
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('contribute', { source: 'body', paramName: 'patientId' })
  @Post()
  async createNote(
    @Body() createNoteDto: CreateNoteDto,
    @Req() req: any,
  ): Promise<NoteEntity> {
    createNoteDto.userId = req.user?.sub || req.user?.id || createNoteDto.doctorId;
    return this.noteService.createNote(createNoteDto);
  }

  /**
   * Get note by ID
   * GET /note/:id
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'id', via: 'note' })
  @Get(':id')
  async getNoteById(@Param('id') noteId: string): Promise<NoteEntity> {
    return this.noteService.getNoteById(noteId);
  }

  /**
   * Get all notes for a patient
   * GET /note/patient/:patientId?page=1&limit=10
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  @Get('patient/:patientId')
  async getNotesByPatientId(
    @Param('patientId') patientId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('branchId') branchId?: string,
    @Query('visitId') visitId?: string,
  ): Promise<{ data: NoteEntity[]; total?: number }> {
    const pageNum = page ? parseInt(page, 10) : undefined;
    const limitNum = limit ? parseInt(limit, 10) : undefined;

    if ((pageNum && isNaN(pageNum)) || (limitNum && isNaN(limitNum))) {
      throw new BadRequestException('page and limit must be valid numbers');
    }

    return this.noteService.getNotesByPatientId(
      patientId,
      pageNum,
      limitNum,
      undefined,
      branchId,
      visitId,
    );
  }

  /**
   * Get notes visible to patient (patient's own view)
   * GET /note/patient/:patientId/visible
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  @Get('patient/:patientId/visible')
  async getPatientVisibleNotes(
    @Param('patientId') patientId: string,
  ): Promise<NoteEntity[]> {
    return this.noteService.getPatientVisibleNotes(patientId);
  }

  /**
   * Get all notes in a branch
   * GET /note/branch/:branchId?page=1&limit=10
   */
  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('branch/:branchId')
  async getNotesByBranchId(
    @Param('branchId') branchId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ): Promise<{ data: NoteEntity[]; total?: number }> {
    const pageNum = page ? parseInt(page, 10) : undefined;
    const limitNum = limit ? parseInt(limit, 10) : undefined;

    if ((pageNum && isNaN(pageNum)) || (limitNum && isNaN(limitNum))) {
      throw new BadRequestException('page and limit must be valid numbers');
    }

    return this.noteService.getNotesByBranchId(branchId, pageNum, limitNum);
  }

  /**
   * Get notes created by a doctor
   * GET /note/doctor/:doctorId?branchId=branchId
   */
  @Scope({ kind: 'doctor', key: 'doctorId' }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  @Get('doctor/:doctorId')
  async getNotesByDoctorId(
    @Param('doctorId') doctorId: string,
    @Query('branchId') branchId?: string,
  ): Promise<NoteEntity[]> {
    return this.noteService.getNotesByDoctorId(doctorId, branchId);
  }

  /**
   * Get notes by appointment
   * GET /note/appointment/:appointmentId
   */
  @Scope({ kind: 'appointment', key: 'appointmentId' })
  @Get('appointment/:appointmentId')
  async getNotesByAppointmentId(
    @Param('appointmentId') appointmentId: string,
  ): Promise<NoteEntity[]> {
    return this.noteService.getNotesByAppointmentId(appointmentId);
  }

  /**
   * Search notes in a branch
   * GET /note/branch/:branchId/search?searchTerm=diagnosis&limit=20
   */
  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('branch/:branchId/search')
  async searchNotes(
    @Param('branchId') branchId: string,
    @Query('searchTerm') searchTerm: string,
    @Query('limit') limit?: string,
  ): Promise<NoteEntity[]> {
    const limitNum = limit ? parseInt(limit, 10) : undefined;
    if (limitNum && isNaN(limitNum)) {
      throw new BadRequestException('limit must be a valid number');
    }
    return this.noteService.searchNotes(branchId, searchTerm, limitNum);
  }

  /**
   * Update a note
   * PUT /note/:id
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'id', via: 'note' })
  @Put(':id')
  async updateNote(
    @Param('id') noteId: string,
    @Body() updateNoteDto: UpdateNoteDto,
    @Req() req: any,
  ): Promise<NoteEntity> {
    const userId = req.user?.sub || req.user?.id || updateNoteDto.userId;
    if (!userId) {
      throw new BadRequestException('User ID required');
    }
    return this.noteService.updateNote(
      noteId,
      updateNoteDto,
      userId,
    );
  }

  /**
   * Update note visibility to patient
   * PUT /note/:id/visibility
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'id', via: 'note' })
  @Put(':id/visibility')
  async updateNoteVisibility(
    @Param('id') noteId: string,
    @Body() body: UpdateNoteVisibilityDto & { userId?: string },
    @Req() req: any,
  ): Promise<NoteEntity> {
    const userId = req.user?.sub || req.user?.id || body.userId;
    if (!userId) {
      throw new BadRequestException('User ID required');
    }
    return this.noteService.updateNoteVisibility(noteId, body, userId);
  }

  /**
   * Patient acknowledges a note
   * POST /note/:id/acknowledge
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'id', via: 'note' })
  @Post(':id/acknowledge')
  async acknowledgeNote(
    @Param('id') noteId: string,
    @Body() body: AcknowledgeNoteDto & { patientId?: string },
  ): Promise<NoteEntity> {
    if (!body.patientId) {
      throw new BadRequestException(
        'patientId is required in the request body',
      );
    }
    return this.noteService.acknowledgeNote(noteId, body.patientId);
  }

  /**
   * Delete a note
   * DELETE /note/:id
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('manage', { source: 'param', paramName: 'id', via: 'note' })
  @Delete(':id')
  async deleteNote(
    @Param('id') noteId: string,
    @Body() body: { userId?: string },
    @Req() req: any,
  ): Promise<{ message: string }> {
    const userId = req.user?.sub || req.user?.id || body?.userId;
    if (!userId) {
      throw new BadRequestException('User ID required');
    }
    await this.noteService.deleteNote(noteId, userId);
    return { message: 'Note deleted successfully' };
  }
}
