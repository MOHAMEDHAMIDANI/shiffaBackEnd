import { Test, TestingModule } from '@nestjs/testing';
import { SubscriptionLifecycleService } from '../subscription-lifecycle.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ClinicSubscriptionEntity } from '../entity/clinic_subscription.entity';
import { JobExecutionLogEntity } from '../entity/job_execution_log.entity';
import { PlanService } from '../plan.service';
import { ClinicContextService } from '../clinic-context.service';
import { SubscriptionStatus } from 'src/common/enum/all.enum';
import { NotFoundException } from '@nestjs/common';

describe('SubscriptionLifecycleService', () => {
  let service: SubscriptionLifecycleService;
  let subscriptionRepo: any;
  let planService: any;
  let queryBuilder: any;

  beforeEach(async () => {
    queryBuilder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      whereInIds: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 0 }),
    };

    subscriptionRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    };

    planService = {};

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SubscriptionLifecycleService,
        {
          provide: getRepositoryToken(ClinicSubscriptionEntity),
          useValue: subscriptionRepo,
        },
        {
          provide: getRepositoryToken(JobExecutionLogEntity),
          useValue: {},
        },
        {
          provide: PlanService,
          useValue: planService,
        },
        {
          provide: ClinicContextService,
          useValue: {},
        },
      ],
    }).compile();

    service = module.get<SubscriptionLifecycleService>(
      SubscriptionLifecycleService,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('markPaidForOneYear', () => {
    it('should throw NotFoundException if no subscription exists', async () => {
      subscriptionRepo.findOne.mockResolvedValue(null);

      await expect(service.markPaidForOneYear('clinic-123')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('checkAndUpdateExpiredSubscriptions', () => {
    it('should bulk update expired and grace subscriptions', async () => {
      const now = new Date();

      const subExpired = {
        id: 'sub-1',
        status: SubscriptionStatus.ACTIVE,
        endDate: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000), // 10 days ago
        gracePeriodDays: 7, // It's past grace period
      };

      const subGrace = {
        id: 'sub-2',
        status: SubscriptionStatus.ACTIVE,
        endDate: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000), // 2 days ago
        gracePeriodDays: 7, // Still in grace period
      };

      subscriptionRepo.find
        .mockResolvedValueOnce([subExpired, subGrace])
        .mockResolvedValueOnce([]);
      queryBuilder.execute.mockResolvedValue({ affected: 1 }); // Mock trial update affected

      const processedCount = await service.checkAndUpdateExpiredSubscriptions();

      // Expect to be partitioned properly
      expect(queryBuilder.update).toHaveBeenCalledWith(
        ClinicSubscriptionEntity,
      );
      expect(queryBuilder.set).toHaveBeenCalledWith({
        status: SubscriptionStatus.EXPIRED,
      });
      expect(queryBuilder.whereInIds).toHaveBeenCalledWith(['sub-1']);

      expect(queryBuilder.set).toHaveBeenCalledWith({
        status: SubscriptionStatus.GRACE,
      });
      expect(queryBuilder.whereInIds).toHaveBeenCalledWith(['sub-2']);

      expect(processedCount).toBe(3); // 1 expired + 1 grace + 1 trial update (mocked)
    });
  });
});
