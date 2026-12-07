import { Test, TestingModule } from '@nestjs/testing';
import { OnboardingService } from './onboarding.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import {
  ConflictException,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { Role, OnboardingStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';

describe('OnboardingService', () => {
  let service: OnboardingService;
  let prisma: any;
  let jwtService: any;

  const validPassword = 'SecurePassword123!';

  const baseDto = {
    fullName: 'K. A. Sunil Shantha Perera',
    email: 'sunil.perera@construction.lk',
    phone: '0771234567',
    nic: '198512345678',
    password: validPassword,
    companyName: 'Perera Builders (Pvt) Ltd',
    address: '123 Galle Road, Colombo 03',
    designation: 'Managing Director & Owner',
    emergencyContact: '0719876543',
  };

  beforeEach(async () => {
    prisma = {
      $transaction: jest.fn((callback) => callback(prisma)),
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      ownerDetail: {
        findUnique: jest.fn(),
        create: jest.fn(),
        upsert: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      company: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      onboardingDraft: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
      },
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mocked-onboarding-jwt-token'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OnboardingService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwtService },
      ],
    }).compile();

    service = module.get<OnboardingService>(OnboardingService);
  });

  describe('canonicalizePhone helper', () => {
    it('should format 10-digit 07XXXXXXXX to +947XXXXXXXX', () => {
      expect(service.canonicalizePhone('0771234567')).toBe('+94771234567');
      expect(service.canonicalizePhone('0712345678')).toBe('+94712345678');
    });

    it('should format 11-digit 94XXXXXXXXX to +94XXXXXXXXX', () => {
      expect(service.canonicalizePhone('94771234567')).toBe('+94771234567');
    });

    it('should preserve +94XXXXXXXXX format', () => {
      expect(service.canonicalizePhone('+94771234567')).toBe('+94771234567');
    });
  });

  describe('saveOwnerDetails (Scenario: An Owner saves Step 1)', () => {
    it('should successfully bootstrap initial Master Owner when no master owner exists', async () => {
      // No existing master owner in DB
      prisma.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

      const createdUser = {
        id: 'new-owner-uuid-1',
        fullName: baseDto.fullName,
        email: baseDto.email.toLowerCase(),
        phone: '+94771234567',
        nic: baseDto.nic,
        role: Role.OWNER,
        isMasterOwner: true,
        passwordHash: 'hashed-password-123',
      };
      prisma.user.create.mockResolvedValue(createdUser);

      const createdOwnerDetail = {
        id: 'owner-detail-uuid-1',
        userId: createdUser.id,
        companyName: baseDto.companyName,
        designation: baseDto.designation,
        emergencyContact: '+94719876543',
        address: baseDto.address,
      };
      prisma.ownerDetail.upsert.mockResolvedValue(createdOwnerDetail);

      const createdDraft = {
        id: 'draft-uuid-1',
        userId: createdUser.id,
        email: createdUser.email,
        step: 1,
        status: OnboardingStatus.IN_PROGRESS,
        data: {
          step: 1,
          fullName: baseDto.fullName,
          email: createdUser.email,
          phone: '+94771234567',
          nic: baseDto.nic,
          isMasterOwner: true,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      prisma.onboardingDraft.findFirst.mockResolvedValue(null);
      prisma.onboardingDraft.create.mockResolvedValue(createdDraft);
      prisma.refreshToken.create.mockResolvedValue({ id: 'rt-uuid-1' });

      const result = await service.saveOwnerDetails(baseDto, undefined, '127.0.0.1', 'JestTestRunner');

      expect(result.success).toBe(true);
      expect(result.step).toBe(1);
      expect(result.status).toBe(OnboardingStatus.IN_PROGRESS);
      expect(result.owner.isMasterOwner).toBe(true);
      expect(result.owner.role).toBe(Role.OWNER);
      expect(result.tokens.accessToken).toBe('mocked-onboarding-jwt-token');

      // Verify User was created with isMasterOwner: true
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'sunil.perera@construction.lk',
            phone: '+94771234567',
            nic: '198512345678',
            role: Role.OWNER,
            isMasterOwner: true,
          }),
        }),
      );

      // Verify audit log recorded
      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: 'OWNER_CREATED',
            resource: 'onboarding',
          }),
        }),
      );
    });

    it('should reject unauthenticated owner creation when a Master Owner already exists', async () => {
      // Existing master owner found
      prisma.user.findFirst.mockResolvedValueOnce({
        id: 'existing-master-owner-id',
        email: 'master@construction.lk',
        isMasterOwner: true,
      });

      await expect(
        service.saveOwnerDetails(baseDto, undefined),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should reject owner onboarding action by a non-Owner authenticated caller (privilege escalation prevention)', async () => {
      prisma.user.findFirst.mockResolvedValueOnce({ id: 'master-owner' });
      prisma.user.findUnique.mockResolvedValue({
        id: 'supervisor-user-id',
        role: Role.SITE_SUPERVISOR, // Non-owner
      });

      await expect(
        service.saveOwnerDetails(baseDto, { userId: 'supervisor-user-id', role: 'SITE_SUPERVISOR' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should not overwrite credentials or role when an authenticated Owner updates their draft', async () => {
      const existingOwner = {
        id: 'auth-owner-id',
        email: baseDto.email.toLowerCase(),
        phone: '+94771112233',
        nic: '198011122233',
        passwordHash: 'original-secret-hash',
        role: Role.OWNER,
        isMasterOwner: true,
      };

      prisma.user.findFirst.mockResolvedValueOnce(existingOwner);
      prisma.user.findUnique.mockResolvedValue(existingOwner);
      prisma.ownerDetail.upsert.mockResolvedValue({ id: 'detail-1' });
      prisma.onboardingDraft.findFirst.mockResolvedValue({
        id: 'draft-1',
        userId: existingOwner.id,
        step: 1,
        status: OnboardingStatus.IN_PROGRESS,
      });
      prisma.onboardingDraft.update.mockResolvedValue({
        id: 'draft-1',
        step: 1,
        status: OnboardingStatus.IN_PROGRESS,
        data: {},
      });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.saveOwnerDetails(
        {
          ...baseDto,
          password: 'AttemptedNewPassword123!', // Should NOT overwrite credentials
        },
        { userId: existingOwner.id, role: Role.OWNER },
      );

      expect(result.success).toBe(true);
      // User update should NOT have been called with new credentials
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(result.owner.role).toBe(Role.OWNER);
      expect(result.owner.isMasterOwner).toBe(true);
    });

    it('should throw generic ConflictException if an unauthenticated registration conflicts with existing account', async () => {
      // No master owner yet, but an existing user shares phone/email/nic
      prisma.user.findFirst
        .mockResolvedValueOnce(null) // no master owner
        .mockResolvedValueOnce({ id: 'some-user', email: baseDto.email.toLowerCase() }); // account conflict

      await expect(service.saveOwnerDetails(baseDto, undefined)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('getDraft (Scenario: Resume progress / Resume after logout)', () => {
    it('should resume progress when an authenticated owner calls getDraft', async () => {
      const userId = 'logged-in-owner-uuid';
      const user = {
        id: userId,
        fullName: 'Sunil Shantha Perera',
        email: 'sunil@construction.lk',
        phone: '+94771234567',
        nic: '198512345678',
        role: Role.OWNER,
        isMasterOwner: true,
        ownerDetail: {
          id: 'detail-uuid',
          companyName: 'Perera Builders',
        },
      };
      prisma.user.findUnique.mockResolvedValue(user);

      const draft = {
        id: 'draft-uuid-1',
        userId,
        step: 1,
        status: OnboardingStatus.IN_PROGRESS,
        data: {
          step: 1,
          fullName: 'Sunil Shantha Perera',
          email: 'sunil@construction.lk',
          phone: '+94771234567',
          nic: '198512345678',
          isMasterOwner: true,
          companyName: 'Perera Builders',
        },
        createdAt: new Date('2026-10-29T10:00:00Z'),
        updatedAt: new Date('2026-10-29T10:05:00Z'),
      };
      prisma.onboardingDraft.findFirst.mockResolvedValue(draft);

      const result = await service.getDraft(userId);

      expect(result.success).toBe(true);
      expect(result.step).toBe(1);
      expect(result.status).toBe(OnboardingStatus.IN_PROGRESS);
      expect(result.owner?.fullName).toBe('Sunil Shantha Perera');
      expect(result.owner?.isMasterOwner).toBe(true);
      expect(result.draft.data).toEqual(draft.data);
    });

    it('should throw UnauthorizedException when authenticatedUserId is missing', async () => {
      await expect(service.getDraft('')).rejects.toThrow(UnauthorizedException);
    });

    it('should throw NotFoundException when no draft exists', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-no-draft' });
      prisma.onboardingDraft.findFirst.mockResolvedValue(null);

      await expect(service.getDraft('user-no-draft')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('Full Scenario: Resume After Logout', () => {
    it('should allow owner to save draft, simulate logout, and resume draft upon re-authentication', async () => {
      // 1. Initial Step 1 Save (no master owner)
      prisma.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
      const ownerUser = {
        id: 'persisted-owner-uuid',
        fullName: baseDto.fullName,
        email: baseDto.email.toLowerCase(),
        phone: '+94771234567',
        nic: baseDto.nic,
        role: Role.OWNER,
        isMasterOwner: true,
        passwordHash: await bcrypt.hash(validPassword, 10),
      };
      prisma.user.create.mockResolvedValue(ownerUser);
      prisma.ownerDetail.upsert.mockResolvedValue({
        id: 'detail-id-1',
        userId: ownerUser.id,
      });

      const storedDraft = {
        id: 'persisted-draft-uuid',
        userId: ownerUser.id,
        email: ownerUser.email,
        step: 1,
        status: OnboardingStatus.IN_PROGRESS,
        data: {
          step: 1,
          fullName: baseDto.fullName,
          email: ownerUser.email,
          phone: '+94771234567',
          nic: baseDto.nic,
          isMasterOwner: true,
          companyName: baseDto.companyName,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      prisma.onboardingDraft.findFirst.mockResolvedValue(null);
      prisma.onboardingDraft.create.mockResolvedValue(storedDraft);
      prisma.refreshToken.create.mockResolvedValue({});

      const saveResponse = await service.saveOwnerDetails(baseDto);
      expect(saveResponse.success).toBe(true);
      expect(saveResponse.step).toBe(1);

      // 2. Simulate Logout (session ended)
      // 3. User Logs Back In -> Receives new JWT token with sub: ownerUser.id
      // 4. User requests GET /onboarding/draft using authenticated token
      prisma.user.findUnique.mockResolvedValue({
        ...ownerUser,
        ownerDetail: { id: 'detail-id-1', companyName: baseDto.companyName },
      });
      prisma.onboardingDraft.findFirst.mockResolvedValue(storedDraft);

      const resumeResponse = await service.getDraft(ownerUser.id);

      expect(resumeResponse.success).toBe(true);
      expect(resumeResponse.step).toBe(1);
      expect(resumeResponse.status).toBe(OnboardingStatus.IN_PROGRESS);
      expect(resumeResponse.owner?.id).toBe(ownerUser.id);
      expect(resumeResponse.owner?.isMasterOwner).toBe(true);
      expect((resumeResponse.draft.data as any)?.companyName).toBe(baseDto.companyName);
    });
  });

  describe('Company Profile API (BE-10: saveCompanyProfile & updateCompanyProfile)', () => {
    const ownerUser = {
      id: 'owner-user-1',
      email: 'owner@lankacivil.lk',
      fullName: 'Sunil Perera',
      phone: '+94771234567',
      nic: '198512345678',
      role: Role.OWNER,
      isMasterOwner: true,
    };

    const validCompanyDto = {
      companyName: 'Lanka Civil Works (Pvt) Ltd',
      businessType: 'Private Limited',
      businessEmail: 'info@lankacivil.lk',
      businessPhone: '0112345678',
      website: 'https://lankacivil.lk',
      address: 'No. 45, High Level Road, Nugegoda',
      city: 'Nugegoda',
      district: 'Colombo',
      postalCode: '10250',
      registrationNumber: 'PV 00123456',
      tinNumber: '197512345-0000',
      vatNumber: '197512345-7000',
      epfNumber: 'A/001234',
      etfNumber: 'A/001234',
      currency: 'LKR',
      financialYear: 'APRIL_TO_MARCH',
    };

    it('should create company profile, sync draft step 2 while preserving step 1 data, and record audit log', async () => {
      prisma.user.findUnique.mockResolvedValue(ownerUser);
      prisma.company.findUnique.mockResolvedValue(null);
      prisma.company.findFirst.mockResolvedValue(null);
      prisma.company.create.mockImplementation(({ data }: any) => ({
        id: 'company-uuid-100',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));
      prisma.onboardingDraft.findFirst.mockResolvedValue({
        id: 'draft-uuid-100',
        userId: ownerUser.id,
        step: 1,
        status: OnboardingStatus.IN_PROGRESS,
        data: {
          step: 1,
          fullName: 'Sunil Perera',
          email: 'owner@lankacivil.lk',
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      prisma.onboardingDraft.update.mockImplementation(({ data }: any) => ({
        id: 'draft-uuid-100',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const result = await service.saveCompanyProfile(
        validCompanyDto,
        ownerUser.id,
        '127.0.0.1',
        'JestTest',
      );

      expect(result.success).toBe(true);
      expect(result.step).toBe(2);
      expect(result.status).toBe(OnboardingStatus.IN_PROGRESS);
      expect(result.company.companyName).toBe('Lanka Civil Works (Pvt) Ltd');
      expect(result.company.businessPhone).toBe('+94112345678');
      expect(result.company.registrationNumber).toBe('PV 00123456');
      expect(result.company.tinNumber).toBe('197512345-0000');
      expect(result.company.epfNumber).toBe('A/001234');
      expect(result.company.etfNumber).toBe('A/001234');
      expect(result.company.currency).toBe('LKR');
      expect(result.company.financialYear).toBe('APRIL_TO_MARCH');
      expect(result.company.financialYearStartMonth).toBe(4);
      expect(result.company.financialYearEndMonth).toBe(3);

      // Step 1 fields preserved + Step 2 company data stored inside draft
      expect(result.draft.step).toBe(2);
      expect((result.draft.data as any).fullName).toBe('Sunil Perera');
      expect((result.draft.data as any).company.registrationNumber).toBe('PV 00123456');

      expect(prisma.ownerDetail.updateMany).toHaveBeenCalledWith({
        where: { userId: ownerUser.id },
        data: { companyName: 'Lanka Civil Works (Pvt) Ltd' },
      });
      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: ownerUser.id,
            action: 'COMPANY_PROFILE_CREATED',
            resource: 'onboarding',
          }),
        }),
      );
    });

    it('should allow saving company profile with optional statutory fields empty and default currency & financialYear', async () => {
      prisma.user.findUnique.mockResolvedValue(ownerUser);
      prisma.company.findUnique.mockResolvedValue(null);
      prisma.company.findFirst.mockResolvedValue(null);
      prisma.company.create.mockImplementation(({ data }: any) => ({
        id: 'company-uuid-101',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));
      prisma.onboardingDraft.findFirst.mockResolvedValue(null);
      prisma.onboardingDraft.create.mockImplementation(({ data }: any) => ({
        id: 'draft-uuid-101',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const result = await service.saveCompanyProfile(
        {
          companyName: 'Small Scale Contractors',
          address: '44 Main Street, Gampaha',
          regNo: 'W/12345',
        },
        ownerUser.id,
      );

      expect(result.company.registrationNumber).toBe('W/12345');
      expect(result.company.tinNumber).toBeNull();
      expect(result.company.vatNumber).toBeNull();
      expect(result.company.epfNumber).toBeNull();
      expect(result.company.etfNumber).toBeNull();
      expect(result.company.currency).toBe('LKR');
      expect(result.company.financialYear).toBe('APRIL_TO_MARCH');
      expect(result.company.financialYearStartMonth).toBe(4);
      expect(result.company.financialYearEndMonth).toBe(3);
    });

    it('should update existing company profile after save (PUT update after save) and clear emptied optional fields', async () => {
      const existingCompany = {
        id: 'company-uuid-100',
        ownerId: ownerUser.id,
        companyName: 'Old Name Builders',
        address: 'Old Address Colombo',
        registrationNumber: 'PV 00123456',
        tinNumber: '197512345',
        vatNumber: '197512345-7000',
        epfNumber: 'A/001234',
        etfNumber: 'A/001234',
        currency: 'LKR',
        financialYear: 'APRIL_TO_MARCH',
        financialYearStartMonth: 4,
        financialYearEndMonth: 3,
      };

      prisma.user.findUnique.mockResolvedValue(ownerUser);
      prisma.company.findUnique.mockResolvedValue(existingCompany);
      prisma.company.findFirst.mockResolvedValue(null);
      prisma.company.update.mockImplementation(({ data }: any) => ({
        ...existingCompany,
        ...data,
        updatedAt: new Date(),
      }));
      prisma.onboardingDraft.findFirst.mockResolvedValue({
        id: 'draft-uuid-100',
        userId: ownerUser.id,
        step: 2,
        status: OnboardingStatus.IN_PROGRESS,
        data: { step: 2, company: { companyName: 'Old Name Builders' } },
      });
      prisma.onboardingDraft.update.mockImplementation(({ data }: any) => ({
        id: 'draft-uuid-100',
        ...data,
      }));

      const result = await service.updateCompanyProfile(
        {
          companyName: 'Updated Civil Engineering (Pvt) Ltd',
          address: '89 Nawala Road, Rajagiriya',
          registrationNumber: 'PV 00123456',
          currency: 'USD',
          financialYear: 'JANUARY_TO_DECEMBER',
        },
        ownerUser.id,
      );

      expect(result.success).toBe(true);
      expect(result.message).toContain('updated successfully');
      expect(result.company.companyName).toBe('Updated Civil Engineering (Pvt) Ltd');
      expect(result.company.tinNumber).toBeNull();
      expect(result.company.epfNumber).toBeNull();
      expect(result.company.currency).toBe('USD');
      expect(result.company.financialYear).toBe('JANUARY_TO_DECEMBER');
      expect(result.company.financialYearStartMonth).toBe(1);
      expect(result.company.financialYearEndMonth).toBe(12);
      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: 'COMPANY_PROFILE_UPDATED',
          }),
        }),
      );
    });

    it('should throw NotFoundException on PUT /onboarding/company when company has not been created yet', async () => {
      prisma.user.findUnique.mockResolvedValue(ownerUser);
      prisma.company.findUnique.mockResolvedValue(null);

      await expect(
        service.updateCompanyProfile(validCompanyDto, ownerUser.id),
      ).rejects.toThrow(NotFoundException);
    });

    it('should reject non-Owner accounts with ForbiddenException', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'pm-user-1',
        role: Role.PROJECT_MANAGER,
      });

      await expect(
        service.saveCompanyProfile(validCompanyDto, 'pm-user-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should reject mismatched regNo and registrationNumber with field-level BadRequestException', async () => {
      try {
        await service.saveCompanyProfile(
          {
            ...validCompanyDto,
            registrationNumber: 'PV 00123456',
            regNo: 'PV 00999999',
          },
          ownerUser.id,
        );
        fail('Expected BadRequestException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        const body = err.getResponse();
        expect(body.fieldErrors.regNo).toBeDefined();
      }
    });

    it('should reject conflicting statutory fields belonging to another company with field-level 409 Conflict', async () => {
      prisma.user.findUnique.mockResolvedValue(ownerUser);
      prisma.company.findUnique.mockResolvedValue(null);
      prisma.company.findFirst.mockResolvedValue({
        id: 'other-company',
        ownerId: 'other-owner',
        registrationNumber: 'PV 00123456',
        tinNumber: '197512345-0000',
        vatNumber: null,
        epfNumber: null,
        etfNumber: null,
      });

      try {
        await service.saveCompanyProfile(validCompanyDto, ownerUser.id);
        fail('Expected ConflictException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        const body = err.getResponse();
        expect(body.statusCode).toBe(409);
        expect(body.fieldErrors.registrationNumber).toBeDefined();
        expect(body.fieldErrors.tinNumber).toBeDefined();
      }
    });

    it('should map Prisma P2002 race condition to field-level 409 Conflict', async () => {
      prisma.user.findUnique.mockResolvedValue(ownerUser);
      prisma.company.findUnique.mockResolvedValue(null);
      prisma.company.findFirst.mockResolvedValue(null);
      const p2002Error: any = new Error('Unique constraint failed');
      p2002Error.code = 'P2002';
      p2002Error.meta = { target: ['epfNumber'] };
      prisma.company.create.mockRejectedValue(p2002Error);

      try {
        await service.saveCompanyProfile(validCompanyDto, ownerUser.id);
        fail('Expected ConflictException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        const body = err.getResponse();
        expect(body.statusCode).toBe(409);
        expect(body.fieldErrors.epfNumber).toBeDefined();
      }
    });
  });
});
