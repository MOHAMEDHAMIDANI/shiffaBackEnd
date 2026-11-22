import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { algeriaNow } from 'src/clinic_branch/scheduling-mode';
import { FacilityClosureEntity, closure_reason } from './entity/facility_closure.entity';
import { ClosureImpactService, ClosureScope } from './closure-impact.service';
import { ClosureRangeDto, CreateFacilityClosureDto } from './dto/facility-closure.dto';

/** Fixed-date national holidays (Aïd and other lunar dates are added by hand). */
const FIXED_HOLIDAYS: Array<{ md: string; note: string }> = [
  { md: '01-01', note: "Jour de l'An" },
  { md: '01-12', note: 'Yennayer' },
  { md: '05-01', note: 'Fête du Travail' },
  { md: '07-05', note: "Fête de l'Indépendance" },
  { md: '11-01', note: 'Fête de la Révolution' },
];

const MAX_DAYS = 366;

@Injectable()
export class FacilityClosureService {
  constructor(
    @InjectRepository(FacilityClosureEntity)
    private readonly repo: Repository<FacilityClosureEntity>,
    private readonly dataSource: DataSource,
    private readonly impact: ClosureImpactService,
  ) {}

  /** Closures of a facility (incl. its branches / services) that are not over yet. */
  async list(clinicId: string, includePast = false) {
    const qb = this.repo
      .createQueryBuilder('c')
      .where('c.clinicId = :clinicId', { clinicId })
      .orderBy('c.startDate', 'ASC');
    if (!includePast) qb.andWhere('c.endDate >= :today', { today: algeriaNow().date });
    const rows = await qb.getMany();
    // also show the parent's closures that close this (internal) facility
    const [parent] = await this.dataSource.query(
      `SELECT p.id, p.name FROM clinic c JOIN clinic p ON p.id = c.parent_clinic_id WHERE c.id = $1`,
      [clinicId],
    );
    const inherited = parent
      ? await this.repo
          .createQueryBuilder('c')
          .where('c.clinicId = :pid AND c.serviceId IS NULL', { pid: parent.id })
          .andWhere(includePast ? '1=1' : 'c.endDate >= :today', { today: algeriaNow().date })
          .orderBy('c.startDate', 'ASC')
          .getMany()
      : [];
    return { closures: rows, inherited: inherited.map((c) => ({ ...c, from: parent.name })) };
  }

  async preview(dto: ClosureRangeDto) {
    await this.validate(dto);
    return this.impact.preview(this.scopeOf(dto));
  }

  /** Creates the closure, then cancels what it covers and notifies the patients. */
  async create(dto: CreateFacilityClosureDto, userId: string) {
    await this.validate(dto);
    const closure = await this.repo.save(
      this.repo.create({
        clinicId: dto.clinicId,
        branchId: dto.branchId ?? null,
        serviceId: dto.serviceId ?? null,
        startDate: dto.startDate,
        endDate: dto.endDate,
        reason: dto.reason ?? closure_reason.VACATION,
        note: dto.note?.trim() || null,
        createdBy: userId,
      }),
    );
    const cancelled = await this.impact.apply(this.scopeOf(dto), this.reasonText(closure));
    return { closure, cancelled };
  }

  /** Reopening: deletes the closure (cancelled appointments are not restored). */
  async remove(id: string) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Closure not found');
    await this.repo.delete(id);
  }

  /** The fixed national holidays of a year, skipping days already closed. */
  async addNationalHolidays(clinicId: string, year: number, userId: string) {
    const created: FacilityClosureEntity[] = [];
    let cancelledAppointments = 0;
    let cancelledTickets = 0;
    const today = algeriaNow().date;
    for (const h of FIXED_HOLIDAYS) {
      const date = `${year}-${h.md}`;
      if (date < today) continue;
      const exists = await this.repo
        .createQueryBuilder('c')
        .where('c.clinicId = :clinicId AND c.branchId IS NULL AND c.serviceId IS NULL', { clinicId })
        .andWhere('c.startDate <= :d AND c.endDate >= :d', { d: date })
        .getCount();
      if (exists) continue;
      const res = await this.create(
        { clinicId, startDate: date, endDate: date, reason: closure_reason.HOLIDAY, note: h.note },
        userId,
      );
      created.push(res.closure);
      cancelledAppointments += res.cancelled.appointments;
      cancelledTickets += res.cancelled.tickets;
    }
    return { created, cancelled: { appointments: cancelledAppointments, tickets: cancelledTickets } };
  }

  // ─── Helpers ─────────────────────────────────────────────

  private scopeOf(dto: ClosureRangeDto): ClosureScope {
    return {
      kind: 'FACILITY',
      clinicId: dto.clinicId,
      branchId: dto.branchId ?? null,
      serviceId: dto.serviceId ?? null,
      from: dto.startDate,
      to: dto.endDate,
    };
  }

  private reasonText(c: FacilityClosureEntity): string {
    const until = c.endDate;
    return c.note ? `Fermé jusqu'au ${until} (${c.note})` : `Établissement fermé jusqu'au ${until}`;
  }

  private async validate(dto: ClosureRangeDto) {
    if (dto.endDate < dto.startDate) {
      throw new BadRequestException({ code: 'CLOSURE_DATES_INVALID', message: 'The end date is before the start date' });
    }
    const days = (Date.parse(dto.endDate) - Date.parse(dto.startDate)) / 86_400_000 + 1;
    if (days > MAX_DAYS) {
      throw new BadRequestException({ code: 'CLOSURE_TOO_LONG', message: 'A closure cannot last more than a year' });
    }
    if (dto.endDate < algeriaNow().date) {
      throw new BadRequestException({ code: 'CLOSURE_IN_PAST', message: 'This closure is already over' });
    }
    if (dto.branchId) {
      const [b] = await this.dataSource.query(`SELECT 1 FROM clinic_branch WHERE id = $1 AND clinic_id = $2`, [
        dto.branchId,
        dto.clinicId,
      ]);
      if (!b) throw new BadRequestException('The branch does not belong to this facility');
    }
    if (dto.serviceId) {
      const [s] = await this.dataSource.query(`SELECT 1 FROM department WHERE id = $1 AND clinic_id = $2`, [
        dto.serviceId,
        dto.clinicId,
      ]);
      if (!s) throw new BadRequestException('The service does not belong to this facility');
    }
  }
}
