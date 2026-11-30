import {
  Injectable,
  UnauthorizedException,
  HttpException,
  BadRequestException,
  ConflictException,
  HttpStatus,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { LogoutDto } from './dto/logout.dto';
import { RegisterDto } from './dto/register.dto';
import { CheckAvailabilityDto } from './dto/check-availability.dto';
import { RegisterResponseDto } from './dto/register-response.dto';
import { AvailabilityResponseDto } from './dto/availability-response.dto';
import { Role, RoleApprovalStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';

export const HTTP_STATUS_LOCKED = 423;

@Injectable()
export class AuthService {
  private readonly MAX_FAILED_ATTEMPTS = 5;
  private readonly LOCKOUT_DURATION_MINUTES = 15;
  private readonly LOCKOUT_DURATION_MS = this.LOCKOUT_DURATION_MINUTES * 60 * 1000;

  // Lifetimes
  private readonly ACCESS_TOKEN_EXPIRY = '15m';
  private readonly ACCESS_TOKEN_EXPIRY_SECONDS = 900;
  private readonly REFRESH_TOKEN_STANDARD_DAYS = 7;
  private readonly REFRESH_TOKEN_REMEMBER_ME_DAYS = 30;

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  /**
   * Hashes a raw token using SHA-256 for secure database storage.
   */
  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Normalizes Sri Lankan phone numbers to account for common input variations
   * (e.g. 0771234567, +94771234567, 94771234567, 771234567).
   */
  normalizePhone(input: string): string[] {
    const cleaned = input.trim().replace(/[\s\-()]/g, '');
    const candidates = new Set<string>([cleaned]);

    if (cleaned.startsWith('0') && cleaned.length === 10) {
      candidates.add('+94' + cleaned.substring(1));
      candidates.add('94' + cleaned.substring(1));
      candidates.add(cleaned.substring(1));
    } else if (cleaned.startsWith('+94') && cleaned.length === 12) {
      candidates.add('0' + cleaned.substring(3));
      candidates.add(cleaned.substring(1));
      candidates.add(cleaned.substring(3));
    } else if (cleaned.startsWith('94') && cleaned.length === 11) {
      candidates.add('0' + cleaned.substring(2));
      candidates.add('+' + cleaned);
      candidates.add(cleaned.substring(2));
    } else if (/^[1-9][0-9]{8}$/.test(cleaned)) {
      candidates.add('0' + cleaned);
      candidates.add('+94' + cleaned);
      candidates.add('94' + cleaned);
    }

    return Array.from(candidates);
  }

  /**
   * Authenticates user via email or mobile phone, enforces lockout on repeated failures,
   * records audit logs, and issues access and refresh tokens.
   */
  async login(dto: LoginDto, ipAddress?: string, userAgent?: string) {
    const rawIdentifier = (dto.identifier || dto.email || dto.phone || '').trim();

    if (!rawIdentifier) {
      throw new BadRequestException('Email or mobile identifier is required');
    }

    // Determine query filter based on identifier format
    let user;
    if (rawIdentifier.includes('@')) {
      user = await this.prisma.user.findUnique({
        where: { email: rawIdentifier.toLowerCase() },
      });
    } else {
      const phoneCandidates = this.normalizePhone(rawIdentifier);
      user = await this.prisma.user.findFirst({
        where: {
          OR: [
            { email: rawIdentifier.toLowerCase() },
            { phone: { in: phoneCandidates } },
          ],
        },
      });
    }

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const now = new Date();

    // Check account lockout status
    if (user.lockedUntil) {
      if (user.lockedUntil > now) {
        const remainingMinutes = Math.ceil(
          (user.lockedUntil.getTime() - now.getTime()) / 60000,
        );
        throw new HttpException(
          {
            statusCode: HTTP_STATUS_LOCKED,
            error: 'Locked',
            message: `Account is temporarily locked due to repeated failed login attempts. Please try again after ${remainingMinutes} minute(s).`,
            lockedUntil: user.lockedUntil,
          },
          HTTP_STATUS_LOCKED,
        );
      } else {
        // Lockout expired, reset counters
        await this.prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        });
        user.failedLoginAttempts = 0;
        user.lockedUntil = null;
      }
    }

    // Validate password
    const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);

    if (!isPasswordValid) {
      const newAttempts = user.failedLoginAttempts + 1;
      let newLockedUntil: Date | null = null;

      if (newAttempts >= this.MAX_FAILED_ATTEMPTS) {
        newLockedUntil = new Date(Date.now() + this.LOCKOUT_DURATION_MS);
      }

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: newAttempts,
          lockedUntil: newLockedUntil,
        },
      });

      if (newLockedUntil) {
        // Record audit log for account lockout
        try {
          await this.prisma.auditLog.create({
            data: {
              userId: user.id,
              action: 'ACCOUNT_LOCKED',
              resource: 'auth',
              ipAddress,
              userAgent,
              details: {
                failedAttempts: newAttempts,
                lockedUntil: newLockedUntil.toISOString(),
              },
            },
          });
        } catch (_) {}

        throw new HttpException(
          {
            statusCode: HTTP_STATUS_LOCKED,
            error: 'Locked',
            message: `Account has been locked due to ${this.MAX_FAILED_ATTEMPTS} consecutive failed login attempts. Please try again after ${this.LOCKOUT_DURATION_MINUTES} minutes.`,
            lockedUntil: newLockedUntil,
          },
          HTTP_STATUS_LOCKED,
        );
      }

      const attemptsRemaining = this.MAX_FAILED_ATTEMPTS - newAttempts;
      throw new UnauthorizedException(
        `Invalid credentials. ${attemptsRemaining} attempt(s) remaining before account lockout.`,
      );
    }

    // Reset failed attempts on successful authentication
    if (user.failedLoginAttempts > 0 || user.lockedUntil !== null) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
    }

    // Generate Access Token (15 minutes)
    const accessToken = this.jwtService.sign(
      { sub: user.id, email: user.email, role: user.role },
      { expiresIn: this.ACCESS_TOKEN_EXPIRY },
    );

    // Refresh Token lifetime based on "Remember me"
    const refreshDays = dto.rememberMe
      ? this.REFRESH_TOKEN_REMEMBER_ME_DAYS
      : this.REFRESH_TOKEN_STANDARD_DAYS;
    const refreshExpiresAt = new Date(Date.now() + refreshDays * 24 * 60 * 60 * 1000);

    // Generate high-entropy raw refresh token and store SHA-256 hash
    const rawRefreshToken = crypto.randomBytes(40).toString('hex');
    const tokenHash = this.hashToken(rawRefreshToken);

    await this.prisma.refreshToken.create({
      data: {
        tokenHash,
        userId: user.id,
        expiresAt: refreshExpiresAt,
        ipAddress,
        userAgent,
      },
    });

    // Record audit log for successful login
    try {
      await this.prisma.auditLog.create({
        data: {
          userId: user.id,
          action: 'USER_LOGIN',
          resource: 'auth',
          ipAddress,
          userAgent,
          details: { email: user.email, role: user.role, rememberMe: !!dto.rememberMe },
        },
      });
    } catch (_) {}

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: this.ACCESS_TOKEN_EXPIRY_SECONDS,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        phone: user.phone,
      },
    };
  }

  /**
   * Rotates and issues a new access token and refresh token pair using an active refresh token.
   * On reuse of a revoked token, all user sessions are immediately revoked (theft detection).
   * Preserves remember-me duration across token rotations.
   */
  async refreshTokens(dto: RefreshTokenDto, ipAddress?: string, userAgent?: string) {
    const tokenHash = this.hashToken(dto.refreshToken);

    const tokenRecord = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!tokenRecord) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (tokenRecord.isRevoked) {
      // Possible token theft / reuse scenario: revoke ALL active sessions for this user
      await this.prisma.refreshToken.updateMany({
        where: { userId: tokenRecord.userId, isRevoked: false },
        data: { isRevoked: true },
      });

      try {
        await this.prisma.auditLog.create({
          data: {
            userId: tokenRecord.userId,
            action: 'TOKEN_THEFT_DETECTED',
            resource: 'auth',
            ipAddress,
            userAgent,
            details: { revokedTokenId: tokenRecord.id },
          },
        });
      } catch (_) {}

      throw new UnauthorizedException(
        'Security alert: Revoked refresh token reuse detected. All active sessions have been terminated.',
      );
    }

    const now = new Date();
    if (tokenRecord.expiresAt < now) {
      throw new UnauthorizedException('Refresh token has expired');
    }

    // Check if user is locked
    if (tokenRecord.user.lockedUntil && tokenRecord.user.lockedUntil > now) {
      throw new HttpException(
        {
          statusCode: HTTP_STATUS_LOCKED,
          error: 'Locked',
          message: 'User account is currently locked',
        },
        HTTP_STATUS_LOCKED,
      );
    }

    // Token Rotation: Invalidate the current refresh token
    await this.prisma.refreshToken.update({
      where: { id: tokenRecord.id },
      data: { isRevoked: true },
    });

    // Generate new Access Token
    const accessToken = this.jwtService.sign(
      {
        sub: tokenRecord.user.id,
        email: tokenRecord.user.email,
        role: tokenRecord.user.role,
      },
      { expiresIn: this.ACCESS_TOKEN_EXPIRY },
    );

    // Generate new rotated Refresh Token preserving remaining duration (retains rememberMe 30-day lifetime)
    const remainingLifetimeMs = tokenRecord.expiresAt.getTime() - now.getTime();
    const standardLifetimeMs = this.REFRESH_TOKEN_STANDARD_DAYS * 24 * 60 * 60 * 1000;
    const rotatedLifetimeMs = Math.max(remainingLifetimeMs, standardLifetimeMs);
    const newExpiresAt = new Date(Date.now() + rotatedLifetimeMs);

    const newRawRefreshToken = crypto.randomBytes(40).toString('hex');
    const newTokenHash = this.hashToken(newRawRefreshToken);

    await this.prisma.refreshToken.create({
      data: {
        tokenHash: newTokenHash,
        userId: tokenRecord.user.id,
        expiresAt: newExpiresAt,
        ipAddress,
        userAgent,
      },
    });

    return {
      accessToken,
      refreshToken: newRawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: this.ACCESS_TOKEN_EXPIRY_SECONDS,
    };
  }

  /**
   * Revokes the provided refresh token to end user session.
   */
  async logout(dto: LogoutDto) {
    const tokenHash = this.hashToken(dto.refreshToken);

    const tokenRecord = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });

    if (tokenRecord && !tokenRecord.isRevoked) {
      await this.prisma.refreshToken.update({
        where: { id: tokenRecord.id },
        data: { isRevoked: true },
      });
    }

    return {
      message: 'Logged out successfully',
    };
  }

  /**
   * Normalizes Sri Lankan phone number to canonical +94XXXXXXXXX format.
   */
  canonicalizePhone(phone: string): string {
    const cleaned = phone.trim().replace(/[\s\-()]/g, '');
    if (cleaned.startsWith('0') && cleaned.length === 10) {
      return '+94' + cleaned.substring(1);
    }
    if (cleaned.startsWith('94') && cleaned.length === 11) {
      return '+' + cleaned;
    }
    if (cleaned.startsWith('+94') && cleaned.length === 12) {
      return cleaned;
    }
    if (/^[1-9][0-9]{8}$/.test(cleaned)) {
      return '+94' + cleaned;
    }
    return cleaned;
  }

  /**
   * Resolves and validates optional phone/mobile inputs so conflicting pairs are rejected.
   */
  private resolvePhoneInput(phone?: string, mobile?: string): string | undefined {
    const cleanPhone = typeof phone === 'string' && phone.trim().length > 0 ? phone.trim() : undefined;
    const cleanMobile = typeof mobile === 'string' && mobile.trim().length > 0 ? mobile.trim() : undefined;

    if (cleanPhone && cleanMobile) {
      if (this.canonicalizePhone(cleanPhone) !== this.canonicalizePhone(cleanMobile)) {
        throw new BadRequestException('Provided phone and mobile numbers do not match');
      }
    }

    return cleanPhone || cleanMobile;
  }

  /**
   * Checks the availability / uniqueness of email, mobile, and NIC.
   * Returns a structured response indicating availability without leaking sensitive account data.
   */
  async checkAvailability(query: CheckAvailabilityDto): Promise<AvailabilityResponseDto> {
    const rawPhone = this.resolvePhoneInput(query.phone, query.mobile);
    const hasEmail = typeof query.email === 'string' && query.email.trim().length > 0;
    const hasPhone = Boolean(rawPhone);
    const hasNic = typeof query.nic === 'string' && query.nic.trim().length > 0;

    if (!hasEmail && !hasPhone && !hasNic) {
      throw new BadRequestException(
        'At least one identifier (email, phone, mobile, or nic) must be provided to check availability',
      );
    }

    const result: AvailabilityResponseDto = {
      available: true,
      message: 'All checked identifiers are available',
    };

    const unavailableFields: string[] = [];

    // Check email
    if (hasEmail) {
      const normalizedEmail = query.email!.trim().toLowerCase();
      const existingUser = await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      const isAvailable = !existingUser;
      result.email = {
        checked: true,
        available: isAvailable,
        message: isAvailable
          ? 'Email address is available'
          : 'Email address is already registered',
      };
      if (!isAvailable) {
        unavailableFields.push('email');
      }
    }

    // Check phone / mobile
    if (hasPhone) {
      const candidates = this.normalizePhone(rawPhone!);
      const canonical = this.canonicalizePhone(rawPhone!);
      const existingPhoneUser = await this.prisma.user.findFirst({
        where: {
          OR: [
            { phone: { in: candidates } },
            { phone: canonical },
          ],
        },
        select: { id: true },
      });
      const isAvailable = !existingPhoneUser;
      result.phone = {
        checked: true,
        available: isAvailable,
        message: isAvailable
          ? 'Mobile number is available'
          : 'Mobile number is already registered',
      };
      if (!isAvailable) {
        unavailableFields.push('mobile number');
      }
    }

    // Check NIC
    if (hasNic) {
      const nicUpper = query.nic!.trim().toUpperCase();
      const existingNicUser = await this.prisma.user.findUnique({
        where: { nic: nicUpper },
        select: { id: true },
      });
      const isAvailable = !existingNicUser;
      result.nic = {
        checked: true,
        available: isAvailable,
        message: isAvailable
          ? 'NIC is available'
          : 'NIC is already registered',
      };
      if (!isAvailable) {
        unavailableFields.push('NIC');
      }
    }

    if (unavailableFields.length > 0) {
      result.available = false;
      result.message = `The following identifier(s) are already registered: ${unavailableFields.join(', ')}`;
    }

    return result;
  }

  /**
   * Safely registers a new user account with hashed password and server-enforced default role.
   * Wraps all writes in a database transaction and maps unique constraint races to 409 Conflict.
   */
  async register(
    dto: RegisterDto,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<RegisterResponseDto> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const rawPhone = this.resolvePhoneInput(dto.phone, dto.mobile);
    if (!rawPhone) {
      throw new BadRequestException('Phone or mobile number is required');
    }

    // Defense-in-depth: never allow self-assigned role or privilege escalation via public registration
    const requestedRole = (dto as unknown as Record<string, unknown>)['role'];
    if (requestedRole !== undefined) {
      throw new BadRequestException(
        'Role cannot be self-assigned during registration. Accounts are created with default Staff privileges and roles are configured separately.',
      );
    }

    const canonicalPhone = this.canonicalizePhone(rawPhone);
    const phoneCandidates = this.normalizePhone(rawPhone);
    const nicUpper = dto.nic ? dto.nic.trim().toUpperCase() : null;
    const fullNameTrimmed = dto.fullName.trim();

    // Hash password outside the database transaction (CPU-bound work before holding a DB lock)
    const passwordHash = await bcrypt.hash(dto.password, 10);

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const orConditions: any[] = [
          { email: normalizedEmail },
          { phone: { in: phoneCandidates } },
          { phone: canonicalPhone },
        ];
        if (nicUpper) {
          orConditions.push({ nic: nicUpper });
        }

        const existingUser = await tx.user.findFirst({
          where: { OR: orConditions },
          select: { id: true, email: true, phone: true, nic: true },
        });

        if (existingUser) {
          if (existingUser.email.toLowerCase() === normalizedEmail) {
            throw new ConflictException(
              'Email is already registered. Please login or use a different email address.',
            );
          }
          if (
            phoneCandidates.includes(existingUser.phone) ||
            existingUser.phone === canonicalPhone
          ) {
            throw new ConflictException(
              'Mobile number is already registered. Please login or use a different mobile number.',
            );
          }
          if (nicUpper && existingUser.nic && existingUser.nic.toUpperCase() === nicUpper) {
            throw new ConflictException(
              'NIC is already registered. Please check the National Identity Card number entered.',
            );
          }
          throw new ConflictException(
            'Registration request could not be processed with the provided details.',
          );
        }

        const user = await tx.user.create({
          data: {
            fullName: fullNameTrimmed,
            email: normalizedEmail,
            phone: canonicalPhone,
            nic: nicUpper,
            passwordHash,
            role: Role.STAFF,
            roleApprovalStatus: RoleApprovalStatus.PENDING,
            isMasterOwner: false,
          },
        });

        // Generate high-entropy refresh token and store SHA-256 hash
        const rawRefreshToken = crypto.randomBytes(40).toString('hex');
        const tokenHash = this.hashToken(rawRefreshToken);
        const refreshExpiresAt = new Date(
          Date.now() + this.REFRESH_TOKEN_STANDARD_DAYS * 24 * 60 * 60 * 1000,
        );

        await tx.refreshToken.create({
          data: {
            tokenHash,
            userId: user.id,
            expiresAt: refreshExpiresAt,
            ipAddress,
            userAgent,
          },
        });

        // Record registration audit log
        await tx.auditLog.create({
          data: {
            userId: user.id,
            action: 'USER_REGISTERED',
            resource: 'auth',
            ipAddress,
            userAgent,
            details: {
              email: user.email,
              phone: user.phone,
              role: user.role,
              roleApprovalStatus: user.roleApprovalStatus,
            },
          },
        });

        return { user, rawRefreshToken };
      });

      // Generate Access Token (15m)
      const accessToken = this.jwtService.sign(
        {
          sub: result.user.id,
          email: result.user.email,
          role: result.user.role,
        },
        { expiresIn: this.ACCESS_TOKEN_EXPIRY },
      );

      return {
        statusCode: HttpStatus.CREATED,
        message: 'User registered successfully',
        user: {
          id: result.user.id,
          fullName: result.user.fullName,
          email: result.user.email,
          phone: result.user.phone,
          nic: result.user.nic ?? null,
          role: result.user.role,
          roleApprovalStatus: result.user.roleApprovalStatus,
          createdAt: result.user.createdAt,
        },
        accessToken,
        refreshToken: result.rawRefreshToken,
        tokenType: 'Bearer',
        expiresIn: this.ACCESS_TOKEN_EXPIRY_SECONDS,
      };
    } catch (error: any) {
      if (
        error instanceof ConflictException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
      if (error?.code === 'P2002') {
        const targets = Array.isArray(error.meta?.target)
          ? error.meta.target
          : typeof error.meta?.target === 'string'
            ? [error.meta.target]
            : [];
        if (targets.some((t: string) => t.includes('email'))) {
          throw new ConflictException(
            'Email is already registered. Please login or use a different email address.',
          );
        }
        if (targets.some((t: string) => t.includes('phone'))) {
          throw new ConflictException(
            'Mobile number is already registered. Please login or use a different mobile number.',
          );
        }
        if (targets.some((t: string) => t.includes('nic'))) {
          throw new ConflictException(
            'NIC is already registered. Please check the National Identity Card number entered.',
          );
        }
        throw new ConflictException(
          'Registration request could not be processed with the provided details.',
        );
      }
      throw error;
    }
  }
}
