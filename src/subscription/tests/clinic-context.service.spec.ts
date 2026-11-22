import { Test, TestingModule } from '@nestjs/testing';
import { ClinicContextService } from '../clinic-context.service';
import { DataSource } from 'typeorm';
import { role_type } from 'src/common/enum/all.enum';

describe('ClinicContextService', () => {
  let service: ClinicContextService;
  let dataSource: any;
  let queryBuilder: any;

  beforeEach(async () => {
    queryBuilder = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getRawOne: jest.fn(),
    };

    dataSource = {
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ClinicContextService,
        {
          provide: DataSource,
          useValue: dataSource,
        },
      ],
    }).compile();

    service = module.get<ClinicContextService>(ClinicContextService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('resolveFromBranch', () => {
    it('should return clinic_id when branch exists', async () => {
      queryBuilder.getRawOne.mockResolvedValue({ clinic_id: 'clinic-123' });
      const result = await service.resolveFromBranch('branch-123');
      expect(result).toBe('clinic-123');
      expect(queryBuilder.from).toHaveBeenCalledWith('clinic_branch', 'cb');
      expect(queryBuilder.where).toHaveBeenCalledWith('cb.id = :branchId', {
        branchId: 'branch-123',
      });
    });

    it('should return null when branch does not exist', async () => {
      queryBuilder.getRawOne.mockResolvedValue(null);
      const result = await service.resolveFromBranch('branch-123');
      expect(result).toBeNull();
    });
  });

  describe('resolveFromOwner', () => {
    it('should return id when owner exists', async () => {
      queryBuilder.getRawOne.mockResolvedValue({ id: 'clinic-123' });
      const result = await service.resolveFromOwner('user-123');
      expect(result).toBe('clinic-123');
      expect(queryBuilder.from).toHaveBeenCalledWith('clinic', 'c');
      expect(queryBuilder.innerJoin).toHaveBeenCalledWith(
        'clinic_owner',
        'co',
        'c.owner_id = co.id',
      );
      expect(queryBuilder.where).toHaveBeenCalledWith('co.user_id = :userId', {
        userId: 'user-123',
      });
    });

    it('should return null when owner does not exist', async () => {
      queryBuilder.getRawOne.mockResolvedValue(null);
      const result = await service.resolveFromOwner('user-123');
      expect(result).toBeNull();
    });
  });

  describe('resolveFromDoctor', () => {
    it('should return clinic_id from primary branch', async () => {
      queryBuilder.getRawOne.mockResolvedValueOnce({
        clinic_id: 'clinic-primary',
      });
      const result = await service.resolveFromDoctor('doctor-123');
      expect(result).toBe('clinic-primary');
      expect(queryBuilder.from).toHaveBeenCalledWith('doctor', 'd');
      expect(queryBuilder.innerJoin).toHaveBeenCalledWith(
        'clinic_branch',
        'cb',
        'cb.id = d.primary_branch_id',
      );
    });

    it('should return clinic_id from association if primary branch not found', async () => {
      queryBuilder.getRawOne
        .mockResolvedValueOnce(null) // primary branch
        .mockResolvedValueOnce({ clinic_id: 'clinic-assoc' }); // association branch

      const result = await service.resolveFromDoctor('doctor-123');
      expect(result).toBe('clinic-assoc');
      expect(queryBuilder.from).toHaveBeenCalledWith(
        'doctor_branch_associations',
        'dba',
      );
    });

    it('should return null if no branch found', async () => {
      queryBuilder.getRawOne.mockResolvedValue(null);
      const result = await service.resolveFromDoctor('doctor-123');
      expect(result).toBeNull();
    });
  });

  describe('resolveFromStaffUser', () => {
    it('should return clinic_id from clinic_staff', async () => {
      queryBuilder.getRawOne.mockResolvedValueOnce({
        clinic_id: 'clinic-staff',
      });
      const result = await service.resolveFromStaffUser(
        'user-123',
        role_type.NURSE,
      );
      expect(result).toBe('clinic-staff');
    });

    it('should return clinic_id from clinic_member if not in clinic_staff', async () => {
      queryBuilder.getRawOne
        .mockResolvedValueOnce(null) // clinic_staff
        .mockResolvedValueOnce({ clinic_id: 'clinic-member' }); // clinic_member

      const result = await service.resolveFromStaffUser(
        'user-123',
        role_type.RECEPTIONIST,
      );
      expect(result).toBe('clinic-member');
    });

    it('should try doctor branches if role is DOCTOR', async () => {
      queryBuilder.getRawOne
        .mockResolvedValueOnce(null) // clinic_staff
        .mockResolvedValueOnce(null) // clinic_member
        .mockResolvedValueOnce({ clinic_id: 'clinic-doctor-primary' }); // doctor primary

      const result = await service.resolveFromStaffUser(
        'user-123',
        role_type.DOCTOR,
      );
      expect(result).toBe('clinic-doctor-primary');
    });

    it('should return null if nothing matches', async () => {
      queryBuilder.getRawOne.mockResolvedValue(null);
      const result = await service.resolveFromStaffUser(
        'user-123',
        role_type.NURSE,
      );
      expect(result).toBeNull();
    });
  });
});
