import { HttpException, HttpStatus } from '@nestjs/common';

export class UserNotFoundException extends HttpException {
  constructor(message?: string) {
    super(message || 'User not found', HttpStatus.NOT_FOUND);
  }
}

export class UserAlreadyExistsException extends HttpException {
  constructor(message?: string) {
    super(message || 'User already exists', HttpStatus.CONFLICT);
  }
}

export class InvalidCredentialsException extends HttpException {
  constructor(message?: string) {
    super(message || 'Invalid credentials', HttpStatus.UNAUTHORIZED);
  }
}

export class InvalidOTPException extends HttpException {
  constructor(message?: string) {
    super(message || 'Invalid OTP', HttpStatus.BAD_REQUEST);
  }
}

export class OTPExpiredException extends HttpException {
  constructor(message?: string) {
    super(message || 'OTP has expired', HttpStatus.BAD_REQUEST);
  }
}

export class phoneNumberAlreadyExistsException extends HttpException {
  constructor(message?: string) {
    super(message || 'Phone number already exists', HttpStatus.CONFLICT);
  }
}

export class ClinicNotFoundException extends HttpException {
  constructor(message?: string) {
    super(message || 'Clinic not found', HttpStatus.NOT_FOUND);
  }
}

export class ClinicAlreadyExistsException extends HttpException {
  constructor(message?: string) {
    super(message || 'Clinic already exists', HttpStatus.CONFLICT);
  }
}

export class InvalidClinicCredentialsException extends HttpException {
  constructor(message?: string) {
    super(message || 'Invalid clinic credentials', HttpStatus.UNAUTHORIZED);
  }
}

export class DoctorNotFoundException extends HttpException {
  constructor(message?: string) {
    super(message || 'Doctor not found', HttpStatus.NOT_FOUND);
  }
}

export class DoctorAlreadyExistsException extends HttpException {
  constructor(message?: string) {
    super(message || 'Doctor already exists', HttpStatus.CONFLICT);
  }
}

export class AppointmentNotFoundException extends HttpException {
  constructor(message?: string) {
    super(message || 'Appointment not found', HttpStatus.NOT_FOUND);
  }
}

export class AppointmentConflictException extends HttpException {
  constructor(message?: string) {
    super(
      message || 'Appointment time conflicts with existing appointments',
      HttpStatus.CONFLICT,
    );
  }
}

export class InvalidAppointmentStatusException extends HttpException {
  constructor(message?: string) {
    super(message || 'Invalid appointment status', HttpStatus.BAD_REQUEST);
  }
}

export class VideoConsultationNotFoundException extends HttpException {
  constructor(message?: string) {
    super(message || 'Video consultation not found', HttpStatus.NOT_FOUND);
  }
}

export class ConsultationConflictException extends HttpException {
  constructor(message?: string) {
    super(
      message || 'Consultation time conflicts with existing consultations',
      HttpStatus.CONFLICT,
    );
  }
}

export class InvalidConsultationStatusException extends HttpException {
  constructor(message?: string) {
    super(message || 'Invalid consultation status', HttpStatus.BAD_REQUEST);
  }
}

export class GoogleMeetException extends HttpException {
  constructor(message?: string) {
    super(
      message || 'Failed to create Google Meet session',
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  }
}

export class DatabaseException extends HttpException {
  constructor(message?: string) {
    super(
      message || 'Database operation failed',
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  }
}

export class UnauthorizedAccessException extends HttpException {
  constructor(message?: string) {
    super(message || 'Unauthorized access', HttpStatus.FORBIDDEN);
  }
}

export class InvalidDateException extends HttpException {
  constructor(message?: string) {
    super(message || 'Invalid date provided', HttpStatus.BAD_REQUEST);
  }
}

export class InvalidPhoneNumberException extends HttpException {
  constructor(message?: string) {
    super(message || 'Invalid phone number format', HttpStatus.BAD_REQUEST);
  }
}

export class NotificationFailedException extends HttpException {
  constructor(message?: string) {
    super(
      message || 'Failed to send notification',
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  }
}

export class TwilioServiceException extends HttpException {
  constructor(message?: string) {
    super(
      {
        message: message || 'Failed to send SMS via Twilio',
        error: 'TwilioServiceException',
      },
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  }
}

export class DocumentNotFoundException extends HttpException {
  constructor(message?: string) {
    super(message || 'Document not found', HttpStatus.NOT_FOUND);
  }
}

export class DocumentAccessDeniedException extends HttpException {
  constructor(message?: string) {
    super(message || 'Access denied to document', HttpStatus.FORBIDDEN);
  }
}

export class FileUploadException extends HttpException {
  constructor(message?: string) {
    super(message || 'Failed to upload file', HttpStatus.INTERNAL_SERVER_ERROR);
  }
}

export class InvalidFileTypeException extends HttpException {
  constructor(message?: string) {
    super(message || 'Invalid file type', HttpStatus.BAD_REQUEST);
  }
}

export class FileSizeExceededException extends HttpException {
  constructor(message?: string) {
    super(message || 'File size exceeded limit', HttpStatus.BAD_REQUEST);
  }
}

export class NotificationNotFoundException extends HttpException {
  constructor(message?: string) {
    super(message || 'Notification not found', HttpStatus.NOT_FOUND);
  }
}
export class clinicOwnerReachedLImitException extends HttpException {
  constructor(message?: string) {
    super(
      message ||
        'Clinic owner has reached the limit of clinics they can create',
      HttpStatus.FORBIDDEN,
    );
  }
}

export class ClinicOwnerNotFoundException extends HttpException {
  constructor(message?: string) {
    super(message || 'Clinic owner not found', HttpStatus.NOT_FOUND);
  }
}
