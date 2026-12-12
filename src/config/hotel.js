export const hotelConfig = {
  name: 'KodaiMayuraInn',
  website: 'https://kodaimayurainn.com',
  location: 'Malli Rd, Naidupuram, Kodaikanal, Tamil Nadu 624101',
  mapsUrl: 'https://maps.google.com/?q=10.2446242,77.49171',
  checkInTime: '12:00 PM (Noon)',
  checkOutTime: '10:00 AM',
  phone: '+91 93857 93701',
  supportHours: '8:00 AM – 9:00 PM IST',
  email: 'reservations@kodaimayurainn.com',
  inventoryNote:
    'The property has 5 physical rooms in total, offered across 3 overlapping combinations (5 Single Bedrooms, 2 Double Bedroom Suites, or 1 Triple Bedroom Residence). Availability depends on overlapping bookings via our channel manager.',
  rooms: [
    {
      id: '1',
      name: 'Single Bedroom Suite',
      maxUnits: 5,
      rate: 'Starting at ₹3,000 / night',
      capacity: '2 Adults + 1 Child extra',
      amenities: 'King-size bed, luxury en-suite, private panoramic mountain-view veranda/balcony, timber furnishings',
    },
    {
      id: '2',
      name: '2 Bedroom with Hall Suite (Double)',
      maxUnits: 2,
      rate: 'Starting at ₹6,000 / night',
      capacity: '4 Adults + 2 Children extra',
      amenities: '2 bedrooms, sunlit central living hall, private panoramic mountain-view veranda',
    },
    {
      id: '3',
      name: '3 Bedroom with Hall Residence (Triple)',
      maxUnits: 1,
      rate: 'Starting at ₹9,000 / night',
      capacity: '6 Adults + 3 Children extra',
      amenities: '3 independent en-suite bedrooms, large sunlit living hall, private panoramic mountain-view veranda',
    },
  ],
  policies: {
    dining:
      'To preserve a quiet, peaceful atmosphere, KodaiMayuraInn does not have an on-site commercial restaurant, dining room, or banquet hall.',
    parking: 'On-site car parking is available for guests.',
    pricing:
      'Listed tariffs are base starting prices and may vary by seasonal demand, weekends, and holidays.',
    inventory:
      'All 3 room combinations (5 Single, 2 Double, 1 Triple) share the same 5 physical rooms and overlap with each other.',
    earlyCheckIn:
      'Standard check-in is 12:00 PM (Noon) and check-out is 10:00 AM. Early check-in/late check-out is subject to availability.',
    idProof: 'Valid government photo ID is mandatory at check-in.',
  },
};
