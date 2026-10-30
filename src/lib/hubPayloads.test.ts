import { describe, expect, it } from 'vitest';
import { parseHubClientDetail, parseHubFinanceSummary, parseHubOverview } from './professionalHub';

const OVERVIEW = {
  today_appointments: 1,
  pending_requests: 2,
  panfilo_open: 0,
  active_clients: 3,
  new_leads: 4,
  services_count: 5,
  reviews_count: 0,
  rating: null,
  upcoming_appointments: [
    {
      id: 'a1',
      status: 'approved',
      starts_at: '2026-10-21T09:30:00+00:00',
      ends_at: '2026-10-21T10:30:00+00:00',
      time_zone: 'Europe/Lisbon',
      zone_assumed: false,
      mode: 'video',
      client_id: 'c1',
      client_name: 'Ana',
      client_avatar: null,
      service_title: 'Consulta',
    },
  ],
};

const FINANCE = {
  currency_totals: [
    { currency: 'EUR', month_total: 120, all_time_total: 450, month_bookings: 3, expected_total: 60 },
  ],
  free_bookings: 2,
  pending_requests: 1,
  recent: [
    {
      id: 'r1',
      status: 'completed',
      starts_at: '2026-10-01T08:00:00+00:00',
      time_zone: 'UTC',
      service_title: null,
      price: null,
      currency: null,
      client_name: null,
    },
  ],
};

const CLIENT = {
  client: { id: 'c1', full_name: 'Ana', avatar_url: null, username: 'ana' },
  stage: 'active',
  bookings: [
    {
      id: 'b1',
      status: 'approved',
      starts_at: '2026-10-21T09:30:00+00:00',
      ends_at: '2026-10-21T10:30:00+00:00',
      time_zone: 'Europe/Lisbon',
      zone_assumed: true,
      mode: 'standard',
      service_title: 'Consulta',
      price: 50,
      currency: 'EUR',
      created_at: '2026-10-10T10:00:00+00:00',
    },
  ],
  notes: [{ id: 'n1', body: 'Olá', created_at: '2026-10-10T10:00:00+00:00' }],
};

describe('parseHubOverview', () => {
  it('maps the overview to camelCase, upcoming appointments included', () => {
    expect(parseHubOverview(OVERVIEW)).toEqual({
      todayAppointments: 1,
      pendingRequests: 2,
      panfiloOpen: 0,
      activeClients: 3,
      newLeads: 4,
      servicesCount: 5,
      reviewsCount: 0,
      rating: null,
      upcomingAppointments: [
        {
          id: 'a1',
          status: 'approved',
          startsAt: '2026-10-21T09:30:00+00:00',
          endsAt: '2026-10-21T10:30:00+00:00',
          timeZone: 'Europe/Lisbon',
          zoneAssumed: false,
          mode: 'video',
          clientId: 'c1',
          clientName: 'Ana',
          clientAvatar: null,
          serviceTitle: 'Consulta',
        },
      ],
    });
  });

  it('names the parser and the key when the contract is broken, never half-data', () => {
    expect(() => parseHubOverview({ ...OVERVIEW, pending_requests: '2' })).toThrow('parseHubOverview: unexpected pending_requests');
    // The Panfilo count is part of the contract (20261030101000_panfilo_accept.sql): an overview without it is the old function.
    expect(() => parseHubOverview({ ...OVERVIEW, panfilo_open: undefined })).toThrow('parseHubOverview: unexpected panfilo_open');
    expect(() => parseHubOverview({ ...OVERVIEW, upcoming_appointments: [{ ...OVERVIEW.upcoming_appointments[0], starts_at: 'amanhã' }] }))
      .toThrow('parseHubOverview: unexpected starts_at');
  });
});

describe('parseHubFinanceSummary', () => {
  it('keeps the earned and expected money of each currency apart from the free bookings', () => {
    expect(parseHubFinanceSummary(FINANCE)).toEqual({
      currencyTotals: [{ currency: 'EUR', monthTotal: 120, allTimeTotal: 450, monthBookings: 3, expectedTotal: 60 }],
      freeBookings: 2,
      recent: [
        {
          id: 'r1',
          status: 'completed',
          startsAt: '2026-10-01T08:00:00+00:00',
          timeZone: 'UTC',
          serviceTitle: null,
          price: null,
          currency: null,
          clientName: null,
        },
      ],
    });
  });

  it('refuses a total that is not a number', () => {
    const broken = { ...FINANCE, currency_totals: [{ ...FINANCE.currency_totals[0], month_total: '120' }] };
    expect(() => parseHubFinanceSummary(broken)).toThrow('parseHubFinanceSummary: unexpected currency_totals');
  });
});

describe('parseHubClientDetail', () => {
  it('maps the client, bookings and notes to camelCase', () => {
    expect(parseHubClientDetail(CLIENT)).toEqual({
      client: { id: 'c1', fullName: 'Ana', avatarUrl: null, username: 'ana' },
      stage: 'active',
      bookings: [
        {
          id: 'b1',
          status: 'approved',
          startsAt: '2026-10-21T09:30:00+00:00',
          endsAt: '2026-10-21T10:30:00+00:00',
          timeZone: 'Europe/Lisbon',
          zoneAssumed: true,
          mode: 'standard',
          serviceTitle: 'Consulta',
          price: 50,
          currency: 'EUR',
          createdAt: '2026-10-10T10:00:00+00:00',
        },
      ],
      notes: [{ id: 'n1', body: 'Olá', createdAt: '2026-10-10T10:00:00+00:00' }],
    });
  });

  it('refuses a booking whose zone flag is not a boolean', () => {
    const broken = { ...CLIENT, bookings: [{ ...CLIENT.bookings[0], zone_assumed: 'yes' }] };
    expect(() => parseHubClientDetail(broken)).toThrow('parseHubClientDetail: unexpected bookings');
  });
});
