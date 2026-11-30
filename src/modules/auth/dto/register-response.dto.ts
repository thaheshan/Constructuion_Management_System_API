import { Role, RoleApprovalStatus } from '@prisma/client';

export class RegisteredUserDto {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  nic: string | null;
  role: Role;
  roleApprovalStatus: RoleApprovalStatus;
  createdAt?: Date;
}

export class RegisterResponseDto {
  statusCode: number;
  message: string;
  user: RegisteredUserDto;
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
}
