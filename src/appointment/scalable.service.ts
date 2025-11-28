// // ============================================
// // SCALABLE APPOINTMENT SERVICE ARCHITECTURE
// // For 10,000+ Clinics
// // ============================================

// import { Injectable } from '@nestjs/common';
// import { InjectRepository } from '@nestjs/typeorm';
// import { Repository } from 'typeorm';
// import { Queue } from 'bull';
// import { InjectQueue, Process } from '@nestjs/bull';
// import Redis from 'ioredis';
// import { Processor } from '@nestjs/bullmq';
// import { RecurringAppointmentEntity } from './entity/recurring-appointment.entity';
// import { AppointmentEntity } from './entity/appointment.entity';
// import { CreateRecurringPatternDto } from './dto/create-recurring_pattern.dto';

// // ============================================
// // 1. APPOINTMENT DAY SERVICE (Lazy Creation)
// // ============================================

// @Injectable()
// export class AppointmentDayService {
//     constructor(
//         @InjectRepository(AppointmentDayEntity)
//         private dayRepo: Repository<AppointmentDayEntity>,
//         private redis: Redis,
//         @InjectQueue('appointment-generation') private queue: Queue,
//     ) { }

//     /**
//      * Get or create appointment days for a date range
//      * Uses Redis caching to avoid repeated DB queries
//      */
//     async getOrCreateDays(
//         clinicId: string,
//         doctorId: string,
//         startDate: Date,
//         endDate: Date,
//     ) {
//         const cacheKey = `days:${clinicId}:${doctorId}:${startDate.toISOString()}`;

//         // Check cache first (24h TTL)
//         const cached = await this.redis.get(cacheKey);
//         if (cached) return JSON.parse(cached);

//         // Check DB
//         let days = await this.dayRepo.find({
//             where: {
//                 clinicId,
//                 doctorId,
//                 date: Between(startDate, endDate),
//                 isActive: true,
//             },
//         });

//         // Generate missing days
//         if (days.length === 0) {
//             days = await this.generateDaysFromSchedule(clinicId, doctorId, startDate, endDate);
//         }

//         // Cache result
//         await this.redis.setex(cacheKey, 86400, JSON.stringify(days));

//         return days;
//     }

//     /**
//      * Background job: Pre-generate next 14 days for active doctors
//      * Run daily at 2 AM
//      */
//     async preGenerateDays() {
//         const activeDoctors = await this.getActiveDoctors();
//         const startDate = new Date();
//         const endDate = new Date();
//         endDate.setDate(endDate.getDate() + 14);

//         for (const doctor of activeDoctors) {
//             await this.queue.add('generate-days', {
//                 clinicId: doctor.clinicId,
//                 doctorId: doctor.id,
//                 startDate,
//                 endDate,
//             }, {
//                 priority: 5,
//                 attempts: 3,
//             });
//         }
//     }

//     private async generateDaysFromSchedule(
//         clinicId: string,
//         doctorId: string,
//         startDate: Date,
//         endDate: Date,
//     ) {
//         // Fetch doctor's weekly schedule template
//         const schedule = await this.getDoctorSchedule(doctorId);
//         const days = [];

//         let current = new Date(startDate);
//         while (current <= endDate) {
//             const dayOfWeek = current.getDay();
//             const scheduleForDay = schedule[dayOfWeek];

//             if (scheduleForDay && scheduleForDay.isWorking) {
//                 days.push({
//                     clinicId,
//                     doctorId,
//                     date: new Date(current),
//                     startTime: scheduleForDay.startTime,
//                     endTime: scheduleForDay.endTime,
//                     slotDuration: scheduleForDay.slotDuration || '30 minutes',
//                     maxPatientsPerSlot: scheduleForDay.maxPatientsPerSlot || 1,
//                     breaks: scheduleForDay.breaks,
//                 });
//             }

//             current.setDate(current.getDate() + 1);
//         }

//         // Bulk insert for performance
//         return await this.dayRepo.save(days);
//     }
// }

// // ============================================
// // 2. APPOINTMENT SLOT SERVICE (Smart Generation)
// // ============================================

// @Injectable()
// export class AppointmentSlotService {
//     constructor(
//         @InjectRepository(AppointmentSlotEntity)
//         private slotRepo: Repository<AppointmentSlotEntity>,
//         private redis: Redis,
//         @InjectQueue('slot-generation') private queue: Queue,
//     ) { }

//     /**
//      * Get available slots for a specific day
//      * Generate if not exists, cache heavily
//      */
//     async getAvailableSlots(appointmentDayId: string) {
//         const cacheKey = `slots:${appointmentDayId}`;

//         // Check cache (15 min TTL for availability)
//         const cached = await this.redis.get(cacheKey);
//         if (cached) return JSON.parse(cached);

//         // Get from DB
//         let slots = await this.slotRepo.find({
//             where: { appointmentDayId, isBooked: false, isBlocked: false },
//             order: { startTime: 'ASC' },
//         });

//         // Generate if empty
//         if (slots.length === 0) {
//             slots = await this.generateSlotsForDay(appointmentDayId);
//         }

//         // Cache with shorter TTL (slots change frequently)
//         await this.redis.setex(cacheKey, 900, JSON.stringify(slots));

//         return slots;
//     }

//     /**
//      * Atomic slot booking with distributed lock
//      */
//     async bookSlot(slotId: string, userId: string) {
//         const lockKey = `lock:slot:${slotId}`;
//         const lockValue = `${userId}-${Date.now()}`;

//         // Acquire lock (10 second timeout)
//         const locked = await this.redis.set(lockKey, lockValue, 'EX', 10, 'NX');

//         if (!locked) {
//             throw new Error('Slot is being booked by another user');
//         }

//         try {
//             // Double-check slot availability
//             const slot = await this.slotRepo.findOne({
//                 where: { id: slotId, isBooked: false },
//             });

//             if (!slot) {
//                 throw new Error('Slot no longer available');
//             }

//             // Update slot
//             await this.slotRepo.update(slotId, {
//                 isBooked: true,
//                 userId,
//                 status: appointment_status.CONFIRMED,
//             });

//             // Invalidate cache
//             await this.redis.del(`slots:${slot.appointmentDayId}`);

//             return slot;
//         } finally {
//             // Release lock
//             const currentLock = await this.redis.get(lockKey);
//             if (currentLock === lockValue) {
//                 await this.redis.del(lockKey);
//             }
//         }
//     }

//     /**
//      * Background job: Pre-generate slots for next 3 days
//      */
//     async preGenerateSlots() {
//         const threeDaysAhead = new Date();
//         threeDaysAhead.setDate(threeDaysAhead.getDate() + 3);

//         const upcomingDays = await this.dayRepo.find({
//             where: {
//                 date: LessThanOrEqual(threeDaysAhead),
//                 isActive: true,
//             },
//             relations: ['slots'],
//         });

//         for (const day of upcomingDays) {
//             if (!day.slots || day.slots.length === 0) {
//                 await this.queue.add('generate-slots', {
//                     appointmentDayId: day.id,
//                 }, {
//                     priority: 3,
//                 });
//             }
//         }
//     }

//     private async generateSlotsForDay(appointmentDayId: string) {
//         const day = await this.dayRepo.findOne({ where: { id: appointmentDayId } });
//         if (!day) throw new Error('Appointment day not found');

//         const slots = [];
//         const [startHour, startMin] = day.startTime.split(':').map(Number);
//         const [endHour, endMin] = day.endTime.split(':').map(Number);

//         // Parse slot duration (e.g., "30 minutes")
//         const durationMatch = day.slotDuration.match(/(\d+)/);
//         const durationMinutes = durationMatch ? parseInt(durationMatch[1]) : 30;

//         let currentTime = new Date(day.date);
//         currentTime.setHours(startHour, startMin, 0);

//         const endTime = new Date(day.date);
//         endTime.setHours(endHour, endMin, 0);

//         let slotNumber = 1;

//         while (currentTime < endTime) {
//             const slotEndTime = new Date(currentTime);
//             slotEndTime.setMinutes(slotEndTime.getMinutes() + durationMinutes);

//             // Check if slot overlaps with breaks
//             const isBreak = this.isInBreak(currentTime, day.breaks);

//             if (!isBreak && slotEndTime <= endTime) {
//                 // Create multiple slots if maxPatientsPerSlot > 1
//                 for (let i = 0; i < day.maxPatientsPerSlot; i++) {
//                     slots.push({
//                         appointmentDayId: day.id,
//                         clinicId: day.clinicId,
//                         doctorId: day.doctorId,
//                         startTime: new Date(currentTime),
//                         endTime: new Date(slotEndTime),
//                         slotNumber,
//                         isBooked: false,
//                         isBlocked: false,
//                         status: appointment_status.AVAILABLE,
//                     });
//                 }
//                 slotNumber++;
//             }

//             currentTime = slotEndTime;
//         }

//         // Bulk insert
//         return await this.slotRepo.save(slots);
//     }

//     private isInBreak(time: Date, breaks: any): boolean {
//         if (!breaks || !Array.isArray(breaks)) return false;

//         const timeStr = `${time.getHours().toString().padStart(2, '0')}:${time.getMinutes().toString().padStart(2, '0')}`;

//         return breaks.some(br => {
//             return timeStr >= br.start && timeStr < br.end;
//         });
//     }
// }

// // ============================================
// // 3. RECURRING APPOINTMENT SERVICE
// // ============================================

// @Injectable()
// export class RecurringAppointmentService {
//     constructor(
//         @InjectRepository(RecurringAppointmentEntity)
//         private recurringRepo: Repository<RecurringAppointmentEntity>,
//         @InjectRepository(AppointmentEntity)
//         private appointmentRepo: Repository<AppointmentEntity>,
//         @InjectQueue('recurring-generation') private queue: Queue,
//     ) { }

//     /**
//      * Create recurring appointment with initial 3 instances
//      */
//     async createRecurring(data: CreateRecurringPatternDto) {
//         // Create pattern
//         const pattern = await this.patternRepo.save({
//             frequency: data.frequency,
//             interval: data.interval,
//             daysOfWeek: data.daysOfWeek,
//             timezone: data.timezone,
//         });

//         // Create recurring appointment record
//         const recurring = await this.recurringRepo.save({
//             userId: data.userId,
//             clinicId: data.clinicId,
//             doctorId: data.doctorId,
//             patternId: pattern.id,
//             startTime: data.startTime,
//             endTime: data.endTime,
//             appointmentType: data.appointmentType,
//             startDate: data.startDate,
//             endDate: data.endDate,
//         });

//         // Generate first 3 occurrences
//         await this.generateNextOccurrences(recurring.id, 3);

//         return recurring;
//     }

//     /**
//      * Background job: Check upcoming appointments and generate next occurrence
//      * Run every 6 hours
//      */
//     async maintainRecurringAppointments() {
//         const sevenDaysAhead = new Date();
//         sevenDaysAhead.setDate(sevenDaysAhead.getDate() + 7);

//         // Find recurring appointments with instances approaching
//         const upcomingAppointments = await this.appointmentRepo
//             .createQueryBuilder('apt')
//             .innerJoin('apt.slot', 'slot')
//             .where('apt.isRecurring = :recurring', { recurring: true })
//             .andWhere('apt.recurringPatternId IS NOT NULL')
//             .andWhere('slot.startTime <= :future', { future: sevenDaysAhead })
//             .andWhere('apt.status IN (:...statuses)', {
//                 statuses: [appointment_status.CONFIRMED, appointment_status.PENDING],
//             })
//             .getMany();

//         for (const apt of upcomingAppointments) {
//             // Check if we need to generate next occurrence
//             const futureCount = await this.appointmentRepo.count({
//                 where: {
//                     recurringPatternId: apt.recurringPatternId,
//                     status: Not(appointment_status.CANCELLED),
//                 },
//             });

//             // Maintain 3 future appointments
//             if (futureCount < 3) {
//                 await this.queue.add('generate-recurring', {
//                     recurringPatternId: apt.recurringPatternId,
//                     count: 3 - futureCount,
//                 });
//             }
//         }
//     }

//     private async generateNextOccurrences(recurringId: string, count: number) {
//         const recurring = await this.recurringRepo.findOne({
//             where: { id: recurringId },
//             relations: ['pattern'],
//         });

//         // Get last generated appointment date
//         const lastAppointment = await this.appointmentRepo.findOne({
//             where: { recurringPatternId: recurring.patternId },
//             order: { createdAt: 'DESC' },
//             relations: ['slot'],
//         });

//         let nextDate = lastAppointment
//             ? new Date(lastAppointment.slot.startTime)
//             : new Date(recurring.startDate);

//         const occurrences = [];

//         for (let i = 0; i < count; i++) {
//             nextDate = this.calculateNextOccurrence(nextDate, recurring.pattern);

//             if (recurring.endDate && nextDate > recurring.endDate) break;

//             occurrences.push({
//                 date: new Date(nextDate),
//                 time: recurring.startTime,
//             });
//         }

//         // Create appointments for each occurrence
//         for (const occ of occurrences) {
//             await this.createAppointmentForOccurrence(recurring, occ);
//         }
//     }

//     private calculateNextOccurrence(currentDate: Date, pattern: RecurringPatternEntity): Date {
//         const next = new Date(currentDate);

//         switch (pattern.frequency) {
//             case 'DAILY':
//                 next.setDate(next.getDate() + pattern.interval);
//                 break;

//             case 'WEEKLY':
//                 // Find next matching day of week
//                 next.setDate(next.getDate() + 1);
//                 while (!pattern.daysOfWeek.includes(next.getDay())) {
//                     next.setDate(next.getDate() + 1);
//                 }
//                 break;

//             case 'MONTHLY':
//                 next.setMonth(next.getMonth() + pattern.interval);
//                 if (pattern.dayOfMonth) {
//                     next.setDate(pattern.dayOfMonth);
//                 }
//                 break;
//         }

//         return next;
//     }
// }

// // ============================================
// // 4. DATABASE OPTIMIZATION
// // ============================================

// /**
//  * Partitioning Strategy for AppointmentDay
//  * Partition by clinic_id and month
//  */
// const createPartitionSQL = `
//   CREATE TABLE appointment_day_clinic_${clinicId}_${year}_${month} 
//   PARTITION OF appointment_day
//   FOR VALUES FROM ('${startDate}') TO ('${endDate}')
//   WITH (clinic_id = '${clinicId}');
// `;

// /**
//  * Essential Indexes
//  */
// const indexes = `
//   -- Composite indexes for common queries
//   CREATE INDEX CONCURRENTLY idx_apt_day_clinic_date 
//     ON appointment_day(clinic_id, date, is_active);
  
//   CREATE INDEX CONCURRENTLY idx_apt_slot_day_booked 
//     ON appointment_slot(appointment_day_id, is_booked, is_blocked);
  
//   CREATE INDEX CONCURRENTLY idx_apt_clinic_status_date 
//     ON appointment(clinic_id, status, created_at);
  
//   -- Partial indexes for active records
//   CREATE INDEX CONCURRENTLY idx_apt_day_active 
//     ON appointment_day(clinic_id, doctor_id, date) 
//     WHERE is_active = true;
  
//   CREATE INDEX CONCURRENTLY idx_apt_slot_available 
//     ON appointment_slot(clinic_id, doctor_id, start_time) 
//     WHERE is_booked = false AND is_blocked = false;
// `;

// // ============================================
// // 5. CACHING STRATEGY
// // ============================================

// /**
//  * Redis Cache Keys and TTLs
//  */
// const CACHE_STRATEGY = {
//     // Long-lived (24h)
//     'days:{clinicId}:{doctorId}:{date}': 86400,
//     'schedule:doctor:{doctorId}': 86400,

//     // Medium (15min)
//     'slots:{appointmentDayId}': 900,
//     'availability:{clinicId}:{doctorId}:{date}': 900,

//     // Short (5min)
//     'slot:available:{slotId}': 300,

//     // Locks (10sec)
//     'lock:slot:{slotId}': 10,
// };

// // ============================================
// // 6. QUEUE PROCESSING
// // ============================================

// @Processor('appointment-generation')
// export class AppointmentGenerationProcessor {
//     @Process('generate-days')
//     async generateDays(job: Job) {
//         const { clinicId, doctorId, startDate, endDate } = job.data;
//         // Generate days logic
//         await this.dayService.generateDaysFromSchedule(clinicId, doctorId, startDate, endDate);
//     }

//     @Process('generate-slots')
//     async generateSlots(job: Job) {
//         const { appointmentDayId } = job.data;
//         await this.slotService.generateSlotsForDay(appointmentDayId);
//     }

//     @Process('generate-recurring')
//     async generateRecurring(job: Job) {
//         const { recurringPatternId, count } = job.data;
//         await this.recurringService.generateNextOccurrences(recurringPatternId, count);
//     }
// }

// // ============================================
// // COMPLETE APPOINTMENT SERVICE IMPLEMENTATION
// // All missing functions included
// // ============================================

// import { Injectable, BadRequestException, Logger } from '@nestjs/common';
// import { InjectRepository } from '@nestjs/typeorm';
// import { Repository, Between, LessThanOrEqual, Not, MoreThan } from 'typeorm';
// import { Queue, Job } from 'bull';
// import { InjectQueue, Process, Processor, OnQueueActive, OnQueueCompleted, OnQueueFailed } from '@nestjs/bull';
// import Redis from 'ioredis';
// import { AppointmentDayEntity } from './entity/appointment-day.entity';
// import { AppointmentSlotEntity } from './entity/appointment_slot.entity';
// import { RecurringAppointmentEntity } from './entity/recurring-appointment.entity';
// import { RecurringPatternEntity } from './entity/recurring-pattern.entity';
// import { AppointmentEntity } from './entity/appointment.entity';
// import { DoctorEntity } from '../doctor/entity/doctor.entity';
// import { DoctorLeaveEntity } from './entity/doctor-leave.entity';
// import { appointment_status, frequency_type } from '../common/enum/all.enum';
// import { CreateRecurringAppointmentDto } from './dto/create-recurring-appointment.dto';

// // ============================================
// // 1. APPOINTMENT DAY SERVICE (Complete)
// // ============================================

// @Injectable()
// export class AppointmentDayService {
//     private readonly logger = new Logger(AppointmentDayService.name);

//     constructor(
//         @InjectRepository(AppointmentDayEntity)
//         private dayRepo: Repository<AppointmentDayEntity>,
        
//         @InjectRepository(DoctorEntity)
//         private doctorRepo: Repository<DoctorEntity>,
        
//         @InjectQueue('appointment-generation') 
//         private queue: Queue,
        
//         private redis: Redis,
//     ) {}

//     /**
//      * Get or create appointment days for a date range
//      * Uses Redis caching to avoid repeated DB queries
//      */
//     async getOrCreateDays(
//         clinicId: string,
//         doctorId: string,
//         startDate: Date,
//         endDate: Date,
//     ) {
//         const cacheKey = `days:${clinicId}:${doctorId}:${startDate.toISOString()}:${endDate.toISOString()}`;

//         // Check cache first (24h TTL)
//         const cached = await this.redis.get(cacheKey);
//         if (cached) {
//             this.logger.debug(`Cache hit for ${cacheKey}`);
//             return JSON.parse(cached);
//         }

//         // Check DB
//         let days = await this.dayRepo.find({
//             where: {
//                 clinicId,
//                 doctorId,
//                 date: Between(startDate, endDate),
//                 isActive: true,
//             },
//             order: { date: 'ASC' },
//         });

//         // Generate missing days
//         if (days.length === 0) {
//             this.logger.log(`No days found, generating for doctor ${doctorId}`);
//             days = await this.generateDaysFromSchedule(clinicId, doctorId, startDate, endDate);
//         }

//         // Cache result
//         await this.redis.setex(cacheKey, 86400, JSON.stringify(days));

//         return days;
//     }

//     /**
//      * Background job: Pre-generate next 14 days for active doctors
//      * Run daily at 2 AM
//      */
//     async preGenerateDays() {
//         this.logger.log('Starting pre-generation of appointment days');
        
//         const activeDoctors = await this.getActiveDoctors();
//         const startDate = new Date();
//         const endDate = new Date();
//         endDate.setDate(endDate.getDate() + 14);

//         this.logger.log(`Found ${activeDoctors.length} active doctors`);

//         for (const doctor of activeDoctors) {
//             await this.queue.add('generate-days', {
//                 clinicId: doctor.clinicId,
//                 doctorId: doctor.id,
//                 startDate: startDate.toISOString(),
//                 endDate: endDate.toISOString(),
//             }, {
//                 priority: 5,
//                 attempts: 3,
//                 backoff: {
//                     type: 'exponential',
//                     delay: 5000,
//                 },
//             });
//         }

//         this.logger.log(`Queued ${activeDoctors.length} generation jobs`);
//     }

//     /**
//      * ⭐ MISSING FUNCTION: Generate days from doctor's schedule
//      */
//     async generateDaysFromSchedule(
//         clinicId: string,
//         doctorId: string,
//         startDate: Date | string,
//         endDate: Date | string,
//     ) {
//         this.logger.log(`Generating days for doctor ${doctorId} from ${startDate} to ${endDate}`);

//         // Convert strings to dates if needed
//         const start = typeof startDate === 'string' ? new Date(startDate) : startDate;
//         const end = typeof endDate === 'string' ? new Date(endDate) : endDate;

//         // Fetch doctor's weekly schedule template
//         const schedule = await this.getDoctorSchedule(doctorId);
        
//         if (!schedule) {
//             this.logger.warn(`No schedule found for doctor ${doctorId}`);
//             return [];
//         }

//         const days = [];
//         let current = new Date(start);
//         current.setHours(0, 0, 0, 0);

//         while (current <= end) {
//             const dayOfWeek = current.getDay();
//             const scheduleForDay = schedule[dayOfWeek];

//             if (scheduleForDay && scheduleForDay.isWorking) {
//                 // Check if day already exists
//                 const existingDay = await this.dayRepo.findOne({
//                     where: {
//                         clinicId,
//                         doctorId,
//                         date: new Date(current),
//                     },
//                 });

//                 if (!existingDay) {
//                     days.push({
//                         clinicId,
//                         doctorId,
//                         date: new Date(current),
//                         startTime: scheduleForDay.startTime,
//                         endTime: scheduleForDay.endTime,
//                         slotDuration: scheduleForDay.slotDuration || '30 minutes',
//                         maxPatientsPerSlot: scheduleForDay.maxPatientsPerSlot || 1,
//                         breaks: scheduleForDay.breaks || [],
//                         isActive: true,
//                     });
//                 }
//             }

//             current.setDate(current.getDate() + 1);
//         }

//         // Bulk insert for performance
//         if (days.length > 0) {
//             const created = await this.dayRepo.save(days);
//             this.logger.log(`Created ${created.length} appointment days`);
//             return created;
//         }

//         return [];
//     }

//     /**
//      * ⭐ MISSING FUNCTION: Get doctor's weekly schedule
//      */
//     private async getDoctorSchedule(doctorId: string): Promise<any> {
//         // In a real app, this would fetch from a doctor_schedule table
//         // For now, we'll fetch from doctor entity or use a default schedule
        
//         const doctor = await this.doctorRepo.findOne({
//             where: { id: doctorId },
//             // relations: ['schedule'], // If you have a schedule relation
//         });

//         if (!doctor) {
//             throw new BadRequestException(`Doctor ${doctorId} not found`);
//         }

//         // If doctor has schedule in their entity
//         if (doctor['schedule']) {
//             return doctor['schedule'];
//         }

//         // Default schedule: Monday-Friday, 9 AM - 5 PM
//         return {
//             0: null, // Sunday - not working
//             1: { // Monday
//                 isWorking: true,
//                 startTime: '09:00',
//                 endTime: '17:00',
//                 slotDuration: '30 minutes',
//                 maxPatientsPerSlot: 1,
//                 breaks: [
//                     { start: '12:00', end: '13:00', reason: 'Lunch break' }
//                 ],
//             },
//             2: { // Tuesday
//                 isWorking: true,
//                 startTime: '09:00',
//                 endTime: '17:00',
//                 slotDuration: '30 minutes',
//                 maxPatientsPerSlot: 1,
//                 breaks: [
//                     { start: '12:00', end: '13:00', reason: 'Lunch break' }
//                 ],
//             },
//             3: { // Wednesday
//                 isWorking: true,
//                 startTime: '09:00',
//                 endTime: '17:00',
//                 slotDuration: '30 minutes',
//                 maxPatientsPerSlot: 1,
//                 breaks: [
//                     { start: '12:00', end: '13:00', reason: 'Lunch break' }
//                 ],
//             },
//             4: { // Thursday
//                 isWorking: true,
//                 startTime: '09:00',
//                 endTime: '17:00',
//                 slotDuration: '30 minutes',
//                 maxPatientsPerSlot: 1,
//                 breaks: [
//                     { start: '12:00', end: '13:00', reason: 'Lunch break' }
//                 ],
//             },
//             5: { // Friday
//                 isWorking: true,
//                 startTime: '09:00',
//                 endTime: '17:00',
//                 slotDuration: '30 minutes',
//                 maxPatientsPerSlot: 1,
//                 breaks: [
//                     { start: '12:00', end: '13:00', reason: 'Lunch break' }
//                 ],
//             },
//             6: null, // Saturday - not working
//         };
//     }

//     /**
//      * ⭐ MISSING FUNCTION: Get all active doctors
//      */
//     private async getActiveDoctors() {
//         return await this.doctorRepo.find({
//             where: {
//                 isActive: true,
//                 // Add more conditions as needed
//             },
//             select: ['id', 'clinicId'],
//         });
//     }

//     /**
//      * Check if a specific day exists
//      */
//     async dayExists(date: Date, doctorId: string, clinicId: string): Promise<boolean> {
//         const count = await this.dayRepo.count({
//             where: {
//                 date,
//                 doctorId,
//                 clinicId,
//                 isActive: true,
//             },
//         });
//         return count > 0;
//     }

//     /**
//      * Get or create a single appointment day
//      */
//     async getOrCreateDay(date: Date, doctorId: string, clinicId: string) {
//         let day = await this.dayRepo.findOne({
//             where: {
//                 date,
//                 doctorId,
//                 clinicId,
//             },
//         });

//         if (!day) {
//             const days = await this.generateDaysFromSchedule(
//                 clinicId,
//                 doctorId,
//                 date,
//                 date,
//             );
//             day = days[0] || null;
//         }

//         return day;
//     }

//     /**
//      * Invalidate cache for specific days
//      */
//     async invalidateCache(clinicId: string, doctorId: string) {
//         const pattern = `days:${clinicId}:${doctorId}:*`;
//         const keys = await this.redis.keys(pattern);
        
//         if (keys.length > 0) {
//             await this.redis.del(...keys);
//             this.logger.debug(`Invalidated ${keys.length} cache keys`);
//         }
//     }
// }

// // ============================================
// // 2. APPOINTMENT SLOT SERVICE (Complete)
// // ============================================

// @Injectable()
// export class AppointmentSlotService {
//     private readonly logger = new Logger(AppointmentSlotService.name);

//     constructor(
//         @InjectRepository(AppointmentSlotEntity)
//         private slotRepo: Repository<AppointmentSlotEntity>,
        
//         @InjectRepository(AppointmentDayEntity)
//         private dayRepo: Repository<AppointmentDayEntity>,
        
//         @InjectQueue('slot-generation') 
//         private queue: Queue,
        
//         private redis: Redis,
//         private dayService: AppointmentDayService,
//     ) {}

//     /**
//      * Get available slots for a specific day
//      * Generate if not exists, cache heavily
//      */
//     async getAvailableSlots(appointmentDayId: string) {
//         const cacheKey = `slots:${appointmentDayId}`;

//         // Check cache (15 min TTL for availability)
//         const cached = await this.redis.get(cacheKey);
//         if (cached) {
//             this.logger.debug(`Cache hit for slots: ${appointmentDayId}`);
//             return JSON.parse(cached);
//         }

//         // Get from DB
//         let slots = await this.slotRepo.find({
//             where: { 
//                 appointmentDayId, 
//                 isBooked: false, 
//                 isBlocked: false 
//             },
//             order: { startTime: 'ASC' },
//         });

//         // Generate if empty
//         if (slots.length === 0) {
//             this.logger.log(`No slots found, generating for day ${appointmentDayId}`);
//             slots = await this.generateSlotsForDay(appointmentDayId);
//         }

//         // Cache with shorter TTL (slots change frequently)
//         await this.redis.setex(cacheKey, 900, JSON.stringify(slots));

//         return slots;
//     }

//     /**
//      * Find or reserve a specific slot
//      */
//     async findOrReserveSlot(
//         date: Date,
//         startTime: string,
//         durationMinutes: number,
//         doctorId: string,
//         clinicId: string,
//     ): Promise<AppointmentSlotEntity | null> {
//         // Ensure appointment day exists
//         const day = await this.dayService.getOrCreateDay(date, doctorId, clinicId);
        
//         if (!day) {
//             this.logger.warn(`No appointment day for ${date.toDateString()}`);
//             return null;
//         }

//         // Calculate slot times
//         const [hours, minutes] = startTime.split(':').map(Number);
//         const slotStart = new Date(date);
//         slotStart.setHours(hours, minutes, 0, 0);
        
//         const slotEnd = new Date(slotStart);
//         slotEnd.setMinutes(slotEnd.getMinutes() + durationMinutes);

//         // Check if slot exists
//         let slot = await this.slotRepo.findOne({
//             where: {
//                 doctorId,
//                 clinicId,
//                 startTime: slotStart,
//                 endTime: slotEnd,
//                 isBooked: false,
//                 isBlocked: false,
//             },
//         });

//         // Create slot if doesn't exist
//         if (!slot) {
//             slot = await this.slotRepo.save({
//                 appointmentDayId: day.id,
//                 doctorId,
//                 clinicId,
//                 startTime: slotStart,
//                 endTime: slotEnd,
//                 slotNumber: await this.getNextSlotNumber(day.id),
//                 isBooked: false,
//                 isBlocked: false,
//                 status: appointment_status.AVAILABLE,
//             });
            
//             this.logger.log(`Created new slot: ${slotStart.toISOString()}`);
//         }

//         return slot;
//     }

//     /**
//      * Atomic slot booking with distributed lock
//      */
//     async bookSlot(slotId: string, userId: string) {
//         const lockKey = `lock:slot:${slotId}`;
//         const lockValue = `${userId}-${Date.now()}`;

//         // Acquire lock (10 second timeout)
//         const locked = await this.redis.set(lockKey, lockValue, 'EX', 10, 'NX');

//         if (!locked) {
//             throw new BadRequestException('Slot is being booked by another user');
//         }

//         try {
//             // Double-check slot availability
//             const slot = await this.slotRepo.findOne({
//                 where: { id: slotId, isBooked: false },
//             });

//             if (!slot) {
//                 throw new BadRequestException('Slot no longer available');
//             }

//             // Update slot
//             await this.slotRepo.update(slotId, {
//                 isBooked: true,
//                 userId,
//                 status: appointment_status.CONFIRMED,
//             });

//             // Invalidate cache
//             await this.redis.del(`slots:${slot.appointmentDayId}`);

//             this.logger.log(`Slot ${slotId} booked by user ${userId}`);

//             return slot;
//         } finally {
//             // Release lock
//             const currentLock = await this.redis.get(lockKey);
//             if (currentLock === lockValue) {
//                 await this.redis.del(lockKey);
//             }
//         }
//     }

//     /**
//      * Background job: Pre-generate slots for next 3 days
//      */
//     async preGenerateSlots() {
//         this.logger.log('Pre-generating slots for next 3 days');
        
//         const threeDaysAhead = new Date();
//         threeDaysAhead.setDate(threeDaysAhead.getDate() + 3);

//         const upcomingDays = await this.dayRepo.find({
//             where: {
//                 date: LessThanOrEqual(threeDaysAhead),
//                 isActive: true,
//             },
//             relations: ['slots'],
//         });

//         let queuedCount = 0;

//         for (const day of upcomingDays) {
//             if (!day.slots || day.slots.length === 0) {
//                 await this.queue.add('generate-slots', {
//                     appointmentDayId: day.id,
//                 }, {
//                     priority: 3,
//                     attempts: 2,
//                 });
//                 queuedCount++;
//             }
//         }

//         this.logger.log(`Queued ${queuedCount} slot generation jobs`);
//     }

//     /**
//      * Generate all slots for a specific day
//      */
//     async generateSlotsForDay(appointmentDayId: string) {
//         const day = await this.dayRepo.findOne({ 
//             where: { id: appointmentDayId } 
//         });
        
//         if (!day) {
//             throw new BadRequestException('Appointment day not found');
//         }

//         const slots = [];
//         const [startHour, startMin] = day.startTime.split(':').map(Number);
//         const [endHour, endMin] = day.endTime.split(':').map(Number);

//         // Parse slot duration (e.g., "30 minutes")
//         const durationMatch = day.slotDuration.match(/(\d+)/);
//         const durationMinutes = durationMatch ? parseInt(durationMatch[1]) : 30;

//         let currentTime = new Date(day.date);
//         currentTime.setHours(startHour, startMin, 0, 0);

//         const endTime = new Date(day.date);
//         endTime.setHours(endHour, endMin, 0, 0);

//         let slotNumber = 1;

//         while (currentTime < endTime) {
//             const slotEndTime = new Date(currentTime);
//             slotEndTime.setMinutes(slotEndTime.getMinutes() + durationMinutes);

//             // Check if slot overlaps with breaks
//             const isBreak = this.isInBreak(currentTime, day.breaks);

//             if (!isBreak && slotEndTime <= endTime) {
//                 // Create multiple slots if maxPatientsPerSlot > 1
//                 for (let i = 0; i < day.maxPatientsPerSlot; i++) {
//                     slots.push({
//                         appointmentDayId: day.id,
//                         clinicId: day.clinicId,
//                         doctorId: day.doctorId,
//                         startTime: new Date(currentTime),
//                         endTime: new Date(slotEndTime),
//                         slotNumber,
//                         isBooked: false,
//                         isBlocked: false,
//                         status: appointment_status.AVAILABLE,
//                     });
//                 }
//                 slotNumber++;
//             }

//             currentTime = slotEndTime;
//         }

//         // Bulk insert
//         if (slots.length > 0) {
//             const created = await this.slotRepo.save(slots);
//             this.logger.log(`Generated ${created.length} slots for day ${appointmentDayId}`);
//             return created;
//         }

//         return [];
//     }

//     /**
//      * Check if time falls within break period
//      */
//     private isInBreak(time: Date, breaks: any): boolean {
//         if (!breaks || !Array.isArray(breaks)) return false;

//         const timeStr = `${time.getHours().toString().padStart(2, '0')}:${time.getMinutes().toString().padStart(2, '0')}`;

//         return breaks.some(br => {
//             return timeStr >= br.start && timeStr < br.end;
//         });
//     }

//     /**
//      * Get next slot number for a day
//      */
//     private async getNextSlotNumber(appointmentDayId: string): Promise<number> {
//         const maxSlot = await this.slotRepo
//             .createQueryBuilder('slot')
//             .select('MAX(slot.slotNumber)', 'max')
//             .where('slot.appointmentDayId = :dayId', { dayId: appointmentDayId })
//             .getRawOne();

//         return (maxSlot?.max || 0) + 1;
//     }

//     /**
//      * Find alternative slot on same day
//      */
//     async findAlternativeSlot(
//         date: Date,
//         doctorId: string,
//         clinicId: string,
//         preferredTime: string,
//     ): Promise<AppointmentSlotEntity | null> {
//         const dayStart = new Date(date);
//         dayStart.setHours(0, 0, 0, 0);
        
//         const dayEnd = new Date(date);
//         dayEnd.setHours(23, 59, 59, 999);

//         const availableSlots = await this.slotRepo.find({
//             where: {
//                 doctorId,
//                 clinicId,
//                 startTime: Between(dayStart, dayEnd),
//                 isBooked: false,
//                 isBlocked: false,
//             },
//             order: { startTime: 'ASC' },
//         });

//         if (availableSlots.length === 0) {
//             return null;
//         }

//         // Find slot closest to preferred time
//         const [preferredHour, preferredMin] = preferredTime.split(':').map(Number);
//         const preferredMinutes = preferredHour * 60 + preferredMin;

//         let closestSlot = availableSlots[0];
//         let minDiff = Infinity;

//         for (const slot of availableSlots) {
//             const slotMinutes = slot.startTime.getHours() * 60 + slot.startTime.getMinutes();
//             const diff = Math.abs(slotMinutes - preferredMinutes);
            
//             if (diff < minDiff) {
//                 minDiff = diff;
//                 closestSlot = slot;
//             }
//         }

//         return closestSlot;
//     }

//     /**
//      * Release a booked slot (for cancellations)
//      */
//     async releaseSlot(slotId: string) {
//         await this.slotRepo.update(slotId, {
//             isBooked: false,
//             userId: null,
//             status: appointment_status.AVAILABLE,
//         });

//         // Invalidate cache
//         const slot = await this.slotRepo.findOne({ where: { id: slotId } });
//         if (slot) {
//             await this.redis.del(`slots:${slot.appointmentDayId}`);
//         }
//     }
// }

// // ============================================
// // 3. RECURRING APPOINTMENT SERVICE (Complete)
// // ============================================

// @Injectable()
// export class RecurringAppointmentService {
//     private readonly logger = new Logger(RecurringAppointmentService.name);

//     constructor(
//         @InjectRepository(RecurringAppointmentEntity)
//         private recurringRepo: Repository<RecurringAppointmentEntity>,
        
//         @InjectRepository(RecurringPatternEntity)
//         private patternRepo: Repository<RecurringPatternEntity>,
        
//         @InjectRepository(AppointmentEntity)
//         private appointmentRepo: Repository<AppointmentEntity>,
        
//         @InjectRepository(DoctorLeaveEntity)
//         private leaveRepo: Repository<DoctorLeaveEntity>,
        
//         @InjectQueue('recurring-generation') 
//         private queue: Queue,
        
//         private slotService: AppointmentSlotService,
//     ) {}

//     /**
//      * Create recurring appointment with initial 3 instances
//      */
//     async createRecurring(dto: CreateRecurringAppointmentDto) {
//         this.logger.log(`Creating recurring appointment for user ${dto.userId}`);

//         // 1. Validate first slot
//         const firstSlot = await this.slotService.findOrReserveSlot(
//             dto.preferredDate,
//             dto.preferredStartTime,
//             dto.duration || 30,
//             dto.doctorId,
//             dto.clinicId,
//         );

//         if (!firstSlot) {
//             throw new BadRequestException(
//                 `No available slot on ${dto.preferredDate.toDateString()} at ${dto.preferredStartTime}`
//             );
//         }

//         // 2. Create or get pattern
//         const pattern = await this.createOrGetPattern({
//             frequency: dto.frequency,
//             interval: dto.interval,
//             daysOfWeek: dto.daysOfWeek || [],
//             timezone: dto.timezone || 'UTC',
//         });

//         // 3. Calculate end time
//         const endTime = this.calculateEndTime(
//             dto.preferredStartTime, 
//             dto.duration || 30
//         );

//         // 4. Create recurring series
//         const recurring = await this.recurringRepo.save({
//             userId: dto.userId,
//             clinicId: dto.clinicId,
//             doctorId: dto.doctorId,
//             patternId: pattern.id,
//             preferredStartTime: dto.preferredStartTime,
//             preferredEndTime: endTime,
//             appointmentType: dto.appointmentType,
//             notes: dto.notes,
//             startDate: dto.preferredDate,
//             endDate: dto.endDate,
//             autoReschedule: dto.autoReschedule ?? false,
//             notifyOnConflict: dto.notifyOnConflict ?? true,
//             lastGeneratedDate: dto.preferredDate,
//             totalOccurrences: 0,
//         });

//         // 5. Create first appointment
//         await this.slotService.bookSlot(firstSlot.id, dto.userId);
        
//         const firstAppointment = await this.appointmentRepo.save({
//             slotId: firstSlot.id,
//             userId: dto.userId,
//             doctorId: dto.doctorId,
//             clinicId: dto.clinicId,
//             recurringAppointmentId: recurring.id,
//             occurrenceNumber: 1,
//             originalScheduledDate: dto.preferredDate,
//             isRecurring: true,
//             appointmentType: dto.appointmentType,
//             notes: dto.notes,
//             status: appointment_status.CONFIRMED,
//         });

//         // Update series
//         await this.recurringRepo.update(recurring.id, {
//             totalOccurrences: 1,
//         });

//         // 6. Generate next 2 occurrences in background
//         await this.queue.add('generate-recurring-occurrences', {
//             recurringId: recurring.id,
//             count: 2,
//         }, {
//             priority: 7,
//         });

//         this.logger.log(`Created recurring series ${recurring.id} with first appointment`);

//         return {
//             series: recurring,
//             firstAppointment,
//         };
//     }

//     /**
//      * ⭐ MISSING: Create or get pattern
//      */
//     private async createOrGetPattern(data: {
//         frequency: string;
//         interval: number;
//         daysOfWeek: number[];
//         timezone: string;
//     }) {
//         let pattern = await this.patternRepo.findOne({
//             where: {
//                 frequency: data.frequency as any,
//                 interval: data.interval,
//                 // Note: Can't directly compare arrays in TypeORM, so we'll create new
//             },
//         });

//         if (!pattern) {
//             pattern = await this.patternRepo.save({
//                 frequency: data.frequency as any,
//                 interval: data.interval,
//                 daysOfWeek: data.daysOfWeek,
//                 timezone: data.timezone,
//                 isActive: true,
//             });
//         }

//         return pattern;
//     }

//     /**
//      * Generate next N occurrences with conflict detection
//      */
//     async generateNextOccurrences(recurringId: string, count: number) {
//         const recurring = await this.recurringRepo.findOne({
//             where: { id: recurringId },
//             relations: ['pattern'],
//         });

//         if (!recurring || !recurring.isActive) {
//             this.logger.warn(`Recurring ${recurringId} not found or inactive`);
//             return { created: [], skipped: [], rescheduled: [] };
//         }

//         const results = {
//             created: [],
//             skipped: [],
//             rescheduled: [],
//         };

//         let currentDate = recurring.lastGeneratedDate || recurring.startDate;
//         let generatedCount = 0;

//         // Get doctor's leave periods for next 90 days
//         const futureDate = new Date(currentDate);
//         futureDate.setDate(futureDate.getDate() + 90);
        
//         const doctorLeaves = await this.leaveRepo.find({
//             where: {
//                 doctorId: recurring.doctorId,
//                 startDate: Between(currentDate, futureDate),
//                 isApproved: true,
//             },
//         });

//         while (generatedCount < count) {
//             const nextDate = this.getNextDate(recurring, currentDate, doctorLeaves);
//             if (!nextDate) {
//                 break;
//             }

//             const occ = await this.generateNextOccurrence(recurring, nextDate, doctorLeaves);
//             if (occ) {
//                 results.created.push(occ);
//                 generatedCount += 1;
//             } else {
//                 results.skipped.push(nextDate);
//             }

//             currentDate = nextDate;
//         }

//         return results;
//     }
// }