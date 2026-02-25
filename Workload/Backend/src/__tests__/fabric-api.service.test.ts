// Unit tests for FabricApiService — recurrence mapping and error handling.
// HTTP calls are never made; only the pure-logic methods are tested here.

import { FabricApiService, FabricApiError } from '../services/fabric-api.service';

// Prevent the constructor from throwing due to missing env vars in tests
jest.mock('@azure/identity', () => ({
  ClientSecretCredential: jest.fn().mockImplementation(() => ({
    getToken: jest.fn().mockResolvedValue({ token: 'test-token' }),
  })),
}));

// Provide minimal required env vars
process.env.FABRIC_TENANT_ID = 'tenant-id';
process.env.FABRIC_CLIENT_ID = 'client-id';
process.env.FABRIC_CLIENT_SECRET = 'client-secret';

describe('FabricApiService.mapRecurrenceToFabric', () => {
  let service: FabricApiService;

  beforeEach(() => {
    service = new FabricApiService();
  });

  it('should map daily recurrence correctly', () => {
    const payload = service.mapRecurrenceToFabric(
      { type: 'daily', interval: 2, startDateTime: '2024-06-01T09:00:00', localTimeZoneId: 'UTC' },
      true,
    );

    expect(payload.enabled).toBe(true);
    expect(payload.configuration.recurrencePattern.type).toBe('Daily');
    expect(payload.configuration.recurrencePattern.interval).toBe(2);
    expect(payload.configuration.localTimeZoneId).toBe('UTC');
    expect(payload.configuration.startDateTime).toBe('2024-06-01T09:00:00');
  });

  it('should map weekly recurrence correctly', () => {
    const payload = service.mapRecurrenceToFabric(
      {
        type: 'weekly',
        interval: 1,
        daysOfWeek: ['Monday', 'Friday'],
        startDateTime: '2024-06-01T09:00:00',
        localTimeZoneId: 'Europe/Paris',
      },
      false,
    );

    expect(payload.enabled).toBe(false);
    expect(payload.configuration.recurrencePattern.type).toBe('Weekly');
    expect(payload.configuration.recurrencePattern.daysOfWeek).toEqual(['Monday', 'Friday']);
    expect(payload.configuration.localTimeZoneId).toBe('Europe/Paris');
  });

  it('should include endDateTime when provided', () => {
    const payload = service.mapRecurrenceToFabric({
      type: 'daily',
      interval: 1,
      startDateTime: '2024-06-01T09:00:00',
      endDateTime: '2024-12-31T23:59:59',
    });

    expect(payload.configuration.endDateTime).toBe('2024-12-31T23:59:59');
  });

  it('should omit endDateTime when not provided', () => {
    const payload = service.mapRecurrenceToFabric({
      type: 'daily',
      interval: 1,
    });

    expect(payload.configuration.endDateTime).toBeUndefined();
  });

  it('should default to UTC timezone and interval 1 when not specified', () => {
    const payload = service.mapRecurrenceToFabric({ type: 'daily' });

    expect(payload.configuration.localTimeZoneId).toBe('UTC');
    expect(payload.configuration.recurrencePattern.interval).toBe(1);
  });

  it('should default daysOfWeek to Monday when weekly and not specified', () => {
    const payload = service.mapRecurrenceToFabric({ type: 'weekly' });

    expect(payload.configuration.recurrencePattern.daysOfWeek).toEqual(['Monday']);
  });
});

describe('FabricApiService.parseCronToFabricPattern', () => {
  let service: FabricApiService;

  beforeEach(() => {
    service = new FabricApiService();
  });

  it('should parse a daily cron expression to Daily pattern', () => {
    const pattern = service.parseCronToFabricPattern('0 9 * * *');

    expect(pattern.type).toBe('Daily');
    expect(pattern.interval).toBe(1);
  });

  it('should parse a single day-of-week cron to Weekly pattern', () => {
    const pattern = service.parseCronToFabricPattern('0 9 * * 1');

    expect(pattern.type).toBe('Weekly');
    expect(pattern.daysOfWeek).toEqual(['Monday']);
  });

  it('should parse a multi-day cron to Weekly pattern with multiple days', () => {
    const pattern = service.parseCronToFabricPattern('0 9 * * 1,3,5');

    expect(pattern.type).toBe('Weekly');
    expect(pattern.daysOfWeek).toEqual(['Monday', 'Wednesday', 'Friday']);
  });

  it('should map DOW 0 to Sunday', () => {
    const pattern = service.parseCronToFabricPattern('0 9 * * 0');

    expect(pattern.type).toBe('Weekly');
    expect(pattern.daysOfWeek).toEqual(['Sunday']);
  });

  it('should default to Daily when cron expression has wrong number of fields', () => {
    const pattern = service.parseCronToFabricPattern('0 9 * *');

    expect(pattern.type).toBe('Daily');
  });

  it('should map cron type to pattern via mapRecurrenceToFabric', () => {
    const payload = service.mapRecurrenceToFabric({
      type: 'cron',
      cronExpression: '0 9 * * 1,5',
    });

    expect(payload.configuration.recurrencePattern.type).toBe('Weekly');
    expect(payload.configuration.recurrencePattern.daysOfWeek).toEqual(['Monday', 'Friday']);
  });
});

describe('FabricApiError', () => {
  it('should expose statusCode', () => {
    const err = new FabricApiError('rate limited', 429);

    expect(err.statusCode).toBe(429);
    expect(err.message).toBe('rate limited');
    expect(err.name).toBe('FabricApiError');
    expect(err instanceof Error).toBe(true);
  });
});
