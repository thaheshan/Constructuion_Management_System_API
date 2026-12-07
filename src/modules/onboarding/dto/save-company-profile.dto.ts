import 'reflect-metadata';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  registerDecorator,
  ValidateIf,
  ValidationOptions,
} from 'class-validator';

export const SUPPORTED_CURRENCIES = [
  'LKR',
  'USD',
  'EUR',
  'GBP',
  'SGD',
  'AUD',
  'AED',
  'INR',
  'JPY',
  'CNY',
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const FINANCIAL_YEAR_CYCLES = {
  APRIL_TO_MARCH: { startMonth: 4, endMonth: 3 },
  JANUARY_TO_DECEMBER: { startMonth: 1, endMonth: 12 },
  JULY_TO_JUNE: { startMonth: 7, endMonth: 6 },
  OCTOBER_TO_SEPTEMBER: { startMonth: 10, endMonth: 9 },
} as const;

export type FinancialYearCycleKey = keyof typeof FINANCIAL_YEAR_CYCLES;

// Sri Lankan Statutory & Format Regular Expressions
export const COMPANY_NAME_REGEX = /^[a-zA-Z0-9\s.,&'()\/-]+$/;
export const SRI_LANKA_REG_NO_REGEX = /^[A-Z]{1,4}[\/\- ]?\d{2,10}(?:[\/\- ][A-Z0-9]{1,6})?$/i;
export const SRI_LANKA_TIN_REGEX = /^(?:\d{9}|\d{9}-\d{4})$/;
export const SRI_LANKA_VAT_REGEX = /^(?:\d{9}(?:-\d{4})?|VAT-\d{8,9}(?:-\d{4})?)$/i;
export const SRI_LANKA_EPF_REGEX = /^[A-Z]{1,2}[\/\- ]?\d{4,8}$/i;
export const SRI_LANKA_ETF_REGEX = /^(?:[A-Z]{1,2}|ETF)[\/\- ]?\d{4,8}$/i;
export const SRI_LANKA_PHONE_REGEX = /^(?:(?:\+94|94)|0)?[1-9][0-9]{8}$/;
export const SRI_LANKA_POSTAL_CODE_REGEX = /^[0-9]{5}$/;

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const emptyToUndefined = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
};

/**
 * Normalizes recognizable financial year strings (e.g. "April to March" -> "APRIL_TO_MARCH")
 * while keeping invalid inputs intact so validation catches and reports them clearly.
 */
export function normalizeFinancialYearInput(value: unknown): unknown {
  const clean = emptyToUndefined({ value });
  if (typeof clean !== 'string') return clean;

  const normalizedCycle = clean
    .toUpperCase()
    .replace(/[\s\-]+/g, '_');

  if (normalizedCycle in FINANCIAL_YEAR_CYCLES) {
    return normalizedCycle;
  }

  return clean.toUpperCase().replace(/\s+/g, '');
}

/**
 * Validates Sri Lankan / international financial year formats:
 * - Named fiscal cycles: APRIL_TO_MARCH, JANUARY_TO_DECEMBER, JULY_TO_JUNE, OCTOBER_TO_SEPTEMBER
 * - Calendar year: 2026 (1900-2099)
 * - Consecutive fiscal range: 2026/2027 or 2026-2027 (end year must equal start year + 1)
 */
export function isValidFinancialYearFormat(value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) return false;

  const trimmed = value.trim().toUpperCase();
  if (trimmed in FINANCIAL_YEAR_CYCLES) {
    return true;
  }

  if (/^(19|20)\d{2}$/.test(trimmed)) {
    return true;
  }

  const rangeMatch = trimmed.match(/^((?:19|20)\d{2})[\/\-]((?:19|20)\d{2})$/);
  if (rangeMatch) {
    const startYear = Number(rangeMatch[1]);
    const endYear = Number(rangeMatch[2]);
    return endYear === startYear + 1;
  }

  return false;
}

/**
 * Custom validator decorator for financialYear.
 */
export function IsFinancialYearValid(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isFinancialYearValid',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return isValidFinancialYearFormat(value);
        },
      },
    });
  };
}

/**
 * Resolves financialYearStartMonth and financialYearEndMonth from the submitted financialYear
 * and optional explicit startMonth.
 */
export function resolveFinancialYearPeriod(
  financialYear: string,
  explicitStartMonth?: number,
): { financialYear: string; startMonth: number; endMonth: number } {
  const upper = financialYear.toUpperCase();
  if (upper in FINANCIAL_YEAR_CYCLES) {
    const cycle = FINANCIAL_YEAR_CYCLES[upper as FinancialYearCycleKey];
    return {
      financialYear: upper,
      startMonth: cycle.startMonth,
      endMonth: cycle.endMonth,
    };
  }

  const startMonth = explicitStartMonth ?? 4; // Sri Lankan statutory fiscal year starts in April
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  return {
    financialYear: upper,
    startMonth,
    endMonth,
  };
}

/**
 * Request DTO for Step 2 Owner Onboarding: Company & Statutory Profile
 * (POST /onboarding/company & PUT /onboarding/company).
 */
export class SaveCompanyProfileDto {
  // --- Business Info ---
  @Transform(trimString)
  @IsNotEmpty({ message: 'Company name is required' })
  @IsString({ message: 'Company name must be a string' })
  @MinLength(2, { message: 'Company name must be at least 2 characters long' })
  @MaxLength(150, { message: 'Company name cannot exceed 150 characters' })
  @Matches(COMPANY_NAME_REGEX, {
    message:
      'Company name may only contain letters, numbers, spaces, and standard punctuation (.,&\'()-/)',
  })
  companyName: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString({ message: 'Business type must be a string' })
  @MaxLength(80, { message: 'Business type cannot exceed 80 characters' })
  businessType?: string;

  @Transform(({ value }) => {
    const clean = emptyToUndefined({ value });
    return typeof clean === 'string' ? clean.toLowerCase() : clean;
  })
  @IsOptional()
  @IsEmail({}, { message: 'Invalid business email address format' })
  @MaxLength(150, { message: 'Business email cannot exceed 150 characters' })
  businessEmail?: string;

  @Transform(({ value }) => {
    const clean = emptyToUndefined({ value });
    return typeof clean === 'string' ? clean.replace(/[\s\-()]/g, '') : clean;
  })
  @IsOptional()
  @IsString({ message: 'Business phone must be a string' })
  @Matches(SRI_LANKA_PHONE_REGEX, {
    message:
      'Invalid Sri Lankan phone number format. Must be a valid 9 or 10-digit number (e.g. 0112345678, 0771234567, +94112345678)',
  })
  businessPhone?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUrl(
    { require_protocol: true, protocols: ['http', 'https'] },
    { message: 'Website must be a valid URL starting with http:// or https://' },
  )
  @MaxLength(200, { message: 'Website URL cannot exceed 200 characters' })
  website?: string;

  // --- Registered Address ---
  @Transform(trimString)
  @IsNotEmpty({ message: 'Registered business address is required' })
  @IsString({ message: 'Registered business address must be a string' })
  @MinLength(5, { message: 'Registered business address must be at least 5 characters long' })
  @MaxLength(255, { message: 'Registered business address cannot exceed 255 characters' })
  address: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString({ message: 'City must be a string' })
  @MaxLength(100, { message: 'City cannot exceed 100 characters' })
  city?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString({ message: 'District must be a string' })
  @MaxLength(100, { message: 'District cannot exceed 100 characters' })
  district?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString({ message: 'Postal code must be a string' })
  @Matches(SRI_LANKA_POSTAL_CODE_REGEX, {
    message: 'Invalid Sri Lankan postal code format. Must be exactly 5 digits (e.g. 00300)',
  })
  postalCode?: string;

  // --- Sri Lankan Statutory Registrations ---
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase().replace(/\s+/g, ' ') : value,
  )
  @ValidateIf((o) => !o.regNo || o.registrationNumber !== undefined)
  @IsNotEmpty({ message: 'Business registration number is required' })
  @IsString({ message: 'Business registration number must be a string' })
  @MaxLength(30, { message: 'Business registration number cannot exceed 30 characters' })
  @Matches(SRI_LANKA_REG_NO_REGEX, {
    message:
      'Invalid Sri Lankan business registration number format (e.g. PV 00123456, PB 859, W/12345, BR-2026-001)',
  })
  registrationNumber?: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase().replace(/\s+/g, ' ') : value,
  )
  @ValidateIf((o) => o.regNo !== undefined)
  @IsNotEmpty({ message: 'Business registration number is required' })
  @IsString({ message: 'Business registration number must be a string' })
  @MaxLength(30, { message: 'Business registration number cannot exceed 30 characters' })
  @Matches(SRI_LANKA_REG_NO_REGEX, {
    message:
      'Invalid Sri Lankan business registration number format (e.g. PV 00123456, PB 859, W/12345, BR-2026-001)',
  })
  regNo?: string;

  @Transform(({ value }) => {
    const clean = emptyToUndefined({ value });
    return typeof clean === 'string' ? clean.toUpperCase() : clean;
  })
  @IsOptional()
  @IsString({ message: 'TIN number must be a string' })
  @Matches(SRI_LANKA_TIN_REGEX, {
    message:
      'Invalid Sri Lankan TIN format. Must be 9 digits (e.g. 197512345) or 9 digits with 4-digit branch/tax code (e.g. 197512345-0000)',
  })
  tinNumber?: string;

  @Transform(({ value }) => {
    const clean = emptyToUndefined({ value });
    return typeof clean === 'string' ? clean.toUpperCase() : clean;
  })
  @IsOptional()
  @IsString({ message: 'VAT registration number must be a string' })
  @Matches(SRI_LANKA_VAT_REGEX, {
    message:
      'Invalid Sri Lankan VAT format. Must be 9 digits (optionally with 4-digit suffix, e.g. 114455667-7000 or VAT-11445566-7000)',
  })
  vatNumber?: string;

  @Transform(({ value }) => {
    const clean = emptyToUndefined({ value });
    return typeof clean === 'string' ? clean.toUpperCase().replace(/\s+/g, ' ') : clean;
  })
  @IsOptional()
  @IsString({ message: 'EPF number must be a string' })
  @Matches(SRI_LANKA_EPF_REGEX, {
    message:
      'Invalid Sri Lankan EPF employer number format. Must start with zone letter(s) followed by 4-8 digits (e.g. A/001234, B/123456, C-12345)',
  })
  epfNumber?: string;

  @Transform(({ value }) => {
    const clean = emptyToUndefined({ value });
    return typeof clean === 'string' ? clean.toUpperCase().replace(/\s+/g, ' ') : clean;
  })
  @IsOptional()
  @IsString({ message: 'ETF number must be a string' })
  @Matches(SRI_LANKA_ETF_REGEX, {
    message:
      'Invalid Sri Lankan ETF employer number format. Must include zone letter(s) or ETF prefix followed by 4-8 digits (e.g. A/001234, B/123456, ETF-123456)',
  })
  etfNumber?: string;

  // --- Accounting & Fiscal Settings ---
  @Transform(({ value }) => {
    const clean = emptyToUndefined({ value });
    return typeof clean === 'string' ? clean.toUpperCase() : clean;
  })
  @IsOptional()
  @IsString({ message: 'Currency must be a string' })
  @IsIn(SUPPORTED_CURRENCIES, {
    message: `Currency must be a supported ISO 4217 code (${SUPPORTED_CURRENCIES.join(', ')})`,
  })
  currency?: string;

  @Transform(({ value }) => normalizeFinancialYearInput(value))
  @IsOptional()
  @IsString({ message: 'Financial year must be a string' })
  @IsFinancialYearValid({
    message:
      'Invalid financial year format. Use APRIL_TO_MARCH, JANUARY_TO_DECEMBER, JULY_TO_JUNE, OCTOBER_TO_SEPTEMBER, or a valid year/range (e.g. 2026/2027)',
  })
  financialYear?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Financial year start month must be an integer between 1 and 12' })
  @Min(1, { message: 'Financial year start month must be between 1 and 12' })
  @Max(12, { message: 'Financial year start month must be between 1 and 12' })
  financialYearStartMonth?: number;
}
