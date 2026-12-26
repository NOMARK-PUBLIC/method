---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: plan_architecture
description: "Create architecture specification for subsystem implementation"
user-invocable: true
disable-model-invocation: true
---

# Plan Architecture

Create detailed implementation specifications for a specific subsystem.

## Usage

```bash
/plan-architecture <subsystem-name>
```

## Arguments

- `<subsystem-name>` - One of the 10 subsystems (same as plan-feature)

## Process

### 1. Research Existing Patterns

Analyze current codebase:

- Similar functionality in existing services
- Established patterns and conventions
- File organization and naming conventions
- Testing patterns and verification approaches

### 2. Design Component Architecture

Define:

- **Service boundaries** - What belongs where
- **Data flow** - How information moves through the system
- **API contracts** - Interfaces between components
- **Error handling** - How failures are managed
- **Security patterns** - Authentication, authorization, validation

Before committing to one design, generate 2–3 candidate architectures that differ on at least 2 axes (service boundaries, data layer, sync/async, buy-vs-build). Record the winner and the rejects in Key Decisions — each reject with cons that are honest and specific ("event sourcing adds schema-versioning burden to every consumer", not "more complex"). A single candidate is acceptable only when a SOLUTION.md fixed spec forecloses the alternatives — say so in Key Decisions.

### 3. Specify File Structure

Document:

- Files to create and their purposes
- Files to modify and what changes
- Configuration files and templates
- Test files and verification approaches

### 4. Generate Architecture Spec

Creates: `docs/build/architectures/{subsystem-name}-architecture.md`

## Architecture Template

```markdown
# Architecture Specification: {Subsystem Name}

**Date**: {Current Date}
**Subsystem**: {subsystem-name}
**Architecture Version**: 1.0

## Overview

Brief description of what this subsystem does and how it fits into the overall platform.

## Component Architecture

### Core Components
```

┌─────────────────────────────────────────┐
│ Component Diagram │
│ │
│ [Component A] ──→ [Component B] │
│ │ │ │
│ └──→ [Shared Resource] ←──┘ │
└─────────────────────────────────────────┘

````

#### Component A
- **Purpose**: What it does
- **Location**: `services/{service-name}/src/components/`
- **Dependencies**: List of dependencies
- **Interfaces**: API contracts

#### Component B
- **Purpose**: What it does
- **Location**: `services/{service-name}/src/components/`
- **Dependencies**: List of dependencies
- **Interfaces**: API contracts

## Data Flow

### Primary Flow
1. User action triggers [X]
2. Component A processes request
3. Data flows to Component B
4. Response returned to user

### Error Flow
1. Component detects error
2. Error logged with correlation ID
3. Graceful degradation or retry
4. User notified appropriately

## API Design

### REST Endpoints

```typescript
// Core API contract
interface SubsystemAPI {
  // Method 1
  createResource(request: CreateResourceRequest): Promise<ResourceResponse>

  // Method 2
  getResource(id: string): Promise<ResourceResponse>
}
````

### Event Contracts

```typescript
// Events published by this subsystem
interface SubsystemEvents {
  ResourceCreated: {
    resourceId: string;
    timestamp: string;
    metadata: Record<string, unknown>;
  };
}
```

## File Structure

### New Files to Create

```
services/{subsystem-name}/
├── src/
│   ├── index.ts                    # Main service entry point
│   ├── config/
│   │   ├── index.ts               # Configuration management
│   │   └── schema.ts              # Config validation
│   ├── components/
│   │   ├── component-a.ts         # Component A implementation
│   │   └── component-b.ts         # Component B implementation
│   ├── handlers/
│   │   ├── api-handler.ts         # REST API handlers
│   │   └── event-handler.ts       # Event handling
│   └── types/
│       ├── api.ts                 # API type definitions
│       └── events.ts              # Event type definitions
├── tests/
│   ├── unit/
│   │   ├── component-a.test.ts    # Unit tests
│   │   └── component-b.test.ts    # Unit tests
│   └── integration/
│       └── api.test.ts            # Integration tests
├── infrastructure/
│   ├── main.tf                    # Terraform main config
│   ├── variables.tf               # Input variables
│   └── outputs.tf                # Output values
├── Dockerfile                     # Container definition
├── package.json                   # Node.js dependencies
└── .env.example                   # Environment template
```

### Existing Files to Modify

- `infrastructure/main.tf` - Add subsystem resources
- `shared/types/api.ts` - Add shared type definitions
- `services/gateway/src/routes.ts` - Add routing rules

## Security Patterns

### Authentication

- Bearer token validation
- JWT token verification
- Service-to-service authentication

### Authorization

- Role-based access control
- Resource-level permissions
- Audit logging

### Data Protection

- Encryption at rest
- Encryption in transit
- PII handling and masking

## Testing Strategy

### Unit Testing

- Component isolation
- Mock dependencies
- Business logic validation
- 80% coverage requirement

### Integration Testing

- API contract validation
- Database interactions
- Cross-service communication
- Error scenario handling

### Security Testing

- Input validation
- SQL injection prevention
- XSS protection
- Authentication bypass testing

## Deployment Patterns

### Infrastructure

- Terraform modules
- Resource tagging
- Environment-specific configs
- Blue-green deployment support

### Application

- Container deployment
- Health check endpoints
- Graceful shutdown
- Log aggregation

## Performance Considerations

### Scalability

- Horizontal scaling patterns
- Load balancing strategies
- Caching implementations
- Database optimization

### Monitoring

- Application metrics
- Infrastructure metrics
- Business metrics
- Alerting thresholds

## Error Handling

### Error Categories

1. **User Errors** (4xx) - Invalid input, permissions
2. **System Errors** (5xx) - Service failures, timeouts
3. **Integration Errors** - External service failures

### Error Response Format

```typescript
interface ErrorResponse {
  error: {
    code: string;
    message: string;
    correlationId: string;
    details?: Record<string, unknown>;
  };
}
```

## Configuration Management

### Environment Variables

```bash
# Service Configuration
SERVICE_NAME={subsystem-name}
SERVICE_PORT=3000
LOG_LEVEL=info

# Database Configuration
DATABASE_URL=postgresql://...
DATABASE_POOL_SIZE=10

# AWS Configuration
AWS_REGION=ap-southeast-2
S3_BUCKET={bucket-name}
```

### Secrets Management

- AWS Secrets Manager integration
- Automatic rotation support
- Environment-specific secrets
- IAM role-based access

## Implementation Notes

### Key Decisions

1. **Decision**: Technology choice or pattern
   - **Rationale**: Why this approach was chosen
   - **Trade-offs**: What was sacrificed
   - **Alternatives**: Other options considered

### Development Guidelines

- Follow existing codebase patterns in `services/`
- Use TypeScript strict mode
- Implement proper error handling
- Include comprehensive logging
- Write tests before implementation

### Integration Points

- Service A: How this subsystem connects
- Service B: Data exchange patterns
- Shared resources: Common dependencies

```

## Output Files

- `docs/build/architectures/{subsystem-name}-architecture.md` - Complete architecture specification

## Integration

Supports:
- `/plan-feature <subsystem>` - Detailed file changes for user stories
- `/build` - Implementation guidance and patterns
```
