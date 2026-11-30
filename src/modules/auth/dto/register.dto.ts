import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

/**
 * DTO for new user registration (POST /auth/register and /api/v1/auth/register).
 *
 * Security Note:
 * Role and master-owner flags are intentionally omitted and assigned server-side
 * (always Role.STAFF, RoleApprovalStatus.PENDING, isMasterOwner: false) to prevent
 * self-assigned privilege escalation on public signup.
 *
 * Validation Rules:
 * - fullName: Required string, 3-100 characters, NIC-style characters.
 * - email: Required string, valid email format.
 * - phone / mobile: At least one required, valid Sri Lankan phone format (+94 / 94 / 0 / 9-digit).
 * - password: Required string, minimum 8 characters, at least 1 number.
 * - nic: Optional string, valid Sri Lankan NIC format (old: 9 digits + V/X, new: 12 digits).
 */
export class RegisterDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Full name is required' })
  @IsString({ message: 'Full name must be a string' })
  @MinLength(3, { message: 'Full name must be at least 3 characters long' })
  @MaxLength(100, { message: 'Full name cannot exceed 100 characters' })
  @Matches(/^[a-zA-Z\s\.\-']+$/, {
    message:
      'Full name must be a valid NIC-style name containing only letters, spaces, dots, hyphens, or apostrophes',
  })
  fullName: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsNotEmpty({ message: 'Email address is required' })
  @IsEmail({}, { message: 'Invalid email address format' })
  email: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/[\s\-()]/g, '') : value,
  )
  @ValidateIf((o) => !o.mobile || o.phone !== undefined)
  @IsNotEmpty({ message: 'Phone or mobile number is required' })
  @IsString({ message: 'Phone number must be a string' })
  @Matches(/^(?:(?:\+94|94)|0)?[1-9][0-9]{8}$/, {
    message:
      'Invalid Sri Lankan phone number format. Must be a valid 9 or 10-digit number (e.g. 0771234567, +94771234567)',
  })
  phone?: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/[\s\-()]/g, '') : value,
  )
  @ValidateIf((o) => !o.phone || o.mobile !== undefined)
  @IsNotEmpty({ message: 'Phone or mobile number is required' })
  @IsString({ message: 'Mobile number must be a string' })
  @Matches(/^(?:(?:\+94|94)|0)?[1-9][0-9]{8}$/, {
    message:
      'Invalid Sri Lankan mobile number format. Must be a valid 9 or 10-digit number (e.g. 0771234567, +94771234567)',
  })
  mobile?: string;

  @IsNotEmpty({ message: 'Password is required' })
  @IsString({ message: 'Password must be a string' })
  @MinLength(8, { message: 'Password must be at least 8 characters long' })
  @MaxLength(128, { message: 'Password cannot exceed 128 characters' })
  @Matches(/(?=.*[0-9])/, {
    message: 'Password must contain at least 1 number',
  })
  password: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsOptional()
  @IsString({ message: 'NIC must be a string' })
  @Matches(/^([0-9]{9}[vVxX]|[0-9]{12})$/, {
    message:
      'Invalid Sri Lankan NIC format. Must be either old format (9 digits followed by V/X) or new format (12 digits)',
  })
  nic?: string;
}
