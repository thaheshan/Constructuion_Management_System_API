import { OnboardingStatus } from '@prisma/client';

export class CompanyProfileDataDto {
  id: string;
  ownerId: string;
  companyName: string;
  businessType: string | null;
  businessEmail: string | null;
  businessPhone: string | null;
  website: string | null;
  address: string;
  city: string | null;
  district: string | null;
  postalCode: string | null;
  registrationNumber: string;
  tinNumber: string | null;
  vatNumber: string | null;
  epfNumber: string | null;
  etfNumber: string | null;
  currency: string;
  financialYear: string;
  financialYearStartMonth: number;
  financialYearEndMonth: number;
  createdAt: Date;
  updatedAt: Date;
}

export class CompanyOnboardingDraftDto {
  id: string;
  step: number;
  status: OnboardingStatus;
  data: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

export class SaveCompanyProfileResponseDto {
  success: boolean;
  message: string;
  step: number;
  status: OnboardingStatus;
  company: CompanyProfileDataDto;
  draft: CompanyOnboardingDraftDto;
}
