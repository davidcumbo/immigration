/**
 * Curated transport hubs for the Pins social map — static, tiny, no live feed.
 * Keep this list short; proximity travel is a soft hint, not a timetable API.
 */
export type TransportHubKind = 'airport' | 'train' | 'bus';

export interface TransportHub {
  id: string;
  name: string;
  kind: TransportHubKind;
  latitude: number;
  longitude: number;
}

export const TRANSPORT_HUBS: TransportHub[] = [
  { id: 'lis-airport', name: 'Lisbon Airport (LIS)', kind: 'airport', latitude: 38.7742, longitude: -9.1342 },
  { id: 'lis-oriente', name: 'Lisboa Oriente', kind: 'train', latitude: 38.7679, longitude: -9.099 },
  { id: 'lis-sete-rios', name: 'Sete Rios Bus Terminal', kind: 'bus', latitude: 38.7406, longitude: -9.1669 },
  { id: 'opo-airport', name: 'Porto Airport (OPO)', kind: 'airport', latitude: 41.2421, longitude: -8.6785 },
  { id: 'opo-campanha', name: 'Porto Campanhã', kind: 'train', latitude: 41.1496, longitude: -8.585 },
  { id: 'mad-airport', name: 'Madrid Barajas (MAD)', kind: 'airport', latitude: 40.4983, longitude: -3.5676 },
  { id: 'mad-atocha', name: 'Madrid Atocha', kind: 'train', latitude: 40.4067, longitude: -3.6892 },
  { id: 'bcn-airport', name: 'Barcelona El Prat (BCN)', kind: 'airport', latitude: 41.2971, longitude: 2.0785 },
  { id: 'cdg-airport', name: 'Paris CDG', kind: 'airport', latitude: 49.0097, longitude: 2.5479 },
  { id: 'par-nord', name: 'Paris Gare du Nord', kind: 'train', latitude: 48.8809, longitude: 2.3553 },
  { id: 'bru-airport', name: 'Brussels Airport (BRU)', kind: 'airport', latitude: 50.9014, longitude: 4.4844 },
  { id: 'ams-airport', name: 'Amsterdam Schiphol (AMS)', kind: 'airport', latitude: 52.3105, longitude: 4.7683 },
  { id: 'lhr-airport', name: 'London Heathrow (LHR)', kind: 'airport', latitude: 51.47, longitude: -0.4543 },
  { id: 'fco-airport', name: 'Rome Fiumicino (FCO)', kind: 'airport', latitude: 41.8003, longitude: 12.2389 },
  { id: 'ber-airport', name: 'Berlin Brandenburg (BER)', kind: 'airport', latitude: 52.3667, longitude: 13.5033 },
  { id: 'gru-airport', name: 'São Paulo Guarulhos (GRU)', kind: 'airport', latitude: -23.4356, longitude: -46.4731 },
  { id: 'gig-airport', name: 'Rio Galeão (GIG)', kind: 'airport', latitude: -22.809, longitude: -43.2506 },
  { id: 'eze-airport', name: 'Buenos Aires Ezeiza (EZE)', kind: 'airport', latitude: -34.8222, longitude: -58.5358 },
  { id: 'jfk-airport', name: 'New York JFK', kind: 'airport', latitude: 40.6413, longitude: -73.7781 },
  { id: 'cmn-airport', name: 'Casablanca CMN', kind: 'airport', latitude: 33.3675, longitude: -7.5898 },
  { id: 'rai-airport', name: 'Praia Nelson Mandela (RAI)', kind: 'airport', latitude: 14.9245, longitude: -23.4935 },
  { id: 'lad-airport', name: 'Luanda 4 de Fevereiro (LAD)', kind: 'airport', latitude: -8.8583, longitude: 13.2312 },
];

/** Soft travel radius — avatar near a hub, not continuous tracking. */
export const TRANSPORT_PROXIMITY_METERS = 1200;
