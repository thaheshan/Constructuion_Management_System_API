import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, Matches, IsString } from 'class-validator';

const emptyStringToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
};

/**
 * Query DTO for checking uniqueness / availability before registration
 * (GET /auth/availability and /api/v1/auth/availability).
 *
 * Query Parameters:
 * - email: Valid email address string.
 * - phone: Valid Sri Lankan phone number string (+94 / 94 / 0 / 9-digit).
 * - mobile: Alias for phone.
 * - nic: Valid Sri Lankan NIC string (old 9+V/X or new 12 digits).
 */
export class CheckAvailabilityDto {
  @Transform(({ value }) => {
    const clean = emptyStringToUndefined({ value });
    return typeof clean === 'string' ? clean.toLowerCase() : clean;
  })
  @IsOptional()
  @IsString({ message: 'Email must be a string' })
  @IsEmail({}, { message: 'Invalid email address format' })
  email?: string;

  @Transform(({ value }) => {
    const clean = emptyStringToUndefined({ value });
    return typeof clean === 'string' ? clean.replace(/[\s\-()]/g, '') : clean;
  })
  @IsOptional()
  @IsString({ message: 'Phone must be a string' })
  @Matches(/^(?:(?:\+94|94)|0)?[1-9][0-9]{8}$/, {
    message:
      'Invalid Sri Lankan phone number format. Must be a valid 9 or 10-digit number (e.g. 0771234567, +94771234567)',
  })
  phone?: string;

  @Transform(({ value }) => {
    const clean = emptyStringToUndefined({ value });
    return typeof clean === 'string' ? clean.replace(/[\s\-()]/g, '') : clean;
  })
  @IsOptional()
  @IsString({ message: 'Mobile must be a string' })
  @Matches(/^(?:(?:\+94|94)|0)?[1-9][0-9]{8}$/, {
    message:
      'Invalid Sri Lankan mobile number format. Must be a valid 9 or 10-digit number (e.g. 0771234567, +94771234567)',
  })
  mobile?: string;

  @Transform(({ value }) => {
    const clean = emptyStringToUndefined({ value });
    return typeof clean === 'string' ? clean.toUpperCase() : clean;
  })
  @IsOptional()
  @IsString({ message: 'NIC must be a string' })
  @Matches(/^([0-9]{9}[vVxX]|[0-9]{12})$/, {
    message:
      'Invalid Sri Lankan NIC format. Must be either old format (9 digits followed by V/X) or new format (12 digits)',
  })
  nic?: string;
}
