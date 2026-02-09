# Encryption Controllers Documentation

This document describes the REST API endpoints for encryption and key rotation management.

## Base URLs

- **Key Rotation**: `/admin/key-rotation`
- **Encryption Operations**: `/admin/encryption`

## Authentication

All endpoints require authentication via the `AuthGuard`. Ensure you include a valid JWT token in the request headers:

```
Authorization: Bearer <your-jwt-token>
```

## Key Rotation Controller

### 1. Check Rotation Status

**Endpoint**: `GET /admin/key-rotation/status`

**Description**: Check which database columns need key rotation.

**Response**:
```json
{
  "statusCode": 200,
  "message": "Rotation status retrieved successfully",
  "data": {
    "totalColumns": 4,
    "columnsNeedingRotation": 2,
    "details": [
      {
        "table": "patient",
        "column": "ssn",
        "recordsNeedingRotation": 150
      }
    ],
    "recommendation": "Key rotation recommended"
  }
}
```

### 2. Perform Key Rotation

**Endpoint**: `POST /admin/key-rotation/rotate`

**Description**: Rotate encryption keys for all configured database columns.

**⚠️ Warning**: This is a critical operation that should only be performed by administrators during maintenance windows.

**Response**:
```json
{
  "statusCode": 200,
  "message": "Successfully rotated 150 records",
  "data": {
    "success": true,
    "summary": {
      "recordsRotated": 150,
      "failures": 0
    },
    "errors": []
  }
}
```

### 3. Rotate File Encryption

**Endpoint**: `POST /admin/key-rotation/rotate-files`

**Description**: Re-encrypt files with new encryption key.

**Request Body**:
```json
{
  "filePaths": [
    "/path/to/file1.enc",
    "/path/to/file2.enc"
  ]
}
```

**Response**:
```json
{
  "statusCode": 200,
  "message": "File rotation completed: 2 files rotated, 0 failed",
  "data": {
    "success": true,
    "filesRotated": 2,
    "failures": 0
  }
}
```

### 4. Test Endpoint

**Endpoint**: `GET /admin/key-rotation/test`

**Description**: Verify that the key rotation controller is working.

**Response**:
```json
{
  "statusCode": 200,
  "message": "Key rotation controller is working",
  "timestamp": "2026-02-04T10:30:00.000Z"
}
```

## Encryption Controller

### 1. Test Encryption

**Endpoint**: `POST /admin/encryption/test`

**Description**: Test encryption and decryption to verify the service is working correctly.

**Request Body**:
```json
{
  "text": "Hello World"
}
```

**Response**:
```json
{
  "statusCode": 200,
  "message": "Encryption test successful",
  "data": {
    "original": "Hello World",
    "encrypted": "v1:abc123...:def456...:ghi789...",
    "decrypted": "Hello World",
    "match": true
  }
}
```

### 2. Encrypt Text

**Endpoint**: `POST /admin/encryption/encrypt`

**Description**: Encrypt plain text.

**Request Body**:
```json
{
  "text": "Sensitive data"
}
```

**Response**:
```json
{
  "statusCode": 200,
  "message": "Text encrypted successfully",
  "data": {
    "encrypted": "v1:abc123...:def456...:ghi789..."
  }
}
```

### 3. Decrypt Text

**Endpoint**: `POST /admin/encryption/decrypt`

**Description**: Decrypt encrypted text.

**Request Body**:
```json
{
  "encryptedText": "v1:abc123...:def456...:ghi789..."
}
```

**Response**:
```json
{
  "statusCode": 200,
  "message": "Text decrypted successfully",
  "data": {
    "decrypted": "Sensitive data"
  }
}
```

### 4. Get Status

**Endpoint**: `GET /admin/encryption/status`

**Description**: Check the encryption service status.

**Response**:
```json
{
  "statusCode": 200,
  "message": "Encryption service is operational",
  "data": {
    "algorithm": "aes-256-gcm",
    "keyLength": 256,
    "status": "active",
    "timestamp": "2026-02-04T10:30:00.000Z"
  }
}
```

## Error Responses

All endpoints may return error responses in the following format:

```json
{
  "statusCode": 500,
  "message": "Error description",
  "error": "Detailed error message"
}
```

### Common Status Codes

- `200 OK`: Request successful
- `206 PARTIAL_CONTENT`: Operation completed with some failures
- `400 BAD_REQUEST`: Invalid request parameters
- `401 UNAUTHORIZED`: Authentication required
- `500 INTERNAL_SERVER_ERROR`: Server error

## Usage Examples

### Using cURL

#### Check rotation status:
```bash
curl -X GET http://localhost:3000/admin/key-rotation/status \
  -H "Authorization: Bearer <your-token>"
```

#### Perform key rotation:
```bash
curl -X POST http://localhost:3000/admin/key-rotation/rotate \
  -H "Authorization: Bearer <your-token>"
```

#### Test encryption:
```bash
curl -X POST http://localhost:3000/admin/encryption/test \
  -H "Authorization: Bearer <your-token>" \
  -H "Content-Type: application/json" \
  -d '{"text": "Test message"}'
```

### Using JavaScript/TypeScript

```typescript
import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:3000',
  headers: {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
});

// Check rotation status
const status = await api.get('/admin/key-rotation/status');
console.log(status.data);

// Perform key rotation
const rotateResult = await api.post('/admin/key-rotation/rotate');
console.log(rotateResult.data);

// Test encryption
const testResult = await api.post('/admin/encryption/test', {
  text: 'Hello World',
});
console.log(testResult.data);
```

## Security Considerations

1. **Authentication Required**: All endpoints are protected by `AuthGuard`
2. **Admin Only**: Key rotation should only be accessible to administrators
3. **Rate Limiting**: Consider implementing rate limiting for these endpoints
4. **Audit Logging**: Log all key rotation operations
5. **Backup First**: Always backup your database before performing key rotation
6. **Maintenance Window**: Perform key rotation during low-traffic periods

## Scheduled Tasks

The `KeyRotationService` includes an optional scheduled task that runs on the first day of each month to check if any keys need rotation. This can be disabled by removing the `@Cron` decorator from the service.

## Next Steps

1. Configure encrypted columns in `key-rotation.service.ts`
2. Set up proper admin role guards
3. Implement audit logging
4. Set up monitoring and alerts
5. Test in a staging environment before production
