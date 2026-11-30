import { Test, TestingModule } from '@nestjs/testing';
import { AuthService, HTTP_STATUS_LOCKED } from './auth.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException, HttpException, BadRequestException, ConflictException } from '@nestjs/common';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: any;
  let jwtService: any;

  const mockPassword = 'SecurePassword123!';
  let passwordHash: string;

  const baseUser = {
    id: 'user-uuid-1',
    email: 'test@construction.lk',
    phone: '+94771234567',
    fullName: 'Test Engineer',
    role: 'PROJECT_MANAGER',
    failedLoginAttempts: 0,
    lockedUntil: null,
  };

  beforeAll(async () => {
    passwordHash = await bcrypt.hash(mockPassword, 10);
  });

  beforeEach(async () => {
    prisma = {
      $transaction: jest.fn((callback) => callback(prisma)),
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mock-signed-jwt-token'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwtService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('normalizePhone helper', () => {
    it('should generate Sri Lankan phone format variations from 07XXXXXXXX', () => {
      const candidates = service.normalizePhone('0771234567');
      expect(candidates).toContain('0771234567');
      expect(candidates).toContain('+94771234567');
      expect(candidates).toContain('94771234567');
    });

    it('should generate variations from +947XXXXXXXX', () => {
      const candidates = service.normalizePhone('+94771234567');
      expect(candidates).toContain('0771234567');
      expect(candidates).toContain('+94771234567');
      expect(candidates).toContain('94771234567');
    });
  });

  describe('login - Correct Login', () => {
    it('should authenticate successfully with email and return tokens + user info', async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...baseUser,
        passwordHash,
      });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.login({
        identifier: 'test@construction.lk',
        password: mockPassword,
      });

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'test@construction.lk' },
      });
      expect(jwtService.sign).toHaveBeenCalled();
      expect(prisma.refreshToken.create).toHaveBeenCalled();
      expect(result.accessToken).toBe('mock-signed-jwt-token');
      expect(result.refreshToken).toBeDefined();
      expect(result.user.email).toBe('test@construction.lk');
      expect(result.expiresIn).toBe(900);
    });

    it('should authenticate successfully with mobile phone (+94 format)', async () => {
      prisma.user.findFirst.mockResolvedValue({
        ...baseUser,
        passwordHash,
      });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.login({
        identifier: '+94771234567',
        password: mockPassword,
      });

      expect(prisma.user.findFirst).toHaveBeenCalled();
      expect(result.accessToken).toBe('mock-signed-jwt-token');
      expect(result.user.phone).toBe('+94771234567');
    });

    it('should authenticate successfully with mobile phone (07x format)', async () => {
      prisma.user.findFirst.mockResolvedValue({
        ...baseUser,
        passwordHash,
      });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.login({
        identifier: '0771234567',
        password: mockPassword,
      });

      expect(prisma.user.findFirst).toHaveBeenCalled();
      expect(result.accessToken).toBe('mock-signed-jwt-token');
    });

    it('should reset failedLoginAttempts if user had previous failed attempts', async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...baseUser,
        passwordHash,
        failedLoginAttempts: 3,
      });
      prisma.user.update.mockResolvedValue({});
      prisma.refreshToken.create.mockResolvedValue({});

      await service.login({
        identifier: 'test@construction.lk',
        password: mockPassword,
      });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: baseUser.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
    });
  });

  describe('login - Remember Me', () => {
    it('should set refresh token expiry to 7 days by default (rememberMe = false)', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });
      prisma.refreshToken.create.mockResolvedValue({});

      const beforeCall = Date.now();
      await service.login({
        identifier: 'test@construction.lk',
        password: mockPassword,
        rememberMe: false,
      });

      const createCall = prisma.refreshToken.create.mock.calls[0][0];
      const expiry = new Date(createCall.data.expiresAt).getTime();
      const diffDays = Math.round((expiry - beforeCall) / (1000 * 60 * 60 * 24));
      expect(diffDays).toBe(7);
    });

    it('should set refresh token expiry to 30 days when rememberMe is true', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });
      prisma.refreshToken.create.mockResolvedValue({});

      const beforeCall = Date.now();
      await service.login({
        identifier: 'test@construction.lk',
        password: mockPassword,
        rememberMe: true,
      });

      const createCall = prisma.refreshToken.create.mock.calls[0][0];
      const expiry = new Date(createCall.data.expiresAt).getTime();
      const diffDays = Math.round((expiry - beforeCall) / (1000 * 60 * 60 * 24));
      expect(diffDays).toBe(30);
    });
  });

  describe('login - Wrong Password & Lockout Flow', () => {
    it('should throw 401 and increment failedLoginAttempts on wrong password', async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...baseUser,
        passwordHash,
        failedLoginAttempts: 0,
      });
      prisma.user.update.mockResolvedValue({});

      await expect(
        service.login({
          identifier: 'test@construction.lk',
          password: 'WrongPassword!',
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: baseUser.id },
        data: {
          failedLoginAttempts: 1,
          lockedUntil: null,
        },
      });
    });

    it('should lock account and throw HTTP 423 on 5th consecutive failure', async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...baseUser,
        passwordHash,
        failedLoginAttempts: 4,
      });
      prisma.user.update.mockResolvedValue({});

      try {
        await service.login({
          identifier: 'test@construction.lk',
          password: 'WrongPassword!',
        });
        fail('Should have thrown an HttpException with 423');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HTTP_STATUS_LOCKED);
        expect(err.getResponse().error).toBe('Locked');
      }

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: baseUser.id },
          data: expect.objectContaining({
            failedLoginAttempts: 5,
            lockedUntil: expect.any(Date),
          }),
        }),
      );
    });

    it('should reject login immediately with 423 if account is currently locked', async () => {
      const futureDate = new Date(Date.now() + 10 * 60 * 1000); // locked for 10 more minutes
      prisma.user.findUnique.mockResolvedValue({
        ...baseUser,
        passwordHash,
        failedLoginAttempts: 5,
        lockedUntil: futureDate,
      });

      try {
        await service.login({
          identifier: 'test@construction.lk',
          password: mockPassword, // even with correct password
        });
        fail('Should have rejected with 423 Locked');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HTTP_STATUS_LOCKED);
        expect(err.getResponse().message).toContain('Account is temporarily locked');
      }
    });

    it('should allow login and clear lockout when lockout period has passed', async () => {
      const pastDate = new Date(Date.now() - 5 * 60 * 1000); // lockout expired 5 mins ago
      prisma.user.findUnique.mockResolvedValue({
        ...baseUser,
        passwordHash,
        failedLoginAttempts: 5,
        lockedUntil: pastDate,
      });
      prisma.user.update.mockResolvedValue({});
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.login({
        identifier: 'test@construction.lk',
        password: mockPassword,
      });

      expect(result.accessToken).toBeDefined();
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: baseUser.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
    });

    it('should throw 401 when user is not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login({
          identifier: 'unknown@construction.lk',
          password: mockPassword,
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw 400 when identifier is missing or empty', async () => {
      await expect(
        service.login({
          identifier: '',
          password: mockPassword,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('refreshTokens - Token Refresh & Rotation', () => {
    it('should refresh tokens, rotate the refresh token, and return new tokens', async () => {
      const futureExpiry = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-rec-1',
        tokenHash: 'hashed-old-token',
        userId: baseUser.id,
        isRevoked: false,
        expiresAt: futureExpiry,
        user: baseUser,
      });
      prisma.refreshToken.update.mockResolvedValue({});
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.refreshTokens({
        refreshToken: 'valid-raw-refresh-token',
      });

      expect(result.accessToken).toBe('mock-signed-jwt-token');
      expect(result.refreshToken).toBeDefined();
      expect(result.expiresIn).toBe(900);

      // Verify token rotation: old token is revoked
      expect(prisma.refreshToken.update).toHaveBeenCalledWith({
        where: { id: 'token-rec-1' },
        data: { isRevoked: true },
      });

      // Verify new token is stored
      expect(prisma.refreshToken.create).toHaveBeenCalled();
    });

    it('should throw 401 if refresh token is not found', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue(null);

      await expect(
        service.refreshTokens({ refreshToken: 'non-existent-token' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw 401 if refresh token is already revoked', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-rec-2',
        userId: baseUser.id,
        isRevoked: true,
        expiresAt: new Date(Date.now() + 100000),
        user: baseUser,
      });

      await expect(
        service.refreshTokens({ refreshToken: 'revoked-token' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw 401 if refresh token is expired', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-rec-3',
        isRevoked: false,
        expiresAt: new Date(Date.now() - 100000), // in the past
        user: baseUser,
      });

      await expect(
        service.refreshTokens({ refreshToken: 'expired-token' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw 423 if user is locked out when attempting to refresh', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-rec-4',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 100000),
        user: {
          ...baseUser,
          lockedUntil: new Date(Date.now() + 10 * 60 * 1000),
        },
      });

      try {
        await service.refreshTokens({ refreshToken: 'valid-token-locked-user' });
        fail('Should have thrown 423 Locked');
      } catch (err: any) {
        expect(err.getStatus()).toBe(HTTP_STATUS_LOCKED);
      }
    });
  });

  describe('logout - Session Revocation', () => {
    it('should revoke the refresh token and return success message', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-rec-to-logout',
        isRevoked: false,
      });
      prisma.refreshToken.update.mockResolvedValue({});

      const result = await service.logout({
        refreshToken: 'active-token-to-revoke',
      });

      expect(prisma.refreshToken.update).toHaveBeenCalledWith({
        where: { id: 'token-rec-to-logout' },
        data: { isRevoked: true },
      });
      expect(result.message).toBe('Logged out successfully');
    });
  });

  describe('register - Safe User Registration', () => {
    const validRegisterDto = {
      fullName: 'Kamal Silva',
      email: 'kamal.silva@construction.lk',
      phone: '0771234567',
      password: 'StrongPassword123',
      nic: '199212345678',
    };

    it('should successfully register a new user, hash password, create refresh token, and log audit event', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-reg-123',
        fullName: 'Kamal Silva',
        email: 'kamal.silva@construction.lk',
        phone: '+94771234567',
        nic: '199212345678',
        role: 'STAFF',
        roleApprovalStatus: 'PENDING',
        isMasterOwner: false,
        createdAt: new Date(),
      });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.register(
        validRegisterDto as any,
        '192.168.1.10',
        'Mozilla/5.0',
      );

      expect(prisma.user.findFirst).toHaveBeenCalled();
      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          fullName: 'Kamal Silva',
          email: 'kamal.silva@construction.lk',
          phone: '+94771234567',
          nic: '199212345678',
          role: 'STAFF',
          roleApprovalStatus: 'PENDING',
          isMasterOwner: false,
        }),
      });

      // Verify password was hashed and not plaintext
      const createCall = prisma.user.create.mock.calls[0][0];
      expect(createCall.data.passwordHash).toBeDefined();
      expect(createCall.data.passwordHash).not.toBe('StrongPassword123');
      const isMatch = await bcrypt.compare('StrongPassword123', createCall.data.passwordHash);
      expect(isMatch).toBe(true);

      // Verify tokens
      expect(result.statusCode).toBe(201);
      expect(result.accessToken).toBe('mock-signed-jwt-token');
      expect(result.refreshToken).toBeDefined();
      expect(result.user.email).toBe('kamal.silva@construction.lk');
      expect((result.user as any).passwordHash).toBeUndefined();

      // Verify audit log
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-reg-123',
          action: 'USER_REGISTERED',
          resource: 'auth',
          ipAddress: '192.168.1.10',
          userAgent: 'Mozilla/5.0',
        }),
      });
    });

    it('should accept mobile property in place of phone', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-reg-124',
        fullName: 'Kamal Silva',
        email: 'kamal.mobile@construction.lk',
        phone: '+94771234567',
        nic: '199212345679',
        role: 'STAFF',
        roleApprovalStatus: 'PENDING',
        isMasterOwner: false,
      });

      const result = await service.register({
        fullName: 'Kamal Silva',
        email: 'kamal.mobile@construction.lk',
        mobile: '0771234567',
        password: 'StrongPassword123',
      } as any);

      expect(result.statusCode).toBe(201);
      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          phone: '+94771234567',
        }),
      });
    });

    it('should store nic as null when NIC is not provided', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.user.create.mockImplementation(({ data }: any) => ({
        id: 'user-reg-125',
        ...data,
      }));

      const result = await service.register({
        fullName: 'Kamal Silva',
        email: 'kamal.nonic@construction.lk',
        phone: '0771234567',
        password: 'StrongPassword123',
      } as any);

      expect(result.statusCode).toBe(201);
      const createCall = prisma.user.create.mock.calls[0][0];
      expect(createCall.data.nic).toBeNull();
      expect(result.user.nic).toBeNull();
    });

    it('should reject registration when any role field is supplied (privilege escalation prevention)', async () => {
      await expect(
        service.register({
          ...validRegisterDto,
          role: Role.OWNER,
        } as any),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.register({
          ...validRegisterDto,
          role: Role.PROJECT_MANAGER,
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject registration when both phone and mobile are supplied with different values', async () => {
      await expect(
        service.register({
          ...validRegisterDto,
          phone: '0771234567',
          mobile: '0719876543',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('should accept registration when matching phone and mobile are both provided in different Sri Lankan formats', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.user.create.mockImplementation(({ data }: any) => ({
        id: 'user-reg-both',
        ...data,
      }));

      const result = await service.register({
        ...validRegisterDto,
        phone: '0771234567',
        mobile: '+94771234567',
      } as any);

      expect(result.statusCode).toBe(201);
      expect(result.user.phone).toBe('+94771234567');
    });

    it('should throw 400 BadRequestException when neither phone nor mobile is provided', async () => {
      await expect(
        service.register({
          fullName: 'Kamal Silva',
          email: 'test@construction.lk',
          password: 'StrongPassword123',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw 409 ConflictException when email is already registered', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'existing-1',
        email: 'kamal.silva@construction.lk',
        phone: '+94711111111',
        nic: '198011111111',
      });

      await expect(service.register(validRegisterDto as any)).rejects.toThrow(ConflictException);
      await expect(service.register(validRegisterDto as any)).rejects.toThrow(
        /Email is already registered/,
      );
    });

    it('should throw 409 ConflictException when mobile number is duplicate (normalized format)', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'existing-2',
        email: 'different@construction.lk',
        phone: '+94771234567', // Stored in canonical format
        nic: '198011111112',
      });

      // User submits as 0771234567
      await expect(service.register(validRegisterDto as any)).rejects.toThrow(ConflictException);
      await expect(service.register(validRegisterDto as any)).rejects.toThrow(
        /Mobile number is already registered/,
      );
    });

    it('should throw 409 ConflictException when NIC is already registered', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 'existing-3',
        email: 'different2@construction.lk',
        phone: '+94719999999',
        nic: '199212345678',
      });

      await expect(service.register(validRegisterDto as any)).rejects.toThrow(ConflictException);
      await expect(service.register(validRegisterDto as any)).rejects.toThrow(
        /NIC is already registered/,
      );
    });

    it('should catch Prisma P2002 unique constraint error and map to 409 ConflictException for email', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      const p2002Error: any = new Error('Unique constraint failed on the fields: (`email`)');
      p2002Error.code = 'P2002';
      p2002Error.meta = { target: ['email'] };
      prisma.user.create.mockRejectedValue(p2002Error);

      await expect(service.register(validRegisterDto as any)).rejects.toThrow(ConflictException);
      await expect(service.register(validRegisterDto as any)).rejects.toThrow(
        /Email is already registered/,
      );
    });

    it('should catch Prisma P2002 unique constraint error and map to 409 ConflictException for phone', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      const p2002Error: any = new Error('Unique constraint failed on the fields: (`phone`)');
      p2002Error.code = 'P2002';
      p2002Error.meta = { target: ['phone'] };
      prisma.user.create.mockRejectedValue(p2002Error);

      await expect(service.register(validRegisterDto as any)).rejects.toThrow(ConflictException);
      await expect(service.register(validRegisterDto as any)).rejects.toThrow(
        /Mobile number is already registered/,
      );
    });

    it('should catch Prisma P2002 unique constraint error and map to 409 ConflictException for NIC', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      const p2002Error: any = new Error('Unique constraint failed on the fields: (`nic`)');
      p2002Error.code = 'P2002';
      p2002Error.meta = { target: ['nic'] };
      prisma.user.create.mockRejectedValue(p2002Error);

      await expect(service.register(validRegisterDto as any)).rejects.toThrow(ConflictException);
      await expect(service.register(validRegisterDto as any)).rejects.toThrow(
        /NIC is already registered/,
      );
    });
  });

  describe('checkAvailability - Pre-registration Availability Check', () => {
    it('should throw 400 BadRequestException when no query parameters are provided', async () => {
      await expect(service.checkAvailability({} as any)).rejects.toThrow(BadRequestException);
    });

    it('should throw 400 BadRequestException when phone and mobile query parameters conflict', async () => {
      await expect(
        service.checkAvailability({ phone: '0771234567', mobile: '0719876543' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should return available: true when email is not registered', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.checkAvailability({ email: 'new.user@construction.lk' });

      expect(result.available).toBe(true);
      expect(result.email?.checked).toBe(true);
      expect(result.email?.available).toBe(true);
      expect(result.email?.message).toBe('Email address is available');
    });

    it('should return available: false when email is already in use', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });

      const result = await service.checkAvailability({ email: 'existing@construction.lk' });

      expect(result.available).toBe(false);
      expect(result.email?.checked).toBe(true);
      expect(result.email?.available).toBe(false);
      expect(result.email?.message).toBe('Email address is already registered');
    });

    it('should return available: true when mobile number is not registered', async () => {
      prisma.user.findFirst.mockResolvedValue(null);

      const result = await service.checkAvailability({ phone: '0771234567' });

      expect(result.available).toBe(true);
      expect(result.phone?.checked).toBe(true);
      expect(result.phone?.available).toBe(true);
      expect(result.phone?.message).toBe('Mobile number is available');
    });

    it('should return available: false when mobile number is already in use across formats', async () => {
      prisma.user.findFirst.mockResolvedValue({ id: 'user-phone' });

      const result = await service.checkAvailability({ mobile: '0771234567' });

      expect(result.available).toBe(false);
      expect(result.phone?.checked).toBe(true);
      expect(result.phone?.available).toBe(false);
      expect(result.phone?.message).toBe('Mobile number is already registered');
    });

    it('should return available: true when NIC is not registered', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.checkAvailability({ nic: '199512345678' });

      expect(result.available).toBe(true);
      expect(result.nic?.checked).toBe(true);
      expect(result.nic?.available).toBe(true);
      expect(result.nic?.message).toBe('NIC is available');
    });

    it('should check multiple parameters simultaneously and summarize unavailable fields', async () => {
      // Email is taken, phone is free
      prisma.user.findUnique.mockResolvedValue({ id: 'user-e' });
      prisma.user.findFirst.mockResolvedValue(null);

      const result = await service.checkAvailability({
        email: 'taken@construction.lk',
        phone: '0779999999',
      });

      expect(result.available).toBe(false);
      expect(result.email?.available).toBe(false);
      expect(result.phone?.available).toBe(true);
      expect(result.message).toContain('email');
    });
  });
});
