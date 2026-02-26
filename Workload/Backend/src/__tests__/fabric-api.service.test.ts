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

  it('should map daily recurrence to Daily type with times array', () => {
    const payload = service.mapRecurrenceToFabric(
      { type: 'daily', startDateTime: '2024-06-01T09:00:00', localTimeZoneId: 'UTC' },
      true,
    );

    expect(payload.enabled).toBe(true);
    expect(payload.configuration.type).toBe('Daily');
    expect((payload.configuration as any).times).toEqual(['09:00']);
    expect(payload.configuration.localTimeZoneId).toBe('UTC');
    expect(payload.configuration.startDateTime).toBe('2024-06-01T09:00:00');
  });

  it('should map weekly recurrence with daysOfWeek and times', () => {
    const payload = service.mapRecurrenceToFabric(
      {
        type: 'weekly',
        daysOfWeek: ['Monday', 'Friday'],
        startDateTime: '2024-06-01T10:30:00',
        localTimeZoneId: 'Europe/Paris',
      },
      false,
    );

    expect(payload.enabled).toBe(false);
    expect(payload.configuration.type).toBe('Weekly');
    expect((payload.configuration as any).daysOfWeek).toEqual(['Monday', 'Friday']);
    expect((payload.configuration as any).times).toEqual(['10:30']);
    expect(payload.configuration.localTimeZoneId).toBe('Europe/Paris');
  });

  it('should map cron recurrence to Cron type with interval', () => {
    const payload = service.mapRecurrenceToFabric({
      type: 'cron',
      cronExpression: '0 9 * * 1,5',
    });

    expect(payload.configuration.type).toBe('Cron');
    expect((payload.configuration as any).interval).toBe(1440);
  });

  it('should include endDateTime when provided', () => {
    const payload = service.mapRecurrenceToFabric({
      type: 'daily',
      startDateTime: '2024-06-01T09:00:00',
      endDateTime: '2024-12-31T23:59:59',
    });

    expect(payload.configuration.endDateTime).toBe('2024-12-31T23:59:59');
  });

  it('should omit endDateTime when not provided', () => {
    const payload = service.mapRecurrenceToFabric({
      type: 'daily',
    });

    expect(payload.configuration.endDateTime).toBeUndefined();
  });

  it('should default to UTC timezone', () => {
    const payload = service.mapRecurrenceToFabric({ type: 'daily' });

    expect(payload.configuration.localTimeZoneId).toBe('UTC');
  });

  it('should default daysOfWeek to Monday when weekly and not specified', () => {
    const payload = service.mapRecurrenceToFabric({ type: 'weekly' });

    expect((payload.configuration as any).daysOfWeek).toEqual(['Monday']);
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
