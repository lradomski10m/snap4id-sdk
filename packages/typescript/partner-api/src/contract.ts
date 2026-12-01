// Entry `@snap4id-sdk/partner-api/contract`: the contract itself, for stand-ins (the fake page) and contract
// tests; not part of the partner-facing surface.
export { partnerApiDocument } from './generated/document';
export { JOB_PAID_EVENT_NAMESPACE, jobPaidEventId, serializeJobPaidEvent, type JobPaidEventFields } from './event-id';
export {
  PARTNER_API_SCHEMA_ID,
  contractErrorCodes,
  contractOperations,
  validateJobPaidEvent,
  validateRequest,
  validateResponse,
  validateWebhookKeys,
} from './schemas';
export type { ContractOperation, OperationId, ValidationResult } from './schemas';
export type { components, operations, paths, webhooks } from './generated/openapi';
