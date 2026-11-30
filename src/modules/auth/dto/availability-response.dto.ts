export class AvailabilityFieldResult {
  checked: boolean;
  available: boolean;
  message: string;
}

export class AvailabilityResponseDto {
  available: boolean;
  message: string;
  email?: AvailabilityFieldResult;
  phone?: AvailabilityFieldResult;
  nic?: AvailabilityFieldResult;
}
