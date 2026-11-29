// Map autofill. Google Places (phone, rating, reviews) if GOOGLE_MAPS_API_KEY is set, else OpenStreetMap Nominatim.
const pick = (comps = [], ...types) => { for (const t of types) { const c = comps.find((x) => x.types?.includes(t)); if (c) return c.longText; } return ''; };

async function google(q, key) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.rating,places.userRatingCount,places.location,places.addressComponents' },
    body: JSON.stringify({ textQuery: q, regionCode: 'IN', maxResultCount: 6 }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error?.message || 'Google Places request failed');
  return (j.places || []).map((p) => ({
    placeId: p.id, name: p.displayName?.text || '', address: p.formattedAddress || '',
    village: pick(p.addressComponents, 'sublocality_level_1', 'locality', 'administrative_area_level_3'),
    phone: p.internationalPhoneNumber || p.nationalPhoneNumber || '', rating: p.rating ?? null, reviews: p.userRatingCount ?? null,
    lat: p.location?.latitude ?? null, lng: p.location?.longitude ?? null }));
}

async function osm(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&extratags=1&limit=6&countrycodes=in&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'GaonLoop-Demo/1.0', 'Accept-Language': 'en' } });
  if (!res.ok) throw new Error('OpenStreetMap search failed');
  return (await res.json()).map((p) => ({
    placeId: `osm:${p.osm_type}${p.osm_id}`, name: p.name || p.display_name.split(',')[0], address: p.display_name,
    village: p.address?.village || p.address?.hamlet || p.address?.town || p.address?.suburb || p.address?.city || p.address?.county || '',
    phone: p.extratags?.phone || p.extratags?.['contact:phone'] || '', rating: null, reviews: null, lat: Number(p.lat), lng: Number(p.lon) }));
}

export async function searchPlaces(q) {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  return key ? { provider: 'Google Maps', results: await google(q, key) } : { provider: 'OpenStreetMap (add GOOGLE_MAPS_API_KEY for phone and reviews)', results: await osm(q) };
}
