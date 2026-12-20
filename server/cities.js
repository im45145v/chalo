export const CITIES = [
  { id: 'blr', name: 'Bangalore', lat: 12.9716, lng: 77.5946, areas: [
    { name: 'Indiranagar', lat: 12.9784, lng: 77.6408 }, { name: 'Koramangala', lat: 12.9352, lng: 77.6245 },
    { name: 'HSR Layout', lat: 12.9116, lng: 77.6389 }, { name: 'Whitefield', lat: 12.9698, lng: 77.7500 },
    { name: 'Jayanagar', lat: 12.9308, lng: 77.5838 }, { name: 'Cubbon Park', lat: 12.9763, lng: 77.5929 },
    { name: 'Malleshwaram', lat: 13.0035, lng: 77.5647 } ] },
  { id: 'hyd', name: 'Hyderabad', lat: 17.3850, lng: 78.4867, areas: [
    { name: 'Banjara Hills', lat: 17.4126, lng: 78.4482 }, { name: 'Jubilee Hills', lat: 17.4326, lng: 78.4071 },
    { name: 'Gachibowli', lat: 17.4401, lng: 78.3489 }, { name: 'HITEC City', lat: 17.4435, lng: 78.3772 },
    { name: 'Madhapur', lat: 17.4486, lng: 78.3908 }, { name: 'Kondapur', lat: 17.4614, lng: 78.3659 },
    { name: 'Secunderabad', lat: 17.4399, lng: 78.4983 }, { name: 'Charminar / Old City', lat: 17.3616, lng: 78.4747 } ] },
];
export function seedCities(ctx) {
  for (const c of CITIES) ctx.run('INSERT OR REPLACE INTO cities(id,name,lat,lng,areas) VALUES (?,?,?,?,?)', c.id, c.name, c.lat, c.lng, JSON.stringify(c.areas));
}

// Generous metro bounding boxes (about 55-65 km around the centre) for validating custom venue pins.
export const CITY_BBOX = {
  blr: { min_lat: 12.75, max_lat: 13.5, min_lng: 77.3, max_lng: 77.95 },
  hyd: { min_lat: 17.1, max_lat: 17.7, min_lng: 77.7, max_lng: 78.8 },
};
export const cityBBox = (id) => CITY_BBOX[id] || null;
