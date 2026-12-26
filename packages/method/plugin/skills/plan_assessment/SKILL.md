---
provenance:
  imported: 2026-04-03
  commit: badb4070c8ab67ab9e3a9c1fa286e44deae1a81e
name: plan_assessment
description: "Create technical assessment for subsystem implementation"
user-invocable: true
disable-model-invocation: true
---

# Plan Assessment

Create technical feasibility analysis for a specific subsystem.

## Usage

```bash
/plan-assessment <subsystem-name>
```

## Arguments

- `<subsystem-name>` - One of the 10 subsystems (same as plan-feature)

## Process

### 1. Analyze Technical Requirements

Research:

- AWS services required for this subsystem
- Integration points with other subsystems
- Security and compliance requirements
- Performance and scalability needs
- Cost implications

### 2. Identify Technical Risks

Assess:

- **Complexity risks** - Areas requiring specialized knowledge
- **Integration risks** - Dependencies on other subsystems
- **Security risks** - Attack vectors and compliance gaps
- **Performance risks** - Bottlenecks and scaling concerns
- **Cost risks** - Resource usage and optimization opportunities

### 3. Resource Planning

Document:

- Required AWS services and configurations
- IAM permissions and security boundaries
- Development time estimates per component
- Testing and validation requirements
- Deployment and rollback procedures

### 4. Generate Assessment

Creates: `docs/build/assessments/{subsystem-name}-assessment.md`

## Assessment Template

```markdown
# Technical Assessment: {Subsystem Name}

**Date**: {Current Date}
**Subsystem**: {subsystem-name}
**Assessment Type**: Implementation Feasibility

## Executive Summary

- **Complexity**: [Low/Medium/High]
- **Risk Level**: [Low/Medium/High]
- **Estimated Timeline**: [X weeks]
- **Dependencies**: [List prerequisite subsystems]

## Technical Requirements

### AWS Services Required

- Service 1: Purpose and configuration
- Service 2: Purpose and configuration

### Integration Points

- With Subsystem X: via [method]
- With Subsystem Y: via [method]

### Security Requirements

- IAM roles and permissions
- Network isolation requirements
- Data encryption requirements
- Compliance considerations

## Risk Analysis

### High Risk Areas

1. **Risk**: Description
   - **Probability**: High/Medium/Low
   - **Impact**: High/Medium/Low
   - **Mitigation**: Specific steps

### Medium Risk Areas

[Similar format]

### Dependencies

- **Prerequisite**: subsystem-name
  - **Ready**: Yes/No
  - **Blocker**: Description if not ready

## Resource Planning

### Development Resources

- Infrastructure: X hours
- Backend: X hours
- Frontend: X hours
- Testing: X hours

### AWS Resources

- Estimated monthly cost: $X
- Resource limits and quotas
- Scaling considerations

## Implementation Strategy

### Phase 1: Foundation

- Task 1
- Task 2

### Phase 2: Core Features

- Task 1
- Task 2

### Phase 3: Integration

- Task 1
- Task 2

## Success Criteria

- [ ] All AWS resources provisioned correctly
- [ ] Integration tests pass with dependent subsystems
- [ ] Security scan shows no high/critical issues
- [ ] Performance benchmarks meet requirements

## Recommended Next Steps

1. Action item 1
2. Action item 2
3. Action item 3
```

## Output Files

- `docs/build/assessments/{subsystem-name}-assessment.md` - Complete technical assessment

## Integration

Feeds into:

- `/plan-feature <subsystem>` - Informs story breakdown and acceptance criteria
- `/plan-architecture <subsystem>` - Technical decisions and patterns
